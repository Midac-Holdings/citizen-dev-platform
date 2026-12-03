// 比較モード：会社ごとに株価の水準が違う（日経平均は数万円）ので、
// 期間の最初の日の終値を 0% として、そこから何 % 動いたか（騰落率）にそろえて比べる。
import { filterPeriod, type PeriodKey, type PricePoint } from './stock';

export type CompareSeries = {
  code: string;
  /** dates と同じ並びの騰落率（%）。その日のデータがなければ null */
  values: (number | null)[];
  /** 期間の最後の騰落率（%） */
  change: number | null;
  /** 期間の最後の終値 */
  lastClose: number | null;
};

export type Comparison = { dates: string[]; series: CompareSeries[] };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildComparison(input: { code: string; points: PricePoint[] }[], period: PeriodKey, today: string): Comparison {
  const perCode = input.map((s) => ({ code: s.code, pts: filterPeriod(s.points, period, today) }));
  const dates = [...new Set(perCode.flatMap((s) => s.pts.map((p) => p.date)))].sort();
  const series = perCode.map(({ code, pts }) => {
    const base = pts[0]?.close;
    const byDate = new Map(pts.map((p) => [p.date, p.close]));
    const values = dates.map((d) => {
      const c = byDate.get(d);
      return c === undefined || !base ? null : round2((c / base - 1) * 100);
    });
    const last = pts[pts.length - 1];
    return { code, values, change: last && base ? round2((last.close / base - 1) * 100) : null, lastClose: last?.close ?? null };
  });
  return { dates, series };
}
