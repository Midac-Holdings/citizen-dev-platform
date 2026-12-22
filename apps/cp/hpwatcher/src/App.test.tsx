import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { BASE_ENTRIES, DAIEI_ENTRIES, DAISEKI_ENTRIES, daieiHtml, daisekiJson, fakeFetch, newsHtml } from './fixture';
import { loadRead, saveRead } from './storage';

const now = () => new Date('2026-11-18T01:00:00Z');
const withNew = newsHtml([{ id: '20261118_0351', date: '2026.11.18', title: '新しいお知らせです' }, ...BASE_ENTRIES]);

const check = () => userEvent.click(screen.getByRole('button', { name: '新着を確認' }));

beforeEach(() => localStorage.clear());

describe('App', () => {
  it('ポータルに戻るリンクと、保存先の表示がある', async () => {
    render(<App fetchFn={fakeFetch(newsHtml())} now={now} />);
    expect(screen.getByRole('link', { name: /ポータルに戻る/ })).toHaveAttribute('href', '/');
    expect(screen.getByText(/ブラウザ内（localStorage）/)).toBeInTheDocument();
  });

  it('開いただけでは読み込まず、「新着を確認」で読み込む', async () => {
    const f = fakeFetch(newsHtml());
    render(<App fetchFn={f} now={now} />);
    expect(f.calls).toHaveLength(0);
    await check();
    await screen.findByText('電子メールの送受信障害回復について');
    expect(f.calls).toHaveLength(1);
  });

  it('初めて開いたときは一覧を表示し、すべて既読として記録する', async () => {
    render(<App fetchFn={fakeFetch(newsHtml())} now={now} />);
    await check();
    const link = await screen.findByRole('link', { name: '電子メールの送受信障害回復について' });
    expect(link).toHaveAttribute('href', 'https://www.midac.jp/news/20261116_0350.html');
    expect(screen.queryByText('新着', { selector: '.badge' })).not.toBeInTheDocument();
    expect(loadRead()?.ids).toHaveLength(3);
  });

  it('前回から増えた記事に「新着」を付け、件数を出す', async () => {
    saveRead({ ids: BASE_ENTRIES.map((e) => `/news/${e.id}.html`), checkedAt: '2026-11-17T00:00:00.000Z' });
    render(<App fetchFn={fakeFetch(withNew)} now={now} />);
    await check();
    const link = await screen.findByRole('link', { name: '新しいお知らせです' });
    const li = link.closest('li')!;
    expect(within(li).getByText('新着')).toBeInTheDocument();
    expect(screen.getByText('1')).toHaveClass('num');
  });

  it('記事を開くと既読になる', async () => {
    saveRead({ ids: BASE_ENTRIES.map((e) => `/news/${e.id}.html`), checkedAt: '2026-11-17T00:00:00.000Z' });
    render(<App fetchFn={fakeFetch(withNew)} now={now} />);
    await check();
    const link = await screen.findByRole('link', { name: '新しいお知らせです' });
    link.addEventListener('click', (e) => e.preventDefault());
    await userEvent.click(link);
    expect(within(link.closest('li')!).queryByText('新着')).not.toBeInTheDocument();
    expect(loadRead()?.ids[0]).toBe('/news/20261118_0351.html');
  });

  it('「すべて既読にする」と「未読だけ表示」', async () => {
    saveRead({ ids: BASE_ENTRIES.map((e) => `/news/${e.id}.html`), checkedAt: '2026-11-17T00:00:00.000Z' });
    render(<App fetchFn={fakeFetch(withNew)} now={now} />);
    await check();
    await screen.findByRole('link', { name: '新しいお知らせです' });
    await userEvent.click(screen.getByRole('checkbox', { name: '未読だけ表示' }));
    expect(screen.queryByRole('link', { name: '電子メールの送受信障害回復について' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'すべて既読にする' }));
    expect(screen.getByText('未読の記事はありません。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'すべて既読にする' })).toBeDisabled();
  });

  it('もう一度「新着を確認」で読み直し、増えた記事に新着が付く', async () => {
    let html = newsHtml();
    const f = fakeFetch(() => html);
    render(<App fetchFn={f} now={now} />);
    await check();
    await screen.findByText('電子メールの送受信障害回復について');
    html = withNew;
    await check();
    const link = await screen.findByRole('link', { name: '新しいお知らせです' });
    expect(within(link.closest('li')!).getByText('新着')).toBeInTheDocument();
    expect(f.calls).toHaveLength(2);
  });

  it('読み取りに失敗したらエラーを表示する', async () => {
    const f = (async () => new Response(JSON.stringify({ error: '読み取りできませんでした' }), { status: 502 })) as typeof fetch;
    render(<App fetchFn={f} now={now} />);
    await check();
    expect(await screen.findByRole('alert')).toHaveTextContent('読み取りできませんでした');
  });

  it('メール通知は準備中と案内する', async () => {
    render(<App fetchFn={fakeFetch(newsHtml())} now={now} />);
    await check();
    expect(screen.getByText(/メール通知は、まだ利用できません/)).toBeInTheDocument();
  });

  it('ダイセキに切り替えて確認でき、既読は会社ごとに分かれ、戻っても一覧が残る', async () => {
    let body = newsHtml();
    const f = fakeFetch(() => body);
    render(<App fetchFn={f} now={now} />);
    await check();
    await screen.findByRole('link', { name: '展示会出展のお知らせ' });

    await userEvent.click(screen.getByRole('button', { name: 'ダイセキ' }));
    expect(f.calls).toHaveLength(1); // 切り替えただけでは読み込まない
    expect(screen.queryByRole('link', { name: '展示会出展のお知らせ' })).not.toBeInTheDocument();
    body = daisekiJson();
    await check();
    await screen.findByRole('link', { name: '第２四半期決算短信' });
    body = daisekiJson([{ title: '新しいニュース', date: '2026/12/09 13:00:00', code: '14' }, ...DAISEKI_ENTRIES]);
    await check();
    const li = (await screen.findByText('新しいニュース')).closest('li')!;
    expect(within(li).getByText('新着')).toBeInTheDocument();
    expect(loadRead('cp-hpwatcher:read:daiseki')?.ids).toHaveLength(2);
    expect(loadRead()?.ids).toHaveLength(3);

    await userEvent.click(screen.getByRole('button', { name: 'ミダック' }));
    expect(screen.getByRole('link', { name: '展示会出展のお知らせ' })).toBeInTheDocument();
    expect(f.calls).toHaveLength(3);
  });

  it('大栄環境のタブで確認でき、今までの2社の既読の記録は変わらない', async () => {
    const midac = { ids: ['/news/20261116_0350.html'], checkedAt: '2026-11-17T00:00:00.000Z' };
    const daiseki = { ids: ['https://www.xj-storage.jp/x/c.pdf'], checkedAt: '2026-11-17T00:00:00.000Z' };
    saveRead(midac);
    saveRead(daiseki, 'cp-hpwatcher:read:daiseki');
    let body = daieiHtml();
    render(<App fetchFn={fakeFetch(() => body)} now={now} />);
    await userEvent.click(screen.getByRole('button', { name: '大栄環境' }));
    await check();
    await screen.findByRole('link', { name: '環境セミナー開催のお知らせ' });
    expect(screen.queryByText('新着', { selector: '.badge' })).not.toBeInTheDocument();
    body = daieiHtml([{ title: '新しいニュース', date: '2026/12/21', url: '/news/news_no813/index' }, ...DAIEI_ENTRIES]);
    await check();
    const link = await screen.findByRole('link', { name: '新しいニュース' });
    expect(link).toHaveAttribute('href', 'https://www.dinsgr.co.jp/news/news_no813/index');
    expect(within(link.closest('li')!).getByText('新着')).toBeInTheDocument();
    expect(loadRead('cp-hpwatcher:read:daiei')?.ids).toHaveLength(3);
    expect(loadRead()).toEqual(midac);
    expect(loadRead('cp-hpwatcher:read:daiseki')).toEqual(daiseki);
  });

  // 会社ごとに違う応答を返す fetch の代わり
  const threeSites = (bodies: { midac: string; daiseki: string; daiei: string }) => {
    const calls: string[] = [];
    const fn = (async (input: RequestInfo | URL) => {
      const url = decodeURIComponent(String(input));
      calls.push(url);
      const body = url.includes('www.midac.jp') ? bodies.midac : url.includes('xj-storage') ? bodies.daiseki : bodies.daiei;
      if (!body) return new Response(JSON.stringify({ error: '読み取りできませんでした' }), { status: 502 });
      return new Response(JSON.stringify({ status: 200, body, fetchedAt: '2026-11-18T01:00:00.000Z' }), { status: 200 });
    }) as typeof fetch;
    return Object.assign(fn, { calls });
  };
  const gather = () => userEvent.click(screen.getByRole('button', { name: '3社の新着をまとめて集める' }));

  it('「3社の新着をまとめて集める」で3社を1回ずつ読み、合計と会社ごとの件数を出す', async () => {
    saveRead({ ids: BASE_ENTRIES.map((e) => `/news/${e.id}.html`), checkedAt: '2026-11-17T00:00:00.000Z' });
    saveRead({ ids: ['https://www.xj-storage.jp/x/c.pdf'], checkedAt: '2026-11-17T00:00:00.000Z' }, 'cp-hpwatcher:read:daiseki');
    const f = threeSites({ midac: withNew, daiseki: daisekiJson(), daiei: daieiHtml() });
    render(<App fetchFn={f} now={now} />);
    expect(screen.getByRole('status')).toHaveTextContent('待機中');
    await gather();
    expect(await screen.findByText('2件')).toBeInTheDocument();
    expect(f.calls).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'ミダック' })).toHaveAccessibleDescription('新着 1件');
    expect(screen.getByRole('button', { name: 'ダイセキ' })).toHaveAccessibleDescription('新着 1件');
    expect(screen.getByRole('button', { name: '大栄環境' })).toHaveAccessibleDescription('新着なし');
    await userEvent.click(screen.getByRole('button', { name: 'すべて既読にする' }));
    expect(screen.getByText('1件')).toBeInTheDocument();
  });

  it('まとめて集めたとき、1社が失敗しても残りの会社は表示する', async () => {
    render(<App fetchFn={threeSites({ midac: newsHtml(), daiseki: '', daiei: daieiHtml() })} now={now} />);
    await gather();
    expect(await screen.findByText('2社から6件の記事を集めました')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '展示会出展のお知らせ' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ダイセキ' })).toHaveAccessibleDescription('読み取り失敗');
    await userEvent.click(screen.getByRole('button', { name: 'ダイセキ' }));
    expect(screen.getByRole('alert')).toHaveTextContent('読み取りできませんでした');
  });
});
