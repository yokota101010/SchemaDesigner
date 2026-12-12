import { ProjectData } from '../domain/models/Project';
import { Table, Column } from '../domain/models/Table';
import { Relationship } from '../domain/models/Relationship';
import { ValueObjectPreset } from '../domain/models/ValueObject';
import { Aggregate, AggregateData } from '../domain/models/Aggregate';
import { isDependentAttribute } from '../utils/schemaUtils';

const formatMdCell = (text?: string): string => {
  return text ? text.replace(/\r?\n/g, '<br />') : '';
};

/**
 * プロジェクトの設計データを GitHub Spec Kit が解釈しやすい Markdown 形式に変換します。
 * 末尾に本ツールでのインポート復元用 JSON を埋め込みます。
 */
export function generateMarkdown(projectData: ProjectData): string {
  const {
    name: projectName,
    tables = [],
    relationships = [],
    valueObjects = [],
    aggregates = [],
    aggregateData = {},
    exportedAt = new Date().toISOString()
  } = projectData;

  let md = '';

  // 1. ヘッダー
  md += `# ${projectName} - 仕様書 (Database & Domain Schema)\n\n`;
  md += `> [!NOTE]\n`;
  md += `> この仕様書は DB Architect (Schema Designer) から自動出力されました。\n`;
  md += `> 出力日時: ${new Date(exportedAt).toLocaleString('ja-JP')}\n\n`;

  // 2. ドメイン集約 (Aggregates) の定義
  md += `## 1. ドメイン集約 (Domain Aggregates)\n\n`;
  if (aggregates.length > 0) {
    md += `トランザクションの整合性を保つ境界となる集約の定義です。\n\n`;

    aggregates.forEach(agg => {
      md += `### 集約: ${agg.name}\n`;
      
      const memberTables: string[] = [];
      let rootTable = '';

      Object.entries(aggregateData).forEach(([tableId, assign]) => {
        if (assign.aggregateId === agg.id) {
          const table = tables.find(t => t.id === tableId);
          if (table) {
            if (assign.role === 'R') {
              rootTable = `\`${table.name}\``;
            } else {
              memberTables.push(`\`${table.name}\``);
            }
          }
        }
      });

      if (rootTable) {
        md += `- 👑 **集約ルート (Aggregate Root)**: ${rootTable}\n`;
      }
      if (memberTables.length > 0) {
        md += `- 🔗 **集約メンバー (Members)**: ${memberTables.join(', ')}\n`;
      }
      if (!rootTable && memberTables.length === 0) {
        md += `- (所属するテーブルはありません)\n`;
      }
      md += `\n`;
    });

    // 未分類のテーブル
    const classifiedTableIds = new Set(Object.keys(aggregateData));
    const unclassifiedTables = tables.filter(t => !classifiedTableIds.has(t.id));
    if (unclassifiedTables.length > 0) {
      md += `### その他 (集約未設定)\n`;
      md += `- テーブル: ${unclassifiedTables.map(t => `\`${t.name}\``).join(', ')}\n\n`;
    }
  } else {
    md += `※ ドメイン集約は定義されていません。\n\n`;
  }

  // 3. 値オブジェクト定義 (Value Objects)
  md += `## 2. 値オブジェクト定義 (Value Objects)\n\n`;
  if (valueObjects.length > 0) {
    md += `ドメインモデルで再利用されるデータの型とビジネスルールです。\n\n`;

    valueObjects.forEach(vo => {
      md += `### \`${vo.name}\`\n`;
      md += `**プロパティ構成**:\n\n`;
      md += `| プロパティ名 | データ型 | 定義域 | 相関制約 |\n`;
      md += `| :--- | :--- | :--- | :--- |\n`;
      vo.properties.forEach(prop => {
        let displayPropType = prop.type;
        if (prop.type && prop.type.startsWith('FK:')) {
          const refTableId = prop.type.substring(3);
          const refTable = tables.find(t => t.id === refTableId);
          if (refTable) {
            const refPkCol = refTable.columns.find(c => c.isPk);
            if (refPkCol) {
              displayPropType = refPkCol.type;
            } else {
              displayPropType = `FK:${refTable.name}`;
            }
          }
        }
        md += `| \`${prop.name}\` | \`${displayPropType}\` | ${formatMdCell(prop.valueDomain)} | ${formatMdCell(prop.constraint)} |\n`;
      });
      md += `\n`;
    });
  } else {
    md += `※ 値オブジェクトは定義されていません。\n\n`;
  }

  // 4. テーブル・カラム定義 (Tables & Columns)
  md += `## 3. テーブル定義 (Tables & Columns)\n\n`;
  md += `データベースの各テーブル定義およびビジネスルールです。\n\n`;
  md += `> **属性区分の定義**:\n`;
  md += `> - **独立**: 外部から入力・永続化される基本属性。\n`;
  md += `> - **論理従属**: DBに物理的な格納場所を持たず、参照時に都度算出する属性（DDLのテーブル列には含めない。テストデータ上の値は算出ロジック検証用）。\n`;
  md += `> - **物理従属**: DBに物理カラムとして格納し、所属するドメイン集約の create / update 時に算出・更新する属性（別集約からの連動更新が必要な場合は「エンティティ間の相関制約・ビジネスルール」のトリガーイベントに従う）。\n\n`;

  tables.forEach(table => {
    md += `### テーブル: \`${table.name}\`\n`;
    const viewPaneText = table.viewPane === 'sub' ? ' (サブビュー / マスタ等)' : ' (メインビュー)';
    md += `* ビュー分類: ${viewPaneText}\n\n`;

    if (table.description && table.description.trim() !== '') {
      md += `**エンティティ間の相関制約・ビジネスルール**:\n${table.description}\n\n`;
    }

    const hasDependentColumn = table.columns.some(c => isDependentAttribute(c.attributeType));

    // カラム定義の表
    md += `#### スキーマ定義\n\n`;
    if (hasDependentColumn) {
      md += `| カラム名 (物理) | データ型 | PK | FK | UQ | 属性区分 | 定義域 | 導出式 | 相関制約 |\n`;
      md += `| :--- | :--- | :---: | :---: | :---: | :--- | :--- | :--- | :--- |\n`;
    } else {
      md += `| カラム名 (物理) | データ型 | PK | FK | UQ | 属性区分 | 定義域 | 相関制約 |\n`;
      md += `| :--- | :--- | :---: | :---: | :---: | :--- | :--- | :--- |\n`;
    }

    table.columns.forEach(col => {
      const pk = col.isPk ? '✅' : '';
      
      // FKの親情報解決
      let fk = '';
      if (col.isFk) {
        const matchingRels = relationships.filter(r => r.to === table.id && r.mappings.some(m => m.childColId === col.id));
        if (matchingRels.length > 0) {
          const fkLabels = matchingRels.map(rel => {
            const parentTable = tables.find(t => t.id === rel.from);
            const mapping = rel.mappings.find(m => m.childColId === col.id);
            const parentCol = parentTable?.columns.find(c => c.id === mapping?.parentColId);
            if (parentTable && parentCol) {
              return `✅ (\`${parentTable.name}.${parentCol.name}\`)`;
            }
            return '✅';
          });
          fk = fkLabels.join(', ');
        } else {
          fk = '✅';
        }
      }

      // UQの解決
      const uqLabels: string[] = [];
      if (col.isUnique) {
        uqLabels.push('✅');
      }
      if (table.uniqueKeys && table.uniqueKeys.length > 0) {
        table.uniqueKeys.forEach((uk, idx) => {
          if (uk.columnIds?.includes(col.id)) {
            uqLabels.push(`✅ (UQ${idx + 1})`);
          }
        });
      }
      const uq = uqLabels.join(', ');

      const attrType = col.attributeType === 'logical_dependent'
        ? '論理従属'
        : col.attributeType === 'physical_dependent'
          ? '物理従属'
          : '独立';

      let colNameCell = `\`${col.name}\``;
      if (col.isVoProperty && col.parentColumnId) {
        const parentCol = table.columns.find(c => c.id === col.parentColumnId);
        const voName = parentCol?.type;
        const propName = col.voPropertyName;
        if (voName && propName) {
          colNameCell = `└─ \`${col.name}\` (\`${voName}.${propName}\`)`;
        } else if (propName) {
          colNameCell = `└─ \`${col.name}\` (\`${propName}\`)`;
        } else {
          colNameCell = `└─ \`${col.name}\``;
        }
      }

      const valueDomainCell = !isDependentAttribute(col.attributeType) ? formatMdCell(col.valueDomain) : '';
      const constraintCell = formatMdCell(col.constraint);
      const derivationCell = isDependentAttribute(col.attributeType) && col.derivation
        ? `\`${formatMdCell(col.derivation)}\``
        : '';

      let displayType = col.type;
      if (col.type && col.type.startsWith('FK:')) {
        const refTableId = col.type.substring(3);
        const refTable = tables.find(t => t.id === refTableId);
        if (refTable) {
          const refPkCol = refTable.columns.find(c => c.isPk);
          if (refPkCol) {
            displayType = refPkCol.type;
          } else {
            displayType = `FK:${refTable.name}`;
          }
        }
      }

      if (hasDependentColumn) {
        md += `| ${colNameCell} | \`${displayType}\` | ${pk} | ${fk} | ${uq} | ${attrType} | ${valueDomainCell} | ${derivationCell} | ${constraintCell} |\n`;
      } else {
        md += `| ${colNameCell} | \`${displayType}\` | ${pk} | ${fk} | ${uq} | ${attrType} | ${valueDomainCell} | ${constraintCell} |\n`;
      }
    });
    md += `\n`;

    // テスト用モックデータ (Seed Data) の表
    md += `#### AI検証用テストデータ (Seed Data)\n\n`;
    if (table.rows && table.rows.length > 0) {
      // ヘッダー行
      md += `| ` + table.columns.map(c => c.name).join(' | ') + ` |\n`;
      md += `| ` + table.columns.map(() => '---').join(' | ') + ` |\n`;
      
      // データ行
      table.rows.forEach(row => {
        const cells = table.columns.map(col => {
          const val = row[col.id];
          return val !== undefined && val !== null ? String(val) : '';
        });
        md += `| ` + cells.join(' | ') + ` |\n`;
      });
      md += `\n`;
    } else {
      md += `* ※ テストデータは生成されていません。\n\n`;
    }

    md += `---\n\n`;
  });

  // 5. ツール用メタデータの埋め込み (HTMLコメント)
  md += `<!-- \n`;
  md += `[SYSTEM METADATA - DO NOT USE FOR IMPLEMENTATION CODE GENERATION]\n`;
  md += `The following JSON is only used by DB Architect (Schema Designer) to restore the UI layout and state.\n`;
  md += `SCHEMA_DESIGNER_METADATA_START\n`;
  md += JSON.stringify(projectData, null, 2);
  md += `\nSCHEMA_DESIGNER_METADATA_END\n`;
  md += `-->\n`;

  return md;
}
