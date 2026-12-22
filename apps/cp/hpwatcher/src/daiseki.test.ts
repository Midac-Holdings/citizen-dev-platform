import { describe, expect, it } from 'vitest';
import { DAISEKI_DATA_URL, fetchDaiseki, parseDaiseki } from './daiseki';
import { daisekiJson, fakeFetch } from './fixture';
import { READ_API } from './news';

describe('parseDaiseki', () => {
  it('日付・種類・タイトル・リンクを取り出し、HPに出ない種類（英文資料）は除く', () => {
    const items = parseDaiseki(daisekiJson());
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      id: 'https://www.xj-storage.jp/x/c.pdf',
      date: '2026-11-30',
      category: 'PR情報',
      title: '事業譲渡契約締結に関するお知らせ',
      url: 'https://www.xj-storage.jp/x/c.pdf',
    });
    expect(items[1]).toMatchObject({ date: '2026-10-05', category: '決算' });
  });

  it('資料の置き場所のリンクは使い、知らないサイトや危ないリンクは使わない', () => {
    const e = (title: string, url?: string) => ({ title, url, date: '2026/12/01 00:00:00', code: '200' });
    const items = parseDaiseki(
      daisekiJson([
        e('資料', 'https://contents.xj-storage.jp/x/1.pdf'),
        e('外部', 'https://evil.example.com/1.pdf'),
        e('にせもの', 'https://evilxj-storage.jp/1.pdf'),
        e('スクリプト', 'javascript:alert(1)'),
        e('リンクなし'),
      ]),
    );
    expect(items.map((i) => i.url)).toEqual(['https://contents.xj-storage.jp/x/1.pdf', '', '', '', '']);
    expect(new Set(items.map((i) => i.id)).size).toBe(5);
  });

  it('壊れたデータでも止まらない', () => {
    for (const s of ['', '<html>', 'null', '{}', '{"items":[null,{},{"title":1,"files":[null]}]}']) expect(parseDaiseki(s)).toEqual([]);
  });
});

describe('fetchDaiseki', () => {
  it('基盤の読み取り API で一覧データを読む', async () => {
    const f = fakeFetch(daisekiJson());
    const r = await fetchDaiseki(f);
    expect(f.calls).toEqual([`${READ_API}?url=${encodeURIComponent(DAISEKI_DATA_URL)}`]);
    expect(r.items).toHaveLength(2);
  });

  it('読めなければ形式変更の可能性を知らせる', async () => {
    await expect(fetchDaiseki(fakeFetch('{}'))).rejects.toThrow('形式が変わった');
  });
});
