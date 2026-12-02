import type { CSSProperties } from 'react';
import type { AppEntry } from '../data/apps';
import { iconThemeFor } from '../lib/iconTheme';
import { resolveLaunch } from '../lib/launch';
import type { Ranking } from '../ranking/loadRanking';

interface Props {
  ranking: Ranking;
  /** この人に見えるアプリ（見えないアプリはランキングにも出さない） */
  apps: readonly AppEntry[];
  colorIndex: ReadonlyMap<string, number>;
  demo?: boolean;
  limit?: number;
}

export function RankingSection({ ranking, apps, colorIndex, demo = false, limit = 5 }: Props) {
  const byPath = new Map(apps.map((app) => [app.path, app]));
  const rows = ranking.items
    .filter((item) => item.count > 0 && byPath.has(item.path))
    .slice(0, limit)
    .map((item) => ({ ...item, app: byPath.get(item.path)! }));
  if (rows.length === 0) return null;

  // 同じ回数は同じ順位
  let rank = 0;
  let prev = -1;
  const ranked = rows.map((row, i) => {
    if (row.count !== prev) rank = i + 1;
    prev = row.count;
    return { ...row, rank };
  });
  const max = ranked[0].count;

  return (
    <section id="ranking-panel" className="ranking" aria-labelledby="ranking-title">
      <div className="ranking__head">
        <h2 id="ranking-title" className="ranking__title">
          <span aria-hidden="true">🏆</span> 人気アプリランキング
        </h2>
        <p className="ranking__note">
          過去{ranking.days}日の利用回数{demo ? '（デモ用の数字）' : ''}
        </p>
      </div>
      <ol className="ranking__list">
        {ranked.map(({ app, count, rank: r }) => {
          const theme = iconThemeFor(colorIndex.get(app.id) ?? 0);
          const style = { '--icon-from': theme.from, '--icon-to': theme.to, '--bar': `${Math.max(6, (count / max) * 100)}%` } as CSSProperties;
          const launch = resolveLaunch(app);
          const body = (
            <>
              <span className={`ranking__rank ranking__rank--${Math.min(r, 4)}`}>
                {r}
                <span className="visually-hidden">位</span>
              </span>
              <span className="ranking__icon" aria-hidden="true">
                <span className="app-card__glyph">{app.icon}</span>
              </span>
              <span className="ranking__main">
                <span className="ranking__name">{app.name}</span>
                <span className="ranking__bar" aria-hidden="true" />
              </span>
              <span className="ranking__count">
                {count.toLocaleString('ja-JP')}
                <small>回</small>
              </span>
            </>
          );
          return (
            <li key={app.id} className="ranking__item" style={style}>
              {launch.openable ? (
                <a className="ranking__row" href={launch.url}>{body}</a>
              ) : (
                <span className="ranking__row">{body}</span>
              )}
            </li>
          );
        })}
      </ol>
      <p className="ranking__hint">同じ人が同じ日に同じアプリを何度開いても1回と数えます。</p>
    </section>
  );
}
