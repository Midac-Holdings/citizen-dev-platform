import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import CreatePage from './CreatePage';
import { EMPTY, buildMembersNotice, migrateDraft, readFromHosts, buildRequest, parseMembers, requirementsSection, roleFor, validate, type Requirements } from './requirements';

const filled: Requirements = {
  appName: '会議室予約',
  summary: '空き状況を見て\n予約・取消できる',
  access: '部署全員',
  accessDetail: 'BM部の全員',
  currentWork: 'Excel の予約表への手入力',
  hoursPerMonth: '10',
  dept: 'bm',
  slug: 'meeting-room',
  readFrom: '',
  members: 'Yamada@midac.jp, sato@midac.jp、suzuki@kanren-example.co.jp',
  useWeb: false,
  siteUrl: '',
  login: '',
  webMethods: [],
  pages: '',
  items: '',
  linkKey: '',
  output: '',
  loginAccount: '',
  publicPages: '',
  personalInfo: false,
  termsChecked: false,
  manualLogin: false,
};

describe('申請内容（①〜⑤）', () => {
  it('未入力の項目を指摘する', () => {
    expect(Object.keys(validate(EMPTY)).sort()).toEqual(['appName', 'currentWork', 'dept', 'hoursPerMonth', 'slug', 'summary']);
    expect(validate({ ...filled, accessDetail: '' }).accessDetail).toBeTruthy();
    expect(validate({ ...filled, hoursPerMonth: '0' }).hoursPerMonth).toBeTruthy();
    expect(validate({ ...filled, slug: 'Meeting Room' }).slug).toBeTruthy();
    expect(validate(filled)).toEqual({});
  });

  it('PR テンプレートと同じ形の「申請内容（必須）」欄を作る（改行は1行にまとめる）', () => {
    expect(requirementsSection(filled)).toBe(
      [
        '## 申請内容（必須）',
        '- ① アプリ名：会議室予約',
        '- ② 機能概要：空き状況を見て 予約・取消できる',
        '- ③ 利用可能ユーザー：部署全員（BM部の全員）',
        '- ④ 削減される既存業務：Excel の予約表への手入力',
        '- ⑤ 削減が期待される時間（時間/月）：10',
        '- フォルダ：apps/bm/meeting-room/',
        '- 読むサイト（任意。外部サイトを読む場合だけ）：',
      ].join('\n'),
    );
  });

  it('依頼文に、作り方と下書き PR の指示が入る', () => {
    const text = buildRequest(filled);
    expect(text).toContain('npm run new-app -- bm meeting-room');
    expect(text).toContain('下書き（Draft）PR');
    expect(text).toContain('部内テスト用の URL（プレビュー1）ができたら、その URL を私に伝える');
    expect(text).toContain('「テスト確定」');
    expect(text).toContain('ポータルの申請フォームの URL を教える');
    expect(text).toContain('CLAUDE.md の「市民開発者とのやりとり」');
    expect(text).toContain('## 申請内容（必須）');
    expect(text).toContain('"request": {"summary":"空き状況を見て 予約・取消できる","access":"部署全員（BM部の全員）","currentWork":"Excel の予約表への手入力","hoursPerMonth":10}');
  });
});

