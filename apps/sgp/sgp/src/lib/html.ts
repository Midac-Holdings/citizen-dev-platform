// 保存したページ（HTML）から表を取り出す。DOMParser で読むだけで、ページ内のスクリプトは動かない。
import type { Table } from './table';

function cellText(el: Element): string {
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** HTML の中の表（table）をすべて取り出す。 */
export function tablesFromHtml(html: string): Table[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const tables: Table[] = [];
  for (const t of Array.from(doc.querySelectorAll('table'))) {
    // 入れ子の表は、それぞれ別の表として扱う
    const rows = Array.from(t.querySelectorAll('tr')).filter((tr) => tr.closest('table') === t);
    const table = rows
      .map((tr) => Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH').map(cellText))
      .filter((r) => r.some((v) => v !== ''));
    if (table.length) tables.push(table);
  }
  return tables;
}
