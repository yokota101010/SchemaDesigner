import { AiClient } from '../../ports/outbound/AiClient';
import { Table, Relationship, ValueObjectPreset } from '../../domain/models';
import { STORAGE_KEYS, DEFAULT_GEMINI_MODEL } from '../../constants';
import {
  JsonSchema,
  buildInitialValueParsingSchema,
  buildAllTablesResponseSchema,
  buildStepDerivationSchema
} from '../../utils/aiSchemaBuilder';
import {
  buildInitialValueParsingPrompt,
  buildAllTablesPrompt,
  buildStepDerivationPrompt
} from '../../utils/aiPromptBuilder';
import { mergeMockRows, ensureReferentialIntegrity } from '../../utils/mockDataMerger';
import { isDependentAttribute } from '../../utils/schemaUtils';

type TableRowData = Record<string, any>;

const getModel = (): string => {
  if (typeof localStorage !== 'undefined') {
    return localStorage.getItem(STORAGE_KEYS.GEMINI_MODEL) || DEFAULT_GEMINI_MODEL;
  }
  return DEFAULT_GEMINI_MODEL;
};

export class GeminiAiClient implements AiClient {
  async generateMockData(
    tables: Table[],
    relationships: Relationship[],
    apiKey: string,
    count = 3,
    initialInstructions = '',
    otherInstructions = '',
    valueObjects: ValueObjectPreset[] = []
  ): Promise<Record<string, TableRowData[]>> {
    if (!apiKey) {
      throw new Error("APIキーが設定されていません。");
    }

    const allGeneratedData: Record<string, TableRowData[]> = {};

    // 1. 初期値の事前解析フェーズ
    let initialParsedData: Record<string, TableRowData[]> = {};
    if (initialInstructions && initialInstructions.trim() !== '') {
      console.log(`[RDB Mock Data Generator] 初期値の事前解析を開始します...`);
      try {
        initialParsedData = await this.parseAndApplyInitialValues(tables, initialInstructions, apiKey);
        console.log(`[RDB Mock Data Generator] 初期値の解析が完了しました。`);
      } catch (err) {
        console.error(`[RDB Mock Data Generator] 初期値解析中にエラーが発生しました:`, err);
        throw err;
      }
    }

    // 各テーブルの初期行を設定する
    tables.forEach(table => {
      const initialRows = initialParsedData[table.id] || [];
      if (initialRows.length > 0) {
        allGeneratedData[table.id] = initialRows.map((row, idx) => ({
          id: `row_ai_init_${Date.now()}_${idx}`,
          ...row
        }));
        console.log(`[RDB Mock Data Generator] テーブル '${table.name}' に初期値レコードを適用しました（${initialRows.length}件）`);
      } else {
        allGeneratedData[table.id] = [];
      }
    });

    // 2. 第1段階: 全テーブルのデータ一括生成（生の入力項目のみ）
    console.log(`[RDB Mock Data Generator] 第1段階: 全テーブルの一括データ生成を開始...`);
    try {
      if (initialInstructions && initialInstructions.trim() !== '') {
        console.log(`[RDB Mock Data Generator] レートリミット制限回避のため 5000ms 待機中...`);
        await new Promise(resolve => setTimeout(resolve, 5000));
      }

      const generatedData = await this.generateAllTablesData(tables, relationships, allGeneratedData, apiKey, count, otherInstructions, valueObjects);

      // 生成された各テーブルのデータをマージする
      tables.forEach(table => {
        const generatedRows = generatedData[table.id] || [];
        const existingRows = allGeneratedData[table.id] || [];
        const pkCols = table.columns.filter(col => col.isPk);

        const finalRows = mergeMockRows(existingRows, generatedRows, pkCols);

        // 従属カラムの初期値（null）を設定する
        const dependentCols = table.columns.filter(c => isDependentAttribute(c.attributeType) && !table.columns.some(x => x.parentColumnId === c.id));
        allGeneratedData[table.id] = finalRows.map(row => {
          const updatedRow = { ...row };
          dependentCols.forEach(col => {
            if (updatedRow[col.id] === undefined || updatedRow[col.id] === "") {
              updatedRow[col.id] = null;
            }
          });
          return updatedRow;
        });

        console.log(`[RDB Mock Data Generator] テーブル '${table.name}' の一括生成が完了しました（合計: ${allGeneratedData[table.id].length}件）`);
      });

      // 2.5 参照整合性のプログラム自動補填 (第1段階直後・第2段階開始前)
      console.log(`[RDB Mock Data Generator] 第1段階完了。参照整合性チェックと欠落親キーの自動補填を実行中...`);
      const rescuedData = ensureReferentialIntegrity(tables, relationships, allGeneratedData);
      Object.assign(allGeneratedData, rescuedData);
    } catch (err) {
      console.error(`[RDB Mock Data Generator] 一括データ生成中にエラーが発生しました:`, err);
      throw err;
    }

    // 3. 第2段階: 段階的トポロジカル導出項目計算
    console.log("[RDB Mock Data Generator] 第1段階完了。クールダウンのため 3000ms 待機します...");
    await new Promise(resolve => setTimeout(resolve, 3000));

    console.log("[RDB Mock Data Generator] 第2段階: 依存関係に基づく段階的導出項目の計算を開始します...");
    try {
      await this.calculateAllTablesDerivationsTopological(tables, allGeneratedData, apiKey, otherInstructions);
      console.log(`[RDB Mock Data Generator] 段階的導出項目の計算が完了しました。`);
    } catch (err) {
      console.error(`[RDB Mock Data Generator] 段階的導出計算中にエラーが発生しました:`, err);
      throw err;
    }

    return allGeneratedData;
  }

