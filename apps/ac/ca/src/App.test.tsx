import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from './App';
import { toCsv } from './csv';
import { SAMPLE_PAYMENTS, SAMPLE_RECEIVABLES } from './data';

const csvFile = (name: string, rows: string[][]) => new File([toCsv(rows)], name, { type: 'text/csv' });

describe('App', () => {
  it('ポータルに戻るリンクと保存先の表示がある', () => {
    render(<App />);
    expect(screen.getByRole('link', { name: /ポータルに戻る/ })).toHaveAttribute('href', '/');
    expect(screen.getByText(/このブラウザ内（localStorage）/)).toBeInTheDocument();
  });

  it('債権と入金の CSV をアップすると消込結果が表示され、保存される', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    expect(screen.getByText(/両方アップすると/)).toBeInTheDocument();
    await user.upload(screen.getByLabelText('債権の CSV ファイル'), csvFile('債権.csv', SAMPLE_RECEIVABLES));
    await user.upload(screen.getByLabelText('入金の CSV ファイル'), csvFile('入金.csv', SAMPLE_PAYMENTS));

    expect(await screen.findByText('債権.csv：5件')).toBeInTheDocument();
    expect(screen.queryByText('消込結果（請求書 5件）')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /消込開始/ }));
    expect(screen.getByText('消込結果（請求書 5件）')).toBeInTheDocument();
    expect(screen.getAllByText('消込済（複数の請求をまとめて入金）')).toHaveLength(2);
    expect(screen.getByText('要確認（金額のみ一致）')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /未消込の入金/ }));
    expect(within(screen.getByRole('table')).getByText('ﾐﾅﾐﾔﾏ(ｶ')).toBeInTheDocument();

    unmount();
    render(<App />);
    expect(screen.getByText('消込結果（請求書 5件）')).toBeInTheDocument();
  });

  it('必要な列がない CSV はエラーを表示する', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.upload(screen.getByLabelText('入金の CSV ファイル'), csvFile('x.csv', [['日付', 'メモ'], ['1', '2']]));
    expect(await screen.findByText(/列が見つかりません/)).toBeInTheDocument();
  });

  it('全データ削除でデータと結果だけが消え、設定は残り、同じファイルを選び直せる', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<App />);
    expect(screen.getByRole('button', { name: '全データ削除' })).toBeDisabled();
    const fee = screen.getByLabelText(/振込手数料として認める差額/);
    await user.clear(fee);
    await user.type(fee, '660');
    await user.upload(screen.getByLabelText('債権の CSV ファイル'), csvFile('債権.csv', SAMPLE_RECEIVABLES));
    await user.upload(screen.getByLabelText('入金の CSV ファイル'), csvFile('入金.csv', SAMPLE_PAYMENTS));
    await user.click(screen.getByRole('button', { name: /消込開始/ }));
    expect(await screen.findByText('消込結果（請求書 5件）')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '全データ削除' }));
    expect(screen.getByText(/両方アップすると/)).toBeInTheDocument();
    expect(screen.queryByText('債権.csv：5件')).not.toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem('ac-ca:v1') ?? '{}');
    expect(stored).toMatchObject({ receivables: [], payments: [], fee: 660, started: false });
    expect(screen.getByLabelText(/振込手数料として認める差額/)).toHaveValue(660);

    await user.upload(screen.getByLabelText('債権の CSV ファイル'), csvFile('債権.csv', SAMPLE_RECEIVABLES));
    expect(await screen.findByText('債権.csv：5件')).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('両方そろうまで消込開始は押せず、データや設定を変えると押し直しになる', async () => {
    const user = userEvent.setup();
    render(<App />);
    const start = screen.getByRole('button', { name: /消込開始/ });
    expect(start).toBeDisabled();
    await user.upload(screen.getByLabelText('債権の CSV ファイル'), csvFile('債権.csv', SAMPLE_RECEIVABLES));
    await screen.findByText('債権.csv：5件');
    expect(start).toBeDisabled();
    await user.upload(screen.getByLabelText('入金の CSV ファイル'), csvFile('入金.csv', SAMPLE_PAYMENTS));
    await screen.findByText('入金.csv：5件');
    expect(start).toBeEnabled();

    await user.click(start);
    expect(screen.getByText('消込結果（請求書 5件）')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/振込手数料として認める差額/), '0');
    expect(screen.queryByText('消込結果（請求書 5件）')).not.toBeInTheDocument();
    expect(screen.getByText(/「消込開始」を押すと/)).toBeInTheDocument();
  });

  it('アップした CSV を保存先に送り、アップ履歴に表示してダウンロードできる', async () => {
    const saved: { kind: string; name: string }[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        saved.push({ kind: body.kind, name: body.file.name });
        expect(atob(body.file.data).length).toBeGreaterThan(0);
        return new Response(JSON.stringify({ file: { id: `${body.kind}/2026/12/11/083000_aaaaaa_${body.file.name}`, kind: body.kind, name: body.file.name, size: 10, uploadedAt: '2026-12-10T23:30:00.000Z', uploadedBy: 'taro@midac.example' } }));
      }
      expect(url).toMatch(/^\/api\/files\/ac-ca\?month=\d{4}-\d{2}$/);
      const files = saved.map((f) => ({ id: `${f.kind}/2026/12/11/083000_aaaaaa_${f.name}`, kind: f.kind, name: f.name, size: 2048, uploadedAt: '2026-12-10T23:30:00.000Z', uploadedBy: 'taro@midac.example' }));
      return new Response(JSON.stringify({ month: '2026-12', files }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText('この月にアップされたファイルはありません。')).toBeInTheDocument();
    await user.upload(screen.getByLabelText('債権の CSV ファイル'), csvFile('債権.csv', SAMPLE_RECEIVABLES));
    await user.upload(screen.getByLabelText('入金の CSV ファイル'), csvFile('入金.csv', SAMPLE_PAYMENTS));
    expect(await screen.findAllByText('保存しました（12/11 08:30）')).toHaveLength(2);
    expect(saved).toEqual([{ kind: 'receivables', name: '債権.csv' }, { kind: 'payments', name: '入金.csv' }]);

    const table = await screen.findByRole('table', { name: 'アップ履歴' });
    expect(within(table).getByText('債権')).toBeInTheDocument();
    expect(within(table).getByText('入金.csv')).toBeInTheDocument();
    expect(within(table).getAllByText('taro@midac.example')).toHaveLength(2);
    const links = within(table).getAllByRole('link', { name: /ダウンロード/ });
    expect(links[0]).toHaveAttribute('href', `/api/files/ac-ca/download?id=${encodeURIComponent('receivables/2026/12/11/083000_aaaaaa_債権.csv')}`);
  });

  it('テスト用の画面（保存先なし）では、保存しないことを表示し、消込は続けられる', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText('この画面（テスト用）ではファイルを保存しません')).toBeInTheDocument();
    await user.upload(screen.getByLabelText('債権の CSV ファイル'), csvFile('債権.csv', SAMPLE_RECEIVABLES));
    expect(await screen.findAllByText('この画面（テスト用）ではファイルを保存しません')).toHaveLength(2);
    expect(screen.getByText('債権.csv：5件')).toBeInTheDocument();
  });

  it('保存に失敗しても、エラーを表示して消込は続けられる', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? new Response(JSON.stringify({ error: 'ファイルの保存先に接続できませんでした' }), { status: 502 })
        : new Response(JSON.stringify({ month: '2026-12', files: [] })),
    ));
    const user = userEvent.setup();
    render(<App />);
    await user.upload(screen.getByLabelText('入金の CSV ファイル'), csvFile('入金.csv', SAMPLE_PAYMENTS));
    expect(await screen.findByText('ファイルの保存先に接続できませんでした。消込はこのまま続けられます')).toBeInTheDocument();
    expect(screen.getByText(/入金.csv：\d+件/)).toBeInTheDocument();
  });
});
