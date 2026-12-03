import { describe, expect, it } from 'vitest';
import { fakeFetch, historyHtml, makeRows } from './fixture';
import { filterPeriod, historyPageUrl, loadHistory, parseDate, parseHistory, parsePrice, periodStart, READ_API, todayJst } from './stock';

const TODAY = '2026-12-03';

describe('日付・数値の読み取り', () => {
  it('いろいろな日付の書き方を読む', () => {
    expect(parseDate('2026年12月2日')).toBe('2026-12-02');
    expect(parseDate('2026/1/5')).toBe('2026-01-05');
    expect(parseDate('2026-01-05')).toBe('2026-01-05');
    expect(parseDate('株式分割')).toBeNull();
  });
  it('カンマ付きの価格を読む', () => {
    expect(parsePrice('1,234')).toBe(1234);
    expect(parsePrice('1,234.5')).toBe(1234.5);
    expect(parsePrice('---')).toBeNull();
    expect(parsePrice('')).toBeNull();
  });
  it('日本時間の今日', () => {
    expect(todayJst(new Date('2026-12-02T16:00:00Z'))).toBe('2026-12-03');
    expect(todayJst(new Date('2026-12-02T14:59:00Z'))).toBe('2026-12-02');
  });
});

describe('期間', () => {
  it('期間の始まり', () => {
    expect(periodStart('1w', TODAY)).toBe('2026-11-26');
    expect(periodStart('1m', TODAY)).toBe('2026-11-03');
    expect(periodStart('6m', TODAY)).toBe('2026-06-03');
    expect(periodStart('1m', '2026-03-31')).toBe('2026-02-28');
  });
  it('期間内だけを古い順に', () => {
    const rows = makeRows(TODAY, 140);
    const w = filterPeriod(rows, '1w', TODAY);
    expect(w.map((r) => r.date)).toEqual(['2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']);
    expect(filterPeriod(rows, '1m', TODAY)[0].date).toBe('2026-11-04');
    expect(filterPeriod(rows, '6m', TODAY)[0].date).toBe('2026-06-04');
  });
  it('時系列ページの URL', () => {
    expect(historyPageUrl('6564.T', TODAY, 2)).toBe('https://finance.yahoo.co.jp/quote/6564.T/history?from=20260603&to=20261203&timeFrame=d&page=2');
  });
});

describe('時系列ページの読み取り', () => {
  it('表から日付と終値（調整後ではない）を読む', () => {
    const html = historyHtml([{ date: '2026-12-03', close: 1234 }, { date: '2026-12-02', close: 1200 }]).replace('<td>1,234</td></tr>', '<td>999</td></tr>');
    expect(parseHistory(html)).toEqual([
      { date: '2026-12-03', close: 1234 },
      { date: '2026-12-02', close: 1200 },
    ]);
  });
  it('株式分割のお知らせ行は読み飛ばす', () => {
    const html = historyHtml(makeRows(TODAY, 3), '<tr><th>2026年12月1日</th><td colspan="6">分割: 1株 -&gt; 2株</td></tr>');
    expect(parseHistory(html)).toHaveLength(3);
  });
  it('表がなければ、埋め込みデータ（__PRELOADED_STATE__）から読む', () => {
    const state = { mainStocksHistory: { histories: { histories: [{ baseDatetime: '2026年12月3日', closePrice: '1,111', openPrice: '1,100' }, { baseDatetime: '2026年12月2日', closePrice: '1,050' }] } } };
    const html = `<html><body><script>window.__PRELOADED_STATE__ = ${JSON.stringify(state)}</script></body></html>`;
    expect(parseHistory(html)).toEqual([
      { date: '2026-12-03', close: 1111 },
      { date: '2026-12-02', close: 1050 },
    ]);
  });
  it('日経平均の表（出来高・調整後終値の列がない）も読む', () => {
    const html =
      '<table><tr><th>日付</th><th>始値</th><th>高値</th><th>安値</th><th>終値</th></tr>' +
      '<tr><th>2026年12月3日</th><td>50,100.10</td><td>50,300.00</td><td>49,900.00</td><td>50,212.34</td></tr></table>';
    expect(parseHistory(html)).toEqual([{ date: '2026-12-03', close: 50212.34 }]);
    expect(historyPageUrl('998407.O', TODAY, 1)).toContain('/quote/998407.O/history?');
  });
  it('関係のないページからは何も読まない', () => {
    expect(parseHistory('<html><body><table><tr><th>名前</th></tr></table></body></html>')).toEqual([]);
  });
});

describe('読み込み', () => {
  it('1か月なら必要なページだけ読む', async () => {
    const f = fakeFetch(makeRows(TODAY, 125));
    const h = await loadHistory({ code: '6564.T', since: periodStart('1m', TODAY), today: TODAY, fetchFn: f });
    expect(f.calls).toHaveLength(2);
    expect(f.calls[0].startsWith(`${READ_API}?url=`)).toBe(true);
    expect(h.points[0].date).toBe(TODAY);
    expect(h.complete).toBe(false);
  });
  it('続きから6か月分を読み、データが尽きたら止める', async () => {
    const f = fakeFetch(makeRows(TODAY, 125));
    const h1 = await loadHistory({ code: '6564.T', since: periodStart('1w', TODAY), today: TODAY, fetchFn: f });
    expect(f.calls).toHaveLength(1);
    const h2 = await loadHistory({ code: '6564.T', since: periodStart('6m', TODAY), today: TODAY, prev: h1, fetchFn: f });
    expect(f.calls).toHaveLength(7);
    expect(h2.points).toHaveLength(125);
    expect(h2.complete).toBe(true);
  });
  it('読み取り API のエラーを伝える', async () => {
    const f = fakeFetch([], { fail: { status: 429, error: '読み取りの回数が多すぎます。1分ほど待ってから試してください' } });
    await expect(loadHistory({ code: '6564.T', since: '2026-11-26', today: TODAY, fetchFn: f })).rejects.toThrow('回数が多すぎます');
  });
  it('株価が読み取れないページなら、その旨を伝える', async () => {
    const f = fakeFetch([]);
    await expect(loadHistory({ code: '6564.T', since: '2026-11-26', today: TODAY, fetchFn: f })).rejects.toThrow('形式が変わった');
  });
});
