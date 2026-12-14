import { Table, Relationship, ValueObjectPreset, Column } from '../domain/models';
import { INITIAL_VALUE_OBJECTS } from '../constants';
import { AI_PROMPT_GENERATION_RULES } from './aiPromptTemplates';
import { resolveColumnType, isMasterTable, isDependentAttribute } from './schemaUtils';

type TableRowData = Record<string, unknown>;

const getColumnTypeDescription = (col: Column, tables: Table[]): string => {
  if (col.type && col.type.startsWith('FK:')) {
    const refTableId = col.type.substring(3);
    const refTable = tables.find(t => t.id === refTableId);
    const resolvedType = resolveColumnType(col, tables);
    return `${resolvedType} (FK referencing ${refTable ? refTable.name : 'unknown table'})`;
  }
  return col.type;
};

/**
 * テーブルのソート順設定を文字列表現で取得する
 */
const getSortDescriptions = (table: Table): string => {
  if (!table.orderBy || !table.orderBy.keys || table.orderBy.keys.length === 0) return '';
  return table.orderBy.keys.map(keyInfo => {
    const col = table.columns.find(c => c.id === keyInfo.columnId);
    if (!col) return '';
    const directionText = keyInfo.direction === 'DESC' ? 'descending' : 'ascending';
    return `'${col.name}' (${directionText})`;
  }).filter(Boolean).join(', ');
};

/**
 * テーブルが順序に基づく引き継ぎ・累積を行う従属カラムを持っているか判定する
 */
const hasCarryOverFormula = (table: Table): boolean => {
  return table.columns?.some(c => isDependentAttribute(c.attributeType)) || false;
};

const formatColumnDomainAndConstraint = (col: Column): string => {
  let text = '';
  if (!isDependentAttribute(col.attributeType) && col.valueDomain) {
    text += `, Value Domain: "${col.valueDomain}"`;
  }
  if (col.constraint) {
    text += `, Correlation Constraint: "${col.constraint}"`;
  }
  return text;
};

/**
 * テーブル内の値オブジェクトに関するマッピングと制約のテキスト表現を取得する
 */
const getVoConstraintsText = (table: Table, valueObjects: ValueObjectPreset[] = INITIAL_VALUE_OBJECTS): string => {
  const voParentCols = table.columns.filter(col =>
    table.columns.some(c => c.parentColumnId === col.id)
  );

  if (voParentCols.length === 0) return '';

  let text = `\n### Value Object Constraints:\n`;

  voParentCols.forEach(parentCol => {
    const voPreset = valueObjects.find(vo => vo.name === parentCol.type);
    if (!voPreset) return;

    const childCols = table.columns.filter(c => c.parentColumnId === parentCol.id);

    text += `- Column group '${parentCol.name}' (${parentCol.type} VO) properties mapping:\n`;
    childCols.forEach(child => {
      if (child.voPropertyName) {
        const propPreset = voPreset.properties.find(p => p.name === child.voPropertyName);
        const domain = propPreset?.valueDomain ?? child.valueDomain;
        const constraint = propPreset?.constraint ?? child.constraint;
        text += `  * '${child.voPropertyName}' maps to physical column '${child.name}'`;
        if (domain) text += ` [Value Domain: "${domain}"]`;
        if (constraint) text += ` [Correlation Constraint: "${constraint}"]`;
        text += `\n`;
      }
    });
    text += '\n';
  });

  return text;
};

/**
 * 初期値設定の指示を解析し、各テーブルに当てはまる初期レコードのJSON配列を出力させるプロンプトを構築する
 */
export const buildInitialValueParsingPrompt = (tables: Table[], initialInstructions: string): string => {
  let prompt = `You are a database data extraction assistant. The user will provide natural language instructions about the initial records (seed data) that must exist in certain tables.\n\n`;
  prompt += `Your task is to parse these instructions and construct a structured JSON object containing the initial rows for each relevant table.\n\n`;

  prompt += `### Database Schema Definitions:\n`;
  tables.forEach(table => {
    prompt += `- Table ID: '${table.id}', Name: '${table.name}'\n`;
    prompt += `  * Columns:\n`;
    table.columns.forEach(c => {
      const isVoParent = table.columns.some(x => x.parentColumnId === c.id);
      if (isVoParent) return;

      prompt += `    - Column ID: '${c.id}', Name: '${c.name}', Type: '${c.type}', PK: ${c.isPk}, FK: ${c.isFk}\n`;
    });
  });
  prompt += '\n';

  prompt += `### User Initial Value Instructions:\n`;
  prompt += `"""\n${initialInstructions}\n"""\n\n`;

  prompt += `### Instructions for output:\n`;
  prompt += `1. Analyze which tables are mentioned or implied in the user's instructions.\n`;
  prompt += `2. Formulate the initial rows. Use ONLY the table IDs as keys for the outer object, and column IDs as keys for each row object.\n`;
  prompt += `3. Set appropriate values matching the data types (e.g., numbers for INT, proper ISO dates YYYY-MM-DD for DATE, etc.).\n`;
  prompt += `4. Ensure referential integrity if the user sets values across multiple related tables (e.g., the FK column in table B must match the PK column in table A).\n`;
  prompt += `5. If the instructions do not apply to a specific table, do not generate any rows for that table ID (leave it as an empty array or omit it).\n`;

  return prompt;
};

