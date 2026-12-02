import { render, screen, within } from '@testing-library/react';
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

const rows = async () =>
  within(await screen.findByRole('region', { name: /人気ランキング/ }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

describe('人気ランキング', () => {
  it('見えるアプリだけを利用回数の多い順に出す。同じ回数は同じ順位', async () => {
    render(<App apps={fixtureApps} loadViewer={swa(['authenticated'])} loadRanking={() => Promise.resolve(ranking)} />);
    expect(await rows()).toEqual(['1位🧩会議室予約12回', '1位🧩備品申請12回']);
    const region = screen.getByRole('region', { name: /人気ランキング/ });
    expect(within(region).getByRole('link', { name: /備品申請/ })).toHaveAttribute('href', '/bm/equipment/');
  });

  it('ロールがあれば限定アプリも出る（準備中はリンクにしない）', async () => {
    render(<App apps={fixtureApps} loadViewer={swa(['authenticated', 'general_affairs'])} loadRanking={() => Promise.resolve(ranking)} />);
    expect((await rows())[0]).toBe('1位🧩総務管理（準備中）50回');
    const region = screen.getByRole('region', { name: /人気ランキング/ });
    expect(within(region).queryByRole('link', { name: /総務管理/ })).not.toBeInTheDocument();
  });

  it('数える仕組みがない環境（静的 Web アプリ＝プレビュー1）では、問い合わせもしない', async () => {
    const load = vi.fn(() => Promise.resolve(ranking));
    render(<App apps={fixtureApps} loadViewer={swa(['authenticated'], 'swa')} loadRanking={load} />);
    await screen.findByRole('list', { name: 'アプリ一覧' });
    expect(screen.queryByRole('region', { name: /人気ランキング/ })).not.toBeInTheDocument();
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
