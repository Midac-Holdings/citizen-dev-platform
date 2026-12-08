// メモのデータと、保存・検索・CSV 変換（画面に依存しない部分）
export type Memo = {
  id: string;
  title: string; // 見出し（例：○○会館 12月の空き状況）
  source: string; // 取ってきたページ（URL やサイト名）
  content: string; // 転記したい内容
  checkedOn: string; // 確認した日（YYYY-MM-DD）
  tag: string; // 分類（任意）
  updatedAt: string; // 最後に保存した日時（ISO）
};

export const STORAGE_KEY = 'sgp-sgp:memos';

export function loadMemos(storage: Storage = localStorage): Memo[] {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((m): m is Memo => m && typeof m.id === 'string' && typeof m.title === 'string');
  } catch {
    return [];
  }
}

export function saveMemos(memos: Memo[], storage: Storage = localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(memos));
}

/** 新しい順（確認日 → 保存日時）に並べる */
export function sortMemos(memos: Memo[]): Memo[] {
  return [...memos].sort(
    (a, b) => b.checkedOn.localeCompare(a.checkedOn) || b.updatedAt.localeCompare(a.updatedAt),
  );
}

/** 見出し・取得元・内容・分類のどれかにキーワード（空白区切りはすべて含む）があるものを返す */
export function filterMemos(memos: Memo[], keyword: string, tag = ''): Memo[] {
  const words = keyword.toLowerCase().split(/\s+/).filter(Boolean);
  return memos.filter((m) => {
    if (tag && m.tag !== tag) return false;
    const text = [m.title, m.source, m.content, m.tag].join('\n').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export function tagsOf(memos: Memo[]): string[] {
  return [...new Set(memos.map((m) => m.tag).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
}

/** 取得元が https / http のアドレスならリンクにできる */
export function isWebAddress(source: string): boolean {
  try {
    const u = new URL(source.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Excel で開ける CSV（先頭に BOM を付けて文字化けを防ぐ） */
export function toCsv(memos: Memo[]): string {
  const header = ['確認日', '見出し', '分類', '取得元', '内容'];
  const rows = memos.map((m) => [m.checkedOn, m.title, m.tag, m.source, m.content]);
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Excel にそのまま貼り付けられる形（タブ区切り・1行） */
export function toExcelRow(m: Memo): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ').trim();
  return [m.checkedOn, m.title, m.tag, m.source, m.content].map(clean).join('\t');
}

export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
