import { describe, expect, it } from 'vitest';
import { DAIEI_NEWS_URL, fetchDaiei, parseDaiei } from './daiei';
import { daieiHtml, fakeFetch } from './fixture';
import { MAX_ITEMS, READ_API } from './news';

const e = (title: string, url?: string, date = '2026/12/01') => ({ title, url, date });

describe('parseDaiei', () => {
  it('日付・種類・タイトル・リンクを取り出す', () => {
    const items = parseDaiei(daieiHtml());
    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({
      id: '/news/news_no811',
      date: '2026-12-11',
      category: 'INAC神戸',
      title: '包括連携協定締結のお知らせ',
      url: 'https://www.dinsgr.co.jp/news/news_no811/index',
    });
    expect(items[1]).toMatchObject({ date: '2026-12-02', category: 'お知らせ' });
  });

  it('同じ案内ページを指す別々の記事を、1件にまとめない', () => {
    const items = parseDaiei(daieiHtml([e('A市と協定', '/csr/info/'), e('B市と協定', '/csr/info/'), e('B市と協定', '/csr/info/')]));
    expect(items.map((i) => i.title)).toEqual(['A市と協定', 'B市と協定']);
    expect(items[0].url).toBe('https://www.dinsgr.co.jp/csr/info/');
  });

  it('ほかのサイトや危ないリンクは、リンクなしで表示する', () => {
    const items = parseDaiei(
      daieiHtml([e('外部', 'https://evil.example.com/news/1'), e('スクリプト', 'javascript:alert(1)'), e('http', 'http://www.dinsgr.co.jp/news/1'), e('リンクなし')]),
    );
    expect(items.map((i) => [i.title, i.url])).toEqual([['外部', ''], ['スクリプト', ''], ['http', ''], ['リンクなし', '']]);
  });

  it('件数の上限を守り、形の違うものでは止まらない', () => {
    expect(parseDaiei(daieiHtml(Array.from({ length: MAX_ITEMS + 5 }, (_, i) => e(`記事${i}`, `/news/news_no${i}/index`))))).toHaveLength(MAX_ITEMS);
    for (const s of ['', '{}', '<div class="newsList"><dl><dt>日付なし</dt><dd>x</dd><dt>2026/1/1</dt></dl></div>']) expect(parseDaiei(s)).toEqual([]);
  });
});

describe('fetchDaiei', () => {
  it('基盤の読み取り API でニュース一覧を読む', async () => {
    const f = fakeFetch(daieiHtml());
    const r = await fetchDaiei(f);
    expect(f.calls).toEqual([`${READ_API}?url=${encodeURIComponent(DAIEI_NEWS_URL)}`]);
    expect(r.items).toHaveLength(3);
  });

  it('読めなければ形式変更の可能性を知らせる', async () => {
    await expect(fetchDaiei(fakeFetch('<html></html>'))).rejects.toThrow('形式が変わった');
  });
});
