import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';
import { fakeFetch, makeRows } from './fixture';
import { niceTicks } from './Chart';

const now = () => new Date('2026-12-03T06:00:00Z'); // 日本時間 15:00
const rows = makeRows('2026-12-03', 125);
const load = () => userEvent.click(screen.getByRole('button', { name: '株価を読み込む' }));
const tableRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

describe('App', () => {
  it('ポータルに戻るリンクと、保存しない旨の表示がある', () => {
    render(<App fetchFn={fakeFetch(rows)} now={now} />);
    expect(screen.getByRole('link', { name: /ポータルに戻る/ })).toHaveAttribute('href', '/');
    expect(screen.getByText(/データを保存しません/)).toBeInTheDocument();
  });

  it('開いただけでは読み込まず、ボタンで読み込む', async () => {
    const f = fakeFetch(rows);
    render(<App fetchFn={f} now={now} />);
    expect(f.calls).toHaveLength(0);
    await load();
    await screen.findByText('終値の推移（1か月）');
    expect(f.calls.length).toBeGreaterThan(0);
  });

  it('直近の終値と前日比、1か月分の表とグラフを表示する', async () => {
    render(<App fetchFn={fakeFetch(rows)} now={now} />);
    await load();
    await screen.findByText('終値の推移（1か月）');
    expect(screen.getByText(/直近の終値（2026\/12\/03（木））/)).toBeInTheDocument();
    // makeRows：今日 1000、前日 1037
    expect(screen.getByText(/前日比 −37 円/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /終値の折れ線グラフ/ })).toBeInTheDocument();
    const r = tableRows();
    expect(r).toHaveLength(22); // 11/4〜12/3 の平日
    expect(within(r[0]).getByText('2026/12/03（木）')).toBeInTheDocument();
    expect(within(r[0]).getByText('1,000')).toBeInTheDocument();
    expect(within(r[0]).getByText('−37')).toBeInTheDocument();
  });

  it('期間を切り替えると、表の行数が変わる（6か月は続きを読む）', async () => {
    const f = fakeFetch(rows);
    render(<App fetchFn={f} now={now} />);
    await load();
    await screen.findByText('終値の推移（1か月）');
    await userEvent.click(screen.getByRole('button', { name: '1週間' }));
    expect(tableRows()).toHaveLength(5);
    const before = f.calls.length;
    await userEvent.click(screen.getByRole('button', { name: '6か月' }));
    await screen.findByText('終値の推移（6か月）');
    expect(await screen.findByText('日々の終値（6か月）')).toBeInTheDocument();
    expect(f.calls.length).toBeGreaterThan(before);
    expect(tableRows()).toHaveLength(Number(rows.filter((x) => x.date > '2026-06-03').length));
    expect(screen.getByRole('button', { name: '6か月' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('タイトルは「株価ウォッチャー」', () => {
    render(<App fetchFn={fakeFetch(rows)} now={now} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('株価ウォッチャー');
    expect(screen.getByRole('heading', { name: /ミダックホールディングス/ })).toBeInTheDocument();
  });

  it('会社を切り替えると、その会社の株価を読む（読んだ会社は覚えておく）', async () => {
    const f = fakeFetch(rows);
    const q = (code: string) => (c: string) => c.includes(encodeURIComponent(`/quote/${code}/`));
    render(<App fetchFn={f} now={now} />);
    await load();
    await screen.findByText('終値の推移（1か月）');
    // 当社と、参考の日経平均を読む
    expect(f.calls.some(q('6564.T'))).toBe(true);
    expect(f.calls.some(q('998407.O'))).toBe(true);
    await screen.findByText(/参考：日経平均/);
    for (const name of ['大栄環境', 'ダイセキ', 'TRE']) {
      await userEvent.click(screen.getByRole('button', { name }));
      expect(await screen.findByText('日々の終値（1か月）')).toBeInTheDocument();
    }
    expect(f.calls.some(q('9336.T'))).toBe(true);
    expect(f.calls.some(q('9793.T'))).toBe(true);
    expect(f.calls.some(q('9247.T'))).toBe(true);
    const m = f.calls.length;
    await userEvent.click(screen.getByRole('button', { name: '日経平均' }));
    await screen.findByRole('heading', { name: /日経平均株価/ });
    await userEvent.click(screen.getByRole('button', { name: /ミダック/ }));
    await screen.findByText('日々の終値（1か月）');
    expect(f.calls.length).toBe(m); // 読み込み済みなので読み直さない
  });

  it('「くらべる」で、すべての会社と日経平均（参考）を重ねる', async () => {
    const f = fakeFetch(rows);
    render(<App fetchFn={f} now={now} />);
    await userEvent.click(screen.getByRole('button', { name: 'くらべる' }));
    expect(screen.getByRole('button', { name: 'すべて' })).toHaveAttribute('aria-pressed', 'true');
    await load();
    await screen.findByText('騰落率の比較（1か月）');
    expect(screen.getByRole('img', { name: /騰落率の比較グラフ/ })).toBeInTheDocument();
    const heads = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['日付', 'ミダック', '大栄環境', 'ダイセキ', 'TRE', '日経平均']);
    // 期間の最初の日は 0%
    const r = tableRows();
    expect(r).toHaveLength(22);
    expect(within(r[r.length - 1]).getAllByText('±0.0%')).toHaveLength(5);
  });

  it('「くらべる」で会社をしぼる（日経平均は常に残る。1社は残す）', async () => {
    render(<App fetchFn={fakeFetch(rows)} now={now} />);
    await userEvent.click(screen.getByRole('button', { name: 'くらべる' }));
    await load();
    await screen.findByText('騰落率の比較（1か月）');
    for (const name of ['ダイセキ', 'TRE']) await userEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByRole('button', { name: 'すべて' })).toHaveAttribute('aria-pressed', 'false');
    let heads = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['日付', 'ミダック', '大栄環境', '日経平均']);
    await userEvent.click(screen.getByRole('button', { name: '大栄環境' }));
    await userEvent.click(screen.getByRole('button', { name: 'ミダック' })); // 最後の1社は外せない
    heads = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['日付', 'ミダック', '日経平均']);
    await userEvent.click(screen.getByRole('button', { name: 'すべて' }));
    await screen.findByRole('columnheader', { name: 'TRE' });
  });

  it('読み取りに失敗したら、理由を表示する', async () => {
    render(<App fetchFn={fakeFetch([], { fail: { status: 403, error: '読めません' } })} now={now} />);
    await load();
    expect(await screen.findByRole('alert')).toHaveTextContent('読めません');
  });
});

describe('グラフの目盛り', () => {
  it('1・2・5 の倍数できりよく', () => {
    expect(niceTicks(1003, 1187)).toEqual([1000, 1050, 1100, 1150, 1200]);
    const t = niceTicks(500, 500);
    expect(t[0]).toBeLessThan(500);
    expect(t[t.length - 1]).toBeGreaterThan(500);
  });
});
