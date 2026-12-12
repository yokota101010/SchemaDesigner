import { Relationship, Table, ValueObjectPreset, ValueObjectPropertyPreset, Aggregate, AggregateData } from '../domain/models';

/**
 * データ型定義
 */
const DATA_TYPES: string[] = [
  'INT', 'BIGINT', 'VARCHAR(255)', 'TEXT', 'BOOLEAN', 
  'DATE', 'TIMESTAMP', 'DECIMAL', 'FLOAT'
];

/**
 * 属性区分定義
 */
const ATTRIBUTE_TYPES = [
  { value: 'independent', label: '独立', color: 'bg-gray-50' },
  { value: 'logical_dependent', label: '論理従属', color: 'bg-orange-50' },
  { value: 'physical_dependent', label: '物理従属', color: 'bg-teal-50' }
] as const;

/**
 * 初期データ (テンプレート)
 * 初期状態は何もデータがない状態で開始します
 */
const DEFAULT_PROJECT_NAME = 'New Project';

const INITIAL_TABLES: Table[] = [];

const INITIAL_RELATIONSHIPS: Relationship[] = [];



const INITIAL_AGGREGATES: Aggregate[] = [];

const INITIAL_AGGREGATE_DATA: AggregateData = {};

const INITIAL_AGGREGATE_TABLE_ORDER: string[] = [];

const STORAGE_KEYS = {
  PROJECT_AUTOSAVE: 'schema-designer-autosave-v1',
  GEMINI_API_KEY: 'schema-designer-gemini-apikey',
  GEMINI_MODEL: 'schema-designer-gemini-model',
  AI_INITIAL_INSTRUCTIONS: 'schema-designer-ai-initial-instructions',
  AI_OTHER_INSTRUCTIONS: 'schema-designer-ai-other-instructions'
} as const;

const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';



const INITIAL_VALUE_OBJECTS: ValueObjectPreset[] = [
  {
    name: 'Money',
    properties: [
      {
        name: 'amount',
        type: 'DECIMAL',
        valueDomain: '0以上の正の数',
        constraint: "currencyが'JPY'の場合は正の整数のみ許容し、'USD'の場合は小数点以下2桁まで許容する。"
      },
      {
        name: 'currency',
        type: 'VARCHAR(255)',
        valueDomain: 'ISO 4217通貨コード (例: JPY, USD)',
        constraint: ''
      }
    ]
  },
  {
    name: 'Address',
    properties: [
      { name: 'postalCode', type: 'VARCHAR(255)', valueDomain: '7桁ハイフンなしの数字', constraint: '' },
      { name: 'state', type: 'VARCHAR(255)', valueDomain: '47都道府県名', constraint: '' },
      { name: 'city', type: 'VARCHAR(255)', valueDomain: '市区町村名', constraint: '' },
      { name: 'line1', type: 'VARCHAR(255)', valueDomain: '住所番地', constraint: '' }
    ]
  }
];

export {
  DATA_TYPES,
  ATTRIBUTE_TYPES,
  DEFAULT_PROJECT_NAME,
  INITIAL_TABLES,
  INITIAL_RELATIONSHIPS,
  INITIAL_AGGREGATES,
  INITIAL_AGGREGATE_DATA,
  INITIAL_AGGREGATE_TABLE_ORDER,
  STORAGE_KEYS,
  DEFAULT_GEMINI_MODEL,
  INITIAL_VALUE_OBJECTS
};
