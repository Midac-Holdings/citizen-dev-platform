import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

const NOW = Date.UTC(2026, 11, 16, 0, 30); // 日本時間 12/16 09:30
const now = () => NOW;
const htmlFile = (name: string, body: string) => new File([body], name, { type: 'text/html' });

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** テスト用の画面と同じ：保存先がない */
function notConfiguredFetch() {
  return vi.fn(async () => json(503, { error: 'この環境ではファイルを保存しません', code: 'not-configured' }));
}

/** 本番と同じ：基盤のファイル保存 API をまねる */
function fakeApi(user = 'hanako@midac.example') {
  const files: { id: string; kind: string; name: string; size: number; uploadedAt: string; uploadedBy: string; data: string }[] = [];
  let n = 0;
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'https://app.example');
    expect(url.pathname.startsWith('/api/files/cp-hpdesignkakunin')).toBe(true);
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      n += 1;
      const id = `${body.kind}/2026/12/16/0930${String(n).padStart(2, '0')}_abcde${n}_${body.file.name}`;
      const f = { id, kind: body.kind, name: body.file.name, size: 1, uploadedAt: new Date(NOW + n * 1000).toISOString(), uploadedBy: user, data: body.file.data };
      files.push(f);
      const { data: _d, ...entry } = f;
      return json(200, { file: entry });
    }
    if (url.pathname.endsWith('/download')) {
      const f = files.find((x) => x.id === url.searchParams.get('id'));
      if (!f) return json(404, { error: 'ありません' });
      const bin = atob(f.data);
      return new Response(Uint8Array.from(bin, (c) => c.charCodeAt(0)), { status: 200 });
    }
    const month = url.searchParams.get('month');
    const kind = url.searchParams.get('kind');
    const list = files.filter((f) => f.kind === kind && month === '2026-12').map(({ data: _d, ...e }) => e);
    return json(200, { month, files: list });
  });
  return { fn, files };
}

