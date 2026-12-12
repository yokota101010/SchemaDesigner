import { Table, Relationship, Column, ValueObjectPreset } from '../../../domain/models';
import {
  syncRelationshipsWithTables,
  cleanRelationshipsForValueObjects,
  syncTableColumnsWithRelationships
} from '../../../domain/services/relationshipSync';
import { formatVoColumnName } from '../../../utils/schemaUtils';
import { createVoChildColumns, VoPropertyBackup } from './voColumnHelper';

export const addColumnOperation = (tableId: string, tables: Table[]): Table[] => {
  return tables.map(t => {
    if (t.id === tableId) {
      return {
        ...t,
        columns: [
          ...t.columns,
          { id: `col_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`, name: 'new_col', type: 'VARCHAR(255)', isPk: false, isUnique: false, isFk: false, attributeType: 'independent', derivation: '', isVisible: true }
        ]
      };
    }
    return t;
  });
};

export const deleteColumnOperation = (
  tableId: string,
  colId: string,
  tables: Table[],
  relationships: Relationship[]
): { tables: Table[]; relationships: Relationship[] } => {
  const targetTable = tables.find(t => t.id === tableId);
  const colsToDelete = targetTable
    ? [colId, ...targetTable.columns.filter(c => c.parentColumnId === colId).map(c => c.id)]
    : [colId];

  const nextTables = tables.map(t => {
    if (t.id === tableId) {
      const newRows = t.rows.map(row => {
        const newRow = { ...row };
        colsToDelete.forEach(cid => delete newRow[cid]);
        return newRow;
      });
      const uqs = t.uniqueKeys || [];
      const cleanedUqs = uqs.map(uq => ({
        ...uq,
        columnIds: uq.columnIds ? uq.columnIds.filter(id => !colsToDelete.includes(id)) : []
      }));
      return {
        ...t,
        columns: t.columns.filter(c => !colsToDelete.includes(c.id)),
        rows: newRows,
        uniqueKeys: cleanedUqs
      };
    }
    return t;
  });

  const cleanedRels = relationships.map(rel => {
    if (rel.to === tableId && rel.mappings) {
      return {
        ...rel,
        mappings: rel.mappings.filter(m => !colsToDelete.includes(m.childColId))
      };
    }
    if (rel.from === tableId && rel.mappings) {
      return {
        ...rel,
        mappings: rel.mappings.filter(m => m.parentColId ? !colsToDelete.includes(m.parentColId) : true)
      };
    }
    return rel;
  });

  const syncedTables = syncTableColumnsWithRelationships(nextTables, cleanedRels);
  return { tables: syncedTables, relationships: cleanedRels };
};

export const updateColumnOperation = (
  tableId: string,
  colId: string,
  field: keyof Column,
  value: any,
  tables: Table[],
  relationships: Relationship[],
  valueObjects: ValueObjectPreset[]
): { tables: Table[]; relationships: Relationship[] } => {
  let nextTables = tables.map(t => {
    if (t.id !== tableId) return t;

    let updatedCols = t.columns.map(c => c.id === colId ? { ...c, [field]: value } : c);

    if (field === 'isPk') {
      const targetCol = t.columns.find(c => c.id === colId);
      if (targetCol) {
        if (targetCol.isVoProperty) return t;
        updatedCols = updatedCols.map(c =>
          (c.id === colId || c.parentColumnId === colId) ? { ...c, isPk: value } : c
        );
      }
    }

    if (field === 'type') {
      const targetCol = updatedCols.find(c => c.id === colId);
      if (targetCol) {
        updatedCols = updatedCols.filter(c => c.parentColumnId !== colId);

        if (value.startsWith('FK:')) {
          updatedCols = updatedCols.map(c => c.id === colId ? { ...c, type: value, isFk: true } : c);
        } else {
          updatedCols = updatedCols.map(c => c.id === colId ? { ...c, type: value, isFk: false } : c);

          const voPreset = valueObjects.find(vo => vo.name === value);
          if (voPreset) {
            const parentIndex = updatedCols.findIndex(c => c.id === colId);
            const updatedParent = updatedCols[parentIndex];
            const newChildren = createVoChildColumns(updatedParent, voPreset, tables);
            updatedCols.splice(parentIndex + 1, 0, ...newChildren);
          }
        }
      }
    }

    if (field === 'attributeType') {
      const targetCol = t.columns.find(c => c.id === colId);
      if (targetCol) {
        if (targetCol.isVoProperty) return t;
        updatedCols = updatedCols.map(c =>
          (c.id === colId || c.parentColumnId === colId) ? { ...c, attributeType: value } : c
        );
      }
    }

    if (field === 'name') {
      const targetCol = updatedCols.find(c => c.id === colId);
      if (targetCol) {
        const voPreset = valueObjects.find(vo => vo.name === targetCol.type);
        if (voPreset) {
          updatedCols = updatedCols.map(c =>
            (c.parentColumnId === colId && c.isVoProperty)
              ? { ...c, name: formatVoColumnName(c.voPropertyName || '', value) }
              : c
          );
        }
      }
    }

    const parentColIds = new Set(
      updatedCols.filter(c => c.parentColumnId).map(c => c.parentColumnId)
    );

    updatedCols = updatedCols.map(c => {
      if (parentColIds.has(c.id) || c.parentColumnId) {
        return {
          ...c,
          attributeType: 'independent',
          derivation: '',
          isFk: false
        };
      }
      return c;
    });

    return { ...t, columns: updatedCols };
  });

  let nextRels = relationships;
  if (field === 'type') {
    const cleanedRels = cleanRelationshipsForValueObjects(nextTables, relationships);

    if (value.startsWith('FK:')) {
      const refTableId = value.substring(3);
      const refTable = nextTables.find(t => t.id === refTableId);
      const refPkCol = refTable?.columns.find(c => c.isPk);
      const childTable = nextTables.find(t => t.columns.some(c => c.id === colId));

      if (refTable && refPkCol && childTable && refTable.id !== childTable.id) {
        const existingRel = cleanedRels.find(r => r.from === refTable.id && r.to === childTable.id);

        if (existingRel) {
          const hasMapping = existingRel.mappings?.some(m => m.childColId === colId);
          if (!hasMapping) {
            nextRels = cleanedRels.map(r =>
              r.id === existingRel.id
                ? { ...r, mappings: [...(r.mappings || []), { parentColId: refPkCol.id, childColId: colId }] }
                : r
            );
          }
        } else {
          const childCol = childTable.columns.find(c => c.id === colId);
          const isPk = childCol?.isPk;
          const isUk = childTable.uniqueKeys?.some(uq => uq.columnIds?.includes(colId));
          const type = (isPk || isUk) ? 'identifying' : 'non_identifying';
          nextRels = [
            ...cleanedRels,
            {
              id: `rel_${refTable.id}_${childTable.id}_${colId}`,
              from: refTable.id,
              to: childTable.id,
              type,
              mappings: [{ parentColId: refPkCol.id, childColId: colId }]
            }
          ];
        }
      }
    } else {
      nextRels = cleanedRels
        .map(r => r.mappings ? { ...r, mappings: r.mappings.filter(m => m.childColId !== colId) } : r)
        .filter(r => r.mappings && r.mappings.length > 0);
    }
  }

  nextTables = syncTableColumnsWithRelationships(nextTables, nextRels);
  return { tables: nextTables, relationships: nextRels };
};

