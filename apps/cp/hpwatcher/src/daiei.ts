// 大栄環境のHP（www.dinsgr.co.jp/news/）のニュース一覧を、基盤の読み取り API 経由で読む（読むだけ）。
// 表示するのは日付・種類・タイトル・リンクだけ。本文や資料の中身は読まない。
import { MAX_ITEMS, readNews, squash, type NewsItem, type NewsResult } from './news';

export const DAIEI_NEWS_URL = 'https://www.dinsgr.co.jp/news/';

/** 大栄環境のHP内の https のリンクだけを使う。それ以外は null（リンクなし） */
function safeLink(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  try {
    const u = new URL(raw, DAIEI_NEWS_URL);
    return u.origin === new URL(DAIEI_NEWS_URL).origin ? u : null;
  } catch {
    return null;
  }
}

/** ニュース一覧の HTML（.newsList の dl > dt + dd）から、日付・種類・タイトル・リンクを取り出す */
export function parseDaiei(html: string): NewsItem[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const items: NewsItem[] = [];
  const seen = new Set<string>();
  for (const dt of Array.from(doc.querySelectorAll('.newsList dl > dt'))) {
    const dd = dt.nextElementSibling;
    const m = squash(dt.textContent).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
    if (!m || dd?.tagName !== 'DD') continue;
    const link = dd.querySelector('a[href]');
    const title = squash(link?.textContent) || squash(dd.textContent);
    if (!title) continue;
    const url = safeLink(link?.getAttribute('href'));
    const date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    // 複数の記事が同じ案内ページ（/csr/info/ など）を指すことがあるので、記事ごとのページ以外は日付とタイトルで見分ける
    const id = url && /^\/news\/./.test(url.pathname) ? url.pathname.replace(/\/(index)?$/, '') : `${date} ${title}`;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ id, date, category: squash(dt.querySelector('span')?.textContent), title, url: url?.href ?? '' });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

export const fetchDaiei = (fetchFn: typeof fetch = fetch): Promise<NewsResult> => readNews(fetchFn, DAIEI_NEWS_URL, parseDaiei);