/**
 * データベース全体のモックデータを一括生成するためのプロンプトを構築する (ステップ1用)
 */
export const buildAllTablesPrompt = (
  tables: Table[],
  relationships: Relationship[],
  parentData: Record<string, TableRowData[]> = {},
  rowCount = 3,
  otherInstructions = '',
  valueObjects?: ValueObjectPreset[]
): string => {
  let prompt = `You are an expert database administrator. Your task is to generate realistic mock data for all tables in a relational database simultaneously, maintaining strict referential integrity and semantic consistency across tables.\n\n`;

  const hasAnyDependentConstraint = tables.some(t =>
    t.columns.some(c => {
      const isVoParent = t.columns.some(x => x.parentColumnId === c.id);
      return !isVoParent && isDependentAttribute(c.attributeType) && Boolean(c.constraint && c.constraint.trim() !== '');
    })
  );

  prompt += `### Database Schema Definitions:\n`;
  tables.forEach(table => {
    prompt += `- Table: '${table.name}' (ID: '${table.id}')\n`;
    if (table.description && table.description.trim() !== '') {
      prompt += `  * Table Business Rules: "${table.description}"\n`;
    }
    prompt += `  * Columns:\n`;
    const physicalColIds = table.columns.filter(c => !table.columns.some(x => x.parentColumnId === c.id)).map(c => c.id);

    table.columns.forEach(c => {
      const isVoParent = table.columns.some(x => x.parentColumnId === c.id);
      if (isVoParent) return;

      if (isDependentAttribute(c.attributeType)) return;

      const isColUnique = table.uniqueKeys?.some(uq => uq.columnIds?.includes(c.id));
      const typeDesc = getColumnTypeDescription(c, tables);
      prompt += `    - Column ID: '${c.id}', Physics Name: '${c.name}', Type: '${typeDesc}', PK: ${c.isPk}, UQ: ${isColUnique}, FK: ${c.isFk}${formatColumnDomainAndConstraint(c)}\n`;
    });

    if (hasAnyDependentConstraint) {
      const dependentCols = table.columns.filter(c => {
        const isVoParent = table.columns.some(x => x.parentColumnId === c.id);
        return !isVoParent && isDependentAttribute(c.attributeType);
      });
      if (dependentCols.length > 0) {
        prompt += `  * Derived Columns (Reference only for back-calculation - DO NOT output these columns in this step):\n`;
        dependentCols.forEach(c => {
          prompt += `    - Column '${c.name}' (Formula: [${c.derivation || ''}])`;
          if (c.constraint && c.constraint.trim() !== '') {
            prompt += ` --> MUST SATISFY Correlation Constraint: "${c.constraint}"`;
          }
          prompt += `\n`;
        });
      }
    }

    const parentRows = parentData[table.id] || [];
    const existingRows = isMasterTable(table) ? (table.rows || []) : parentRows;

    if (existingRows.length > 0) {
      const existingData = existingRows.map((row: TableRowData) => {
        const cleanRow: TableRowData = {};
        physicalColIds.forEach(id => {
          if (row[id] !== undefined) cleanRow[id] = row[id];
        });
        return cleanRow;
      });
      if (isMasterTable(table)) {
        prompt += `  * PRE-EXISTING INITIAL ROWS (This is a sub-view master table. You MUST preserve these rows exactly as they are in your output rows for this table. Do NOT modify them, and do NOT generate any additional rows for this table. Only return these rows): \n`;
      } else {
        prompt += `  * PRE-EXISTING INITIAL ROWS (You MUST preserve the specific values explicitly defined in these initial rows. However, you CAN update or fill in other columns in these rows, such as flags, statuses, or other unspecified fields, if requested by the user instructions. Generate ADDITIONAL rows starting after these): \n`;
      }
      prompt += `    ` + JSON.stringify(existingData) + '\n';
    } else if (isMasterTable(table)) {
      prompt += `  * NOTE: This is a sub-view master table. It currently has no pre-existing rows. Do NOT generate any rows for this table.\n`;
    }

    const voConstraints = getVoConstraintsText(table, valueObjects);
    if (voConstraints) {
      prompt += voConstraints;
    }

    if (table.uniqueKeys && table.uniqueKeys.length > 0) {
      table.uniqueKeys.forEach((uq, idx) => {
        const cols = uq.columnIds?.map(id => {
          const col = table.columns.find(c => c.id === id);
          return col ? col.name : null;
        }).filter(Boolean) || [];

        if (cols.length > 0) {
          prompt += `  * Unique Constraint ${idx + 1}: Columns (${cols.join(', ')}) must be unique together.\n`;
        }
      });
    }

    const sortDesc = getSortDescriptions(table);
    if (sortDesc && hasCarryOverFormula(table)) {
      prompt += `  * Evaluation Order and Carry-Over Constraint: This table is evaluated sequentially based on the ORDER BY keys: [${sortDesc}]. Some derived columns carry over values from the previous record in this sequence (e.g., previous month's balance, previous row's value). Therefore, when the main sequence key (e.g., date, period, or sequence ID) advances, you MUST continue to generate corresponding rows for all active key/entity combinations (e.g., account codes, categories) that existed in the previous step of the sequence. This ensures the calculation and carry-over chain along the evaluation order is not broken.\n`;
    }
    prompt += '\n';
  });

  prompt += `### Relationships (Referential Integrity Constraints):\n`;
  relationships.forEach(r => {
    if (r.from && r.to && r.mappings && r.mappings.length > 0) {
      prompt += `- Table '${r.from}' (parent) is referenced by Table '${r.to}' (child) on mappings:\n`;
      r.mappings.forEach(m => {
        prompt += `  * Parent Column ID '${m.parentColId}' = Child Column ID '${m.childColId}'\n`;
      });
    }
  });

  if (otherInstructions && otherInstructions.trim() !== '') {
    prompt += `### Special Instructions / Goals from User:\n`;
    prompt += `"""\n${otherInstructions}\n"""\n\n`;
  }

  prompt += `\n` + AI_PROMPT_GENERATION_RULES(rowCount, 'id') + `\n`;
  prompt += `### Additional Instructions for Bulk Data Output:\n`;
  prompt += `1. Output a JSON object mapping table IDs to their list of generated rows (similar structure as the input but with row data).\n`;
  prompt += `2. For non-master tables, generate approximately ${rowCount} rows (excluding any pre-existing rows). If there are pre-existing rows, preserve them and add rows as needed.\n`;

  return prompt;
};