describe('利用者を限るアプリ（メールアドレス）', () => {
  it('カンマ・読点・改行区切りのメールアドレスを読み、小文字にそろえ、重複を除く', () => {
    expect(parseMembers('A@midac.jp, b@kanren.co.jp、a@midac.jp\n<c@x.jp>')).toEqual({ emails: ['a@midac.jp', 'b@kanren.co.jp', 'c@x.jp'], invalid: [] });
    expect(parseMembers('yamada, @midac.jp').invalid).toEqual(['yamada', '@midac.jp']);
  });

  it('全社員以外では、メールアドレスが必要', () => {
    expect(validate({ ...filled, members: '' }).members).toContain('メールアドレスを入力');
    expect(validate({ ...filled, members: 'yamada' }).members).toContain('yamada');
    expect(validate({ ...filled, access: '全社員', members: '' }).members).toBeUndefined();
  });

  it('ロール名：部署全員は <部署>_members、特定メンバーは <部署>_<アプリ>', () => {
    expect(roleFor(filled)).toBe('bm_members');
    expect(roleFor({ ...filled, access: '特定メンバー', dept: 'hr', slug: 'salary-check' })).toBe('hr_salary_check');
  });

  it('メールアドレスは依頼文（PR に載る）に入れず、AI担当への連絡文にだけ入れる', () => {
    const request = buildRequest(filled);
    expect(request).not.toContain('@');
    expect(request).toContain('access は ["bm_members"]');
    const notice = buildMembersNotice(filled);
    expect(notice).toContain('bm_members=yamada@midac.jp,sato@midac.jp,suzuki@kanren-example.co.jp');
    expect(notice).toContain('利用者（3人）');
  });

  it('全社員なら access は authenticated', () => {
    expect(buildRequest({ ...filled, access: '全社員' })).toContain('access は ["authenticated"]');
  });
});

describe('AI担当への連絡（画面）', () => {
  it('利用者を限るアプリは、設定の宛先で Outlook・メールアプリを開くリンクを出す', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ membersNoticeTo: 'apps@midac.jp', editable: true }), { status: 200 })));
    localStorage.setItem('portal.create.draft', JSON.stringify(filled));
    const user = userEvent.setup();
    render(<CreatePage />);
    await user.click(screen.getByRole('button', { name: 'Claude Code への依頼文を作る' }));
    expect(await screen.findByText('宛先：apps@midac.jp')).toBeInTheDocument();
    const outlook = new URL(screen.getByRole('link', { name: 'Outlook で開く' }).getAttribute('href')!);
    expect(outlook.searchParams.get('to')).toBe('apps@midac.jp');
    expect(outlook.searchParams.get('body')).toContain('bm_members=yamada@midac.jp');
    expect(screen.getByRole('link', { name: 'メールアプリで開く' }).getAttribute('href')).toMatch(/^mailto:apps%40midac\.jp\?subject=/);
    localStorage.clear();
    vi.unstubAllGlobals();
  });
});

