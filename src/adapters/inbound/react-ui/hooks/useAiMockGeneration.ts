import { useState, useEffect, useCallback } from 'react';
import { STORAGE_KEYS } from '../../../../constants';
import { Table, Relationship, ValueObjectPreset } from '../../../../domain/models';
import { adjustTablesYOnBulkRowsUpdate } from '../../../../domain/services/layoutAlign';
import { AiClient } from '../../../../ports/outbound/AiClient';

interface UseAiMockGenerationParams {
  aiClient: AiClient;
  tables: Table[];
  setTables: React.Dispatch<React.SetStateAction<Table[]>>;
  relationships: Relationship[];
  valueObjects: ValueObjectPreset[];
  onOpenAiSettings: () => void;
}

/**
 * AIによるモックデータ自動生成のモーダル状態・指示文の永続化・実行フローを管理する Hook
 */
export const useAiMockGeneration = ({
  aiClient,
  tables,
  setTables,
  relationships,
  valueObjects,
  onOpenAiSettings
}: UseAiMockGenerationParams) => {
  const [showAiLoadingModal, setShowAiLoadingModal] = useState<boolean>(false);
  const [showAiGeneratePromptModal, setShowAiGeneratePromptModal] = useState<boolean>(false);
  const [aiInitialInstructions, setAiInitialInstructions] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEYS.AI_INITIAL_INSTRUCTIONS) || '';
  });
  const [aiOtherInstructions, setAiOtherInstructions] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEYS.AI_OTHER_INSTRUCTIONS) || '';
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.AI_INITIAL_INSTRUCTIONS, aiInitialInstructions);
  }, [aiInitialInstructions]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.AI_OTHER_INSTRUCTIONS, aiOtherInstructions);
  }, [aiOtherInstructions]);

  const handleAiGenerateData = useCallback(() => {
    const apiKey = localStorage.getItem(STORAGE_KEYS.GEMINI_API_KEY);
    if (!apiKey) {
      onOpenAiSettings();
      alert("Gemini APIキーが設定されていません。まずは設定ボタン（🔑マーク）からキーを保存してください。");
      return;
    }
    setShowAiGeneratePromptModal(true);
  }, [onOpenAiSettings]);

  const handleExecuteAiGenerateData = useCallback(async () => {
    setShowAiGeneratePromptModal(false);

    const apiKey = localStorage.getItem(STORAGE_KEYS.GEMINI_API_KEY);
    if (!apiKey) return;

    setShowAiLoadingModal(true);
    try {
      const generatedData = await aiClient.generateMockData(
        tables,
        relationships,
        apiKey,
        3,
        aiInitialInstructions,
        aiOtherInstructions,
        valueObjects
      );

      setTables(prevTables => {
        const updatedTables = prevTables.map(table => {
          const newRows = generatedData[table.id];
          if (newRows && Array.isArray(newRows)) {
            const formattedRows = newRows.map((row, idx) => ({
              id: `row_ai_${Date.now()}_${idx}`,
              ...row
            }));
            return {
              ...table,
              rows: formattedRows,
              isMinimized: false
            };
          }
          return table;
        });
        return adjustTablesYOnBulkRowsUpdate(prevTables, updatedTables);
      });

      alert("AIによるサンプルデータの生成が完了しました！");
    } catch (error: unknown) {
      console.error("AI Generation Error:", error);
      const msg = error instanceof Error ? error.message : String(error);
      alert(`エラーが発生しました: ${msg}`);
    } finally {
      setShowAiLoadingModal(false);
    }
  }, [aiClient, tables, setTables, relationships, aiInitialInstructions, aiOtherInstructions, valueObjects]);

  return {
    showAiLoadingModal,
    showAiGeneratePromptModal,
    setShowAiGeneratePromptModal,
    aiInitialInstructions,
    setAiInitialInstructions,
    aiOtherInstructions,
    setAiOtherInstructions,
    handleAiGenerateData,
    handleExecuteAiGenerateData
  };
};
