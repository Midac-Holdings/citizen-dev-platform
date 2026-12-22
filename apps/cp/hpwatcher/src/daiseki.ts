// ダイセキのHPのニュース一覧を、基盤の読み取り API 経由で読む（読むだけ）。
// ダイセキのHPのニュース欄は、配信サービス（www.xj-storage.jp）の一覧データを表示しているため、同じデータを読む。
// 表示するのは日付・種類・タイトル・リンクだけ。本文や資料の中身は読まない。
import { MAX_ITEMS, readNews, squash, type NewsItem, type NewsResult } from './news';

export const DAISEKI_PAGE_URL = 'https://www.daiseki.co.jp/news/';
export const DAISEKI_DATA_URL = 'https://www.xj-storage.jp/public-list/GetList2.aspx?company=AS03569&len=100&output=json';

// 書類の種類（disclosureCode）→ ダイセキのHPと同じ分類名。ここにないもの（英文資料など）は、HPと同じく表示しない
const CATEGORIES: [string, string][] = [
  ['適時開示', '0,5,6,8,9,13,24,25,28'],
  ['決算', '1,2,3,4,16,17,18,19,20,21'],
  ['PR情報', '14'],
  ['有報', '1120,1130,1140,1150,1160,1170'],
  ['IR資料', '34,90,91,92,93,95,96,97,98,101,102,103,104,109,110,111,112,113,114,115,116,117,118,119,120,1900'],
  ['株主総会', '1030,1040,1080,1090,1100,1135,1136,1180,1190,1200,1210,1220,1230,1235,1236,1240,1250,1260,1270,1280,1290,1300,1310,1320,1350,1360'],
  ['お知らせ', '200'],
];
const CATEGORY_BY_CODE = new Map(CATEGORIES.flatMap(([label, codes]) => codes.split(',').map((c) => [c, label] as const)));

const LINK_HOSTS = ['daiseki.co.jp', 'xj-storage.jp'];

/** ダイセキのHP・配信サービスの https のリンクだけを使う。それ以外は空文字（リンクなし） */
function safeLink(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const u = new URL(raw, DAISEKI_PAGE_URL);
    const ok = u.protocol === 'https:' && LINK_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
    return ok ? u.href : '';
  } catch {
    return '';
  }
}

type RawItem = { title?: unknown; publishDate?: unknown; disclosureCode?: unknown; files?: unknown };

/** 一覧データ（JSON）から、日付・種類・タイトル・リンクを取り出す */
export function parseDaiseki(body: string): NewsItem[] {
  let raw: unknown;
  try {
    raw = JSON.parse(body.replace(/^\uFEFF/, ''))?.items;
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const items: NewsItem[] = [];
  const seen = new Set<string>();
  for (const r of raw as (RawItem | null)[]) {
    const category = CATEGORY_BY_CODE.get(String(r?.disclosureCode));
    const m = String(r?.publishDate ?? '').match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
    const title = squash(typeof r?.title === 'string' ? r.title : '');
    if (!r || !category || !m || !title) continue;
    const files = (Array.isArray(r.files) ? r.files : []) as ({ type?: unknown; url?: unknown } | null)[];
    const file = files.find((f) => f?.type === 'PDF-GENERAL') ?? files.find((f) => f?.type === 'HTML-GENERAL');
    const url = safeLink(file?.url);
    const date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    const id = url || `${date} ${title}`;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ id, date, category, title, url });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

export const fetchDaiseki = (fetchFn: typeof fetch = fetch): Promise<NewsResult> => readNews(fetchFn, DAISEKI_DATA_URL, parseDaiseki);
