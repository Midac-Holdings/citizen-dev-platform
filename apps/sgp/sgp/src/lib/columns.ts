// 見出し（列の名前）から、どの列がどの項目かを自動で見つける。
// 見本のファイルがないため、よくある呼び方をいくつも登録し、少し違っていても見つかるようにしている。
import type { Table } from './table';

export type FieldDef = { key: string; label: string; aliases: string[]; required: boolean };

/** 申込一覧（サイト）の項目 */
export const APPLICATION_FIELDS: FieldDef[] = [
  { key: 'date', label: '申込日', aliases: ['申込日', '申込日時', '申し込み日', '申込年月日', '申込受付日', '受付日', '利用申込日'], required: true },
  { key: 'member', label: '会員番号', aliases: ['会員番号', '会員No', '会員ID', '会員コード', '会員NO'], required: true },
  { key: 'name', label: '氏名', aliases: ['氏名', '会員氏名', '申込者氏名', '利用者氏名', '名前', '申込者名', '利用者名', '申込者', '利用者'], required: false },
  { key: 'menu', label: 'メニュー名', aliases: ['メニュー名', 'メニュー', '利用メニュー', 'サービス名', 'プラン名', '商品名', '内容'], required: true },
  { key: 'amount', label: '補助金額', aliases: ['補助金額', '補助額', '補助金', '会社補助額', '会社補助', '補助'], required: true },
];

/** 職員一覧（Excel）の項目。会員番号の列がなければ、会員番号＝職員番号として突き合わせる。 */
export const EMPLOYEE_FIELDS: FieldDef[] = [
  { key: 'member', label: '会員番号', aliases: ['会員番号', '会員No', '会員ID', '会員コード', 'ベネフィット会員番号'], required: false },
  { key: 'staff', label: '職員番号', aliases: ['職員番号', '社員番号', '従業員番号', '職員コード', '社員コード', '職員No', '社員No', '職員ID', '社員ID', '個人番号'], required: true },
  { key: 'name', label: '氏名', aliases: ['氏名', '職員氏名', '社員氏名', '名前', '職員名', '社員名'], required: false },
  { key: 'dept', label: '所属', aliases: ['所属', '所属部署', '所属名', '部署', '部署名', '部門', '部門名', '所属部門'], required: true },
];

export type Mapping = Record<string, number>; // 項目 → 列番号（なければ -1）

export type Detected = { tableIndex: number; headerRow: number; mapping: Mapping };

/** 見出しの比べ方：全角半角・空白・かっこ・記号の違いを無視する */
export function normalizeHeader(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[\s()（）【】[\]「」・:：*※.]/g, '');
}

/** 1行を見出しとみなしたときの、項目と列の対応 */
export function mapHeader(row: string[], fields: FieldDef[]): Mapping {
  const heads = row.map(normalizeHeader);
  const mapping: Mapping = {};
  const used = new Set<number>();
  // 1回目：見出しが呼び方とぴったり同じ。2回目：見出しに呼び方が含まれる（長い呼び方を優先）
  for (const pass of ['exact', 'contains'] as const) {
    for (const f of fields) {
      if (mapping[f.key] !== undefined && mapping[f.key] >= 0) continue;
      mapping[f.key] = -1;
      const aliases = f.aliases.map(normalizeHeader).sort((a, b) => b.length - a.length);
      for (const a of aliases) {
        const i = heads.findIndex((h, idx) => !used.has(idx) && h !== '' && (pass === 'exact' ? h === a : h.includes(a)));
        if (i >= 0) {
          mapping[f.key] = i;
          used.add(i);
          break;
        }
      }
    }
  }
  return mapping;
}

/** いくつかの表の中から、項目の見出しがいちばん多くそろっている行を探す */
export function detectHeader(tables: Table[], fields: FieldDef[]): Detected | null {
  let best: (Detected & { score: number }) | null = null;
  tables.forEach((table, tableIndex) => {
    table.slice(0, 30).forEach((row, headerRow) => {
      const mapping = mapHeader(row, fields);
      if (fields.some((f) => f.required && mapping[f.key] < 0)) return;
      const score = fields.filter((f) => mapping[f.key] >= 0).length;
      if (!best || score > best.score) best = { tableIndex, headerRow, mapping, score };
    });
  });
  if (!best) return null;
  const { tableIndex, headerRow, mapping } = best;
  return { tableIndex, headerRow, mapping };
}

/** 見つからなかった必須項目の名前 */
export function missingRequired(mapping: Mapping, fields: FieldDef[]): string[] {
  return fields.filter((f) => f.required && !(mapping[f.key] >= 0)).map((f) => f.label);
}
