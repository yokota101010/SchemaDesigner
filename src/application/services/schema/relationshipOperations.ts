import { Table, Relationship } from '../../../domain/models';
import {
  syncRelationshipsWithTables,
  cleanRelationshipsForValueObjects,
  syncTableColumnsWithRelationships
} from '../../../domain/services/relationshipSync';

export const addFkRelationshipOperation = (
  childTableId: string,
  tables: Table[],
  relationships: Relationship[]
): { tables: Table[]; relationships: Relationship[] } => {
  const newId = `rel_${Date.now()}`;
  const newRels = [...relationships, {
    id: newId,
    from: '',
    to: childTableId,
    type: 'non_identifying' as const,
    mappings: []
  }];
  const syncedTables = syncTableColumnsWithRelationships(tables, newRels);
  return { tables: syncedTables, relationships: newRels };
};

export const updateFkRelationshipParentOperation = (
  relId: string,
  parentTableId: string,
  tables: Table[],
  relationships: Relationship[]
): { tables: Table[]; relationships: Relationship[] } => {
  const newRels = relationships.map(r =>
    r.id === relId ? { ...r, from: parentTableId, mappings: [] } : r
  );
  const syncedTables = syncTableColumnsWithRelationships(tables, newRels);
  return { tables: syncedTables, relationships: newRels };
};

export const toggleFkMappingOperation = (
  relId: string,
  childColId: string,
  isChecked: boolean,
  tables: Table[],
  relationships: Relationship[]
): { tables: Table[]; relationships: Relationship[] } => {
  const newRels = relationships.map(r => {
    if (r.id === relId) {
      let newMappings = r.mappings ? [...r.mappings] : [];
      if (isChecked) {
        if (!newMappings.some(m => m.childColId === childColId)) {
          newMappings.push({ parentColId: '', childColId });
        }
      } else {
        newMappings = newMappings.filter(m => m.childColId !== childColId);
      }
      return { ...r, mappings: newMappings };
    }
    return r;
  });
  const syncedTables = syncTableColumnsWithRelationships(tables, newRels);
  return { tables: syncedTables, relationships: newRels };
};

export const updateFkMappingParentColOperation = (
  relId: string,
  childColId: string,
  parentColId: string,
  tables: Table[],
  relationships: Relationship[]
): { tables: Table[]; relationships: Relationship[] } => {
  const newRels = relationships.map(r => {
    if (r.id === relId) {
      const newMappings = r.mappings
        ? r.mappings.map(m => m.childColId === childColId ? { ...m, parentColId } : m)
        : [];
      return { ...r, mappings: newMappings };
    }
    return r;
  });
  const syncedTables = syncTableColumnsWithRelationships(tables, newRels);
  return { tables: syncedTables, relationships: newRels };
};

export const connectTablesOperation = (
  fromId: string,
  toId: string,
  tables: Table[],
  relationships: Relationship[]
): { tables: Table[]; relationships: Relationship[] } => {
  const exists = relationships.some(
    r => (r.from === fromId && r.to === toId) || (r.from === toId && r.to === fromId)
  );
  if (!exists) {
    const newRels = [...relationships, {
      id: `rel_${Date.now()}`,
      from: fromId,
      to: toId,
      type: 'non_identifying' as const,
      mappings: []
    }];
    const syncedTables = syncTableColumnsWithRelationships(tables, newRels);
    return { tables: syncedTables, relationships: newRels };
  }
  return { tables, relationships };
};

export const deleteRelationshipOperation = (
  relId: string,
  tables: Table[],
  relationships: Relationship[]
): { tables: Table[]; relationships: Relationship[] } => {
  const newRels = relationships.filter(r => r.id !== relId);
  const syncedTables = syncTableColumnsWithRelationships(tables, newRels);
  return { tables: syncedTables, relationships: newRels };
};

export const syncRelationshipsOperation = (
  tables: Table[],
  relationships: Relationship[]
): { tables: Table[]; relationships: Relationship[] } => {
  const cleanedRels = cleanRelationshipsForValueObjects(tables, relationships);
  const nextRels = syncRelationshipsWithTables(tables, cleanedRels);
  const syncedTables = syncTableColumnsWithRelationships(tables, nextRels);
  return { tables: syncedTables, relationships: nextRels };
};
