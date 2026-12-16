import { describe, expect, it } from 'vitest';
import { commentKind, designFileName, formatTime, recentMonths } from './store';

describe('store の道具', () => {
  it('直近の月（日本時間）を新しい順に', () => {
    // 2027-01-01 00:30（日本時間）＝ 2026-12-31 15:30 UTC
    expect(recentMonths(Date.UTC(2026, 11, 31, 15, 30), 3)).toEqual(['2027-01', '2026-12', '2026-11']);
    expect(recentMonths(Date.UTC(2026, 11, 16), 12)).toHaveLength(12);
  });

  it('コメントの種類名は、保存先で使える形（英小文字・数字・ハイフン、32文字まで）', () => {
    const k = commentKind('designs/2026/12/16/093000_a1b2c3_A案.html');
    expect(k).toBe('c-20261216093000-a1b2c3');
    expect(commentKind('local-mabc12xyz')).toMatch(/^[a-z][a-z0-9-]{0,31}$/);
  });

  it('案の名前からファイル名を作る', () => {
    expect(designFileName('A案（青系）')).toBe('A案（青系）.html');
    expect(designFileName('top.html')).toBe('top.html');
    expect(designFileName('  ')).toBe('デザイン案.html');
    expect(designFileName('a/b:c')).toBe('a_b_c.html');
  });

  it('時刻は日本時間で表示', () => {
    expect(formatTime('2026-12-16T00:30:00.000Z')).toBe('12/16 09:30');
    expect(formatTime('x')).toBe('');
  });
});
