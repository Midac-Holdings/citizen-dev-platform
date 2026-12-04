import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AdminPage from './AdminPage';
import { buildDeleteRequest } from '../lib/appStatus';
import type { DevStatus } from '../lib/devStatus';
import { csvFileName, toCsv, totalHours, type AdminApp } from './csv';

const app = (over: Partial<AdminApp> = {}): AdminApp => ({
  id: 'cp-tasukuri', dept: 'cp', path: '/cp/tasukuri/', folder: 'apps/cp/tasukuri/', name: 'タスクリ',
  description: '', category: 'サポート', owner: 'AI担当', status: 'available', access: ['authenticated'], readFrom: ['www.midac.jp'],
  request: { summary: 'OutlookメールをAIが読んで、タスクをリストアップ', access: '全社員', currentWork: 'タスクの忘れ防止', hoursPerMonth: 10 },
  ...over,
});

describe('CSV', () => {
  it('Excel 向け（BOM・CRLF）で、見出しと申請内容が並ぶ', () => {
    const csv = toCsv([app()]);
    expect(csv.startsWith('﻿')).toBe(true);
    const [head, row] = csv.slice(1).split('\r\n');
    expect(head).toBe('アプリID,① アプリ名,② 機能概要,③ 利用可能ユーザー,④ 削減される既存業務,⑤ 削減が期待される時間（時間/月）,フォルダ,URL,部署コード,担当部署,カテゴリ,状態,利用できるロール（設定値）,読むサイト');
    expect(row).toBe('cp-tasukuri,タスクリ,OutlookメールをAIが読んで、タスクをリストアップ,全社員,タスクの忘れ防止,10,apps/cp/tasukuri/,/cp/tasukuri/,cp,AI担当,サポート,公開中,authenticated,www.midac.jp');
  });

  it('カンマ・改行・引用符を含む値は囲み、式として実行されないようにする', () => {
    const csv = toCsv([app({ name: 'A,B "C"', request: { summary: '1行目\n2行目', access: '=1+1', currentWork: '-', hoursPerMonth: 1.5 } })]);
    const row = csv.slice(1).split('\r\n')[1];
    expect(row).toContain('"A,B ""C"""');
    expect(row).toContain('"1行目\n2行目"');
    expect(row).toContain("'=1+1");
    expect(row).toContain(",'-,");
  });

  it('申請内容がないアプリは空欄。合計時間は公開中だけ', () => {
    expect(toCsv([app({ request: null })]).split('\r\n')[1]).toContain('タスクリ,,,,,apps/');
    expect(totalHours([app(), app({ status: 'preparing' }), app({ request: null })])).toBe(10);
    expect(totalHours([app()], new Set(['cp-tasukuri']))).toBe(0);
    expect(toCsv([app()], new Set(['cp-tasukuri'])).split('\r\n')[1]).toContain(',アーカイブ,');
  });

  it('ファイル名に日付が入る', () => {
    expect(csvFileName(new Date(2026, 10, 17))).toBe('市民アプリ一覧_20261117.csv');
  });
});

const noStatus = async () => null;
const noDev = async () => ({ error: 'なし' });

