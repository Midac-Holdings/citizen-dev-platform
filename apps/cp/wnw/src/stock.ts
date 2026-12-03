// 当社（㈱ミダックホールディングス）・同業他社の株価と日経平均（日々の終値）を、
// Yahoo!ファイナンスの「時系列」ページから、基盤の読み取り API 経由で読む（読むだけ）。
// ブラウザから Yahoo!ファイナンスを直接読むことはできないので、必ず /api/read/cp-wnw を使う。

/** code：Yahoo!ファイナンスでの銘柄の番号（株は「証券コード.T」、日経平均は「998407.O」） */
export type Company = { code: string; name: string; short: string; label: string; own?: boolean };

/** 表示する会社・指数（先頭が当社） */
export const COMPANIES: Company[] = [
  { code: '6564.T', name: '㈱ミダックホールディングス', short: 'ミダック', label: '証券コード 6564', own: true },
  { code: '9336.T', name: '大栄環境㈱', short: '大栄環境', label: '証券コード 9336' },
  { code: '9793.T', name: '㈱ダイセキ', short: 'ダイセキ', label: '証券コード 9793' },
  { code: '9247.T', name: 'TREホールディングス㈱', short: 'TRE', label: '証券コード 9247' },
  { code: '998407.O', name: '日経平均株価', short: '日経平均', label: '指数' },
];

/** 日経平均の番号 */
export const NIKKEI = '998407.O';

export const quoteUrl = (code: string) => `https://finance.yahoo.co.jp/quote/${code}`;
export const historyUrl = (code: string) => `${quoteUrl(code)}/history`;
export const READ_API = '/api/read/cp-wnw';

/** 1ページに並ぶ行数（Yahoo!ファイナンスの時系列ページは 20 行ずつ） */
const PAGE_SIZE = 20;
/** 6か月分（約125営業日）を読むのに十分なページ数の上限 */
export const MAX_PAGES = 10;

export type PricePoint = { date: string; close: number }; // date: YYYY-MM-DD

export type PeriodKey = '1w' | '1m' | '6m';
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: '1w', label: '1週間' },
  { key: '1m', label: '1か月' },
  { key: '6m', label: '6か月' },
];

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 日本時間の「今日」（YYYY-MM-DD） */
export function todayJst(now: Date): string {
  const j = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return `${j.getUTCFullYear()}-${pad(j.getUTCMonth() + 1)}-${pad(j.getUTCDate())}`;
}

/** 期間の始まりの日（この日以降を表示する） */
export function periodStart(period: PeriodKey, today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  if (period === '1w') t.setDate(t.getDate() - 7);
  else if (period === '1m') t.setMonth(t.getMonth() - 1);
  else t.setMonth(t.getMonth() - 6);
  // 月末の日付ずれ（例：3/31 の1か月前）は、その月の末日にそろえる
  if (period !== '1w' && t.getDate() !== d) t.setDate(0);
  return ymd(t);
}

/** 期間内のデータだけを、古い順に並べて返す */
export function filterPeriod(points: PricePoint[], period: PeriodKey, today: string): PricePoint[] {
  const start = periodStart(period, today);
  return points.filter((p) => p.date > start).sort((a, b) => a.date.localeCompare(b.date));
}

/** 時系列ページの URL（6か月前〜今日、日足、page ページ目） */
export function historyPageUrl(code: string, today: string, page: number): string {
  const from = periodStart('6m', today).replace(/-/g, '');
  const to = today.replace(/-/g, '');
  return `${historyUrl(code)}?from=${from}&to=${to}&timeFrame=d&page=${page}`;
}

