import { describe, expect, it } from 'vitest';
import { filterMemos, isWebAddress, loadMemos, saveMemos, sortMemos, tagsOf, toCsv, toExcelRow, today, type Memo } from './memos';

const memo = (over: Partial<Memo>): Memo => ({
  id: 'x', title: '見出し', source: '', content: '内容', checkedOn: '2026-12-01', tag: '', updatedAt: '2026-12-01T00:00:00.000Z', ...over,
});

describe('memos', () => {
  it('保存して読み込める。壊れたデータは空として扱う', () => {
    saveMemos([memo({ id: 'a' })]);
    expect(loadMemos().map((m) => m.id)).toEqual(['a']);
    localStorage.setItem('sgp-sgp:memos', '{壊れた');
    expect(loadMemos()).toEqual([]);
  });

  it('確認日の新しい順に並ぶ', () => {
    const list = [memo({ id: 'old', checkedOn: '2026-11-01' }), memo({ id: 'new', checkedOn: '2026-12-05' })];
    expect(sortMemos(list).map((m) => m.id)).toEqual(['new', 'old']);
  });

  it('キーワード（空白区切りはすべて）と分類でしぼれる', () => {
    const list = [
      memo({ id: '1', title: 'A会館 空き状況', tag: '施設予約', content: '12/10 午後 空き' }),
      memo({ id: '2', title: 'B会館 料金', tag: '料金', content: '1時間 1000円' }),
    ];
    expect(filterMemos(list, '会館 空き').map((m) => m.id)).toEqual(['1']);
    expect(filterMemos(list, '', '料金').map((m) => m.id)).toEqual(['2']);
    expect(filterMemos(list, '').length).toBe(2);
    expect(tagsOf(list)).toEqual(['施設予約', '料金'].sort((a, b) => a.localeCompare(b, 'ja')));
  });

  it('Excel 用の CSV とタブ区切りを作れる', () => {
    const m = memo({ title: 'A, "B"', content: '1行目\n2行目' });
    const csv = toCsv([m]);
    expect(csv.startsWith('﻿確認日,見出し,分類,取得元,内容\r\n')).toBe(true);
    expect(csv).toContain('"A, ""B"""');
    expect(csv).toContain('"1行目\n2行目"');
    expect(toExcelRow(m)).toBe('2026-12-01\tA, "B"\t\t\t1行目 2行目');
  });

  it('ページのアドレスかどうか判定できる', () => {
    expect(isWebAddress('https:' + '//example.jp/page')).toBe(true);
    expect(isWebAddress('○○会館のHP')).toBe(false);
    expect(isWebAddress('javascript:alert(1)')).toBe(false);
  });

  it('今日の日付を YYYY-MM-DD で返す', () => {
    expect(today(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