describe('管理画面', () => {
  it('一覧・集計を表示し、ボタンで CSV をダウンロードする', async () => {
    const onDownload = vi.fn();
    const apps = [app(), app({ id: 'bm-equipment', name: '備品申請', path: '/bm/equipment/', request: null })];
    render(<AdminPage apps={apps} onDownload={onDownload} loadAppStatus={noStatus} loadDevStatus={noDev} />);
    expect(screen.getByText('タスクリ')).toBeInTheDocument();
    expect(screen.getByText('タスクの忘れ防止')).toBeInTheDocument();
    expect(screen.getByText(/申請内容が記録されていないアプリ.*1 件/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'CSV をダウンロード' }));
    expect(onDownload).toHaveBeenCalledWith(apps, new Set());
  });

  it('アーカイブ：確認して保存し、状態を表示。アーカイブしたアプリだけ削除の依頼文を出せる', async () => {
    let archived: { id: string; at: string }[] = [];
    const loadAppStatus = vi.fn(async () => ({ editable: true, archived }));
    const saveArchived = vi.fn(async (id: string, on: boolean) => {
      archived = on ? [{ id, at: '2026-12-04T01:00:00Z' }] : [];
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    render(<AdminPage apps={[app()]} loadAppStatus={loadAppStatus} saveArchived={saveArchived} loadDevStatus={noDev} />);
    expect(screen.queryByRole('button', { name: '削除の依頼文' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'アーカイブ' }));
    expect(saveArchived).toHaveBeenCalledWith('cp-tasukuri', true);
    expect(await screen.findByText('「タスクリ」をアーカイブしました')).toBeInTheDocument();
    expect(screen.getByText('アーカイブ', { selector: 'td' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '削除の依頼文' }));
    expect(screen.getByLabelText('削除の依頼文')).toHaveValue(buildDeleteRequest(app()));
    await user.click(screen.getByRole('button', { name: '公開に戻す' }));
    expect(saveArchived).toHaveBeenLastCalledWith('cp-tasukuri', false);
    expect(await screen.findByText('「タスクリ」を公開に戻しました')).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('アーカイブできない環境（静的 Web アプリ）ではボタンを出さない', async () => {
    render(<AdminPage apps={[app()]} loadAppStatus={noStatus} loadDevStatus={noDev} />);
    expect(await screen.findByText(/この環境（静的 Web アプリ）ではアーカイブできません/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'アーカイブ' })).not.toBeInTheDocument();
  });

  it('削除の依頼文：フォルダ・手順を含み、利用者を限るアプリはロールの後始末も書く', () => {
    const text = buildDeleteRequest(app({ access: ['hr_members'], folder: 'apps/hr/x/', path: '/hr/x/' }));
    expect(text).toContain('apps/hr/x/ のフォルダを削除');
    expect(text).toContain('npm install');
    expect(text).toContain('ROLE_MEMBERS');
    expect(buildDeleteRequest(app())).not.toContain('ROLE_MEMBERS');
  });

  it('開発の状況：開発中・申請中・本番リリース済みを数えて並べる', async () => {
    const pr = (n: number, stage: 'developing' | 'submitted', review: 'none' | 'approved' = 'none') => ({
      number: n, title: `t${n}`, url: `https://github.com/x/pull/${n}`, author: 'a', app: { dept: 'cp', app: `a${n}` }, appName: `アプリ${n}`,
      stage, review, previewUrl: stage === 'developing' ? 'https://p/' : '', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    });
    const dev: DevStatus = {
      open: [pr(1, 'developing'), pr(2, 'developing'), pr(3, 'submitted', 'approved')],
      recentlyReleased: [{ number: 32, title: 't', url: 'https://github.com/x/pull/32', app: { dept: 'cp', app: 'wnw' }, appName: '株価ウォッチャー', mergedAt: '2026-12-01T00:00:00Z' }],
      fetchedAt: '2026-12-04T00:00:00Z',
    };
    render(<AdminPage apps={[app(), app({ id: 'x', status: 'preparing' })]} loadAppStatus={noStatus} loadDevStatus={async () => dev} />);
    const board = await screen.findByRole('region', { name: '開発の状況' });
    expect(await within(board).findByText('アプリ1')).toBeInTheDocument();
    expect(within(board).getByRole('heading', { name: /① 開発中/ })).toHaveTextContent('2');
    expect(within(board).getByRole('heading', { name: /② PR 申請中/ })).toHaveTextContent('1');
    expect(within(board).getByRole('heading', { name: /③ 本番リリース済み/ })).toHaveTextContent('1');
    expect(within(board).getByText('承認済み（公開待ち）')).toBeInTheDocument();
    expect(within(board).getByText('株価ウォッチャー')).toBeInTheDocument();
    expect(within(board).getAllByText(/日 動きなし/)).toHaveLength(3);
  });

  it('開発の状況を読み込めないときは理由を出す', async () => {
    render(<AdminPage apps={[app()]} loadAppStatus={noStatus} loadDevStatus={async () => ({ error: '読み込めませんでした（503）' })} />);
    expect(await screen.findByText(/読み込めませんでした（503）/)).toBeInTheDocument();
  });
});
