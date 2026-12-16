import { describe, expect, it } from 'vitest';
import { APPLICATION_FIELDS, EMPLOYEE_FIELDS, detectHeader } from './lib/columns';
import { matchRows, normalizeDate, parseAmount, toApplications, toCsv, toEmployees, toTsv } from './lib/convert';
import { decodeMhtml, ReadError, tablesFromBytes, tablesFromPaste } from './lib/read';
import { parseDelimited } from './lib/table';
import { APPLICATIONS_CSV, APPLICATIONS_HTML, APPLICATIONS_PASTE, EMPLOYEES_ROWS, makeXlsx } from './testdata';

const enc = (s: string) => new TextEncoder().encode(s);

async function applicationsFrom(name: string, bytes: Uint8Array) {
  const tables = await tablesFromBytes(name, bytes);
  const d = detectHeader(tables, APPLICATION_FIELDS)!;
  return toApplications(tables[d.tableIndex], d.headerRow, d.mapping);
}

function employees() {
  const d = detectHeader([EMPLOYEES_ROWS], EMPLOYEE_FIELDS)!;
  return { list: toEmployees(EMPLOYEES_ROWS, d.headerRow, d.mapping), useMember: d.mapping.member >= 0 };
}

describe('読み取り', () => {
  it('CSV（カンマ区切り・かっこ付き）を読む', () => {
    expect(parseDelimited('a,"b,c",d\r\n1,"x""y",3')).toEqual([['a', 'b,c', 'd'], ['1', 'x"y', '3']]);
  });

  it('Shift_JIS の CSV を読む', async () => {
    // 「申込日」を Shift_JIS にしたもの
    const sjis = new Uint8Array([0x90, 0x5c, 0x8d, 0x9e, 0x93, 0xfa, 0x0d, 0x0a]);
    const tables = await tablesFromBytes('a.csv', sjis);
    expect(tables[0][0][0]).toBe('申込日');
  });

  it('CSV・貼り付け・保存したページ・Excel のどれでも同じ申込が読める', async () => {
    const fromCsv = await applicationsFrom('申込一覧.csv', enc(APPLICATIONS_CSV));
    const fromHtml = await applicationsFrom('申込一覧.html', enc(APPLICATIONS_HTML));
    const pasted = tablesFromPaste(APPLICATIONS_PASTE);
    const dp = detectHeader(pasted, APPLICATION_FIELDS)!;
    const fromPaste = toApplications(pasted[0], dp.headerRow, dp.mapping);
    const fromXlsx = await applicationsFrom('申込一覧.xlsx', makeXlsx(parseDelimited(APPLICATIONS_CSV)));

    expect(fromCsv).toHaveLength(3); // 合計行は除く
    expect(fromHtml).toHaveLength(2);
    expect(fromPaste).toHaveLength(2);
    expect(fromXlsx).toHaveLength(3);
    const { list, useMember } = employees();
    for (const apps of [fromCsv, fromHtml, fromPaste, fromXlsx]) {
      const rows = matchRows(apps, list, useMember);
      expect(rows.slice(0, 2).map((r) => [r.staff, r.name, r.dept, r.date, r.menu, r.amount])).toEqual([
        ['000123', '架空 太郎', '総務部人事G', '2026/11/05', 'スポーツクラブ利用', 3000],
        ['000456', '見本 花子', '経理部', '2026/11/12', '人間ドック補助', 10000],
      ]);
    }
  });

  it('Excel の職員一覧（2枚目のシート・ふりがな付き）を読む', async () => {
    const tables = await tablesFromBytes('職員一覧.xlsx', makeXlsx(EMPLOYEES_ROWS.map((r) => r.map((v) => v.replace(/^0+(?=\d)/, ''))), [['メモ'], ['架空のメモ']]));
    const d = detectHeader(tables, EMPLOYEE_FIELDS)!;
    expect(d.tableIndex).toBe(1);
    const list = toEmployees(tables[d.tableIndex], d.headerRow, d.mapping);
    // 数値のセルになった職員番号（123）も、先頭の 0 を無視して突き合わせられる
    expect(list.map((e) => [e.staff, e.name, e.dept])).toEqual([
      ['123', '架空 太郎', '総務部人事G'],
      ['456', '見本 花子', '経理部'],
    ]);
    const { useMember } = employees();
    const rows = matchRows(await applicationsFrom('a.csv', enc(APPLICATIONS_CSV)), list, useMember);
    expect(rows.map((r) => r.matched)).toEqual([true, true, false]);
  });

  it('保存したページ（1ファイル形式 .mhtml）の文字を戻す', () => {
    expect(decodeMhtml(enc('<td class=3D"a">=E7=94=B3=\r\n=E8=BE=BC</td>'))).toBe('<td class="a">申込</td>');
  });

  it('PDF は読まず、貼り付けを案内する', async () => {
    await expect(tablesFromBytes('a.pdf', enc('%PDF-1.4'))).rejects.toBeInstanceOf(ReadError);
  });
});

describe('突き合わせと書き出し', () => {
  it('職員一覧に会員番号の列があれば、それで突き合わせる', () => {
    const rows = [
      ['職員番号', '会員番号', '所属'],
      ['E01', 'M-100', '総務部人事G'],
    ];
    const d = detectHeader([rows], EMPLOYEE_FIELDS)!;
    expect(d.mapping.member).toBe(1);
    const out = matchRows([{ date: '2026/11/01', member: 'M100', name: '架空 三郎', menu: '旅行', amountText: '2000' }], toEmployees(rows, d.headerRow, d.mapping), true);
    expect(out[0]).toMatchObject({ staff: 'E01', dept: '総務部人事G', matched: true });
  });

  it('職員一覧にない会員番号は、確認が必要な行になる', async () => {
    const { list, useMember } = employees();
    const rows = matchRows(await applicationsFrom('a.csv', enc(APPLICATIONS_CSV)), list, useMember);
    expect(rows[2]).toMatchObject({ staff: '', dept: '', name: '試験 次郎', amount: 500, matched: false });
    expect(rows[2].notes[0]).toContain('999999');
  });

  it('金額・日付の書き方の違いをそろえる', () => {
    expect(parseAmount('¥１０,０００')).toBe(10000);
    expect(parseAmount('3,000円')).toBe(3000);
    expect(parseAmount('—')).toBeNull();
    expect(normalizeDate('2026年1月5日')).toBe('2026/01/05');
    expect(normalizeDate('2026-11-05 10:30')).toBe('2026/11/05');
    expect(normalizeDate('46331')).toBe('2026/11/05'); // Excel の日付
    expect(normalizeDate('不明')).toBeNull();
  });

  it('CSV は A〜F列の順で、先頭の 0 を残し、式にならないようにする', () => {
    const csv = toCsv([{ staff: '000123', name: '=架空', dept: '総務部人事G', date: '2026/11/05', menu: 'ジム, プール', amount: 3000, matched: true, notes: [] }]);
    expect(csv.startsWith('﻿職員番号,氏名,所属,申込日,メニュー名,補助金額\r\n')).toBe(true);
    expect(csv).toContain('"=""000123""",\'=架空,総務部人事G,2026/11/05,"ジム, プール",3000');
  });

  it('貼り付け用はタブ区切り・見出しなし', () => {
    const tsv = toTsv([{ staff: '1', name: '架空', dept: '総務', date: '2026/11/05', menu: 'a\tb', amount: null, matched: true, notes: [] }]);
    expect(tsv).toBe('1\t架空\t総務\t2026/11/05\ta b\t\r\n');
  });
});
