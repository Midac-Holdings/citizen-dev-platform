// テスト用：当社HP（www.midac.jp/news/）の新着情報一覧と同じ形の HTML
type Entry = { id: string; date: string; title: string; category?: string };

const li = (e: Entry) =>
  `<li><div class="hd"><span class="day">${e.date}</span><span class="icon">${e.category ?? 'お知らせ'}</span></div>` +
  `<a href="/news/${e.id}.html" class="u-link1"><span class="u-linktxt">${e.title}</span></a></li>`;

export const BASE_ENTRIES: Entry[] = [
  { id: '20261116_0350', date: '2026.11.16', title: '電子メールの送受信障害回復について' },
  { id: '20261105_0347', date: '2026.11.5', title: '展示会出展のお知らせ', category: 'イベント' },
  { id: '20261020_0340', date: '2026.10.20', title: '決算説明資料を掲載しました', category: 'IR' },
];

export const newsHtml = (entries: Entry[] = BASE_ENTRIES, extra = '') =>
  `<ul class="l-pankz"><li><a href="/">TOP</a></li></ul><ul class="u-listNews">${entries.map(li).join('')}${extra}</ul>`;

/** 読み取り API の応答を返す fetch の代わり */
export const fakeFetch = (html: string | (() => string)) => {
  const calls: string[] = [];
  const fn = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    const body = typeof html === 'function' ? html() : html;
    return new Response(
      JSON.stringify({ url: 'https://www.midac.jp/news/', status: 200, body, fetchedAt: '2026-11-18T01:00:00.000Z', cached: false }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;
  return Object.assign(fn, { calls });
};

// テスト用：ダイセキのニュース一覧データ（JSON）と同じ形
export type DaisekiEntry = { title: string; date: string; code: string; url?: string; type?: string };

export const DAISEKI_ENTRIES: DaisekiEntry[] = [
  { title: '事業譲渡契約締結に関するお知らせ', date: '2026/11/30 15:30:00', code: '14', url: 'https://www.xj-storage.jp/x/c.pdf' },
  { title: '第２四半期決算短信', date: '2026/10/5 15:30:00', code: '4', url: 'https://www.xj-storage.jp/x/b.pdf' },
  { title: 'English material', date: '2026/10/05 15:30:00', code: '15', url: 'https://www.xj-storage.jp/x/a.pdf' },
];

export const daisekiJson = (entries: DaisekiEntry[] = DAISEKI_ENTRIES) =>
  JSON.stringify({
    items: entries.map((e) => ({
      title: e.title,
      publishDate: e.date,
      disclosureCode: e.code,
      files: e.url ? [{ type: e.type ?? 'PDF-GENERAL', url: e.url }] : [],
    })),
  });

// テスト用：大栄環境のニュース一覧（www.dinsgr.co.jp/news/）と同じ形の HTML
export type DaieiEntry = { title: string; date: string; category?: string; url?: string };

export const DAIEI_ENTRIES: DaieiEntry[] = [
  { title: '包括連携協定締結のお知らせ', date: '2026/12/11', category: 'INAC神戸', url: 'https://www.dinsgr.co.jp/news/news_no811/index' },
  { title: '環境セミナー開催のお知らせ', date: '2026/12/2', url: 'https://www.dinsgr.co.jp/news/news_no799/' },
  { title: '休業日のお知らせ', date: '2026/03/02', url: 'https://www.dinsgr.co.jp/news/pdf/release20260302.pdf' },
];

export const daieiHtml = (entries: DaieiEntry[] = DAIEI_ENTRIES) =>
  `<div class="newsList">${entries
    .map(
      (e) =>
        `<dl>\n<dt>${e.date}<span class="news">${e.category ?? 'お知らせ'}</span></dt>\n<dd>\n` +
        `${e.url ? `<a href="${e.url}">${e.title}</a>` : e.title}</dd>\n</dl>`,
    )
    .join('')}</div>`;
