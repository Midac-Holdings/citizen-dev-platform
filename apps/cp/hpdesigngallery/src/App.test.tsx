import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { clearCache, LOCAL_KEY } from './store';

const notConfigured = () => new Response(JSON.stringify({ error: 'x', code: 'not-configured' }), { status: 503 });

function htmlFile(name: string, html: string) {
  return new File([html], name, { type: 'text/html' });
}

describe('App（テスト用の画面＝ブラウザ内に保存）', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCache();
    vi.stubGlobal('fetch', vi.fn(async () => notConfigured()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ポータルに戻るリンクがある', async () => {
    render(<App />);
    expect(screen.getByRole('link', { name: /ポータルに戻る/ })).toHaveAttribute('href', '/');
    expect(await screen.findByText(/このブラウザの中にだけ保存され/)).toBeInTheDocument();
  });

  it('HTML をアップすると一覧に出て、開くとコメントを追加できる', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/まだ展示がありません/);

    await user.upload(screen.getByLabelText('HTML ファイル'), htmlFile('top-a.html', '<html><head><title>トップA案</title></head><body><h1>Hello</h1></body></html>'));
    await waitFor(() => expect(screen.getByLabelText('案の名前')).toHaveValue('トップA案'));
    await user.type(screen.getByLabelText('説明（任意）'), '青系');
    await user.click(screen.getByRole('button', { name: 'アップする' }));

    expect(await screen.findByText('「トップA案」を展示しました')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(LOCAL_KEY)!).designs).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'トップA案 を開く' }));
    const frame = screen.getByTitle('デザイン案：トップA案') as HTMLIFrameElement;
    expect(frame).toHaveAttribute('src', 'viewer.html');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');

    await user.type(screen.getByLabelText('コメントを書く'), 'ボタンを大きく');
    await user.click(screen.getByRole('button', { name: 'コメントを追加' }));
    expect(await screen.findByText('ボタンを大きく')).toBeInTheDocument();
    expect(screen.getByText('コメント（1件）')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /一覧に戻る/ }));
    expect(screen.getByText('💬 1件')).toBeInTheDocument();
    expect(screen.getByText('No.01')).toBeInTheDocument();
  });

  it('HTML 以外のファイルはアップできない', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<App />);
    await screen.findByText(/まだ展示がありません/);
    await user.upload(screen.getByLabelText('HTML ファイル'), new File(['a,b'], 'data.csv', { type: 'text/csv' }));
    expect(await screen.findByText(/HTML ファイル（.html \/ .htm）を選んでください/)).toBeInTheDocument();
  });

  it('空のコメントは追加できない', async () => {
    localStorage.setItem(
      LOCAL_KEY,
      JSON.stringify({ designs: [{ id: 'd1', title: 'B案', note: '', fileName: 'b.html', html: '<p>b</p>', uploadedAt: '2026-12-21T00:00:00Z', uploadedBy: 'あなた' }], comments: [] }),
    );
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: 'B案 を開く' }));
    await user.click(screen.getByRole('button', { name: 'コメントを追加' }));
    expect(screen.getByText('コメントを入れてください')).toBeInTheDocument();
  });
});

describe('App（ドロップ・前後の案）', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCache();
    vi.stubGlobal('fetch', vi.fn(async () => notConfigured()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('HTML ファイルをドロップすると選ばれる', async () => {
    render(<App />);
    await screen.findByText(/まだ展示がありません/);
    const zone = screen.getByText('HTML ファイルをここにドロップ').closest('label')!;
    const file = htmlFile('drop.html', '<title>ドロップ案</title><p>x</p>');
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    await waitFor(() => expect(screen.getByLabelText('案の名前')).toHaveValue('ドロップ案'));
    expect(screen.getByText('drop.html')).toBeInTheDocument();
  });

  it('詳細から前後の案に移れる', async () => {
    const d = (id: string, title: string, at: string) => ({ id, title, note: '', fileName: `${id}.html`, html: '<p>x</p>', uploadedAt: at, uploadedBy: 'あなた' });
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ designs: [d('a', '古い案', '2026-12-20T00:00:00Z'), d('b', '新しい案', '2026-12-21T00:00:00Z')], comments: [] }));
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole('button', { name: '新しい案 を開く' }));
    expect(screen.getByRole('heading', { name: '新しい案' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新しい案へ' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '前の案へ' }));
    expect(screen.getByRole('heading', { name: '古い案' })).toBeInTheDocument();
    expect(screen.getByText('No.01')).toBeInTheDocument();
  });
});

describe('App（社内の保存先）', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCache();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('保存先のデザイン案とコメントを表示する', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/download')) {
          const id = decodeURIComponent(url.split('id=')[1]);
          const body = id.startsWith('designs/')
            ? { type: 'design', title: 'C案', note: '', fileName: 'c.html', html: '<p>c</p>' }
            : { type: 'comment', designId: 'designs/2026/12/21/1_a_design.json', text: 'いいですね' };
          return new Response(JSON.stringify(body));
        }
        const kind = new URL(url, 'http://localhost').searchParams.get('kind');
        const month = new URL(url, 'http://localhost').searchParams.get('month');
        if (month !== '2026-12') return new Response(JSON.stringify({ files: [] }));
        const files =
          kind === 'designs'
            ? [{ id: 'designs/2026/12/21/1_a_design.json', kind, name: 'design.json', size: 1, uploadedAt: '2026-12-21T01:00:00Z', uploadedBy: 'taro@example.com' }]
            : [{ id: 'comments/2026/12/21/2_b_comment.json', kind, name: 'comment.json', size: 1, uploadedAt: '2026-12-21T02:00:00Z', uploadedBy: 'hanako@example.com' }];
        return new Response(JSON.stringify({ files }));
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText(/全社員が見られます/)).toBeInTheDocument();
    expect(await screen.findByText('💬 1件')).toBeInTheDocument();
    expect(screen.getByText(/^taro・/)).toBeInTheDocument();
    expect(screen.getByTitle('C案 の縮小表示')).toHaveAttribute('src', 'viewer.html');
    await user.click(screen.getByRole('button', { name: 'C案 を開く' }));
    expect(screen.getByText('いいですね')).toBeInTheDocument();
    expect(screen.getByText(/^hanako・/)).toBeInTheDocument();
  });

  it('保存先につながらないときはメッセージを出す', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: '保存先に接続できませんでした' }), { status: 502 })));
    render(<App />);
    expect(await screen.findByText('保存先に接続できませんでした')).toBeInTheDocument();
  });
});
