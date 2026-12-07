// 表（行 × 列の文字列）の読み取り：CSV・タブ区切り（画面の表のコピー）・文字コード

/** 表：1行が文字列の配列 */
export type Table = string[][];

/** ファイルのバイト列を文字列にする。UTF-8 として読めなければ Shift_JIS として読む。 */
export function decodeBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

/** 区切り文字（カンマかタブ）を判定する。画面の表をコピーしたものはタブ区切りになる。 */
export function detectDelimiter(text: string): ',' | '\t' {
  const head = text.split(/\r?\n/).slice(0, 20).join('\n');
  const tabs = (head.match(/\t/g) ?? []).length;
  const commas = (head.match(/,/g) ?? []).length;
  return tabs > 0 && tabs >= commas / 2 ? '\t' : ',';
}

/** 区切り文字の文字列を表にする（ダブルクォート・改行入りの項目に対応）。空行は除く。 */
export function parseDelimited(text: string, delimiter: ',' | '\t' = detectDelimiter(text)): Table {
  const rows: Table = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((v) => v.trim())).filter((r) => r.some((v) => v !== ''));
}
