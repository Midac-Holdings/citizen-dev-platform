import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App';

function go(hash: string) {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function apply(item: string, amount: string, quantity = '1') {
  await userEvent.type(screen.getByLabelText('品名'), item);
  await userEvent.clear(screen.getByLabelText('数量'));
  await userEvent.type(screen.getByLabelText('数量'), quantity);
  await userEvent.type(screen.getByLabelText('金額（合計・円）'), amount);
  await userEvent.click(screen.getByRole('button', { name: '申請する' }));
}

const ROSTER: Record<string, string> = {
  'G長': 'g@example.com',
  '副部長・次長': 'jicho@example.com',
  '総務部長': 'somu@example.com',
  '部長・室長': 'bucho@example.com',
  '社長': 'shacho@example.com',
};

/** 名簿（メールアドレス,グレード）を、管理者ページを通さずに用意する */
function seedRoster() {
  localStorage.setItem(
    'bm-equipment.members',
    JSON.stringify(
      Object.fromEntries(Object.entries(ROSTER).map(([grade, email]) => [email, { name: `${grade}テスト`, grade }])),
    ),
  );
}

/** そのグレードの人のメールアドレスを入れる */
async function chooseRole(grade: string) {
  await signIn(ROSTER[grade]);
}

/** 右上でメールアドレスを入れる（試作用。本番は Microsoft 365 から読み取る予定） */
async function signIn(email: string) {
  const change = screen.queryByRole('button', { name: 'メールアドレスを変える（試作用）' });
  if (change) await userEvent.click(change);
  const box = screen.getByLabelText(/あなたのメールアドレス/);
  await userEvent.clear(box);
  await userEvent.type(box, email);
  await userEvent.click(screen.getByRole('button', { name: '決定' }));
}

afterEach(() => {
  window.location.hash = '';
});

describe('備品申請', () => {
  it('申請すると履歴に追加され、再表示しても残る', async () => {
    const { unmount } = render(<App />);
    await userEvent.selectOptions(screen.getByLabelText('種類'), 'PC周辺機器');
    await apply('USBマウス', '3000', '2');

    expect(screen.getByRole('status')).toHaveTextContent('申請しました');
    const rows = within(screen.getByRole('table', { name: '申請履歴' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('PC周辺機器USBマウス23,000円申請中（G長の決裁待ち）');

    unmount();
    render(<App />);
    expect(screen.getByRole('table', { name: '申請履歴' })).toHaveTextContent('USBマウス');
  });

  it('品名が空なら申請できない', async () => {
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: '申請する' }));
    expect(screen.getByRole('alert')).toHaveTextContent('品名を入力してください');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('金額が空なら申請できない', async () => {
    render(<App />);
    await userEvent.type(screen.getByLabelText('品名'), 'ノート');
    await userEvent.click(screen.getByRole('button', { name: '申請する' }));
    expect(screen.getByRole('alert')).toHaveTextContent('金額（合計・円）を入力してください');
  });

  it('試作版である旨を表示する', () => {
    render(<App />);
    expect(screen.getByRole('note')).toHaveTextContent('このブラウザ内にだけ保存');
  });

  it('以前の形式で保存された申請も「申請中」として表示される', () => {
    localStorage.setItem(
      'bm-equipment.requests',
      JSON.stringify([{ id: 'old-1', createdAt: '2026/11/1', kind: '文房具', item: '付箋', quantity: 3, reason: '' }]),
    );
    render(<App />);
    const rows = within(screen.getByRole('table', { name: '申請履歴' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('文房具付箋3未入力申請中');
  });

  it('自分の役職の番の申請だけが「自分が承認するもの」に出る', async () => {
    seedRoster();
    render(<App />);
    await apply('ボールペン', '1000');
    await apply('モニター', '80000');

    await chooseRole('G長');
    const mine = screen.getByRole('table', { name: '自分が承認するもの' });
    expect(mine).toHaveTextContent('ボールペン');
    expect(mine).not.toHaveTextContent('モニター');

    await chooseRole('副部長・次長');
    expect(screen.getByRole('table', { name: '自分が承認するもの' })).toHaveTextContent('モニター');
  });

  it('申請画面で承認すると次の人に回り、最後の決裁で承認済みになる', async () => {
    seedRoster();
    render(<App />);
    await apply('モニター', '80000');
    await chooseRole('副部長・次長');
    await userEvent.click(screen.getByRole('link', { name: '開く' }));

    expect(screen.getByRole('list', { name: '承認の順番' })).toHaveTextContent(
      '副部長・次長（起案承認）いま総務部長（合議）部長・室長（決裁）',
    );
    expect(screen.getByLabelText('メール文面')).toHaveTextContent('承認画面：');
    await userEvent.click(screen.getByRole('button', { name: '承認' }));
    expect(screen.getByRole('status')).toHaveTextContent('次は 総務部長 の番です');

    go('#');
    await chooseRole('総務部長');
    await userEvent.click(screen.getByRole('link', { name: '開く' }));
    await userEvent.click(screen.getByRole('button', { name: '承認' }));

    go('#');
    await chooseRole('部長・室長');
    await userEvent.click(screen.getByRole('link', { name: '開く' }));
    await userEvent.click(screen.getByRole('button', { name: '承認' }));
    expect(screen.getByRole('status')).toHaveTextContent('承認済みになりました');

    go('#');
    expect(screen.getByRole('table', { name: '申請履歴' })).toHaveTextContent('承認済み');
    expect(screen.queryByRole('table', { name: '自分が承認するもの' })).not.toBeInTheDocument();
  });

  it('差し戻しは理由が必要で、申請者が直して再申請できる', async () => {
    seedRoster();
    render(<App />);
    await apply('ボールペン', '1000');
    await chooseRole('G長');
    await userEvent.click(screen.getByRole('link', { name: '開く' }));

    await userEvent.click(screen.getByRole('button', { name: '差し戻し' }));
    expect(screen.getByRole('alert')).toHaveTextContent('差し戻しの理由を入力してください');
    await userEvent.type(screen.getByLabelText(/コメント/), '色を書いてください');
    await userEvent.click(screen.getByRole('button', { name: '差し戻し' }));
    expect(screen.getByRole('list', { name: '経過' })).toHaveTextContent('理由：色を書いてください');

    go('#');
    expect(screen.getByRole('table', { name: '申請履歴' })).toHaveTextContent('差し戻し');
    await userEvent.click(screen.getByRole('button', { name: '直して再申請' }));
    await userEvent.clear(screen.getByLabelText('品名'));
    await userEvent.type(screen.getByLabelText('品名'), 'ボールペン（黒）');
    await userEvent.click(screen.getByRole('button', { name: '直して再申請する' }));
    expect(screen.getByRole('status')).toHaveTextContent('再申請しました');
    expect(screen.getByRole('table', { name: '自分が承認するもの' })).toHaveTextContent('ボールペン（黒）');
  });

  it('却下すると承認の欄から消え、履歴は「却下」になる', async () => {
    seedRoster();
    render(<App />);
    await apply('ボールペン', '1000');
    await chooseRole('G長');
    await userEvent.click(screen.getByRole('link', { name: '開く' }));
    await userEvent.click(screen.getByRole('button', { name: '却下' }));
    go('#');
    expect(screen.getByRole('table', { name: '申請履歴' })).toHaveTextContent('却下');
    expect(screen.queryByRole('table', { name: '自分が承認するもの' })).not.toBeInTheDocument();
  });

  it('自分の番でなければ申請画面に承認ボタンが出ない', async () => {
    seedRoster();
    render(<App />);
    await apply('ボールペン', '1000');
    await chooseRole('社長');
    await userEvent.click(screen.getByRole('link', { name: 'くわしく' }));
    expect(screen.queryByRole('button', { name: '承認' })).not.toBeInTheDocument();
    expect(screen.getByText(/G長」の決裁待ち/)).toBeInTheDocument();
  });

  it('管理者ページで読み込んだ名簿とメールアドレスを照合してグレードが決まる', async () => {
    render(<App />);
    await apply('ボールペン', '1000');
    go('#/admin');
    const box = screen.getByLabelText(/名簿（CSV/);
    await userEvent.clear(box);
    await userEvent.type(box, '名前,メールアドレス,グレード{enter}見本 花子,g-cho@example.com,G長');
    await userEvent.click(screen.getByRole('button', { name: '一覧を読み込む' }));
    expect(screen.getByRole('status')).toHaveTextContent('1人分を読み込みました');

    go('#');
    await signIn('G-CHO@example.com');
    const who = screen.getByLabelText('ログイン中の人');
    expect(who).toHaveTextContent('見本 花子G長');
    expect(screen.getByText(/見本 花子さん（G長）が承認する番の申請です/)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: '自分が承認するもの' })).toHaveTextContent('ボールペン');
  });

  it('名簿にないメールアドレスでは承認できず、自分でグレードを選ぶこともできない', async () => {
    seedRoster();
    render(<App />);
    await apply('ボールペン', '1000');
    await signIn('someone@example.com');
    expect(screen.getByLabelText('ログイン中の人')).toHaveTextContent('someone@example.com（名簿にありません）');
    expect(screen.queryByRole('table', { name: '自分が承認するもの' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/あなたの役職/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'くわしく' }));
    expect(screen.queryByRole('button', { name: '承認' })).not.toBeInTheDocument();
  });

  it('以前の版で保存した名簿（メールアドレス → グレード）もそのまま使える', async () => {
    localStorage.setItem('bm-equipment.members', JSON.stringify({ 'old@example.com': 'G長' }));
    render(<App />);
    await signIn('old@example.com');
    expect(screen.getByLabelText('ログイン中の人')).toHaveTextContent('old@example.comG長');
  });

  it('以前の版で自分で選んだ役職は使われない', () => {
    seedRoster();
    localStorage.setItem('bm-equipment.me', JSON.stringify({ email: '', role: '社長' }));
    render(<App />);
    expect(screen.getByText(/名簿に登録されている人には/)).toBeInTheDocument();
  });

  it('管理者ページで決裁権限の表を差し替えられる', async () => {
    render(<App />);
    go('#/admin');
    const box = screen.getByLabelText(/表を差し替える/);
    await userEvent.clear(box);
    await userEvent.type(box, '10000,,,G長{enter},部長・室長,総務部長,社長');
    await userEvent.click(screen.getByRole('button', { name: 'この表を読み込む' }));
    expect(screen.getByRole('table', { name: '決裁権限の表' })).toHaveTextContent('10,000円超部長・室長総務部長社長');

    go('#');
    await apply('いす', '20000');
    expect(screen.getByRole('table', { name: '申請履歴' })).toHaveTextContent('部長・室長の起案承認待ち');
  });

  it('管理者ページでまちがった表はエラーになる', async () => {
    render(<App />);
    go('#/admin');
    const box = screen.getByLabelText(/表を差し替える/);
    await userEvent.clear(box);
    await userEvent.type(box, '10000,,,課長');
    await userEvent.click(screen.getByRole('button', { name: 'この表を読み込む' }));
    expect(screen.getByRole('alert')).toHaveTextContent('決裁者は必ず役職の一覧から書いてください');
  });
});
