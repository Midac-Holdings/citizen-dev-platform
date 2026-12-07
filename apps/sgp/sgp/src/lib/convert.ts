// 申込一覧と職員一覧を突き合わせ、Excel に転記する形（A〜F列）にする
import type { Mapping } from './columns';
import type { Table } from './table';

export type Application = { date: string; member: string; name: string; menu: string; amountText: string };
export type Employee = { member: string; staff: string; name: string; dept: string };
export type OutputRow = {
  staff: string;
  name: string;
  dept: string;
  date: string;
  menu: string;
  amount: number | null;
  matched: boolean;
  notes: string[];
};

export const OUTPUT_HEADERS = ['職員番号', '氏名', '所属', '申込日', 'メニュー名', '補助金額'];

const TOTAL_ROW = /^(合計|総計|小計|計)$/;

function cell(row: string[], i: number | undefined): string {
  return i !== undefined && i >= 0 ? (row[i] ?? '').trim() : '';
}

/** 見出しより下の行を、申込1件ずつにする（空行・合計行・繰り返しの見出し行は除く） */
export function toApplications(table: Table, headerRow: number, m: Mapping): Application[] {
  const header = table[headerRow] ?? [];
  const out: Application[] = [];
  for (const row of table.slice(headerRow + 1)) {
    if (row.some((v) => TOTAL_ROW.test(v.trim()))) continue;
    const a = { date: cell(row, m.date), member: cell(row, m.member), name: cell(row, m.name), menu: cell(row, m.menu), amountText: cell(row, m.amount) };
    if (!a.member && !a.menu) continue;
    if (a.member === cell(header, m.member) && a.menu === cell(header, m.menu)) continue;
    out.push(a);
  }
  return out;
}

export function toEmployees(table: Table, headerRow: number, m: Mapping): Employee[] {
  const header = table[headerRow] ?? [];
  const out: Employee[] = [];
  for (const row of table.slice(headerRow + 1)) {
    const e = { member: cell(row, m.member), staff: cell(row, m.staff), name: cell(row, m.name), dept: cell(row, m.dept) };
    if (!e.staff && !e.member) continue;
    if (e.staff === cell(header, m.staff)) continue;
    out.push(e);
  }
  return out;
}

/** 番号の比べ方：全角半角・空白・ハイフンの違いと、先頭の 0 を無視する（Excel で 0 が消えることがあるため） */
export function idKey(s: string): string {
  const t = s.normalize('NFKC').replace(/[\s\-‐ー－―]/g, '').toUpperCase();
  return t.replace(/^0+(?=.)/, '');
}

/** 金額の文字（"¥1,000"・"1,000円" など）を数にする。読めなければ null */
export function parseAmount(s: string): number | null {
  const t = s.normalize('NFKC').replace(/[\s,¥\\円]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** 日付を yyyy/mm/dd にそろえる。読めなければ null */
export function normalizeDate(s: string): string | null {
  const t = s.normalize('NFKC').trim();
  // Excel の日付（シリアル値）
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const n = Math.floor(Number(t));
    if (n > 20000 && n < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
      return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;
    }
  }
  const m = t.match(/(\d{4})\s*[/\-.年]\s*(\d{1,2})\s*[/\-.月]\s*(\d{1,2})/);
  if (!m) return null;
  return `${m[1]}/${m[2].padStart(2, '0')}/${m[3].padStart(2, '0')}`;
}

/**
 * 突き合わせ。職員一覧に会員番号の列があればそれで、なければ職員番号で、申込の会員番号と照らし合わせる。
 */
export function matchRows(apps: Application[], employees: Employee[], useMemberColumn: boolean): OutputRow[] {
  const index = new Map<string, Employee>();
  for (const e of employees) {
    const k = idKey(useMemberColumn ? e.member : e.staff);
    if (k && !index.has(k)) index.set(k, e);
  }
  return apps.map((a) => {
    const notes: string[] = [];
    const e = index.get(idKey(a.member));
    if (!e) notes.push(`会員番号「${a.member || '（空欄）'}」が職員一覧にありません`);
    const date = normalizeDate(a.date);
    if (date === null) notes.push('申込日を読み取れません');
    const amount = parseAmount(a.amountText);
    if (amount === null) notes.push('補助金額を読み取れません');
    return {
      staff: e?.staff ?? '',
      name: a.name || e?.name || '',
      dept: e?.dept ?? '',
      date: date ?? a.date,
      menu: a.menu,
      amount,
      matched: !!e,
      notes,
    };
  });
}

/** Excel で式として動かないようにする・先頭の 0 が消えないようにする */
function csvCell(v: string | number | null, keepZeros: boolean): string {
  if (v === null) return '';
  if (typeof v === 'number') return String(v);
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  else if (keepZeros && /^0\d+$/.test(s)) s = `="${s}"`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Excel で開ける CSV（BOM 付き UTF-8）。1行目は見出し、2行目から1行1件。 */
export function toCsv(rows: OutputRow[]): string {
  const lines = [OUTPUT_HEADERS.join(',')];
  for (const r of rows) {
    lines.push([csvCell(r.staff, true), csvCell(r.name, false), csvCell(r.dept, false), csvCell(r.date, false), csvCell(r.menu, false), csvCell(r.amount, false)].join(','));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** Excel にそのまま貼り付けられる形（タブ区切り・見出しなし） */
export function toTsv(rows: OutputRow[]): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  return rows.map((r) => [r.staff, r.name, r.dept, r.date, r.menu, r.amount === null ? '' : String(r.amount)].map(clean).join('\t')).join('\r\n') + '\r\n';
}
