import type { CSSProperties } from 'react';
import type { NewsFeed } from './useNews';

type Props = { feeds: NewsFeed[]; active: string; onSelect: (key: string) => void };

// 中央に集まる粒の位置（角度・距離・開始のずれ）。毎回同じ並びになるように計算で決める
const PARTICLES = Array.from({ length: 36 }, (_, i) => ({
  angle: (i * 137.5) % 360,
  distance: 130 + ((i * 53) % 150),
  delay: -((i * 0.37) % 6),
  width: 3 + ((i * 7) % 16),
}));

function statusOf(f: NewsFeed): string {
  if (f.loading) return '収集中…';
  if (f.error) return '読み取り失敗';
  if (!f.fetchedAt) return '未確認';
  return f.unread.size > 0 ? `新着 ${f.unread.size}件` : '新着なし';
}

/** トップの図：3社の情報が中央に集まる様子。会社の切り替えと、合計の件数を兼ねる */
export default function Hub({ feeds, active, onSelect }: Props) {
  const loading = feeds.some((f) => f.loading);
  const done = feeds.filter((f) => f.fetchedAt);
  const failed = feeds.filter((f) => f.error);
  const total = done.reduce((n, f) => n + f.unread.size, 0);
  const collected = done.reduce((n, f) => n + f.items.length, 0);

  return (
    <section className={`hub${loading ? ' is-loading' : ''}`} aria-label="新着の集まり具合">
      <div className="stage">
        <div className="particles" aria-hidden="true">
          {PARTICLES.map((p, i) => (
            <i
              key={i}
              style={{ '--a': `${p.angle}deg`, '--d': `${p.distance}px`, '--w': `${p.width}px`, animationDelay: `${p.delay}s` } as CSSProperties}
            />
          ))}
        </div>
        <svg className="streams" viewBox="0 0 600 300" preserveAspectRatio="none" aria-hidden="true">
          {feeds.map((f, i) => {
            const x = (600 / feeds.length) * (i + 0.5);
            const d = `M ${x} 300 C ${x} 215, 300 235, 300 135`;
            return (
              <g key={f.source.key} className={f.loading ? 'busy' : f.unread.size > 0 ? 'has-new' : undefined}>
                <path className="line" d={d} />
                <path className="flow" d={d} />
              </g>
            );
          })}
        </svg>
        <div className="core" role="status">
          {loading ? (
            <strong className="core-word">収集中</strong>
          ) : done.length === 0 ? (
            <strong className="core-word">{failed.length > 0 ? '取得できず' : '待機中'}</strong>
          ) : (
            <>
              <strong>{`${total}件`}</strong>
              <span>新着の合計</span>
            </>
          )}
        </div>
      </div>

      <div className="switch" role="group" aria-label="見る会社">
        {feeds.map((f) => (
          <button
            key={f.source.key}
            type="button"
            aria-label={f.source.label}
            aria-describedby={`status-${f.source.key}`}
            aria-pressed={active === f.source.key}
            onClick={() => onSelect(f.source.key)}
          >
            <span className="node-name">{f.source.label}</span>
            <span id={`status-${f.source.key}`} className={`node-status${f.error ? ' ng' : f.unread.size > 0 ? ' has-new' : ''}`}>
              {statusOf(f)}
            </span>
          </button>
        ))}
      </div>

      <button type="button" className="gather" disabled={loading} onClick={() => feeds.forEach((f) => void f.load())}>
        {loading ? '集めています…' : `${feeds.length}社の新着をまとめて集める`}
      </button>
      {!loading && collected > 0 && (
        <p className="muted small collected">{`${done.length}社から${collected}件の記事を集めました`}</p>
      )}
    </section>
  );
}
