import { SchemaUseCase } from '../../ports/inbound/SchemaUseCase';
import { Table, Relationship, Column, OrderBy, ValueObjectPreset } from '../../domain/models';
import { adjustTablesYOnMinimizeToggle, toggleAllTablesMinimize } from '../../domain/services/layoutAlign';
import {
  addTableOperation,
  deleteTableOperation,
  updateTableNameOperation,
  updateTableDescriptionOperation,
  updateTableOrderByOperation,
  updateTableViewPaneOperation,
  addRowOperation,
  deleteRowOperation,
  updateRowValueOperation
} from './schema/tableOperations';
import {
  addColumnOperation,
  deleteColumnOperation,
  updateColumnOperation,
  moveColumnOperation,
  addUniqueKeyOperation,
  deleteUniqueKeyOperation,
  toggleUniqueKeyMappingOperation,
  updateValueObjectsOperation
} from './schema/columnOperations';
import {
  addFkRelationshipOperation,
  updateFkRelationshipParentOperation,
  toggleFkMappingOperation,
  updateFkMappingParentColOperation,
  connectTablesOperation,
  deleteRelationshipOperation,
  syncRelationshipsOperation
} from './schema/relationshipOperations';

export class SchemaApplicationService implements SchemaUseCase {
  addTable(tables: Table[], viewOffset: { x: number; y: number }, canvasWidth: number, canvasHeight: number): Table[] {
    return addTableOperation(tables, viewOffset, canvasWidth, canvasHeight);
  }

  deleteTable(tableId: string, tables: Table[], relationships: Relationship[], valueObjects: ValueObjectPreset[]): { tables: Table[]; relationships: Relationship[] } {
    return deleteTableOperation(tableId, tables, relationships, valueObjects);
  }

  updateTableName(tableId: string, name: string, tables: Table[]): Table[] {
    return updateTableNameOperation(tableId, name, tables);
  }

  updateTableDescription(tableId: string, description: string, tables: Table[]): Table[] {
    return updateTableDescriptionOperation(tableId, description, tables);
  }

  updateTableOrderBy(tableId: string, orderBy: OrderBy, tables: Table[]): Table[] {
    return updateTableOrderByOperation(tableId, orderBy, tables);
  }

  toggleTableMinimize(tableId: string, tables: Table[]): Table[] {
    return adjustTablesYOnMinimizeToggle(tableId, tables);
  }

  toggleAllTablesMinimize(tables: Table[], activeTab: 'main' | 'sub' = 'main', forceMinimize?: boolean): Table[] {
    return toggleAllTablesMinimize(tables, activeTab, forceMinimize);
  }

  updateTableViewPane(tableId: string, viewPane: 'main' | 'sub', tables: Table[]): Table[] {
    return updateTableViewPaneOperation(tableId, viewPane, tables);
  }

  addColumn(tableId: string, tables: Table[]): Table[] {
    return addColumnOperation(tableId, tables);
  }

  deleteColumn(tableId: string, colId: string, tables: Table[], relationships: Relationship[]): { tables: Table[]; relationships: Relationship[] } {
    return deleteColumnOperation(tableId, colId, tables, relationships);
  }

  updateColumn(
    tableId: string,
    colId: string,
    field: keyof Column,
    value: any,
    tables: Table[],
    relationships: Relationship[],
    valueObjects: ValueObjectPreset[]
  ): { tables: Table[]; relationships: Relationship[] } {
    return updateColumnOperation(tableId, colId, field, value, tables, relationships, valueObjects);
  }

  moveColumn(tableId: string, colId: string, direction: 'up' | 'down', tables: Table[]): Table[] {
    return moveColumnOperation(tableId, colId, direction, tables);
  }

  addRow(tableId: string, tables: Table[]): Table[] {
    return addRowOperation(tableId, tables);
  }

  deleteRow(tableId: string, rowId: string, tables: Table[]): Table[] {
    return deleteRowOperation(tableId, rowId, tables);
  }

  updateRowValue(tableId: string, rowId: string, colId: string, value: any, tables: Table[]): Table[] {
    return updateRowValueOperation(tableId, rowId, colId, value, tables);
  }

  addFkRelationship(childTableId: string, tables: Table[], relationships: Relationship[]): { tables: Table[]; relationships: Relationship[] } {
    return addFkRelationshipOperation(childTableId, tables, relationships);
  }

  updateFkRelationshipParent(relId: string, parentTableId: string, tables: Table[], relationships: Relationship[]): { tables: Table[]; relationships: Relationship[] } {
    return updateFkRelationshipParentOperation(relId, parentTableId, tables, relationships);
  }

  toggleFkMapping(relId: string, childColId: string, isChecked: boolean, tables: Table[], relationships: Relationship[]): { tables: Table[]; relationships: Relationship[] } {
    return toggleFkMappingOperation(relId, childColId, isChecked, tables, relationships);
  }

  updateFkMappingParentCol(relId: string, childColId: string, parentColId: string, tables: Table[], relationships: Relationship[]): { tables: Table[]; relationships: Relationship[] } {
    return updateFkMappingParentColOperation(relId, childColId, parentColId, tables, relationships);
  }

  connectTables(fromId: string, toId: string, tables: Table[], relationships: Relationship[]): { tables: Table[]; relationships: Relationship[] } {
    return connectTablesOperation(fromId, toId, tables, relationships);
  }

  deleteRelationship(relId: string, tables: Table[], relationships: Relationship[]): { tables: Table[]; relationships: Relationship[] } {
    return deleteRelationshipOperation(relId, tables, relationships);
  }

  addUniqueKey(tableId: string, tables: Table[]): Table[] {
    return addUniqueKeyOperation(tableId, tables);
  }

  deleteUniqueKey(tableId: string, uqId: string, tables: Table[]): Table[] {
    return deleteUniqueKeyOperation(tableId, uqId, tables);
  }

  toggleUniqueKeyMapping(tableId: string, uqId: string, colId: string, isChecked: boolean, tables: Table[]): Table[] {
    return toggleUniqueKeyMappingOperation(tableId, uqId, colId, isChecked, tables);
  }

  updateValueObjects(newVOs: ValueObjectPreset[], tables: Table[], relationships: Relationship[]): { tables: Table[]; relationships: Relationship[] } {
    return updateValueObjectsOperation(newVOs, tables, relationships);
  }

  syncRelationships(tables: Table[], relationships: Relationship[]): { tables: Table[]; relationships: Relationship[] } {
    return syncRelationshipsOperation(tables, relationships);
  }
}