/**
 * 段階的導出計算の各ステップ用プロンプトを構築する
 */
export const buildStepDerivationPrompt = (
  tables: Table[],
  allGeneratedData: Record<string, TableRowData[]>,
  targetColsMap: Record<string, string[]>,
  stepIndex: number,
  otherInstructions = ''
): string => {
  let prompt = `You are a database calculation engine performing Step ${stepIndex} of a topological derived-column computation.\n`;
  prompt += `In this step, your ONLY task is to compute the specific target derived columns listed below. All prerequisite source values (independent values or previously-calculated derived values) are fully populated in the input data.\n\n`;

  prompt += `### Target Derived Columns to Compute in this Step:\n`;
  tables.forEach(table => {
    const targetColIds = targetColsMap[table.id] || [];
    if (targetColIds.length > 0) {
      prompt += `- Table '${table.name}' (ID: '${table.id}'):\n`;
      targetColIds.forEach(cId => {
        const col = table.columns.find(c => c.id === cId);
        if (col) {
          prompt += `  * Column '${col.name}' (ID: '${col.id}') [Formula: ${col.derivation || ''}]\n`;
        }
      });
    }
  });
  prompt += `\n`;

  prompt += `### Database Schema Definitions:\n`;
  tables.forEach(table => {
    prompt += `- Table: '${table.name}' (ID: '${table.id}')\n`;
    if (table.description && table.description.trim() !== '') {
      prompt += `  * Table Business Rules: "${table.description}"\n`;
    }
    prompt += `  * Columns:\n`;
    table.columns.forEach(c => {
      const isVoParent = table.columns.some(x => x.parentColumnId === c.id);
      if (isVoParent) return;

      const isTarget = (targetColsMap[table.id] || []).includes(c.id);
      prompt += `    - Column ID: '${c.id}', Physics Name: '${c.name}', Type: '${c.type}'`;
      if (isDependentAttribute(c.attributeType)) {
        prompt += `, (DERIVED) Formula: [${c.derivation || ''}]${isTarget ? ' <-- TARGET FOR THIS STEP' : ''}`;
      }
      prompt += formatColumnDomainAndConstraint(c);
      prompt += '\n';
    });

    const sortDesc = getSortDescriptions(table);
    if (sortDesc) {
      prompt += `  * Evaluation Sequence: Order by [${sortDesc}]. Compute derived fields sequentially in this row order.\n`;
    }
    prompt += '\n';
  });

  prompt += `### Input Data (Source values populated, null means uncomputed):\n`;
  tables.forEach(table => {
    const rows = allGeneratedData[table.id] || [];
    prompt += `- Table ID '${table.id}' (${table.name}) rows:\n`;
    prompt += JSON.stringify(rows, null, 2) + '\n\n';
  });

  if (otherInstructions && otherInstructions.trim() !== '') {
    prompt += `### Additional Instructions:\n"""\n${otherInstructions}\n"""\n\n`;
  }

  prompt += `### Rules for Step ${stepIndex} Computation:\n`;
  prompt += `1. Focus ONLY on computing values for the TARGET DERIVED COLUMNS. Preserve all other existing column values exact as given.\n`;
  prompt += `2. Read the prerequisite values (which are now fully populated in input data) and calculate the target derived columns strictly according to the formulas.\n`;
  prompt += `3. Return a JSON object containing updated rows for the target tables.\n`;

  return prompt;
};