  /**
   * Gemini API に対して構造化 JSON 出力リクエストを送信する共通ヘルパー
   */
  private async callGeminiJsonApi<T>(
    prompt: string,
    responseSchema: JsonSchema,
    apiKey: string,
    temperature: number,
    errorContext: string
  ): Promise<T> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${getModel()}:generateContent?key=${apiKey}`;

    const response = await this.fetchWithRetry(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature
        }
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error(`Gemini API Error (${errorContext}):`, errText);
      throw new Error(`${errorContext}に失敗しました (${response.status})`);
    }

    const json = await response.json();
    try {
      const textResponse = json.candidates[0].content.parts[0].text;
      return JSON.parse(textResponse) as T;
    } catch (e) {
      console.error(`JSON parsing error (${errorContext}):`, e);
      throw new Error(`${errorContext}レスポンスのJSON解析に失敗しました。`);
    }
  }

  /**
   * 依存関係に基づく段階的（トポロジカル）導出計算
   */
  private async calculateAllTablesDerivationsTopological(
    tables: Table[],
    allGeneratedData: Record<string, TableRowData[]>,
    apiKey: string,
    otherInstructions = ''
  ): Promise<void> {
    const maxSteps = 6;
    let step = 1;

    while (step <= maxSteps) {
      // 1. 現時点で null の従属カラムのうち、依存先が確定している計算可能カラムを抽出
      const targetColsMap: Record<string, string[]> = {};
      let totalTargetCols = 0;
      let totalRemainingNullCols = 0;

      tables.forEach(table => {
        const rows = allGeneratedData[table.id] || [];
        const uncomputedCols = table.columns.filter(c => {
          if (!isDependentAttribute(c.attributeType)) return false;
          if (table.columns.some(x => x.parentColumnId === c.id)) return false;
          return rows.some(r => r[c.id] === null || r[c.id] === undefined);
        });

        totalRemainingNullCols += uncomputedCols.length;

        const resolvableColIds: string[] = [];
        uncomputedCols.forEach(col => {
          const formula = col.derivation || '';
          const reliesOnUncomputedInSameTable = uncomputedCols.some(otherCol => {
            if (otherCol.id === col.id) return false;
            return formula.includes(otherCol.name) || formula.includes(otherCol.id);
          });

          if (!reliesOnUncomputedInSameTable) {
            resolvableColIds.push(col.id);
          }
        });

        if (resolvableColIds.length > 0) {
          targetColsMap[table.id] = resolvableColIds;
          totalTargetCols += resolvableColIds.length;
        }
      });

      if (totalRemainingNullCols === 0) {
        console.log(`[RDB Mock Data Generator] すべての導出項目が正常に計算されました。`);
        break;
      }

      // 解消可能な項目が1つもないが、未計算項目が残っている場合
      if (totalTargetCols === 0) {
        console.log(`[RDB Mock Data Generator] 残りの導出項目の依存関係を1括評価でフォールバック計算します (${totalRemainingNullCols}項目)...`);
        tables.forEach(table => {
          const rows = allGeneratedData[table.id] || [];
          const remaining = table.columns
            .filter(c => isDependentAttribute(c.attributeType) && rows.some(r => r[c.id] === null || r[c.id] === undefined))
            .map(c => c.id);
          if (remaining.length > 0) {
            targetColsMap[table.id] = remaining;
            totalTargetCols += remaining.length;
          }
        });
      }

      console.log(`[RDB Mock Data Generator] === Derivation Step ${step} === (対象カラム数: ${totalTargetCols}, 残り未計算: ${totalRemainingNullCols})`);

      const prompt = buildStepDerivationPrompt(tables, allGeneratedData, targetColsMap, step, otherInstructions);
      const responseSchema = buildStepDerivationSchema(tables, targetColsMap);
      const calculatedData = await this.callGeminiJsonApi<Record<string, { rows?: TableRowData[] }>>(
        prompt,
        responseSchema,
        apiKey,
        0.1,
        `段階的導出計算 (Step ${step})`
      );

      // 受信した計算結果で allGeneratedData の該当カラムを更新する
      tables.forEach(table => {
        const targetColIds = targetColsMap[table.id] || [];
        if (targetColIds.length === 0) return;

        const tableData = calculatedData[table.id] || {};
        const calculatedRows = Array.isArray(tableData.rows) ? tableData.rows : [];
        const currentTableData = allGeneratedData[table.id] || [];
        const pkCols = table.columns.filter(col => col.isPk && !isDependentAttribute(col.attributeType));

        allGeneratedData[table.id] = currentTableData.map((row, idx) => {
          let match: TableRowData | undefined;
          if (pkCols.length === 0) {
            match = calculatedRows[idx];
          } else {
            match = calculatedRows.find((r: TableRowData) => {
              return pkCols.every(pkCol => {
                return r[pkCol.id] !== undefined && row[pkCol.id] !== undefined && String(r[pkCol.id]) === String(row[pkCol.id]);
              });
            });
          }

          if (!match && calculatedRows[idx]) {
            match = calculatedRows[idx];
          }

          if (match) {
            const updatedRow = { ...row };
            targetColIds.forEach(colId => {
              if (match[colId] !== undefined && match[colId] !== null && match[colId] !== "") {
                updatedRow[colId] = match[colId];
              }
            });
            return updatedRow;
          }
          return row;
        });
      });

      step++;
      if (step <= maxSteps && totalRemainingNullCols > totalTargetCols) {
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
  }

  private async parseAndApplyInitialValues(
    tables: Table[],
    initialInstructions: string,
    apiKey: string
  ): Promise<Record<string, TableRowData[]>> {
    const prompt = buildInitialValueParsingPrompt(tables, initialInstructions);
    const responseSchema = buildInitialValueParsingSchema(tables);
    const parsed = await this.callGeminiJsonApi<{ tables?: Record<string, TableRowData[]> }>(
      prompt,
      responseSchema,
      apiKey,
      0.1,
      '初期値の事前解析'
    );
    return parsed.tables || {};
  }

  private async generateAllTablesData(
    tables: Table[],
    relationships: Relationship[],
    parentData: Record<string, TableRowData[]>,
    apiKey: string,
    rowCount: number,
    otherInstructions = '',
    valueObjects: ValueObjectPreset[] = []
  ): Promise<Record<string, TableRowData[]>> {
    const prompt = buildAllTablesPrompt(tables, relationships, parentData, rowCount, otherInstructions, valueObjects);
    const responseSchema = buildAllTablesResponseSchema(tables, relationships);
    return this.callGeminiJsonApi<Record<string, TableRowData[]>>(
      prompt,
      responseSchema,
      apiKey,
      0.7,
      '一括モックデータの生成'
    );
  }

  private async fetchWithRetry(url: string, options: RequestInit, maxRetries = 3): Promise<Response> {
    let delay = 10000;
    for (let i = 0; i < maxRetries; i++) {
      try {
        const response = await fetch(url, options);
        if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
          if (response.status === 429) {
            delay = Math.max(delay, 60000); // レート制限解除のため最初から60秒待機
            try {
              const clonedResponse = response.clone();
              const errJson = await clonedResponse.json();
              const errMsg = errJson?.error?.message || "";
              const lowerMsg = errMsg.toLowerCase();
              if (
                lowerMsg.includes("day") ||
                lowerMsg.includes("daily") ||
                lowerMsg.includes("quota") ||
                lowerMsg.includes("limit") ||
                lowerMsg.includes("exhausted")
              ) {
                console.error(`[Gemini API] 利用上限（Quota Exceeded/Limit）に達したため、リトライを中止します: ${errMsg}`);
                return response;
              }
            } catch {
              // Ignore parse error
            }
          }

          if (i === maxRetries - 1) {
            return response;
          }
          console.warn(`[Gemini API] ステータス ${response.status} を検出。${delay}ms 待機して自動リトライします... (試行 ${i + 1}/${maxRetries})`);
          await new Promise(resolve => setTimeout(resolve, delay));
          delay = Math.min(delay * 2.0, 60000);
          continue;
        }
        return response;
      } catch (err: unknown) {
        if (i === maxRetries - 1) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[Gemini API] 通信エラー: ${msg}。${delay}ms 後に自動リトライします... (試行 ${i + 1}/${maxRetries})`);
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay * 2.0, 60000);
      }
    }
    throw new Error("Fetch failed after maximum retries");
  }

  async fetchAvailableModels(apiKey: string): Promise<Array<{ value: string; label: string }>> {
    if (!apiKey) {
      throw new Error("APIキーが指定されていません。");
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;
    const response = await fetch(url);
    if (!response.ok) {
      const errText = await response.text();
      console.error(`Gemini API models.list error:`, errText);
      throw new Error(`モデル一覧の取得に失敗しました (${response.status})`);
    }

    const data = await response.json();
    const rawModels: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }> = data.models || [];

    const geminiModels = rawModels.filter(m => {
      const name = m.name || '';
      const methods = m.supportedGenerationMethods || [];
      return name.includes('gemini') && methods.includes('generateContent');
    });

    const modelOptions = geminiModels.map(m => {
      const modelId = (m.name || '').replace(/^models\//, '');
      const displayName = m.displayName || modelId;
      return {
        value: modelId,
        label: `${modelId} (${displayName})`
      };
    });

    modelOptions.sort((a, b) => b.value.localeCompare(a.value));

    return modelOptions;
  }
}
