import React, { useState, useRef, useEffect, useCallback } from 'react';
import { DEFAULT_PROJECT_NAME } from '../../../constants';

import { useSchemaState } from '../../../hooks/useSchemaState';
import { useAggregateState } from '../../../hooks/useAggregateState';
import { useDragAndDrop } from './hooks/useDragAndDrop';
import { useAggregateAutoSync } from './hooks/useAggregateAutoSync';
import { useProjectPersistence } from './hooks/useProjectPersistence';
import { useAiMockGeneration } from './hooks/useAiMockGeneration';

import { Header } from './components/Header';
import { Canvas } from './components/Canvas';
import { ConfirmModal, ConfirmationState } from './components/modals/ConfirmModal';
import { AggregateModal } from './components/modals/AggregateModal';
import { TableEditorModal } from './components/modals/TableEditorModal';
import { AiSettingsModal } from './components/modals/AiSettingsModal';
import { AiLoadingModal } from './components/modals/AiLoadingModal';
import { AiGeneratePromptModal } from './components/modals/AiGeneratePromptModal';
import { ValueObjectSettingsModal } from './components/modals/ValueObjectSettingsModal';

import { Table, Relationship, Aggregate, AggregateData } from '../../../domain/models';
import { sanitizeTableColumns } from '../../../utils/schemaUtils';

import { ProjectRepository } from '../../../ports/outbound/ProjectRepository';
import { FileExporter } from '../../../ports/outbound/FileExporter';
import { AiClient } from '../../../ports/outbound/AiClient';
import { SchemaUseCase } from '../../../ports/inbound/SchemaUseCase';
import { AggregateUseCase } from '../../../ports/inbound/AggregateUseCase';

import { LocalStorageProjectRepository } from '../../outbound/LocalStorageProjectRepository';
import { BrowserFileExporter } from '../../outbound/BrowserFileExporter';
import { GeminiAiClient } from '../../outbound/GeminiAiClient';
import { SchemaApplicationService } from '../../../application/services/SchemaApplicationService';
import { AggregateApplicationService } from '../../../application/services/AggregateApplicationService';

const projectRepository: ProjectRepository = new LocalStorageProjectRepository();
const fileExporter: FileExporter = new BrowserFileExporter();
const aiClient: AiClient = new GeminiAiClient();
const schemaUseCase: SchemaUseCase = new SchemaApplicationService();
const aggregateUseCase: AggregateUseCase = new AggregateApplicationService();

