import { useEffect, useMemo, useState } from 'react';
import { APP_CATEGORIES, portalApps, type AppEntry } from './data/apps';
import { filterVisibleApps } from './access/policy';
import { demoViewers } from './viewer/demoViewers';
import type { ViewerState } from './viewer/loadViewer';
import { filterApps, type CategoryFilter } from './lib/filterApps';
import { DemoNotice } from './components/DemoNotice';
import { ViewerSwitcher } from './components/ViewerSwitcher';
import { SearchControls } from './components/SearchControls';
import { AppCard } from './components/AppCard';
import { BrandBar } from './components/BrandBar';
import { RankingSection } from './components/RankingSection';
import type { Ranking } from './ranking/loadRanking';
import type { AppStatus } from './lib/appStatus';

interface Props {
  apps?: readonly AppEntry[];
  loadViewer: () => Promise<ViewerState>;
  /** 人気ランキング（利用回数）。数える仕組みがない環境では null */
  loadRanking?: () => Promise<Ranking | null>;
  /** アーカイブしたアプリ（App Service だけ）。カードを出さない */
  loadAppStatus?: () => Promise<AppStatus | null>;
}

const noRanking = () => Promise.resolve(null);

export default function App({ apps: allApps = portalApps, loadViewer, loadRanking = noRanking, loadAppStatus = noRanking }: Props) {
  const [archived, setArchived] = useState<ReadonlySet<string>>(new Set());
  const apps = useMemo(() => allApps.filter((a) => !archived.has(a.id)), [allApps, archived]);
  const [state, setState] = useState<ViewerState | null>(null);
  const [demoViewerId, setDemoViewerId] = useState(demoViewers[0].id);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [ranking, setRanking] = useState<Ranking | null>(null);
  // 開いたままだとアプリ一覧が下に押し出され、絞り込んでも変わらないように見えるので、絞り込み・検索をしたら閉じる
  const [rankingOpen, setRankingOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    loadViewer().then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, [loadViewer]);

  // 人気ランキングは、利用回数を数えている App Service（本番・プレビュー2）とローカルのデモだけ
  const rankingAvailable = state?.mode === 'demo' || (state?.mode === 'swa' && state.host === 'appservice');
  useEffect(() => {
    if (!rankingAvailable) return;
    let alive = true;
    loadRanking().then((r) => alive && setRanking(r));
    return () => {
      alive = false;
    };
  }, [loadRanking, rankingAvailable]);

  useEffect(() => {
    if (!rankingAvailable || state?.mode === 'demo') return;
    let alive = true;
    loadAppStatus().then((s) => alive && s && setArchived(new Set(s.archived.map((a) => a.id))));
    return () => {
      alive = false;
    };
  }, [loadAppStatus, rankingAvailable, state?.mode]);

  const viewer =
    state?.mode === 'swa'
      ? state.viewer
      : state?.mode === 'demo'
        ? (demoViewers.find((v) => v.id === demoViewerId) ?? demoViewers[0])
        : null;

  const visibleApps = useMemo(() => (viewer ? filterVisibleApps(apps, viewer) : []), [apps, viewer]);
  const categories = APP_CATEGORIES.filter((c) => visibleApps.some((app) => app.category === c));
  // 利用者を切り替えて選択中カテゴリが無くなった場合は「すべて」に戻す
  const activeCategory = category !== 'all' && !categories.includes(category) ? 'all' : category;
  // アイコン色は全アプリでの並び順で決める（絞り込んでも色が変わらない）
  const colorIndex = useMemo(() => new Map(apps.map((app, i) => [app.id, i])), [apps]);
  const shownApps = filterApps(visibleApps, { query, category: activeCategory });

  return (
    <div className="page">
      {state && state.mode !== 'error' && <DemoNotice mode={state.mode} />}
      <BrandBar>
        {state?.mode === 'swa' && (
          <p className="signed-in">
            <span className="signed-in__name">ログイン中：<strong>{state.viewer.displayName}</strong></span>
            {state.viewer.roles.includes('portal_admin') && (
              <a className="admin-link" href="/admin/">管理画面</a>
            )}
            <a className="signed-in__logout" href="/.auth/logout">ログアウト</a>
          </p>
        )}
      </BrandBar>
      <header className="hero">
        <div className="hero__inner">
          <p className="hero__eyebrow">Midac Holdings · Citizen Apps</p>
          <h1 className="hero__title">Midac市民アプリポータル</h1>
          <p className="hero__lead">社内のアプリをまとめて探せる入口です。</p>
          {state?.mode === 'demo' && (
            <ViewerSwitcher viewers={demoViewers} currentId={demoViewerId} onChange={setDemoViewerId} />
          )}
          <div className="hero__actions">
            <a className="create-button" href="/create/">＋ アプリを作る</a>
            <a className="create-button create-button--update" href="/update/">↻ 既存アプリをアップデートする</a>
          </div>
        </div>
      </header>

      <main className="main">
        {state === null && <p className="empty">読み込み中…</p>}
        {state?.mode === 'error' && (
          <p className="empty" role="alert">{state.message}</p>
        )}
        {viewer && (
          <>
            <SearchControls
              query={query}
              onQueryChange={(q) => {
                setQuery(q);
                setRankingOpen(false);
              }}
              categories={categories}
              category={activeCategory}
              onCategoryChange={(c) => {
                setCategory(c);
                setRankingOpen(false);
              }}
              extraChip={
                ranking && (
                  <button
                    type="button"
                    className={rankingOpen ? 'chip chip--ranking is-open' : 'chip chip--ranking'}
                    aria-expanded={rankingOpen}
                    aria-controls="ranking-panel"
                    onClick={() => setRankingOpen((open) => !open)}
                  >
                    <span aria-hidden="true">🏆</span>人気アプリランキング
                    <span className="chip__caret" aria-hidden="true">▾</span>
                  </button>
                )
              }
            />
            {ranking && rankingOpen && (
              <RankingSection
                ranking={ranking}
                apps={visibleApps}
                colorIndex={colorIndex}
                demo={state?.mode === 'demo'}
              />
            )}
            <p className="result-count" aria-live="polite">
              {viewer.displayName}として表示中：{shownApps.length}件
            </p>
            {shownApps.length > 0 ? (
              <ul className="app-grid" aria-label="アプリ一覧">
                {shownApps.map((app) => (
                  <li key={app.id}>
                    <AppCard app={app} colorIndex={colorIndex.get(app.id) ?? 0} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">条件に合うアプリが見つかりません。</p>
            )}
          </>
        )}
      </main>

      <footer className="footer">
        市民開発基盤APP。アプリの公開は、GitHubでの承認（プルリクエスト）を経て自動で行われます。
      </footer>
    </div>
  );
}
