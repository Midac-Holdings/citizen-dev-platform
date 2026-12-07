import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from './App';
import { APPLICATIONS_CSV, EMPLOYEES_ROWS, makeXlsx } from './testdata';

describe('App', () => {
  it('ポータルに戻るリンクと、作業手順がある', () => {
    render(<App />);
    expect(screen.getByRole('link', { name: /ポータルに戻る/ })).toHaveAttribute('href', '/');
    expect(screen.getByText(/① サイトにログイン/)).toBeInTheDocument();
    expect(screen.getByText(/「利用履歴」→「申込一覧」/)).toBeInTheDocument();
    expect(screen.getByText(/どこにも送りません/)).toBeInTheDocument();
  });

  it('ログアウトの確認にチェックするまで、申込一覧は入れられない', async () => {
    render(<App />);
    expect(screen.getByText(/先に、サイトからログアウトして/)).toBeInTheDocument();
    expect(screen.getAllByText('貼り付けた表を読む')).toHaveLength(1); // 職員一覧の分だけある
    await userEvent.click(screen.getByLabelText('サイトからログアウトしました'));
    expect(screen.getAllByText('貼り付けた表を読む')).toHaveLength(2);
  });

  it('申込一覧（ファイル）と職員一覧（Excel）を入れると、結果が出る', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.click(screen.getByLabelText('サイトからログアウトしました'));
    const inputs = container.querySelectorAll<HTMLInputElement>('input[type=file]');
    await user.upload(inputs[0], new File([APPLICATIONS_CSV], '申込一覧.csv', { type: 'text/csv' }));
    await user.upload(inputs[1], new File([makeXlsx(EMPLOYEES_ROWS) as BlobPart], '職員一覧.xlsx'));
    expect(await screen.findByText(/申込 3 件（職員一覧と一致 2 件）/)).toBeInTheDocument();
    expect(screen.getByText('総務部人事G')).toBeInTheDocument();
    expect(screen.getByText(/確認が必要な行が 1 件/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Excel 用のファイルをダウンロード/ })).toBeEnabled();
  });

  it('画面の表をコピーして貼り付けても読める。見出しがなければ列を選べる', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByLabelText('サイトからログアウトしました'));
    const [appsBox, empsBox] = screen.getAllByPlaceholderText(/ここに貼り付け/);
    const [readApps, readEmps] = screen.getAllByText('貼り付けた表を読む');
    await user.click(appsBox);
    await user.paste('受付日\t番号\t名前\tメニュー名\t補助金額\n2026/11/05\t000123\t架空 太郎\tジム\t3000');
    await user.click(readApps);
    expect(await screen.findByText(/「会員番号」の列が見つかりません/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('申込一覧を入れる：会員番号の列'), '番号');
    expect(screen.queryByText(/「会員番号」の列が見つかりません/)).toBeNull();

    await user.click(empsBox);
    await user.paste(EMPLOYEES_ROWS.map((r) => r.join('\t')).join('\n'));
    await user.click(readEmps);
    expect(await screen.findByText(/申込 1 件（職員一覧と一致 1 件）/)).toBeInTheDocument();
  });
});
