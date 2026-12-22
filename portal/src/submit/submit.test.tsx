import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SubmitPage, { prNumberFrom, type PrInfo } from './SubmitPage';

const INFO: PrInfo = {
  number: 32,
  title: '会議室予約',
  url: 'https://github.com/Midac-Holdings/citizen-dev-platform/pull/32',
  draft: true,
  submitted: false,
  submittable: true,
  problem: '',
  app: { dept: 'bm', app: 'meeting-room' },
  previewUrl: 'https://x-32.azurestaticapps.net/bm/meeting-room/',
  requirements: {
    appName: '会議室予約',
    summary: '予約・取消ができる',
    access: '全社員',
    currentWork: 'Excel への手入力',
    hoursPerMonth: '10',
    folder: 'apps/bm/meeting-room/',
    readFrom: '',
  },
  missingRequirements: [],
};

function openWith(search: string) {
  window.history.replaceState(null, '', `/submit/${search}`);
}

function mockFetch(info: PrInfo, post: { status: number; body: unknown } = { status: 200, body: { ok: true } }) {
  const fn = vi.fn(async (_url: string, opts?: RequestInit) =>
    opts?.method === 'POST' ? new Response(JSON.stringify(post.body), { status: post.status }) : new Response(JSON.stringify(info), { status: 200 }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

async function fillAll(user: ReturnType<typeof userEvent.setup>) {
  // 空欄で Tab キーを押すと、例がそのまま入る
  const deptRole = screen.getByLabelText(/テストした部署・役割/);
  await user.click(deptRole);
  await user.tab();
  expect(deptRole).toHaveValue('BM部 予約担当');
  await user.type(screen.getByLabelText('確認した内容'), '予約・取消ができること');
  for (const name of [
    '部内テストを実施し、問題がないことを確認した',
    '管理台帳（Excel）に記入した',
    'パスワード・APIキー・個人情報をアプリに書いていない',
    '社外のサービスにデータを送っていない',
  ]) {
    await user.click(screen.getByLabelText(name));
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  openWith('');
});

describe('申請番号の読み取り', () => {
  it('番号でも PR の URL でも受け付ける', () => {
    expect(prNumberFrom('32')).toBe('32');
    expect(prNumberFrom('https://github.com/Midac-Holdings/citizen-dev-platform/pull/32')).toBe('32');
    expect(prNumberFrom('abc')).toBe('');
    expect(prNumberFrom(null)).toBe('');
  });
});

describe('「アプリを申請する」ページ', () => {
  it('番号がなければ、番号を入れる欄だけを出し、通信しない', () => {
    const fn = mockFetch(INFO);
    render(<SubmitPage />);
    expect(screen.getByLabelText('申請番号（PR の番号か URL）')).toBeInTheDocument();
    expect(fn).not.toHaveBeenCalled();
  });

  it('申請内容（作るときの申請書と同じ項目）を読み取り専用で出す', async () => {
    openWith('?pr=32');
    mockFetch(INFO);
    render(<SubmitPage />);
    expect(await screen.findByLabelText('① アプリ名')).toHaveValue('会議室予約');
    expect(screen.getByLabelText('⑤ 削減が期待される時間（時間/月）')).toHaveAttribute('readonly');
    expect(screen.getByRole('link', { name: INFO.previewUrl })).toHaveAttribute('href', INFO.previewUrl);
  });

  it('未入力のまま押すと、送らずに注意を出す', async () => {
    openWith('?pr=32');
    const fn = mockFetch(INFO);
    const user = userEvent.setup();
    render(<SubmitPage />);
    await user.click(await screen.findByRole('button', { name: 'AI担当に申請する' }));
    expect(screen.getByRole('alert')).toHaveTextContent('すべての欄を入力');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('入力して押すと申請し、完了を表示する', async () => {
    openWith('?pr=32');
    const fn = mockFetch(INFO);
    const user = userEvent.setup();
    render(<SubmitPage />);
    await screen.findByRole('button', { name: 'AI担当に申請する' });
    await fillAll(user);
    await user.click(screen.getByRole('button', { name: 'AI担当に申請する' }));
    expect(await screen.findByText(/AI担当に申請が届きました/)).toBeInTheDocument();
    const [url, opts] = fn.mock.calls[1];
    expect(url).toBe('/api/pr-submit/32');
    expect(JSON.parse(String(opts?.body))).toEqual({
      deptRole: 'BM部 予約担当',
      checked: '予約・取消ができること',
      tested: true,
      ledger: true,
      noSecrets: true,
      noExternal: true,
    });
  });

  it('API のエラーをそのまま表示する', async () => {
    openWith('?pr=32');
    mockFetch(INFO, { status: 409, body: { error: 'この申請は、すでに AI担当に届いています' } });
    const user = userEvent.setup();
    render(<SubmitPage />);
    await screen.findByRole('button', { name: 'AI担当に申請する' });
    await fillAll(user);
    await user.click(screen.getByRole('button', { name: 'AI担当に申請する' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('すでに AI担当に届いています');
  });

  it('申請済みならフォームを出さない', async () => {
    openWith('?pr=32');
    mockFetch({ ...INFO, submitted: true, submittable: false });
    render(<SubmitPage />);
    expect(await screen.findByText('この申請は、すでに AI担当に届いています。')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'AI担当に申請する' })).not.toBeInTheDocument();
  });

  it('申請内容が足りなければ、申請ボタンを押せない', async () => {
    openWith('?pr=32');
    mockFetch({ ...INFO, missingRequirements: ['⑤ 削減が期待される時間'] });
    render(<SubmitPage />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'AI担当に申請する' })).toBeDisabled());
    expect(screen.getByRole('alert')).toHaveTextContent('⑤ 削減が期待される時間');
  });
});
