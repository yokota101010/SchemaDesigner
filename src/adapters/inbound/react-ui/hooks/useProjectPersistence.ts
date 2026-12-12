import { useState, useEffect, useCallback, useRef } from 'react';
import {
  DEFAULT_PROJECT_NAME,
  INITIAL_TABLES,
  INITIAL_RELATIONSHIPS,
  INITIAL_VALUE_OBJECTS,
  INITIAL_AGGREGATES,
  INITIAL_AGGREGATE_DATA,
  INITIAL_AGGREGATE_TABLE_ORDER
} from '../../../../constants';
import { Table, Relationship, ValueObjectPreset, Aggregate, AggregateData } from '../../../../domain/models';
import { ProjectRepository } from '../../../../ports/outbound/ProjectRepository';
import { FileExporter } from '../../../../ports/outbound/FileExporter';
import { generateMarkdown } from '../../../../utils/markdownGenerator';
import { sanitizeTableColumns } from '../../../../utils/schemaUtils';

interface UseProjectPersistenceParams {
  projectRepository: ProjectRepository;
  fileExporter: FileExporter;
  projectName: string;
  setProjectName: React.Dispatch<React.SetStateAction<string>>;
  tables: Table[];
  setTables: React.Dispatch<React.SetStateAction<Table[]>>;
  relationships: Relationship[];
  setRelationships: React.Dispatch<React.SetStateAction<Relationship[]>>;
  valueObjects: ValueObjectPreset[];
  setValueObjects: React.Dispatch<React.SetStateAction<ValueObjectPreset[]>>;
  aggregates: Aggregate[];
  setAggregates: React.Dispatch<React.SetStateAction<Aggregate[]>>;
  aggregateData: AggregateData;
  setAggregateData: React.Dispatch<React.SetStateAction<AggregateData>>;
  aggregateTableOrder: string[];
  setAggregateTableOrder: React.Dispatch<React.SetStateAction<string[]>>;
  resetViewOffsets: () => void;
  requestConfirmation: (title: string, message: string, onConfirm: () => void, isDanger?: boolean) => void;
}

/**
 * プロジェクトの自動保存・初回読込・新規作成・Markdownインポート／エクスポートとショートカットを管理する Hook
 */
