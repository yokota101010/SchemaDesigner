import { Table, Relationship } from '../domain/models';
import { isDependentAttribute } from './schemaUtils';

export interface JsonSchema {
  type: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
}

/**
 * 関連線（relationships）から指定された外部キーカラムの親テーブルおよび親カラム情報を逆引き解決する
 */
const getFkReference = (colId: string, tableId: string, relationships: Relationship[]) => {
  const rel = relationships.find(r => r.to === tableId && r.mappings?.some(m => m.childColId === colId));
  if (rel) {
    const mapping = rel.mappings?.find(m => m.childColId === colId);
    if (mapping) {
      return { tableId: rel.from, columnId: mapping.parentColId || '' };
    }
  }
  return undefined;
};

/**
 * 初期値解析結果を受け取るための動的 JSON Schema を構築する
 */
export const buildInitialValueParsingSchema = (tables: Table[]): JsonSchema => {
  const tableProps: Record<string, JsonSchema> = {};

  tables.forEach(table => {
    const columnProps: Record<string, JsonSchema> = {};

    table.columns.forEach(col => {
      const isVoParent = table.columns.some(x => x.parentColumnId === col.id);
      if (isVoParent) return;

      columnProps[col.id] = {
        type: 'string',
        description: `Value for column '${col.name}' (${col.type}). PK: ${col.isPk}, FK: ${col.isFk}`
      };
    });

    tableProps[table.id] = {
      type: 'array',
      description: `List of initial rows for table '${table.name}'. Generate rows only if initial instructions define values for this table. Otherwise, return empty array.`,
      items: {
        type: 'object',
        properties: columnProps
      }
    };
  });

  return {
    type: 'object',
    properties: {
      tables: {
        type: 'object',
        properties: tableProps,
        description: 'Object mapping table IDs to their list of initial rows.'
      }
    },
    required: ['tables']
  };
};

/**
 * 全テーブルを一括生成するための Gemini API 用 JSON Schema を構築する (ステップ1用)
 */
export const buildAllTablesResponseSchema = (tables: Table[], relationships: Relationship[] = []): JsonSchema => {
  const tableProps: Record<string, JsonSchema> = {};

  tables.forEach(table => {
    const columnProps: Record<string, JsonSchema> = {};

    table.columns.forEach(col => {
      const isVoParent = table.columns.some(x => x.parentColumnId === col.id);
      if (isVoParent) return;

      if (isDependentAttribute(col.attributeType)) return;

      let desc = `Value for column '${col.name}' (${col.type})`;
      if (!isDependentAttribute(col.attributeType) && col.valueDomain) desc += ` [Value Domain: ${col.valueDomain}]`;
      if (col.constraint) desc += ` [Correlation Constraint: ${col.constraint}]`;
      if (col.isPk) desc += ' [Primary Key - MUST BE UNIQUE]';
      if (col.isFk) {
        const ref = getFkReference(col.id, table.id, relationships);
        const parentTableId = ref?.tableId;
        desc += ` [Foreign Key referencing tableId: '${parentTableId || ''}', columnId: '${ref?.columnId || ''}']`;
      }

      columnProps[col.id] = {
        type: 'string',
        description: desc
      };
    });

    const requiredCols = table.columns
      .filter(col => {
        const isVoParent = table.columns.some(x => x.parentColumnId === col.id);
        if (isVoParent) return false;

        if (isDependentAttribute(col.attributeType)) return false;
        return col.isPk || col.isFk;
      })
      .map(col => col.id);

    tableProps[table.id] = {
      type: 'array',
      description: `List of realistic row objects for table '${table.name}'`,
      items: {
        type: 'object',
        properties: columnProps,
        required: requiredCols
      }
    };
  });

  return {
    type: 'object',
    properties: tableProps,
    required: tables.map(t => t.id)
  };
};

/**
 * 段階的導出評価の各ステップ用 JSON Schema を構築する
 * targetColsMap: 各テーブルにおいて、このステップで計算対象とする従属カラムIDの配列
 */
export const buildStepDerivationSchema = (
  tables: Table[],
  targetColsMap: Record<string, string[]>
): JsonSchema => {
  const tableProps: Record<string, JsonSchema> = {};

  tables.forEach(table => {
    const targetColIds = targetColsMap[table.id] || [];
    if (targetColIds.length === 0) return;

    const columnProps: Record<string, JsonSchema> = {};

    table.columns.forEach(col => {
      const isVoParent = table.columns.some(x => x.parentColumnId === col.id);
      if (isVoParent) return;

      let desc = `Value for column '${col.name}' (${col.type})`;
      if (isDependentAttribute(col.attributeType)) {
        desc += ` [Derived using formula: ${col.derivation || ''}]`;
        if (targetColIds.includes(col.id)) {
          desc += ` [TARGET DERIVED COLUMN TO CALCULATE IN THIS STEP]`;
        }
      }

      columnProps[col.id] = {
        type: 'string',
        description: desc
      };
    });

    tableProps[table.id] = {
      type: 'object',
      properties: {
        calculation_steps: {
          type: 'string',
          description: `Step-by-step mathematical explanation of how you computed the target derived columns (${targetColIds.join(', ')}) for each row in table '${table.name}'.`
        },
        rows: {
          type: 'array',
          description: `List of rows for table '${table.name}' with computed values for target columns`,
          items: {
            type: 'object',
            properties: columnProps,
            required: table.columns.filter(col => !table.columns.some(x => x.parentColumnId === col.id)).map(col => col.id)
          }
        }
      },
      required: ['calculation_steps', 'rows']
    };
  });

  const requiredTableIds = Object.keys(targetColsMap).filter(tId => (targetColsMap[tId] || []).length > 0);

  return {
    type: 'object',
    properties: tableProps,
    required: requiredTableIds
  };
};
