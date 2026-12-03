import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsSection } from './SettingsSection';
import { mailtoUrl, outlookComposeUrl } from '../lib/settings';

afterEach(() => vi.unstubAllGlobals());

function stub(get: object, put?: { status: number; body: object }) {
  const fn = vi.fn(async (_url: string, opts?: RequestInit) =>
    opts?.method === 'PUT' && put ? new Response(JSON.stringify(put.body), { status: put.status }) : new Response(JSON.stringify(get), { status: 200 }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('管理画面の設定（利用者登録の連絡先）', () => {
  it('読み込んで表示し、保存すると PUT で送る', async () => {
    const fn = stub({ membersNoticeTo: 'old@midac.jp', editable: true }, { status: 200, body: { membersNoticeTo: 'apps@midac.jp', editable: true } });
    const user = userEvent.setup();
    render(<SettingsSection />);
    const input = screen.getByLabelText(/利用者登録の連絡先/);
    expect(await screen.findByDisplayValue('old@midac.jp')).toBe(input);
    await user.clear(input);
    await user.type(input, 'apps@midac.jp');
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('保存しました')).toBeInTheDocument();
    expect(fn.mock.calls[1][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ membersNoticeTo: 'apps@midac.jp' }) });
  });

  it('保存の誤りを表示する', async () => {
    stub({ membersNoticeTo: '', editable: true }, { status: 400, body: { error: '「x」はメールアドレスではありません' } });
    const user = userEvent.setup();
    render(<SettingsSection />);
    await user.type(screen.getByLabelText(/利用者登録の連絡先/), 'x');
    await user.click(await screen.findByRole('button', { name: '保存' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('メールアドレスではありません');
  });

  it('静的 Web アプリでは変更できない（保存ボタンなし・読み取り専用）', async () => {
    stub({ membersNoticeTo: 'env@midac.jp', editable: false });
    render(<SettingsSection />);
    expect(await screen.findByText(/この環境（静的 Web アプリ）では変更できません/)).toBeInTheDocument();
    expect(screen.getByLabelText(/利用者登録の連絡先/)).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: '保存' })).not.toBeInTheDocument();
  });
});

describe('メールを開くリンク', () => {
  it('Outlook（ブラウザ）は宛先・件名・本文入りの新規メール。空白は %20', () => {
    const url = new URL(outlookComposeUrl('apps@midac.jp', '件名 です', '本文\n2行目'));
    expect(url.origin + url.pathname).toBe('https://outlook.office.com/mail/deeplink/compose');
    expect(url.searchParams.get('to')).toBe('apps@midac.jp');
    expect(url.searchParams.get('subject')).toBe('件名 です');
    expect(url.searchParams.get('body')).toBe('本文\n2行目');
    expect(url.search).not.toContain('+');
  });

  it('メールアプリ（mailto）。宛先なしでも開ける', () => {
    expect(mailtoUrl('a@x.jp,b@x.jp', 'S', 'B')).toBe('mailto:a%40x.jp,b%40x.jp?subject=S&body=B');
    expect(mailtoUrl('', 'S', 'B')).toBe('mailto:?subject=S&body=B');
  });
});