export const moveColumnOperation = (
  tableId: string,
  colId: string,
  direction: 'up' | 'down',
  tables: Table[]
): Table[] => {
  return tables.map(t => {
    if (t.id !== tableId) return t;
    const index = t.columns.findIndex(c => c.id === colId);
    if (index === -1) return t;

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= t.columns.length) return t;

    const newColumns = [...t.columns];
    const temp = newColumns[index];
    newColumns[index] = newColumns[targetIndex];
    newColumns[targetIndex] = temp;

    return { ...t, columns: newColumns };
  });
};

export const addUniqueKeyOperation = (tableId: string, tables: Table[]): Table[] => {
  return tables.map(t => {
    if (t.id !== tableId) return t;
    const uqs = t.uniqueKeys || [];
    return {
      ...t,
      uniqueKeys: [...uqs, { id: `uq_${Date.now()}`, columnIds: [] }]
    };
  });
};

export const deleteUniqueKeyOperation = (tableId: string, uqId: string, tables: Table[]): Table[] => {
  return tables.map(t => {
    if (t.id !== tableId) return t;
    const uqs = t.uniqueKeys || [];
    return {
      ...t,
      uniqueKeys: uqs.filter(uq => uq.id !== uqId)
    };
  });
};

export const toggleUniqueKeyMappingOperation = (
  tableId: string,
  uqId: string,
  colId: string,
  isChecked: boolean,
  tables: Table[]
): Table[] => {
  return tables.map(t => {
    if (t.id !== tableId) return t;
    const targetCol = t.columns.find(c => c.id === colId);
    if (!targetCol || targetCol.isVoProperty) return t;

    const childColIds = t.columns.filter(c => c.parentColumnId === colId).map(c => c.id);
    const targetIds = [colId, ...childColIds];

    const uqs = t.uniqueKeys || [];
    const updatedUqs = uqs.map(uq => {
      if (uq.id !== uqId) return uq;
      let colIds = uq.columnIds ? [...uq.columnIds] : [];
      if (isChecked) {
        targetIds.forEach(id => {
          if (!colIds.includes(id)) colIds.push(id);
        });
      } else {
        colIds = colIds.filter(id => !targetIds.includes(id));
      }
      return { ...uq, columnIds: colIds };
    });
    return { ...t, uniqueKeys: updatedUqs };
  });
};

export const updateValueObjectsOperation = (
  newVOs: ValueObjectPreset[],
  tables: Table[],
  relationships: Relationship[]
): { tables: Table[]; relationships: Relationship[] } => {
  const nextTables = tables.map(table => {
    const constraintBackup = new Map<string, VoPropertyBackup>();
    table.columns.forEach(c => {
      if (c.isVoProperty && c.parentColumnId && c.voPropertyName) {
        constraintBackup.set(`${c.parentColumnId}_${c.voPropertyName}`, {
          isPk: c.isPk,
          isUnique: c.isUnique,
          isFk: c.isFk,
          attributeType: c.attributeType,
          derivation: c.derivation,
          isVisible: c.isVisible
        });
      }
    });

    const parentCols = table.columns.filter(c => !c.isVoProperty);
    const finalCols: Column[] = [];

    parentCols.forEach(col => {
      const voPreset = newVOs.find(vo => vo.name === col.type);
      if (voPreset) {
        const normalizedParent: Column = {
          ...col,
          attributeType: 'independent',
          derivation: '',
          isFk: false
        };
        finalCols.push(normalizedParent);
        finalCols.push(...createVoChildColumns(normalizedParent, voPreset, tables, constraintBackup));
      } else {
        finalCols.push(col);
      }
    });

    return { ...table, columns: finalCols };
  });

  const cleanedRels = cleanRelationshipsForValueObjects(nextTables, relationships);
  const nextRels = syncRelationshipsWithTables(nextTables, cleanedRels);
  const syncedTables = syncTableColumnsWithRelationships(nextTables, nextRels);

  return { tables: syncedTables, relationships: nextRels };
};
