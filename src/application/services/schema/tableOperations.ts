import { Table, Relationship, OrderBy, ValueObjectPreset } from '../../../domain/models';
import { syncTableColumnsWithRelationships } from '../../../domain/services/relationshipSync';
import { adjustTablesYOnRowAddition, adjustTablesYOnRowDeletion } from '../../../domain/services/layoutAlign';

export const addTableOperation = (
  tables: Table[],
  viewOffset: { x: number; y: number },
  canvasWidth: number,
  canvasHeight: number
): Table[] => {
  const rawX = -viewOffset.x + (canvasWidth / 2);
  const rawY = -viewOffset.y + (canvasHeight / 2);
  const GRID_SIZE_X = 20 * 6; // 6コマ (120px) 単位
  const OFFSET_X = 20 * 2;    // 開始位置: 2コマ目 (40px)
  const GRID_SIZE_Y = 20;     // 1コマ (20px) 単位
  const centerX = OFFSET_X + Math.round((rawX - OFFSET_X) / GRID_SIZE_X) * GRID_SIZE_X;
  const centerY = Math.round(rawY / GRID_SIZE_Y) * GRID_SIZE_Y;

  const newId = `table_${Date.now()}`;
  return [...tables, {
    id: newId,
    name: 'new_table',
    x: centerX,
    y: centerY,
    isMinimized: false,
    viewPane: 'main',
    columns: [
      { id: `col_${Date.now()}`, name: 'id', type: 'BIGINT', isPk: true, isUnique: false, isFk: false, attributeType: 'independent', derivation: '', isVisible: true }
    ],
    rows: []
  }];
};

export const deleteTableOperation = (
  tableId: string,
  tables: Table[],
  relationships: Relationship[],
  valueObjects: ValueObjectPreset[]
): { tables: Table[]; relationships: Relationship[] } => {
  const isReferencedInTable = tables.some(t => t.id !== tableId && t.columns.some(c => c.type === `FK:${tableId}`));
  const isReferencedInVO = valueObjects.some(vo => vo.properties.some(p => p.type === `FK:${tableId}`));
  if (isReferencedInTable || isReferencedInVO) {
    alert("このテーブルは、値オブジェクトまたは他のテーブルのデータ型(FK)として参照されているため削除できません。");
    return { tables, relationships };
  }

  const nextTables = tables.filter(t => t.id !== tableId);
  const remainingRels = relationships.filter(r => r.from !== tableId && r.to !== tableId);
  const syncedTables = syncTableColumnsWithRelationships(nextTables, remainingRels);

  return {
    tables: syncedTables,
    relationships: remainingRels
  };
};

export const updateTableNameOperation = (tableId: string, name: string, tables: Table[]): Table[] => {
  return tables.map(t => t.id === tableId ? { ...t, name } : t);
};

export const updateTableDescriptionOperation = (tableId: string, description: string, tables: Table[]): Table[] => {
  return tables.map(t => t.id === tableId ? { ...t, description } : t);
};

export const updateTableOrderByOperation = (tableId: string, orderBy: OrderBy, tables: Table[]): Table[] => {
  return tables.map(t => t.id === tableId ? { ...t, orderBy } : t);
};

export const updateTableViewPaneOperation = (tableId: string, viewPane: 'main' | 'sub', tables: Table[]): Table[] => {
  return tables.map(t => t.id === tableId ? { ...t, viewPane } : t);
};

export const addRowOperation = (tableId: string, tables: Table[]): Table[] => {
  const adjustedYTables = adjustTablesYOnRowAddition(tableId, tables);
  return adjustedYTables.map(t => {
    if (t.id === tableId) {
      const newRow: Record<string, any> = { id: `row_${Date.now()}` };
      t.columns.forEach(col => { newRow[col.id] = ''; });
      return {
        ...t,
        rows: [...t.rows, newRow],
        isMinimized: false
      };
    }
    return t;
  });
};

export const deleteRowOperation = (tableId: string, rowId: string, tables: Table[]): Table[] => {
  const adjustedYTables = adjustTablesYOnRowDeletion(tableId, tables);
  return adjustedYTables.map(t => {
    if (t.id === tableId) {
      return { ...t, rows: t.rows.filter(r => r.id !== rowId) };
    }
    return t;
  });
};

export const updateRowValueOperation = (
  tableId: string,
  rowId: string,
  colId: string,
  value: any,
  tables: Table[]
): Table[] => {
  return tables.map(t => {
    if (t.id === tableId) {
      return {
        ...t,
        rows: t.rows.map(r => r.id === rowId ? { ...r, [colId]: value } : r)
      };
    }
    return t;
  });
};