describe('Web サイトの情報を使う', () => {
  const web: Requirements = {
    ...filled,
    useWeb: true,
    siteUrl: 'https://bs.example-benefit.jp/',
    login: 'yes',
    webMethods: ['file', 'paste'],
    pages: 'トップ → ログイン → 利用履歴\nhttps://bs.example-benefit.jp/member/history',
    items: '申込日、会員番号、氏名、メニュー名',
    linkKey: '会員番号で職員一覧と突き合わせる',
    output: 'A列 職員番号、B列 氏名',
    loginAccount: 'admin',
    personalInfo: true,
    termsChecked: true,
    manualLogin: true,
  };

  it('必要な欄を確かめる', () => {
    expect(validate(web)).toEqual({});
    const e = validate({ ...web, siteUrl: 'bs', login: '', pages: '', items: '', termsChecked: false });
    expect(Object.keys(e).sort()).toEqual(['items', 'login', 'pages', 'siteUrl', 'termsChecked']);
    // 職員本人の ID を預かる方法は使えない。ログイン・ログアウトの確認が必要
    expect(validate({ ...web, loginAccount: 'staff' }).loginAccount).toContain('使えません');
    expect(validate({ ...web, loginAccount: '', manualLogin: false })).toMatchObject({ loginAccount: expect.any(String), manualLogin: expect.any(String) });
    // 公式のデータ提供なら、ログインの欄はいらない
    expect(validate({ ...web, webMethods: ['official'], loginAccount: '', manualLogin: false })).toEqual({});
    expect(validate({ ...web, webMethods: [] }).webMethods).toBeTruthy();
    expect(validate({ ...web, login: 'no', webMethods: [] }).webMethods).toBeUndefined();
    // 公式のデータ＋ほかの方法なら、ログインの欄も必要
    expect(validate({ ...web, webMethods: ['official', 'file'], loginAccount: '' }).loginAccount).toBeTruthy();
  });

  it('ログインが必要なサイトは readFrom に入れず、取り込み方・項目・紐づけ・Excel を依頼文に書く', () => {
    const text = buildRequest(web);
    expect(readFromHosts(web).hosts).toEqual([]);
    expect(text).not.toContain('"readFrom"');
    expect(text).toContain('## 情報の取り方（Web サイト）');
    expect(text).toContain('- ログイン：必要');
    expect(text).toContain('サイトから書き出したファイル');
    expect(text).toContain('  https://bs.example-benefit.jp/member/history');
    expect(text).toContain('  申込日、会員番号、氏名、メニュー名');
    expect(text).toContain('会員番号で職員一覧と突き合わせる');
    expect(text).toContain('アプリからサイトに接続しない');
    expect(text).toContain('架空のデータ');
    expect(text).toContain('.xlsx');
    expect(text).toContain('- ログインする ID：会社（法人）の管理者用の ID');
    expect(text).toContain('「サイトからログアウトしました」の確認欄');
    expect(text).toContain('- 情報をアプリに入れる方法（複数のときは、すべてに対応する）：');
    expect(text).toContain('アプリの入力欄に貼り付けて読む');
    expect(text).toContain('どの方法で入れても同じように使えるようにする');
    expect(text).toContain('- 個人情報：扱う');
    expect(text).toContain('実データを使う前に AI担当の確認を受ける');
    expect(text).toContain('「ロボットではありません」などの確認を回避する自動操作はしない');
  });

  it('ログインが必要なサイトでも、公開ページはアプリが読む（readFrom）', () => {
    const both = { ...web, publicPages: 'メニュー：https://www.example-benefit.jp/menu/' };
    expect(readFromHosts(both).hosts).toEqual(['www.example-benefit.jp']);
    const text = buildRequest(both);
    expect(text).toContain('"readFrom": ["www.example-benefit.jp"]');
    expect(text).toContain('readFrom には、上の公開ページのホストだけを書く');
    expect(validate({ ...web, publicPages: 'メニュー一覧' }).publicPages).toBeTruthy();
  });

  it('公式のデータ提供：ログインの手順は入れず、架空の CSV で作る', () => {
    const text = buildRequest({ ...web, webMethods: ['official'], loginAccount: '', manualLogin: false });
    expect(text).toContain('サービス会社から公式にデータをもらう');
    expect(text).not.toContain('ログアウトしました');
    expect(text).toContain('架空の CSV で作る');
  });

  it('ログイン不要なら、トップとページの URL のホストを readFrom にする', () => {
    const open = { ...web, login: 'no' as const, webMethods: [] };
    expect(readFromHosts(open).hosts).toEqual(['bs.example-benefit.jp']);
    expect(buildRequest(open)).toContain('"readFrom": ["bs.example-benefit.jp"]');
    expect(requirementsSection(open)).toContain('読むサイト（任意。外部サイトを読む場合だけ）：bs.example-benefit.jp');
  });

  it('使わないときは依頼文に出さない。以前の「読むサイト」の下書きは新しい欄に移す', () => {
    expect(buildRequest(filled)).not.toContain('情報の取り方');
    expect(migrateDraft({ ...filled, readFrom: 'https://www.midac.jp/news/' })).toMatchObject({ useWeb: true, siteUrl: 'https://www.midac.jp/news/', login: 'no', readFrom: '' });
  });

  it('画面：チェックすると欄が出て、ログイン必要なら取り込み方を選べる', async () => {
    localStorage.clear();
    const user = userEvent.setup();
    render(<CreatePage />);
    expect(screen.queryByLabelText(/情報を取るサイト/)).not.toBeInTheDocument();
    await user.click(screen.getByLabelText(/Web サイトの情報を使うアプリ/));
    await user.type(screen.getByLabelText(/情報を取るサイト/), 'https://bs.example-benefit.jp/');
    await user.click(screen.getByLabelText(/必要（ID・パスワード/));
    expect(screen.getByText(/アプリから直接は読めません/)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/書き出したファイル/));
    await user.click(screen.getByLabelText(/表をコピーして/));
    expect(screen.getByLabelText(/書き出したファイル/)).toBeChecked();
    expect(screen.getByLabelText(/表をコピーして/)).toBeChecked();
    await user.click(screen.getByLabelText(/職員一人ひとりの ID/));
    expect(screen.getByLabelText(/ログイン・情報の取り出し・ログアウトは担当者が自分で行う/)).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Claude Code への依頼文を作る' }));
    expect(screen.getByText(/預かってログインする方法は使えません/)).toBeInTheDocument();
    localStorage.clear();
  });
});

