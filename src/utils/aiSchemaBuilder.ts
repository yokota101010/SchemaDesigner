import { Table, Relationship } from '../domain/models';
import { isDependentAttribute } from './schemaUtils';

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
 * 単一のテーブル定義に基づいて Gemini API 用の動的 JSON Schema を構築する (第1段階用)
 */
export const buildSingleTableResponseSchema = (table: Table, parentData: Record<string, any[]> = {}, includeDependent = false, relationships: Relationship[] = []): any => {
    const columnProps: Record<string, any> = {};
    const tableUqs = table.uniqueKeys || [];
    
    table.columns.forEach(col => {
        const isVoParent = table.columns.some(x => x.parentColumnId === col.id);
        if (isVoParent) return;

        if (!includeDependent && isDependentAttribute(col.attributeType) && !col.isFirstPhaseCalculable) return;

        let desc = `Value for column '${col.name}' (${col.type})`;
        if (!isDependentAttribute(col.attributeType) && col.valueDomain) desc += ` [Value Domain: ${col.valueDomain}]`;
        if (col.constraint) desc += ` [Correlation Constraint: ${col.constraint}]`;
        if (col.isPk) desc += ' [Primary Key - MUST BE UNIQUE]';
        
        const isColUnique = tableUqs.some(uq => uq.columnIds?.includes(col.id));
        if (isColUnique) desc += ' [Unique constraint]';
        if (col.isFk) {
            const ref = getFkReference(col.id, table.id, relationships);
            const parentTableId = ref?.tableId;
            desc += ` [Foreign Key referencing tableId: '${parentTableId || ''}']`;
            
            if (parentTableId && parentData[parentTableId] && ref) {
                const parentKeys = parentData[parentTableId]
                    .map(row => row[ref.columnId])
                    .filter(Boolean);
                if (parentKeys.length > 0) {
                    desc += ` MUST BE EXACTLY ONE OF THESE VALUES: ${JSON.stringify(parentKeys)}`;
                }
            }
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

            if (!includeDependent && isDependentAttribute(col.attributeType) && !col.isFirstPhaseCalculable) return false;
            return col.isPk || col.isFk || isDependentAttribute(col.attributeType);
        })
        .map(col => col.id);

    return {
        type: 'object',
        properties: {
            rows: {
                type: 'array',
                description: `List of realistic row objects for table '${table.name}'`,
                items: {
                    type: 'object',
                    properties: columnProps,
                    required: requiredCols
                }
            }
        },
        required: ['rows']
    };
};

/**
 * 第2段階用のレスポンススキーマを構築する (すべてのカラムを必須で返してもらう)
 */
export const buildSingleTableDerivationSchema = (table: Table, allGeneratedData: Record<string, any[]> = {}, relationships: Relationship[] = []): any => {
    const columnProps: Record<string, any> = {};
    table.columns.forEach(col => {
        const isVoParent = table.columns.some(x => x.parentColumnId === col.id);
        if (isVoParent) return;

        let desc = `Value for column '${col.name}' (${col.type})`;
        if (col.isFk) {
            const ref = getFkReference(col.id, table.id, relationships);
            const parentTableId = ref?.tableId;
            desc += ` [Foreign Key referencing tableId: '${parentTableId || ''}']`;
            
            if (parentTableId && allGeneratedData[parentTableId] && ref) {
                const parentKeys = allGeneratedData[parentTableId]
                    .map(row => row[ref.columnId])
                    .filter(value => value !== undefined && value !== null && value !== "");
                if (parentKeys.length > 0) {
                    desc += ` MUST BE EXACTLY ONE OF THESE VALUES: ${JSON.stringify(parentKeys)}`;
                }
            }
        }

        columnProps[col.id] = {
            type: 'string',
            description: desc
        };
    });
    
    return {
        type: 'object',
        properties: {
            rows: {
                type: 'array',
                description: `List of rows for table '${table.name}' with derived values filled in`,
                items: {
                    type: 'object',
                    properties: columnProps,
                    required: table.columns.filter(col => !table.columns.some(x => x.parentColumnId === col.id)).map(col => col.id)
                }
            }
        },
        required: ['rows']
    };
};

/**
 * 初期値解析結果を受け取るための動的 JSON Schema を構築する
 */
export const buildInitialValueParsingSchema = (tables: Table[]): any => {
    const tableProps: Record<string, any> = {};
    
    tables.forEach(table => {
        const columnProps: Record<string, any> = {};
        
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
export const buildAllTablesResponseSchema = (tables: Table[], relationships: Relationship[] = []): any => {
    const tableProps: Record<string, any> = {};

    tables.forEach(table => {
        const columnProps: Record<string, any> = {};
        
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
 * 全テーブルの一括導出計算用の JSON Schema を構築する (ステップ2用)
 */
export const buildAllTablesDerivationSchema = (tables: Table[], relationships: Relationship[] = []): any => {
    const tableProps: Record<string, any> = {};

    tables.forEach(table => {
        const columnProps: Record<string, any> = {};
        
        table.columns.forEach(col => {
            const isVoParent = table.columns.some(x => x.parentColumnId === col.id);
            if (isVoParent) return;

            let desc = `Value for column '${col.name}' (${col.type})`;
            if (isDependentAttribute(col.attributeType)) {
                desc += ` [Derived using formula: ${col.derivation || ''}]`;
            }
            if (col.isFk) {
                const ref = getFkReference(col.id, table.id, relationships);
                const parentTableId = ref?.tableId;
                desc += ` [Foreign Key referencing tableId: '${parentTableId || ''}']`;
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
                    description: `Step-by-step mathematical explanation of how you computed the derived columns for each row in table '${table.name}'. Must be detailed and show values and formulas.`
                },
                rows: {
                    type: 'array',
                    description: `List of rows for table '${table.name}' with derived values filled in`,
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

    return {
        type: 'object',
        properties: tableProps,
        required: tables.map(t => t.id)
    };
};

/**
 * 段階的導出評価の各ステップ用 JSON Schema を構築する
 * targetColsMap: 各テーブルにおいて、このステップで計算対象とする導出カラムIDの配列
 */
export const buildStepDerivationSchema = (
    tables: Table[], 
    targetColsMap: Record<string, string[]>, 
    relationships: Relationship[] = []
): any => {
    const tableProps: Record<string, any> = {};

    tables.forEach(table => {
        const targetColIds = targetColsMap[table.id] || [];
        if (targetColIds.length === 0) return; // このステップで計算対象カラムがないテーブルはスキップ

        const columnProps: Record<string, any> = {};
        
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
