import { useCallback, useState } from 'react';
import type { Source } from './sources';
import type { NewsItem } from './news';
import { clearRead, loadRead, markRead, saveRead, unreadIds, type ReadState } from './storage';

type Props = { source: Source; fetchFn?: typeof fetch; now: () => Date };

const fmtDate = (d: string) => d.replace(/-/g, '/');
const fmtTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** 1社分の新着（確認ボタンと一覧）。読み込みの状態と既読の記録は会社ごとに持つ */
export default function NewsPanel({ source, fetchFn, now }: Props) {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [readState, setReadState] = useState<ReadState | null>(() => loadRead(source.storageKey));
  const [unread, setUnread] = useState<Set<string>>(new Set());
  const [fetchedAt, setFetchedAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await source.load(fetchFn ?? fetch);
      const ids = r.items.map((i) => i.id);
      const current = loadRead(source.storageKey);
      if (current) {
        setUnread(unreadIds(ids, current));
        setReadState(current);
      } else {
        // 初めて使うとき：今ある記事を既読にして、次回から新着を表示する
        const first = markRead(ids, null, now());
        saveRead(first, source.storageKey);
        setReadState(first);
        setUnread(new Set());
      }
      setItems(r.items);
      setFetchedAt(r.fetchedAt);
    } catch (e) {
      setError(e instanceof Error ? e.message : '読み取りに失敗しました。');
    } finally {
      setLoading(false);
    }
  }, [source, fetchFn, now]);

  const commit = (ids: string[]) => {
    const next = markRead(ids, readState, now());
    saveRead(next, source.storageKey);
    setReadState(next);
    setUnread((prev) => {
      const s = new Set(prev);
      ids.forEach((id) => s.delete(id));
      return s;
    });
  };

  const reset = () => {
    if (!window.confirm(`${source.label}の既読の記録を消しますか？（次に確認したときは、初めてと同じ扱いになります）`)) return;
    clearRead(source.storageKey);
    setReadState(null);
    setUnread(new Set());
  };

  const shown = onlyUnread ? items.filter((i) => unread.has(i.id)) : items;

  return (
    <>
      <section className="card summary" aria-live="polite">
        <div className="count">
          {loading && items.length === 0 ? (
            <span>読み込み中…</span>
          ) : !fetchedAt ? (
            <span>「新着を確認」を押すと、{source.siteName}の{source.listName}を読み込みます。</span>
          ) : (
            <>
              <span className="num">{unread.size}</span>
              <span>件の新着（未読）</span>
            </>
          )}
        </div>
        <p className="muted small">
          {fetchedAt && <>取得：{fmtTime(fetchedAt)}</>}
          {readState && <> ／ 前回の既読：{fmtTime(readState.checkedAt)}</>}
        </p>
        <div className="actions">
          <button type="button" onClick={() => void load()} disabled={loading}>
            {loading ? '読み込み中…' : '新着を確認'}
          </button>
          <button type="button" className="secondary" onClick={() => commit([...unread])} disabled={unread.size === 0}>
            すべて既読にする
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} />
          未読だけ表示
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>

      <section className="card">
        <h2>{source.siteName}の{source.listName}</h2>
        {fetchedAt && shown.length === 0 && !loading && (
          <p className="muted">{onlyUnread ? '未読の記事はありません。' : '記事がありません。'}</p>
        )}
        <ul className="news">
          {shown.map((n) => {
            const isNew = unread.has(n.id);
            return (
              <li key={n.id} className={isNew ? 'unread' : undefined}>
                <div className="meta">
                  <span>{fmtDate(n.date)}</span>
                  {n.category && <span className="cat">{n.category}</span>}
                  {isNew && <span className="badge">新着</span>}
                </div>
                {n.url ? (
                  <a href={n.url} target="_blank" rel="noopener noreferrer" onClick={() => isNew && commit([n.id])}>
                    {n.title}
                  </a>
                ) : (
                  <span className="title">{n.title}</span>
                )}
              </li>
            );
          })}
        </ul>
        <p className="muted small">
          元のページ：
          <a href={source.pageUrl} target="_blank" rel="noopener noreferrer">
            {source.siteName} {source.listName}
          </a>
        </p>
        <button type="button" className="link" onClick={reset}>
          既読の記録を消す
        </button>
      </section>
    </>
  );
}
