import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PDFDocument } from 'pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { extractPage } from './extract';
import { toValues } from './fields';

vi.mock('./extract', () => ({ extractPage: vi.fn() }));

afterEach(() => vi.mocked(extractPage).mockReset());

async function pdfFile(pages: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return new File([(await doc.save()) as BlobPart], 'マニフェスト.pdf', { type: 'application/pdf' });
}
const ok = (no: string) => ({ values: toValues({ kofu_no: no }), note: '' });

describe('App', () => {
  it('ポータルに戻るリンクがあり、保存されないことを知らせる', () => {
    render(<App />);
    expect(screen.getByRole('link', { name: /ポータルに戻る/ })).toHaveAttribute('href', '/');
    expect(screen.getByText(/このアプリには保存されません/)).toBeInTheDocument();
    expect(screen.getByText(/まだ文字は読み取りません/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '読み取る' })).toBeDisabled();
  });

  it('1ページずつ読み取り、失敗したページをやり直し、直した内容を Excel に出力する', async () => {
    const f = vi.mocked(extractPage).mockResolvedValueOnce(ok('111')).mockRejectedValueOnce(new Error('時間切れです')).mockResolvedValueOnce(ok('222'));
    const download = vi.fn();
    const user = userEvent.setup();
    render(<App download={download} />);
    await user.upload(screen.getByLabelText(/マニフェストの PDF/), await pdfFile(2));
    await user.click(screen.getByRole('button', { name: '読み取る' }));

    expect(await screen.findByText('時間切れです')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2ページ中 2ページが終わりました（失敗 1ページ）');
    await user.click(screen.getByText('2ページ目：読み取れませんでした'));
    await user.click(screen.getByRole('button', { name: '2ページ目をもう一度読み取る' }));
    expect(await screen.findByDisplayValue('222')).toBeInTheDocument();
    expect(f).toHaveBeenCalledTimes(3);

    await user.click(screen.getByText('1ページ目：読み取りました'));
    const box = screen.getByDisplayValue('111');
    await user.clear(box);
    await user.type(box, '119');
    expect(screen.getByDisplayValue('119')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Excel に出力する' }));
    await waitFor(() => expect(download).toHaveBeenCalledWith(expect.any(Blob), 'マニフェスト_見本.xlsx'));
    expect(screen.getByText('Excel に出力しました（2シート）。')).toBeInTheDocument();
  });

  it('PDF 以外を選ぶと知らせて、読み取れないようにする', async () => {
    render(<App />);
    await userEvent.setup({ applyAccept: false }).upload(screen.getByLabelText(/マニフェストの PDF/), new File(['a'], 'a.txt', { type: 'text/plain' }));
    expect(screen.getByRole('alert')).toHaveTextContent('PDF ファイルを選んでください');
    expect(screen.getByRole('button', { name: '読み取る' })).toBeDisabled();
  });
});
