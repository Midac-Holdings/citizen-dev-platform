import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from './App';

async function addMemo(title: string, content: string, tag = '') {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/見出し/), title);
  await user.type(screen.getByLabelText(/内容/), content);
  if (tag) await user.type(screen.getByLabelText('分類'), tag);
  await user.click(screen.getByRole('button', { name: '保存する' }));
  return user;
}

describe('App', () => {
  it('ポータルに戻るリンクと、保存先の説明がある', () => {
    render(<App />);
    expect(screen.getByRole('link', { name: /ポータルに戻る/ })).toHaveAttribute('href', '/');
    expect(screen.getByText(/このブラウザの中だけに保存/)).toBeInTheDocument();
  });

  it('見出しや内容が空だと保存できない', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '保存する' }));
    expect(screen.getByRole('alert')).toHaveTextContent('見出しを入力してください');
  });

  it('メモを保存すると一覧に出て、再表示しても残る', async () => {
    const { unmount } = render(<App />);
    await addMemo('A会館 空き状況', '12/10 午後 空き', '施設予約');
    expect(screen.getByText('メモの一覧（1件）')).toBeInTheDocument();
    expect(screen.getByText('12/10 午後 空き')).toBeInTheDocument();
    unmount();
    render(<App />);
    expect(screen.getByText('A会館 空き状況')).toBeInTheDocument();
  });

  it('さがす欄でしぼりこめる', async () => {
    render(<App />);
    await addMemo('A会館', '空きあり');
    const user = await addMemo('B会館', '満室');
    await user.type(screen.getByLabelText('さがす'), '満室');
    expect(screen.getByText('メモの一覧（1件）')).toBeInTheDocument();
    expect(screen.queryByText('A会館')).not.toBeInTheDocument();
  });

  it('メモを直したり削除したりできる', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<App />);
    const user = await addMemo('A会館', '空きあり');
    await user.click(screen.getByRole('button', { name: '直す' }));
    const title = screen.getByLabelText(/見出し/);
    await user.clear(title);
    await user.type(title, 'A会館（訂正）');
    await user.click(screen.getByRole('button', { name: '更新する' }));
    const item = screen.getByText('A会館（訂正）').closest('li')!;
    await user.click(within(item).getByRole('button', { name: '削除' }));
    expect(screen.getByText('メモの一覧（0件）')).toBeInTheDocument();
  });

  it('内容をコピーできる', async () => {
    render(<App />);
    const user = await addMemo('A会館', '空きあり');
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(screen.getByRole('button', { name: '内容をコピー' }));
    expect(writeText).toHaveBeenCalledWith('空きあり');
    expect(screen.getByRole('status')).toHaveTextContent('内容をコピーしました');
  });
});
