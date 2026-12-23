import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '../App';
import { fixtureApps } from '../test/fixtures';
import type { ViewerState } from '../viewer/loadViewer';
import { loadRankingFromServer, type Ranking } from './loadRanking';

const swa = (roles: string[], host: 'swa' | 'appservice' = 'appservice') => () =>
  Promise.resolve<ViewerState>({
    mode: 'swa',
    host,
    viewer: { id: 'u1', displayName: 'taro@example.com', roles, source: 'swa' },
  });

const ranking: Ranking = {
  days: 30,
  items: [
    { path: '/bm/admin/', count: 50 },
    { path: '/bm/meeting-room/', count: 12 },
    { path: '/bm/equipment/', count: 12 },
    { path: '/gone/app/', count: 99 },
  ],
};

/** 「人気アプリランキング」ボタンを押して開き、行を読む */
const rows = async () => {
  const toggle = await screen.findByRole('button', { name: /人気アプリランキング/ });
  if (toggle.getAttribute('aria-expanded') !== 'true') await userEvent.click(toggle);
  return within(screen.getByRole('region', { name: /人気アプリランキング/ }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);
};

describe('人気ランキング', () => {
  it('最初は閉じていて、「人気アプリランキング」ボタン（「管理」の左）で開閉する', async () => {
    render(<App apps={fixtureApps} loadViewer={swa(['authenticated', 'general_affairs'])} loadRanking={() => Promise.resolve(ranking)} />);
    const toggle = await screen.findByRole('button', { name: /人気アプリランキング/ });
    const chips = within(screen.getByRole('group', { name: 'カテゴリで絞り込み' })).getAllByRole('button').map((b) => b.textContent);
    expect(chips.indexOf(toggle.textContent)).toBe(chips.indexOf('管理') - 1);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: /人気アプリランキング/ })).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: /人気アプリランキング/ })).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(screen.queryByRole('region', { name: /人気アプリランキング/ })).not.toBeInTheDocument();
  });

  it('カテゴリを選ぶ・検索すると、ランキングを閉じて結果を見せる（「すべて」を選び直しても閉じる）', async () => {
    render(<App apps={fixtureApps} loadViewer={swa(['authenticated', 'general_affairs'])} loadRanking={() => Promise.resolve(ranking)} />);
    const toggle = await screen.findByRole('button', { name: /人気アプリランキング/ });
    for (const act of [
      () => userEvent.click(screen.getByRole('button', { name: '管理' })),
      () => userEvent.click(screen.getByRole('button', { name: 'すべて' })),
      () => userEvent.click(screen.getByRole('button', { name: 'すべて' })),
      () => userEvent.type(screen.getByRole('searchbox'), '備品'),
    ]) {
      await userEvent.click(toggle);
      expect(screen.getByRole('region', { name: /人気アプリランキング/ })).toBeInTheDocument();
      await act();
      expect(screen.queryByRole('region', { name: /人気アプリランキング/ })).not.toBeInTheDocument();
    }
  });

  it('見えるアプリだけを利用回数の多い順に出す。同じ回数は同じ順位', async () => {
    render(<App apps={fixtureApps} loadViewer={swa(['authenticated'])} loadRanking={() => Promise.resolve(ranking)} />);
    expect(await rows()).toEqual(['1位🧩会議室予約12回', '1位🧩備品申請12回']);
    const region = screen.getByRole('region', { name: /人気アプリランキング/ });
    expect(within(region).getByRole('link', { name: /備品申請/ })).toHaveAttribute('href', '/bm/equipment/');
  });

  it('ロールがあれば限定アプリも出る（準備中はリンクにしない）', async () => {
    render(<App apps={fixtureApps} loadViewer={swa(['authenticated', 'general_affairs'])} loadRanking={() => Promise.resolve(ranking)} />);
    expect((await rows())[0]).toBe('1位🧩総務管理（準備中）50回');
    const region = screen.getByRole('region', { name: /人気アプリランキング/ });
    expect(within(region).queryByRole('link', { name: /総務管理/ })).not.toBeInTheDocument();
  });

  it('数える仕組みがない環境（静的 Web アプリ＝プレビュー1）では、問い合わせもしない', async () => {
    const load = vi.fn(() => Promise.resolve(ranking));
    render(<App apps={fixtureApps} loadViewer={swa(['authenticated'], 'swa')} loadRanking={load} />);
    await screen.findByRole('list', { name: 'アプリ一覧' });
    expect(screen.queryByRole('button', { name: /人気アプリランキング/ })).not.toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
  });

  it('サーバーから読む。使えない環境（404・未対応）は null', async () => {
    const ok = vi.fn().mockResolvedValue(new Response(JSON.stringify({ available: true, days: 30, items: [{ path: '/a/b/', count: 3 }] })));
    expect(await loadRankingFromServer(ok)).toEqual({ days: 30, items: [{ path: '/a/b/', count: 3 }] });
    expect(ok).toHaveBeenCalledWith('/api/usage/ranking', expect.anything());
    expect(await loadRankingFromServer(vi.fn().mockResolvedValue(new Response('', { status: 404 })))).toBeNull();
    expect(await loadRankingFromServer(vi.fn().mockResolvedValue(new Response(JSON.stringify({ available: false, items: [] }))))).toBeNull();
    expect(await loadRankingFromServer(vi.fn().mockRejectedValue(new Error('offline')))).toBeNull();
  });
});
