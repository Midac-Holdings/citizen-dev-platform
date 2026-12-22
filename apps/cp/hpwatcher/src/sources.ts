// 新着を見る会社の一覧
import { DAIEI_NEWS_URL, fetchDaiei } from './daiei';
import { DAISEKI_PAGE_URL, fetchDaiseki } from './daiseki';
import { fetchNews, NEWS_URL, type NewsResult } from './news';
import { STORAGE_KEY } from './storage';

export type Source = {
  key: string;
  label: string; // 切り替えボタンの名前
  siteName: string; // 文章の中での呼び方
  listName: string;
  pageUrl: string;
  storageKey: string; // 既読の記録は会社ごとに分ける
  load: (fetchFn: typeof fetch) => Promise<NewsResult>;
};

export const SOURCES: Source[] = [
  { key: 'midac', label: 'ミダック', siteName: '当社HP', listName: '新着情報', pageUrl: NEWS_URL, storageKey: STORAGE_KEY, load: fetchNews },
  { key: 'daiseki', label: 'ダイセキ', siteName: 'ダイセキHP', listName: 'ニュース', pageUrl: DAISEKI_PAGE_URL, storageKey: `${STORAGE_KEY}:daiseki`, load: fetchDaiseki },
  { key: 'daiei', label: '大栄環境', siteName: '大栄環境HP', listName: 'ニュース', pageUrl: DAIEI_NEWS_URL, storageKey: `${STORAGE_KEY}:daiei`, load: fetchDaiei },
];