describe('取り込み方（複数選択）と以前の下書き', () => {
  it('1つだけ選ぶ形の下書きを、複数選択に移す（表のコピーのチェックも統合）', () => {
    const old = { ...filled, webMethods: undefined, webMethod: 'file', pasteToo: true } as unknown as Requirements;
    const m = migrateDraft(old);
    expect(m.webMethods).toEqual(['file', 'paste']);
    expect('webMethod' in m || 'pasteToo' in m).toBe(false);
    expect(migrateDraft({ ...filled, webMethods: undefined, webMethod: 'ai', pasteToo: true } as unknown as Requirements).webMethods).toEqual(['ai']);
    expect(migrateDraft({ ...filled, webMethods: undefined, webMethod: 'file', pasteToo: false } as unknown as Requirements).webMethods).toEqual(['file']);
  });
});

describe('下書き', () => {
  it('前回の入力を表示し、「入力をすべて消す」で空にして例（薄い字）を出す', async () => {
    localStorage.setItem('portal.create.draft', JSON.stringify({ appName: '福利厚生転記アプリ（デモ版）' }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    render(<CreatePage />);
    expect(screen.getByLabelText('① アプリ名')).toHaveValue('福利厚生転記アプリ（デモ版）');
    await user.click(screen.getByRole('button', { name: '入力をすべて消す' }));
    expect(screen.getByLabelText('① アプリ名')).toHaveValue('');
    expect(screen.getByLabelText('① アプリ名')).toHaveAttribute('placeholder', '例：会議室予約');
    expect(localStorage.getItem('portal.create.draft')).toBeNull();
    expect(screen.queryByRole('button', { name: '入力をすべて消す' })).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

describe('下書きを、依頼文を渡したあとに消す', () => {
  const KEY = 'portal.create.draft';
  const make = async (draft: Requirements) => {
    localStorage.setItem(KEY, JSON.stringify(draft));
    const user = userEvent.setup();
    const view = render(<CreatePage />);
    await user.click(screen.getByRole('button', { name: 'Claude Code への依頼文を作る' }));
    return { user, view };
  };

  it('依頼文をコピーすると、次に開いたときは空から始まる。コピー前と、コピー後の書き直しは残る', async () => {
    const { user, view } = await make({ ...filled, access: '全社員' });
    expect(localStorage.getItem(KEY)).not.toBeNull();
    await user.click(screen.getByRole('button', { name: '依頼文をコピー' }));
    expect(await screen.findByText(/空の状態から始まります/)).toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(screen.getByLabelText('① アプリ名')).toHaveValue('会議室予約');
    view.unmount();
    const next = render(<CreatePage />);
    expect(screen.getByLabelText('① アプリ名')).toHaveValue('');
    next.unmount();

    const again = await make({ ...filled, access: '全社員' });
    await again.user.click(screen.getByRole('button', { name: '依頼文をコピー' }));
    await again.user.type(screen.getByLabelText('① アプリ名'), '2');
    expect(localStorage.getItem(KEY)).toContain('会議室予約2');
    localStorage.clear();
  });

  it('利用者を限るアプリは、AI担当への連絡文も渡すまで残す', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    const { user } = await make(filled);
    await user.click(screen.getByRole('button', { name: '依頼文をコピー' }));
    expect(localStorage.getItem(KEY)).not.toBeNull();
    await user.click(screen.getByRole('button', { name: '連絡文をコピー' }));
    expect(await screen.findByText(/空の状態から始まります/)).toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe('例を Tab キーでそのまま入れる', () => {
  it('空欄で Tab を押すと例が入り、カーソルは残る。入力済み・Shift+Tab・メールアドレスの欄は今までどおり', async () => {
    localStorage.clear();
    const user = userEvent.setup();
    render(<CreatePage />);
    const name = screen.getByLabelText('① アプリ名');
    await user.click(name);
    await user.tab();
    expect(name).toHaveValue('会議室予約');
    expect(name).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('② 機能概要')).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('② 機能概要')).toHaveValue('会議室の空き状況を一覧で見て、予約・取消ができる');
    // Shift+Tab では入れない
    const work = screen.getByLabelText('④ 削減される既存業務');
    await user.click(work);
    await user.tab({ shift: true });
    expect(work).toHaveValue('');
    // 数字・部署コード
    await user.click(screen.getByLabelText(/⑤ 削減が期待される時間/));
    await user.tab();
    expect(screen.getByLabelText(/⑤ 削減が期待される時間/)).toHaveValue(10);
    await user.click(screen.getByLabelText(/部署コード/));
    await user.tab();
    expect(screen.getByLabelText(/部署コード/)).toHaveValue('bm');
    // メールアドレスの欄は例を入れない
    await user.click(screen.getByLabelText('部署全員'));
    const members = screen.getByLabelText(/利用者のメールアドレス/);
    await user.click(members);
    await user.tab();
    expect(members).toHaveValue('');
    localStorage.clear();
  });
});

describe('読むサイト（readFrom）', () => {
  it('URL でもホスト名でも受け付け、ホスト名にそろえる', async () => {
    const { parseReadFrom } = await import('./requirements');
    expect(parseReadFrom('https://www.midac.jp/news/\nwww.mhlw.go.jp, https://www.midac.jp/')).toEqual({ hosts: ['www.midac.jp', 'www.mhlw.go.jp'], invalid: [] });
    expect(parseReadFrom('10.0.0.1 intranet server.local').invalid).toHaveLength(3);
  });

  it('依頼文に readFrom の宣言と、読み取り API を使う指示が入る', () => {
    const text = buildRequest({ ...filled, readFrom: 'https://www.midac.jp/news/' });
    expect(text).toContain('"readFrom": ["www.midac.jp"]');
    expect(text).toContain('/api/read/bm-meeting-room?url=');
    expect(text).toContain('- 読むサイト（任意。外部サイトを読む場合だけ）：www.midac.jp');
    expect(buildRequest(filled)).not.toContain('readFrom');
  });

  it('使えないサイトはエラー', () => {
    expect(validate({ ...filled, readFrom: '192.168.0.1' }).readFrom).toContain('192.168.0.1');
  });
});

describe('「アプリを作る」ページ', () => {
  it('未入力で押すとエラーを表示し、依頼文は出さない', async () => {
    const user = userEvent.setup();
    render(<CreatePage />);
    await user.click(screen.getByRole('button', { name: 'Claude Code への依頼文を作る' }));
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(5);
    expect(screen.queryByRole('region', { name: 'Claude Code への依頼文' })).not.toBeInTheDocument();
  });

  it('入力すると依頼文ができ、入力は下書きとして残る', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<CreatePage />);
    await user.type(screen.getByLabelText('① アプリ名'), '会議室予約');
    await user.type(screen.getByLabelText('② 機能概要'), '予約・取消ができる');
    await user.type(screen.getByLabelText('④ 削減される既存業務'), '手入力');
    await user.type(screen.getByLabelText('⑤ 削減が期待される時間（時間/月）'), '10');
    await user.type(screen.getByLabelText('部署コード（URL に使う）'), 'bm');
    await user.type(screen.getByLabelText('アプリの英字名（URL に使う）'), 'meeting-room');
    expect(screen.getByText('公開後の URL：/bm/meeting-room/')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Claude Code への依頼文を作る' }));
    expect((screen.getByLabelText('依頼文') as HTMLTextAreaElement).value).toContain('- ① アプリ名：会議室予約');
    expect(screen.getByRole('link', { name: 'Claude Code を開く' })).toHaveAttribute('target', '_blank');

    unmount();
    render(<CreatePage />);
    expect(screen.getByLabelText('① アプリ名')).toHaveValue('会議室予約');
  });
});
