import { useMemo, useState, type PointerEvent } from 'react';
import { niceTicks } from './Chart';
import type { Comparison } from './compare';

// 比較モードの折れ線グラフ（騰落率 %）。線の右端に名前を付け、日経平均は灰色の点線で重ねる。

export type SeriesStyle = { code: string; name: string; color: string; dashed?: boolean };

const W = 360;
const H = 240;
const PAD = { top: 12, right: 64, bottom: 26, left: 40 };

const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(1)}%`;
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export default function CompareChart({ data, styles }: { data: Comparison; styles: SeriesStyle[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const { dates, series } = data;
  const n = dates.length;
  const styleOf = (code: string) => styles.find((s) => s.code === code)!;

  const geo = useMemo(() => {
    const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
    const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const iw = W - PAD.left - PAD.right;
    const ih = H - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * ih;
    const paths = series.map((s) => {
      let d = '';
      let pen = false;
      s.values.forEach((v, i) => {
        if (v === null) return; // 休場などで値がない日は、前後をつなぐ
        d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
        pen = true;
      });
      return d.trim();
    });
    // 右端の名前ラベル：重ならないように、上から順に少なくとも 14px あける
    const ends = series
      .map((s, k) => {
        let i = s.values.length - 1;
        while (i >= 0 && s.values[i] === null) i--;
        return i < 0 ? null : { k, y: y(s.values[i]!), v: s.values[i]! };
      })
      .filter((e): e is { k: number; y: number; v: number } => e !== null)
      .sort((a, b) => a.y - b.y);
    for (let j = 1; j < ends.length; j++) if (ends[j].y - ends[j - 1].y < 14) ends[j].y = ends[j - 1].y + 14;
    const overflow = ends.length ? ends[ends.length - 1].y - (H - PAD.bottom) : 0;
    if (overflow > 0) ends.forEach((e) => (e.y -= overflow));
    const every = Math.max(1, Math.ceil(n / 4));
    const xLabels = dates.map((d, i) => ({ i, d })).filter(({ i }) => i % every === 0 || i === n - 1);
    if (xLabels.length >= 2 && xLabels[xLabels.length - 1].i - xLabels[xLabels.length - 2].i < every * 0.8) xLabels.splice(-2, 1);
    return { ticks, x, y, paths, ends, xLabels };
  }, [series, dates, n]);

  if (n === 0) return null;

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width === 0) return;
    const i = n === 1 ? 0 : Math.round(((e.clientX - r.left) / r.width) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const hx = hover !== null ? geo.x(hover) : 0;

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`騰落率の比較グラフ（${dates[0]} 〜 ${dates[n - 1]}）`}>
        {geo.ticks.map((t) => (
          <g key={t}>
            <line className={t === 0 ? 'zero' : 'grid'} x1={PAD.left} x2={W - PAD.right} y1={geo.y(t)} y2={geo.y(t)} />
            <text className="axis" x={PAD.left - 6} y={geo.y(t)} textAnchor="end" dominantBaseline="middle">
              {t === 0 ? '0%' : `${t > 0 ? '+' : '−'}${Math.abs(t)}%`}
            </text>
          </g>
        ))}
        {geo.xLabels.map(({ i, d }) => (
          <text key={d} className="axis" x={geo.x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>
            {md(d)}
          </text>
        ))}
        {/* 日経平均（点線）を先に描き、会社の線を上に重ねる */}
        {series
          .map((s, k) => ({ s, k }))
          .sort((a, b) => Number(!!styleOf(b.s.code).dashed) - Number(!!styleOf(a.s.code).dashed))
          .map(({ s, k }) => {
            const st = styleOf(s.code);
            return <path key={s.code} className={`sline${st.dashed ? ' ref' : ''}`} d={geo.paths[k]} stroke={st.color} />;
          })}
        {geo.ends.map((e) => {
          const st = styleOf(series[e.k].code);
          return (
            <text key={series[e.k].code} className="endlabel" x={W - PAD.right + 6} y={e.y} dominantBaseline="middle">
              {st.name}
            </text>
          );
        })}
        {hover !== null && <line className="cross" x1={hx} x2={hx} y1={PAD.top} y2={H - PAD.bottom} pointerEvents="none" />}
        {hover !== null &&
          series.map((s) => {
            const v = s.values[hover];
            return v === null ? null : (
              <circle key={s.code} className="dot" cx={hx} cy={geo.y(v)} r={4} fill={styleOf(s.code).color} pointerEvents="none" />
            );
          })}
        <rect
          x={PAD.left}
          y={PAD.top}
          width={W - PAD.left - PAD.right}
          height={H - PAD.top - PAD.bottom}
          fill="transparent"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${(hx / W) * 100}%` }} data-side={hx > W / 2 ? 'left' : 'right'}>
          <span>{dates[hover].replace(/-/g, '/')}</span>
          {series.map((s) => {
            const v = s.values[hover];
            const st = styleOf(s.code);
            return (
              <span key={s.code} className="tiprow">
                <i className={`key${st.dashed ? ' ref' : ''}`} style={{ borderColor: st.color }} />
                {st.name} <strong>{v === null ? '−' : pct(v)}</strong>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
