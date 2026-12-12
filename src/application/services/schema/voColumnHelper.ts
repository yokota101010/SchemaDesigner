import { Column, Table, ValueObjectPreset, ValueObjectPropertyPreset } from '../../../domain/models';
import { formatVoColumnName } from '../../../utils/schemaUtils';

export interface VoPropertyBackup {
  isPk?: boolean;
  isUnique?: boolean;
  isFk?: boolean;
  attributeType?: Column['attributeType'];
  derivation?: string;
  isVisible?: boolean;
}

/**
 * 値オブジェクトのプロパティ定義から、テーブル上に展開される子カラム群を生成する
 */
export const createVoChildColumns = (
  parentCol: Column,
  voPreset: ValueObjectPreset,
  tables: Table[],
  constraintBackup?: Map<string, VoPropertyBackup>
): Column[] => {
  return voPreset.properties.map((prop: ValueObjectPropertyPreset) => {
    const backup = constraintBackup?.get(`${parentCol.id}_${prop.name}`);

    let propType = prop.type;
    let isFk = backup?.isFk ?? false;

    if (prop.type.startsWith('FK:')) {
      const refTableId = prop.type.substring(3);
      const refTable = tables.find(t => t.id === refTableId);
      const refPkCol = refTable?.columns.find(c => c.isPk);
      if (refPkCol) {
        propType = refPkCol.type;
        isFk = true;
      }
    }

    return {
      id: `col_vo_${parentCol.id}_${prop.name}`,
      name: formatVoColumnName(prop.name, parentCol.name),
      type: propType,
      isPk: backup ? (backup.isPk ?? false) : !!parentCol.isPk,
      isUnique: backup?.isUnique ?? false,
      isFk,
      attributeType: backup?.attributeType ?? 'independent',
      derivation: backup?.derivation ?? '',
      isVisible: backup?.isVisible ?? true,
      valueDomain: prop.valueDomain || '',
      constraint: prop.constraint || '',
      parentColumnId: parentCol.id,
      isVoProperty: true,
      voPropertyName: prop.name
    };
  });
};