/** 「2026年12月2日」「2026/12/2」「2026-12-02」などを YYYY-MM-DD に */
export function parseDate(s: unknown): string | null {
  if (typeof s !== 'string') return null;
  const m = s.match(/(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})/);
  if (!m) return null;
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${m[1]}-${pad(mo)}-${pad(d)}`;
}

/** 「1,234」「1,234.5」などを数値に。読めなければ null */
export function parsePrice(s: unknown): number | null {
  if (typeof s === 'number') return Number.isFinite(s) && s > 0 ? s : null;
  if (typeof s !== 'string') return null;
  const t = s.replace(/[,，\s円]/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
}

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** ページに埋め込まれたデータ（window.__PRELOADED_STATE__ = {...}）から、日付と終値の組を探す */
function fromPreloadedState(doc: Document): PricePoint[] {
  for (const script of Array.from(doc.querySelectorAll('script'))) {
    const text = script.textContent ?? '';
    const i = text.indexOf('__PRELOADED_STATE__');
    if (i < 0) continue;
    const start = text.indexOf('{', i);
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) continue;
    let state: unknown;
    try {
      state = JSON.parse(text.slice(start, end + 1));
    } catch {
      continue;
    }
    const out: PricePoint[] = [];
    const walk = (v: unknown, depth: number) => {
      if (depth > 12 || v === null || typeof v !== 'object') return;
      if (Array.isArray(v)) {
        v.forEach((x) => walk(x, depth + 1));
        return;
      }
      const o = v as Record<string, unknown>;
      if ('closePrice' in o) {
        const date = parseDate(o.baseDatetime ?? o.date ?? o.datetime);
        const close = parsePrice(o.closePrice);
        if (date && close !== null) out.push({ date, close });
        return;
      }
      Object.values(o).forEach((x) => walk(x, depth + 1));
    };
    walk(state, 0);
    if (out.length) return out;
  }
  return [];
}

/** 表（日付・始値・高値・安値・終値・出来高・調整後終値）から、日付と終値を読む */
function fromTable(doc: Document): PricePoint[] {
  const out: PricePoint[] = [];
  for (const table of Array.from(doc.querySelectorAll('table'))) {
    const rows = Array.from(table.querySelectorAll('tr'));
    const header = rows.find((r) => r.querySelector('th') && /終値/.test(r.textContent ?? '') && /日付/.test(r.textContent ?? ''));
    if (!header) continue;
    const heads = Array.from(header.querySelectorAll('th, td')).map((c) => squash(c.textContent));
    const closeIdx = heads.findIndex((h) => /終値/.test(h) && !/調整/.test(h));
    const dateIdx = Math.max(0, heads.findIndex((h) => /日付/.test(h)));
    if (closeIdx < 0) continue;
    for (const row of rows) {
      if (row === header) continue;
      const cells = Array.from(row.querySelectorAll('th, td')).map((c) => squash(c.textContent));
      const date = parseDate(cells[dateIdx]);
      // 株式分割などのお知らせ行は、列の数が違うので読み飛ばす
      if (!date || cells.length !== heads.length) continue;
      const close = parsePrice(cells[closeIdx]);
      if (close !== null) out.push({ date, close });
    }
    if (out.length) return out;
  }
  return out;
}

/** 時系列ページの HTML から、日付と終値の一覧を取り出す（新しい順・重複なし） */
export function parseHistory(html: string): PricePoint[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const found = fromTable(doc);
  const list = found.length ? found : fromPreloadedState(doc);
  const byDate = new Map<string, PricePoint>();
  for (const p of list) if (!byDate.has(p.date)) byDate.set(p.date, p);
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** 基盤の読み取り API で1ページ分を読む */
export async function readPage(url: string, fetchFn: typeof fetch): Promise<{ body: string; fetchedAt: string }> {
  let res: Response;
  try {
    res = await fetchFn(`${READ_API}?url=${encodeURIComponent(url)}`);
  } catch {
    throw new Error('読み取りに失敗しました。通信状況を確認して、もう一度お試しください。');
  }
  let data: { body?: unknown; status?: number; fetchedAt?: string; error?: string } = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok || typeof data.body !== 'string') {
    throw new Error(data.error ?? `読み取りに失敗しました（HTTP ${res.status}）。`);
  }
  if (typeof data.status === 'number' && data.status >= 400) {
    throw new Error(`Yahoo!ファイナンスがエラーを返しました（HTTP ${data.status}）。`);
  }
  return { body: data.body, fetchedAt: data.fetchedAt ?? new Date().toISOString() };
}

export type History = {
  /** 新しい順 */
  points: PricePoint[];
  fetchedAt: string;
  /** 読んだページ数 */
  pages: number;
  /** これ以上古いデータがない（6か月前まで読み終えた） */
  complete: boolean;
};

/**
 * 指定の日（since）より前のデータが手に入るまで、時系列ページを順に読む。
 * すでに読んだ分（prev）があれば、その続きのページから読む。
 */
export async function loadHistory(opts: {
  code: string;
  since: string;
  today: string;
  prev?: History | null;
  fetchFn?: typeof fetch;
}): Promise<History> {
  const { code, since, today, fetchFn = fetch } = opts;
  const prev = opts.prev ?? null;
  const byDate = new Map<string, PricePoint>((prev?.points ?? []).map((p) => [p.date, p]));
  let pages = prev?.pages ?? 0;
  let complete = prev?.complete ?? false;
  let fetchedAt = prev?.fetchedAt ?? '';
  const oldest = () => [...byDate.keys()].sort()[0];

  while (!complete && pages < MAX_PAGES && (byDate.size === 0 || oldest() > since)) {
    const page = pages + 1;
    const r = await readPage(historyPageUrl(code, today, page), fetchFn);
    const rows = parseHistory(r.body);
    pages = page;
    if (page === 1) fetchedAt = r.fetchedAt;
    if (rows.length === 0 && page === 1) {
      throw new Error('株価を読み取れませんでした（Yahoo!ファイナンスのページの形式が変わった可能性があります）。');
    }
    const before = byDate.size;
    for (const p of rows) if (!byDate.has(p.date)) byDate.set(p.date, p);
    // 新しい行が増えない・1ページに満たない → これ以上は古いデータがない
    if (byDate.size === before || rows.length < PAGE_SIZE) complete = true;
  }
  if (pages >= MAX_PAGES) complete = true;
  const points = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
  return { points, fetchedAt, pages, complete };
}