function SchemaDesigner() {
  const [projectName, setProjectName] = useState<string>(DEFAULT_PROJECT_NAME);
  const [showAiSettingsModal, setShowAiSettingsModal] = useState<boolean>(false);
  const [showValueObjectSettingsModal, setShowValueObjectSettingsModal] = useState<boolean>(false);
  const [showAggregateModal, setShowAggregateModal] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'main' | 'sub'>('main');
  const [mainViewOffset, setMainViewOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [subViewOffset, setSubViewOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null);

  const [backupTables, setBackupTables] = useState<Table[] | null>(null);
  const [backupRelationships, setBackupRelationships] = useState<Relationship[] | null>(null);
  const [backupAggregates, setBackupAggregates] = useState<Aggregate[] | null>(null);
  const [backupAggregateData, setBackupAggregateData] = useState<AggregateData | null>(null);
  const [backupAggregateTableOrder, setBackupAggregateTableOrder] = useState<string[] | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);

  const viewOffset = activeTab === 'main' ? mainViewOffset : subViewOffset;
  const setViewOffset = activeTab === 'main' ? setMainViewOffset : setSubViewOffset;

  const handleCanvasPan = useCallback((dx: number, dy: number) => {
    setViewOffset(prev => ({ x: prev.x + dx, y: prev.y + dy }));
  }, [setViewOffset]);

  const resetViewOffsets = useCallback(() => {
    setMainViewOffset({ x: 0, y: 0 });
    setSubViewOffset({ x: 0, y: 0 });
  }, []);

  const requestConfirmation = useCallback((title: string, message: string, onConfirm: () => void, isDanger = false) => {
    setConfirmation({ title, message, action: onConfirm, isDanger });
  }, []);

  const handleConfirmAction = () => {
    if (confirmation) {
      const { action } = confirmation;
      setConfirmation(null);
      if (action) {
        action();
      }
    }
  };

  const schemaState = useSchemaState(viewOffset, requestConfirmation, schemaUseCase);
  const {
    tables, setTables, relationships, setRelationships,
    valueObjects, setValueObjects, updateValueObjects,
    editingTableId, setEditingTableId, connectionMode, setConnectionMode,
    setSelectedRelId, syncRelationships,
    addTable, initiateDeleteTable, updateTableName, updateTableDescription, updateTableOrderBy,
    toggleTableMinimize, toggleAllTablesMinimize, updateTableViewPane, addColumn, deleteColumn, updateColumn,
    moveColumn, addRow, deleteRow, updateRowValue,
    deleteRelationship,
    addFkRelationship, updateFkRelationshipParent, toggleFkMapping, updateFkMappingParentCol,
    addUniqueKey, deleteUniqueKey, toggleUniqueKeyMapping
  } = schemaState;

  const aggregateState = useAggregateState(requestConfirmation, aggregateUseCase);
  const {
    aggregates, setAggregates, aggregateData, setAggregateData,
    aggregateTableOrder, setAggregateTableOrder,
    addAggregate, updateAggregateName, deleteAggregate,
    assignTableToAggregate, removeTableFromAggregate,
    alignTablesByAggregate, moveTableOrder
  } = aggregateState;

  const dragState = useDragAndDrop(
    tables, setTables, relationships,
    viewOffset, setViewOffset
  );

  // プロジェクトの永続化・ファイルI/O・ショートカット
  const {
    isLoading,
    fileInputRef,
    handleNewProject,
    handleExportMarkdown,
    handleImportClick,
    handleFileChange
  } = useProjectPersistence({
    projectRepository,
    fileExporter,
    projectName, setProjectName,
    tables, setTables,
    relationships, setRelationships,
    valueObjects, setValueObjects,
    aggregates, setAggregates,
    aggregateData, setAggregateData,
    aggregateTableOrder, setAggregateTableOrder,
    resetViewOffsets,
    requestConfirmation
  });

  // テーブルと集約の自動同期
  useAggregateAutoSync({
    tables,
    isLoading,
    aggregates,
    aggregateData,
    aggregateTableOrder,
    setAggregates,
    setAggregateData,
    setAggregateTableOrder
  });

  // AIモックデータ生成フロー
  const openAiSettings = useCallback(() => setShowAiSettingsModal(true), []);
  const {
    showAiLoadingModal,
    showAiGeneratePromptModal,
    setShowAiGeneratePromptModal,
    aiInitialInstructions,
    setAiInitialInstructions,
    aiOtherInstructions,
    setAiOtherInstructions,
    handleAiGenerateData,
    handleExecuteAiGenerateData
  } = useAiMockGeneration({
    aiClient,
    tables,
    setTables,
    relationships,
    valueObjects,
    onOpenAiSettings: openAiSettings
  });

  // テーブル編集モーダル用のバックアップ・確定／キャンセル
  useEffect(() => {
    if (editingTableId) {
      setBackupTables(JSON.parse(JSON.stringify(tables)));
      setBackupRelationships(JSON.parse(JSON.stringify(relationships)));
    } else {
      setBackupTables(null);
      setBackupRelationships(null);
    }
  }, [editingTableId]);

  const handleCancelEdit = () => {
    if (backupTables && backupRelationships) {
      setTables(backupTables);
      setRelationships(backupRelationships);
    }
    setEditingTableId(null);
  };

  const handleCompleteEdit = () => {
    const cleanedTables = tables.map(t => t.id === editingTableId ? sanitizeTableColumns(t) : t);
    syncRelationships(cleanedTables, relationships);
    setEditingTableId(null);
  };

  // 集約モーダル用のバックアップ・キャンセル
  const handleOpenAggregateModal = () => {
    setBackupAggregates(JSON.parse(JSON.stringify(aggregates)));
    setBackupAggregateData(JSON.parse(JSON.stringify(aggregateData)));
    setBackupAggregateTableOrder(JSON.parse(JSON.stringify(aggregateTableOrder)));
    setShowAggregateModal(true);
  };

  const handleCancelAggregateEdit = () => {
    if (backupAggregates && backupAggregateData && backupAggregateTableOrder) {
      setAggregates(backupAggregates);
      setAggregateData(backupAggregateData);
      setAggregateTableOrder(backupAggregateTableOrder);
    }
    setShowAggregateModal(false);
  };

  // ドラッグ＆パン操作のグローバルリスナー
  useEffect(() => {
    const onDragMove = (e: MouseEvent | TouchEvent) => {
      window.getSelection()?.removeAllRanges();
      dragState.handleDragMove(e, canvasRef);
    };
    if (dragState.draggingId || dragState.isPanning) {
      document.body.style.userSelect = 'none';
      window.addEventListener('mousemove', onDragMove);
      window.addEventListener('mouseup', dragState.handleDragEnd);
      window.addEventListener('touchmove', onDragMove, { passive: false });
      window.addEventListener('touchend', dragState.handleDragEnd);
    } else {
      document.body.style.userSelect = '';
    }
    return () => {
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onDragMove);
      window.removeEventListener('mouseup', dragState.handleDragEnd);
      window.removeEventListener('touchmove', onDragMove);
      window.removeEventListener('touchend', dragState.handleDragEnd);
    };
  }, [dragState.draggingId, dragState.isPanning, dragState.handleDragMove, dragState.handleDragEnd]);

  const editingTable = tables.find(t => t.id === editingTableId) || null;
  const visibleTables = tables.filter(t => activeTab === 'sub' ? t.viewPane === 'sub' : t.viewPane !== 'sub');
  const allMinimized = visibleTables.length > 0 && visibleTables.every(t => t.isMinimized);

  return (
    <div className="flex flex-col fixed inset-0 w-full h-full h-[100dvh] bg-gray-50 text-slate-800 font-sans overflow-hidden text-xs overscroll-none">
      <Header
        projectName={projectName} setProjectName={setProjectName}
        handleNewProject={handleNewProject} handleImportClick={handleImportClick}
        handleExportMarkdown={handleExportMarkdown} fileInputRef={fileInputRef} handleFileChange={handleFileChange}
        onOpenAggregateModal={handleOpenAggregateModal}
        addTable={() => addTable(canvasRef)}
        onAiGenerateData={handleAiGenerateData} onOpenAiSettings={openAiSettings}
        onOpenValueObjectSettings={() => setShowValueObjectSettingsModal(true)}
        allMinimized={allMinimized}
        onToggleAllTablesMinimize={() => toggleAllTablesMinimize(activeTab)}
      />

      <Canvas
        canvasRef={canvasRef}
        handleDragStart={(e, id) => dragState.handleDragStart(e, id, canvasRef, setSelectedRelId)}
        isPanning={dragState.isPanning}
        viewOffset={viewOffset}
        isLoading={isLoading}
        relationships={relationships}
        tables={tables}
        connectionMode={connectionMode}
        setConnectionMode={setConnectionMode}
        addRow={addRow}
        setEditingTableId={setEditingTableId}
        initiateDeleteTable={initiateDeleteTable}
        toggleTableMinimize={toggleTableMinimize}
        updateRowValue={updateRowValue}
        deleteRow={deleteRow}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onPan={handleCanvasPan}
      />

      <AggregateModal
        showAggregateModal={showAggregateModal}
        setShowAggregateModal={setShowAggregateModal}
        onCancel={handleCancelAggregateEdit}
        tables={tables}
        aggregates={aggregates}
        aggregateData={aggregateData}
        aggregateTableOrder={aggregateTableOrder}
        setAggregateTableOrder={setAggregateTableOrder}
        addAggregate={addAggregate}
        updateAggregateName={updateAggregateName}
        deleteAggregate={deleteAggregate}
        assignTableToAggregate={assignTableToAggregate}
        removeTableFromAggregate={removeTableFromAggregate}
        alignTablesByAggregate={alignTablesByAggregate}
        moveTableOrder={moveTableOrder}
      />

      <TableEditorModal
        editingTable={editingTable} tables={tables}
        valueObjects={valueObjects}
        initiateDeleteTable={initiateDeleteTable} updateTableName={updateTableName}
        updateTableDescription={updateTableDescription}
        updateTableOrderBy={updateTableOrderBy}
        addColumn={addColumn} updateColumn={updateColumn}
        deleteColumn={deleteColumn} moveColumn={moveColumn}
        relationships={relationships} deleteRelationship={deleteRelationship}
        addFkRelationship={addFkRelationship} updateFkRelationshipParent={updateFkRelationshipParent}
        toggleFkMapping={toggleFkMapping} updateFkMappingParentCol={updateFkMappingParentCol}
        addUniqueKey={addUniqueKey} deleteUniqueKey={deleteUniqueKey} toggleUniqueKeyMapping={toggleUniqueKeyMapping}
        updateTableViewPane={updateTableViewPane}
        onComplete={handleCompleteEdit}
        onCancel={handleCancelEdit}
      />

      <AiSettingsModal showModal={showAiSettingsModal} setShowModal={setShowAiSettingsModal} />
      <AiLoadingModal showModal={showAiLoadingModal} />
      <AiGeneratePromptModal
        showModal={showAiGeneratePromptModal}
        setShowModal={setShowAiGeneratePromptModal}
        initialPromptText={aiInitialInstructions}
        setInitialPromptText={setAiInitialInstructions}
        otherPromptText={aiOtherInstructions}
        setOtherPromptText={setAiOtherInstructions}
        onGenerate={handleExecuteAiGenerateData}
      />

      <ValueObjectSettingsModal
        showModal={showValueObjectSettingsModal}
        setShowModal={setShowValueObjectSettingsModal}
        valueObjects={valueObjects}
        tables={tables}
        onSave={updateValueObjects}
      />

      <ConfirmModal confirmation={confirmation} setConfirmation={setConfirmation} handleConfirmAction={handleConfirmAction} />
    </div>
  );
}

export default SchemaDesigner;
