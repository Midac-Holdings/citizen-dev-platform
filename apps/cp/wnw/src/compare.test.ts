import { describe, expect, it } from 'vitest';
import { buildComparison } from './compare';

const TODAY = '2026-12-03';

describe('騰落率の比較', () => {
  it('期間の最初の日を 0% として、日付をそろえる', () => {
    const a = [
      { date: '2026-12-03', close: 1100 },
      { date: '2026-12-02', close: 1050 },
      { date: '2026-12-01', close: 1000 },
      { date: '2026-11-20', close: 500 }, // 1週間の外
    ];
    const n = [
      { date: '2026-12-03', close: 49000 },
      { date: '2026-12-01', close: 50000 }, // 12/2 のデータがない
    ];
    const r = buildComparison([{ code: 'A', points: a }, { code: 'N', points: n }], '1w', TODAY);
    expect(r.dates).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(r.series[0]).toEqual({ code: 'A', values: [0, 5, 10], change: 10, lastClose: 1100 });
    expect(r.series[1]).toEqual({ code: 'N', values: [0, null, -2], change: -2, lastClose: 49000 });
  });
  it('データがなければ空', () => {
    const r = buildComparison([{ code: 'A', points: [] }], '1m', TODAY);
    expect(r.dates).toEqual([]);
    expect(r.series[0].change).toBeNull();
  });
});
