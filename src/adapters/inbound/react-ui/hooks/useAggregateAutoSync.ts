import { useEffect } from 'react';
import { Table, Aggregate, AggregateData } from '../../../../domain/models';

interface UseAggregateAutoSyncParams {
  tables: Table[];
  isLoading: boolean;
  aggregates: Aggregate[];
  aggregateData: AggregateData;
  aggregateTableOrder: string[];
  setAggregates: React.Dispatch<React.SetStateAction<Aggregate[]>>;
  setAggregateData: React.Dispatch<React.SetStateAction<AggregateData>>;
  setAggregateTableOrder: React.Dispatch<React.SetStateAction<string[]>>;
}

/**
 * テーブルの追加・削除・リネームに追従してドメイン集約の所属と名称を自動同期する Hook
 */
export const useAggregateAutoSync = ({
  tables,
  isLoading,
  aggregates,
  aggregateData,
  aggregateTableOrder,
  setAggregates,
  setAggregateData,
  setAggregateTableOrder
}: UseAggregateAutoSyncParams) => {
  useEffect(() => {
    if (isLoading) return;

    let hasChanges = false;
    const nextAggregates = [...aggregates];
    const nextAggregateData = { ...aggregateData };
    let nextOrder = [...aggregateTableOrder];

    // 1. 集約未登録のテーブルがあれば自動的に集約を作成して Root として割り当てる
    tables.forEach(table => {
      if (!nextAggregateData[table.id]) {
        const newAggId = `agg_auto_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
        nextAggregates.push({
          id: newAggId,
          name: table.name
        });
        nextAggregateData[table.id] = {
          aggregateId: newAggId,
          role: 'R'
        };
        if (!nextOrder.includes(table.id)) {
          nextOrder.push(table.id);
        }
        hasChanges = true;
      }
    });

    // 2. 削除済みテーブルIDを aggregateData と aggregateTableOrder から除去
    const tableIds = tables.map(t => t.id);
    Object.keys(nextAggregateData).forEach(tableId => {
      if (!tableIds.includes(tableId)) {
        delete nextAggregateData[tableId];
        hasChanges = true;
      }
    });

    const filteredOrder = nextOrder.filter(id => tableIds.includes(id));
    if (filteredOrder.length !== nextOrder.length) {
      nextOrder = filteredOrder;
      hasChanges = true;
    }

    // 3. 単一テーブルのみが属する集約の名前をテーブル名と同期する
    tables.forEach(table => {
      const assignment = nextAggregateData[table.id];
      if (!assignment) return;

      const aggIndex = nextAggregates.findIndex(a => a.id === assignment.aggregateId);
      if (aggIndex === -1) return;

      const agg = nextAggregates[aggIndex];
      const otherTablesInAgg = tables.filter(
        t => t.id !== table.id && nextAggregateData[t.id]?.aggregateId === agg.id
      );
      if (otherTablesInAgg.length === 0 && agg.name !== table.name) {
        nextAggregates[aggIndex] = { ...agg, name: table.name };
        hasChanges = true;
      }
    });

    if (hasChanges) {
      setAggregates(nextAggregates);
      setAggregateData(nextAggregateData);
      setAggregateTableOrder(nextOrder);
    }
  }, [
    tables,
    isLoading,
    aggregates,
    aggregateData,
    aggregateTableOrder,
    setAggregates,
    setAggregateData,
    setAggregateTableOrder
  ]);
};
