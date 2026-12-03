import { useMemo, useState, type PointerEvent } from 'react';
import type { PricePoint } from './stock';

// 終値の折れ線グラフ（外部のライブラリは使わず、SVG で描く）。points は古い順。

const W = 360;
const H = 220;
const PAD = { top: 12, right: 10, bottom: 26, left: 44 };

const yen = (n: number) => n.toLocaleString('ja-JP', { maximumFractionDigits: 1 });
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 見やすい目盛り（1・2・5 の倍数）を作る */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const d = Math.max(1, Math.abs(min) * 0.02);
    min -= d;
    max += d;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? 10 * mag;
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

export default function Chart({ points }: { points: PricePoint[] }) {
  const [hover, setHover] = useState<number | null>(null);

  const geo = useMemo(() => {
    const closes = points.map((p) => p.close);
    const ticks = niceTicks(Math.min(...closes), Math.max(...closes));
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const iw = W - PAD.left - PAD.right;
    const ih = H - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * ih;
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.close).toFixed(1)}`).join(' ');
    // 日付の目盛りは5つ程度に間引く
    const every = Math.max(1, Math.ceil(points.length / 4));
    const xLabels = points.map((p, i) => ({ i, d: p.date })).filter(({ i }) => i % every === 0 || i === points.length - 1);
    if (xLabels.length >= 2 && xLabels[xLabels.length - 1].i - xLabels[xLabels.length - 2].i < every * 0.8) xLabels.splice(-2, 1);
    return { ticks, x, y, path, xLabels };
  }, [points]);

  if (points.length === 0) return null;

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width === 0) return;
    const px = ((e.clientX - r.left) / r.width) * (W - PAD.left - PAD.right);
    const i = points.length === 1 ? 0 : Math.round((px / (W - PAD.left - PAD.right)) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, i)));
  };

  const last = points.length - 1;
  const h = hover !== null ? points[hover] : null;
  const hx = hover !== null ? geo.x(hover) : 0;

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`終値の折れ線グラフ（${points[0].date} 〜 ${points[last].date}）`}>
        {geo.ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={geo.y(t)} y2={geo.y(t)} />
            <text className="axis" x={PAD.left - 8} y={geo.y(t)} textAnchor="end" dominantBaseline="middle">
              {yen(t)}
            </text>
          </g>
        ))}
        {geo.xLabels.map(({ i, d }) => (
          <text key={d} className="axis" x={geo.x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}>
            {md(d)}
          </text>
        ))}
        <path className="line" d={geo.path} />
        {points.length <= 31 &&
          points.map((p, i) => <circle key={p.date} className="dot" cx={geo.x(i)} cy={geo.y(p.close)} r={3} />)}
        <circle className="dot end" cx={geo.x(last)} cy={geo.y(points[last].close)} r={4.5} />
        {h && (
          <g pointerEvents="none">
            <line className="cross" x1={hx} x2={hx} y1={PAD.top} y2={H - PAD.bottom} />
            <circle className="dot hover" cx={hx} cy={geo.y(h.close)} r={5} />
          </g>
        )}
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
      {h && (
        <div className="tip" style={{ left: `${(hx / W) * 100}%` }} data-side={hx > W / 2 ? 'left' : 'right'}>
          <span>{h.date.replace(/-/g, '/')}</span>
          <strong>{yen(h.close)} 円</strong>
        </div>
      )}
    </div>
  );
}