// jsdom はフォームの送信（画面の移動）ができないので、送信したことだけを記録する
const submitted: { action: string; target: string; html: string }[] = [];
beforeEach(() => {
  submitted.length = 0;
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    submitted.push({ action: this.getAttribute('action') ?? '', target: this.target, html: (this.elements.namedItem('html') as HTMLInputElement).value });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('App', () => {
  it('ポータルに戻るリンクがある', async () => {
    vi.stubGlobal('fetch', notConfiguredFetch());
    render(<App now={now} />);
    expect(screen.getByRole('link', { name: /ポータルに戻る/ })).toHaveAttribute('href', '/');
    expect(await screen.findByText(/まだ案はありません/)).toBeInTheDocument();
  });

  it('テスト用の画面では、このブラウザ内に保存し、その旨を表示する', async () => {
    vi.stubGlobal('fetch', notConfiguredFetch());
    const user = userEvent.setup();
    const { unmount } = render(<App now={now} />);
    expect(await screen.findByText(/このブラウザ内（localStorage）にだけ保存/)).toBeInTheDocument();

    await user.upload(screen.getByLabelText('HTML ファイル'), htmlFile('top-a.html', '<h1>A案のトップ</h1>'));
    expect(screen.getByLabelText('案の名前')).toHaveValue('top-a');
    await user.clear(screen.getByLabelText('案の名前'));
    await user.type(screen.getByLabelText('案の名前'), 'A案');
    await user.click(screen.getByRole('button', { name: 'アップする' }));

    // アップすると、その案の表示画面になる。案は、表示用の API に送って、隔離した枠の中に表示する
    const frame = await screen.findByTitle('デザイン案：A案');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
    await waitFor(() => expect(submitted).toEqual([{ action: '/api/html-view/cp-hpdesignkakunin', target: frame.getAttribute('name'), html: '<h1>A案のトップ</h1>' }]));

    await user.type(screen.getByLabelText('場所（任意）'), 'トップの見出し');
    await user.type(screen.getByLabelText('コメント'), 'もう少し大きく');
    await user.click(screen.getByRole('button', { name: 'コメントを追加' }));
    expect(await screen.findByText('もう少し大きく')).toBeInTheDocument();
    expect(screen.getByText(/トップの見出し/)).toBeInTheDocument();
    expect(screen.getByText('コメント（1件）')).toBeInTheDocument();

    // 開き直しても残っている
    unmount();
    render(<App now={now} />);
    await user.click(await screen.findByRole('button', { name: /A案/ }));
    expect(await screen.findByText('もう少し大きく')).toBeInTheDocument();
  });

  it('本番では共有の保存先に案とコメントを保存し、ほかの人の分も表示する', async () => {
    const api = fakeApi();
    vi.stubGlobal('fetch', api.fn);
    const user = userEvent.setup();
    const { unmount } = render(<App now={now} />);
    expect(await screen.findByText(/このアプリを使える全員が見られます/)).toBeInTheDocument();
    expect(screen.queryByText(/このブラウザ内（localStorage）にだけ保存/)).not.toBeInTheDocument();

    await user.upload(screen.getByLabelText('HTML ファイル'), htmlFile('B案.html', '<p>こんにちは</p>'));
    await user.click(screen.getByRole('button', { name: 'アップする' }));
    await screen.findByTitle('デザイン案：B案');
    await waitFor(() => expect(submitted.map((x) => x.html)).toEqual(['<p>こんにちは</p>']));
    expect(api.files[0]).toMatchObject({ kind: 'designs', name: 'B案.html' });

    await user.type(screen.getByLabelText('コメント'), '色が良い');
    await user.click(screen.getByRole('button', { name: 'コメントを追加' }));
    expect(await screen.findByText('色が良い')).toBeInTheDocument();
    expect(api.files[1].kind).toMatch(/^c-20261216/);
    expect(api.files[1].name).toBe('comment.json');

    // 別の人が開いても、案とコメントが見える
    unmount();
    render(<App now={now} />);
    await user.click(await screen.findByRole('button', { name: /B案/ }));
    expect(await screen.findByText('色が良い')).toBeInTheDocument();
    expect(screen.getAllByText(/hanako@midac\.example/).length).toBeGreaterThan(0);
  });

  it('HTML 以外のファイルはアップしない', async () => {
    vi.stubGlobal('fetch', notConfiguredFetch());
    const user = userEvent.setup({ applyAccept: false });
    render(<App now={now} />);
    await screen.findByText(/まだ案はありません/);
    await user.upload(screen.getByLabelText('HTML ファイル'), new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    await user.click(screen.getByRole('button', { name: 'アップする' }));
    expect(screen.getByText(/HTML ファイル（\.html）を選んでください/)).toBeInTheDocument();
  });

  it('見本で表示を確かめられる（保存しない・コメント欄なし）', async () => {
    vi.stubGlobal('fetch', notConfiguredFetch());
    const user = userEvent.setup();
    render(<App now={now} />);
    await screen.findByText(/まだ案はありません/);
    await user.click(screen.getByRole('button', { name: '見本で表示を確かめる' }));
    expect(await screen.findByTitle('デザイン案：表示の見本')).toBeInTheDocument();
    await waitFor(() => expect(submitted[0].html).toContain('動き：OK'));
    expect(screen.queryByLabelText('コメント')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /一覧に戻る/ }));
    expect(await screen.findByText(/まだ案はありません/)).toBeInTheDocument();
  });

  it('スマホ幅に切り替えられる', async () => {
    vi.stubGlobal('fetch', notConfiguredFetch());
    const user = userEvent.setup();
    render(<App now={now} />);
    await screen.findByText(/まだ案はありません/);
    await user.upload(screen.getByLabelText('HTML ファイル'), htmlFile('c.html', '<p>c</p>'));
    await user.click(screen.getByRole('button', { name: 'アップする' }));
    const frame = await screen.findByTitle('デザイン案：c');
    await user.click(screen.getByRole('button', { name: 'スマホ幅' }));
    expect(frame).toHaveClass('sp');
  });
});
