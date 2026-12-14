/**
 * AIによるインスタンスデータ自動生成用のUI文言・プロンプト定数定義
 * このファイルは、RDBモックデータ生成における共通テンプレートの Single Source of Truth です。
 */

// --- UI側 (AiGeneratePromptModal.tsx) で参照する定数 ---

/**
 * AIサンプル生成モーダルで表示する「意図通りに動かすコツ」の解説テキスト (HTML形式)
 */
export const AI_MODAL_TIPS = {
    title: "💡 意図通りに動かすコツ:",
    body: "同名項目の混同を防ぐため、「[テーブル名].[項目名]」の形式（例: <code>収支取引明細.摘要</code>）で明記するとAIが正しく理解しやすくなります。<br />特に指定がなければ、そのまま「生成開始」をクリックしてください。"
};

// --- プロンプトビルダー (aiPromptBuilder.ts) で参照する定数 ---

/**
 * AIによるデータ生成における基本的なコア規約群
 */
export const AI_PROMPT_GENERATION_RULES = (rowCount: number, pkColumnId: string): string => `
### Rules for Data Generation:
1. **Diverse & Real Data**: Generate realistic mock data in Japanese.
   - Aim for approximately ${rowCount} rows by default.
   - **[Bidirectional Row Count Deduction]**:
     - If the user's custom instructions specify table-specific row counts or patterns, you MUST prioritize those instructions.
     - When generating parent/master tables, you MUST logically compute and deduce the required number of rows needed to support the child/related table constraints described in the instructions.
     - Conversely, when generating child/related tables, you MUST examine the generated parent datasets (e.g., distinct parent primary keys, master codes, or categories) and logically deduce the required child rows. Ensure that the generated child records are distributed reasonably and realistically across all available parent keys (e.g., if there are multiple active master/parent key values, generate child rows spread across them to ensure realistic data coverage, rather than clustering all child records under a single parent key).
2. **Referential Integrity & Parent Key Completeness (CRITICAL)**: 
   - Your foreign key columns MUST exactly reference valid existing primary key values from the parent tables provided above.
   - Do NOT use any IDs that are not present in the parent data list.
   - **[Child-to-Parent Key Completeness (Including Composite & Identifying PK/FKs)]**:
     - Regardless of whether a Foreign Key is a standalone attribute or forms part of a Composite Primary Key (Identifying Relationship), EVERY single or composite Foreign Key value referenced in a child table MUST have a corresponding matching Primary Key row present in the parent table.
     - If a child table references a Foreign Key value (single or composite) that does NOT currently exist in the parent table, you MUST automatically detect and generate the missing parent row in the parent table to satisfy 100% referential integrity.
   - **[Dynamic Synchronization]**: If you detect that the parent table data (in "Referenced Parent Tables Data") has NEW primary keys that are NOT present in this table's "Existing Mock Data" (e.g. a new category code like "104" or "娯楽費" was added to the parent master), you MUST automatically and dynamically GENERATE new matching child rows in this table for those new keys to ensure complete semantic continuity.
   - **[Dynamic Cleanup]**: Conversely, if any keys present in this table's "Existing Mock Data" are no longer present in the parent table's keys (e.g. a category was deleted), you MUST completely DELETE/OMIT those orphaned rows from your output rows.
3. **Derived Column Constraints (CRITICAL)**:
   - Do NOT include derived columns in the JSON output for this step (they will be computed in the next step).
   - However, if any derived columns have Correlation Constraints (e.g., upper/lower bounds on sums, margins, totals), you MUST back-calculate and choose independent column values (such as quantities, work hours, man-months, unit prices, dates, etc.) so that all derived column constraints will be strictly satisfied once the formulas are evaluated.
4. **Primary Key Uniqueness**: Ensure all generated rows have unique values for the primary key ('${pkColumnId}').
5. **Key Names**: Populate the JSON fields precisely using the Column IDs (like 'b1', 'e2', 't4', etc.) as the object keys.
`;
