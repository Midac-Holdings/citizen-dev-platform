import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import UpdatePage from './UpdatePage';
import { fixtureApps } from '../test/fixtures';
// @ts-expect-error 基盤のチェック（JavaScript。型定義なし）を、そのまま使って確かめる
import { checkRequirements } from '../../../tools/check-dept-test.mjs';
import {
  EMPTY_UPDATE,
  buildUpdateMembersNotice,
  buildUpdateRequest,
  splitAppPath,
  updateRequirementsSection,
  validateUpdate,
  type UpdateRequest,
} from './updateRequest';

const filled: UpdateRequest = {
  ...EMPTY_UPDATE,
  target: 'bm-meeting-room',
  appName: '会議室予約',
  dept: 'bm',
  slug: 'meeting-room',
  kinds: ['機能の追加'],
  feature: '予約一覧の画面',
  change: '週ごとの表示に\n切り替えられるようにする',
  reason: '1日ずつしか見られない',
  effect: '週の空き状況の確認が不要になる',
  hoursPerMonth: '3',
};

describe('アップデートの申請内容', () => {
  it('未入力の項目を指摘する', () => {
    expect(Object.keys(validateUpdate(EMPTY_UPDATE)).sort()).toEqual(['change', 'effect', 'feature', 'hoursPerMonth', 'kinds', 'target']);
    expect(validateUpdate(filled)).toEqual({});
    expect(validateUpdate({ ...filled, hoursPerMonth: '0' }).hoursPerMonth).toBeTruthy();
    expect(Object.keys(validateUpdate({ ...filled, target: 'other', appName: '', dept: 'BM', slug: '' })).sort()).toEqual(['appName', 'dept', 'slug']);
    expect(validateUpdate({ ...filled, accessChange: true, access: '特定メンバー', accessDetail: '', members: '' })).toMatchObject({
      accessDetail: expect.any(String),
      members: expect.any(String),
    });
  });

  it('アプリのパスから部署コードと英字名を取り出す', () => {
    expect(splitAppPath('/bm/meeting-room/')).toEqual({ dept: 'bm', slug: 'meeting-room' });
    expect(splitAppPath('/')).toBeNull();
  });

  it('PR の「申請内容（必須）」欄が、自動チェックを通る形になる', () => {
    const section = updateRequirementsSection(filled);
    expect(section).toContain('- ① アプリ名：会議室予約（アップデート）');
    expect(section).toContain('- ② 機能概要：【機能の追加】予約一覧の画面：週ごとの表示に 切り替えられるようにする');
    expect(section).toContain('- ③ 利用可能ユーザー：変更なし（今の利用者のまま）');
    expect(section).toContain('- フォルダ：apps/bm/meeting-room/');
    expect(checkRequirements(section)).toEqual([]);
  });

  it('依頼文に、対象フォルダ・変更の詳細・進め方が入り、メールアドレスは入らない', () => {
    const u = { ...filled, accessChange: true, access: '特定メンバー' as const, accessDetail: '総務G', members: 'yamada@midac.jp' };
    const text = buildUpdateRequest(u);
    expect(text).toContain('公開中の次の社内アプリをアップデート');
    expect(text).toContain('- フォルダ：apps/bm/meeting-room/');
    expect(text).toContain('## 変更の詳細');
    expect(text).toContain('変える理由（今困っていること）');
    expect(text).toContain('access を ["bm_meeting_room"]');
    expect(text).toContain('「会議室予約のアップデート（機能の追加）」');
    expect(text).not.toContain('yamada@midac.jp');
    const notice = buildUpdateMembersNotice(u);
    expect(notice).toContain('bm_meeting_room=yamada@midac.jp');
  });
});

describe('アップデートのページ', () => {
  beforeEach(() => localStorage.clear());

  it('アプリを選ぶと、依頼文を作れる', async () => {
    const user = userEvent.setup();
    render(<UpdatePage apps={fixtureApps} />);
    await user.click(screen.getByRole('button', { name: 'Claude Code への依頼文を作る' }));
    expect(screen.getByText('アップデートするアプリを選んでください')).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: /アップデートするアプリ/ }), 'bm-meeting-room');
    expect(screen.getByText(/対象：\/bm\/meeting-room\//)).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: '不具合の修正' }));
    await user.type(screen.getByRole('textbox', { name: /変える機能/ }), '予約の取消');
    await user.type(screen.getByRole('textbox', { name: /どう変えたいか/ }), '取消すると一覧から消えるようにする');
    await user.type(screen.getByRole('textbox', { name: /期待効果/ }), '問い合わせ対応が減る');
    await user.type(screen.getByRole('spinbutton', { name: /削減が期待される時間/ }), '2');
    await user.click(screen.getByRole('button', { name: 'Claude Code への依頼文を作る' }));

    const request = (screen.getByRole('textbox', { name: '依頼文' }) as HTMLTextAreaElement).value;
    expect(request).toContain('- ① アプリ名：会議室予約（アップデート）');
    expect(request).toContain('【不具合の修正】予約の取消：取消すると一覧から消えるようにする');
    expect(screen.queryByRole('region', { name: 'AI担当への連絡' })).not.toBeInTheDocument();
  });

  it('空欄で Tab を押すと例が入り、入力済みの欄とメールアドレスの欄には入らない', async () => {
    const user = userEvent.setup();
    render(<UpdatePage apps={fixtureApps} />);
    const change = screen.getByRole('textbox', { name: /どう変えたいか/ });
    expect(change).toHaveValue('');
    for (const [box, value] of [
      [screen.getByRole('textbox', { name: /変える機能/ }), '備品申請のトップページに「自分が承認するもの」の欄を追加'],
      [screen.getByRole('spinbutton', { name: /削減が期待される時間/ }), 3],
    ] as const) {
      await user.click(box);
      await user.tab();
      expect(box).toHaveValue(value);
      expect(box).toHaveFocus();
      await user.tab();
      expect(box).not.toHaveFocus();
    }
    await user.type(change, '自分で書いた文');
    await user.tab();
    expect(change).toHaveValue('自分で書いた文');
    await user.click(screen.getByRole('radio', { name: '変える' }));
    await user.click(screen.getByRole('radio', { name: '特定メンバー' }));
    const members = screen.getByRole('textbox', { name: /メールアドレス/ });
    await user.click(members);
    await user.tab();
    expect(members).toHaveValue('');
  });

  it('公開前のテストで保存された下書きは出さず、サンプルを薄い字で出す', () => {
    localStorage.setItem('portal.update.draft', JSON.stringify({ feature: '古い下書き', hoursPerMonth: '3' }));
    render(<UpdatePage apps={fixtureApps} />);
    const box = screen.getByRole('textbox', { name: /変える機能/ });
    expect(box).toHaveValue('');
    expect(box).toHaveAttribute('placeholder', expect.stringMatching(/^例：/));
    expect(screen.queryByText(/前回の入力の続き/)).not.toBeInTheDocument();
    expect(localStorage.getItem('portal.update.draft')).toBeNull();
  });
});
