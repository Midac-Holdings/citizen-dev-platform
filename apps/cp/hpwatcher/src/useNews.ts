import { useCallback, useState } from 'react';
import type { Source } from './sources';
import type { NewsItem } from './news';
import { clearRead, loadRead, markRead, saveRead, unreadIds, type ReadState } from './storage';

/** 1社分の新着。読み込みの状態と既読の記録は会社ごとに持つ */
export function useNews(source: Source, fetchFn: typeof fetch | undefined, now: () => Date) {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [readState, setReadState] = useState<ReadState | null>(() => loadRead(source.storageKey));
  const [unread, setUnread] = useState<Set<string>>(new Set());
  const [fetchedAt, setFetchedAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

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
    clearRead(source.storageKey);
    setReadState(null);
    setUnread(new Set());
  };

  return { source, items, readState, unread, fetchedAt, loading, error, load, commit, reset };
}

export type NewsFeed = ReturnType<typeof useNews>;