export const useProjectPersistence = ({
  projectRepository,
  fileExporter,
  projectName,
  setProjectName,
  tables,
  setTables,
  relationships,
  setRelationships,
  valueObjects,
  setValueObjects,
  aggregates,
  setAggregates,
  aggregateData,
  setAggregateData,
  aggregateTableOrder,
  setAggregateTableOrder,
  resetViewOffsets,
  requestConfirmation
}: UseProjectPersistenceParams) => {
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadInitialState = useCallback(() => {
    setTables(INITIAL_TABLES);
    setRelationships(INITIAL_RELATIONSHIPS);
    setValueObjects(INITIAL_VALUE_OBJECTS);
    setAggregates(INITIAL_AGGREGATES);
    setAggregateData(INITIAL_AGGREGATE_DATA);
    setAggregateTableOrder(INITIAL_AGGREGATE_TABLE_ORDER);
    setProjectName(DEFAULT_PROJECT_NAME);
  }, [
    setTables,
    setRelationships,
    setValueObjects,
    setAggregates,
    setAggregateData,
    setAggregateTableOrder,
    setProjectName
  ]);

  // 初回ロード
  useEffect(() => {
    const loadData = async () => {
      try {
        const parsed = await projectRepository.load();
        if (parsed) {
          setProjectName(parsed.name || DEFAULT_PROJECT_NAME);
          const cleanedTables = (parsed.tables || []).map((t: Table) => ({
            ...t,
            rows: Array.isArray(t.rows) ? t.rows : []
          }));
          setTables(cleanedTables);
          setRelationships(parsed.relationships || []);
          setValueObjects(parsed.valueObjects || INITIAL_VALUE_OBJECTS);
          setAggregates(parsed.aggregates || INITIAL_AGGREGATES);
          setAggregateData(parsed.aggregateData || INITIAL_AGGREGATE_DATA);
          setAggregateTableOrder(parsed.aggregateTableOrder || INITIAL_AGGREGATE_TABLE_ORDER);
          resetViewOffsets();
        } else {
          loadInitialState();
        }
      } catch (e) {
        console.error("Error loading auto-save", e);
        loadInitialState();
      }
      setIsLoading(false);
    };
    loadData();
  }, [
    projectRepository,
    loadInitialState,
    resetViewOffsets,
    setProjectName,
    setTables,
    setRelationships,
    setValueObjects,
    setAggregates,
    setAggregateData,
    setAggregateTableOrder
  ]);

  // 自動保存
  useEffect(() => {
    if (isLoading) return;

    const save = async () => {
      const cleanedTables = tables.map(t => ({
        ...t,
        rows: Array.isArray(t.rows) ? t.rows : []
      }));

      await projectRepository.save({
        name: projectName,
        tables: cleanedTables,
        relationships,
        valueObjects,
        aggregates,
        aggregateData,
        aggregateTableOrder
      });
    };
    save();
  }, [
    projectRepository,
    projectName,
    tables,
    relationships,
    valueObjects,
    aggregates,
    aggregateData,
    aggregateTableOrder,
    isLoading
  ]);

  const handleNewProject = useCallback(() => {
    requestConfirmation(
      "新規プロジェクト作成",
      "現在の状態をリセットし、新しいプロジェクトを作成しますか？",
      () => {
        loadInitialState();
        resetViewOffsets();
      },
      true
    );
  }, [requestConfirmation, loadInitialState, resetViewOffsets]);

  const handleExportMarkdown = useCallback(async () => {
    const defaultName = 'domain-model.md';
    const cleanedTables = tables.map(t => sanitizeTableColumns({
      ...t,
      rows: Array.isArray(t.rows) ? t.rows : []
    }));

    const mdString = generateMarkdown({
      name: projectName,
      tables: cleanedTables,
      relationships,
      valueObjects,
      aggregates,
      aggregateData,
      aggregateTableOrder,
      version: "1.3",
      exportedAt: new Date().toISOString()
    });

    try {
      await fileExporter.exportFile(defaultName, mdString, 'text/markdown', 'md');
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : "ファイルの保存に失敗しました。";
      alert(msg);
    }
  }, [
    fileExporter,
    projectName,
    tables,
    relationships,
    valueObjects,
    aggregates,
    aggregateData,
    aggregateTableOrder
  ]);

  const handleImportClick = useCallback(() => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }, []);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event: ProgressEvent<FileReader>) => {
      try {
        const text = String(event.target?.result || '');
        const match = text.match(/SCHEMA_DESIGNER_METADATA_START([\s\S]*?)SCHEMA_DESIGNER_METADATA_END/);

        if (!match) {
          alert('無効なファイル形式です。メタデータが見つかりませんでした。');
          return;
        }

        const json = JSON.parse(match[1].trim());
        if (!Array.isArray(json.tables) || !Array.isArray(json.relationships)) {
          alert('メタデータ内のスキーマ情報が無効です。');
          return;
        }

        requestConfirmation(
          "ファイル読み込み",
          `ファイル "${file.name}" を読み込みますか？\n現在の作業内容は上書きされます。`,
          () => {
            setProjectName(json.name || "Imported Project");
            const cleanedTables = (json.tables || []).map((t: Table) => ({
              ...t,
              rows: Array.isArray(t.rows) ? t.rows : []
            }));
            setTables(cleanedTables);
            setRelationships(json.relationships);
            setValueObjects(json.valueObjects || INITIAL_VALUE_OBJECTS);
            setAggregates(json.aggregates || []);
            setAggregateData(json.aggregateData || {});
            setAggregateTableOrder(json.aggregateTableOrder || []);
            resetViewOffsets();
          },
          true
        );
      } catch (err) {
        console.error("Import error:", err);
        alert('ファイルの読み込みに失敗しました。');
      }
    };
    reader.readAsText(file);
  }, [
    requestConfirmation,
    setProjectName,
    setTables,
    setRelationships,
    setValueObjects,
    setAggregates,
    setAggregateData,
    setAggregateTableOrder,
    resetViewOffsets
  ]);

  // Ctrl+S / Cmd+S ショートカット
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        handleExportMarkdown();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleExportMarkdown]);

  return {
    isLoading,
    fileInputRef,
    handleNewProject,
    handleExportMarkdown,
    handleImportClick,
    handleFileChange
  };
};
