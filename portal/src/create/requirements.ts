/**
 * アプリの申請内容（①〜⑤）。
 * PR テンプレート（.github/pull_request_template.md）の「申請内容（必須）」欄、
 * PR の自動チェック（tools/check-dept-test.mjs）と、項目名をそろえている。
 */

export const ACCESS_OPTIONS = ['全社員', '部署全員', '特定メンバー'] as const;
export type AccessOption = (typeof ACCESS_OPTIONS)[number];

export interface Requirements {
  /** ① アプリ名（日本語） */
  appName: string;
  /** ② 機能概要 */
  summary: string;
  /** ③ 利用可能ユーザー */
  access: AccessOption;
  /** ③ の補足（部署全員・特定メンバーのとき、対象を書く） */
  accessDetail: string;
  /** ④ 削減される既存業務 */
  currentWork: string;
  /** ⑤ 削減が期待される時間（時間/月） */
  hoursPerMonth: string;
  /** 部署コード（URL に使う。半角英小文字） */
  dept: string;
  /** アプリの英字名（URL に使う） */
  slug: string;
  /** 読むサイト（任意）。URL かホスト名を、改行・空白・カンマ区切りで */
  readFrom: string;
  /**
   * ③ が「全社員」以外のとき、利用者のメールアドレス（カンマ区切り。関係会社などドメインが違ってもよい）。
   * 公開リポジトリに載せないため、Claude Code への依頼文・PR には入れず、AI担当への連絡文にだけ入れる。
   */
  members: string;
  /** Web サイトの情報を使うアプリか（使うときだけ、下の欄を書く） */
  useWeb: boolean;
  /** 情報を取るサイト（トップページの URL） */
  siteUrl: string;
  /** そのサイトはログインが必要か */
  login: '' | 'no' | 'yes';
  /** ログインが必要なとき、情報をアプリに入れる方法 */
  webMethods: WebMethod[];
  /** 情報があるページ（URL、またはトップからのたどり方） */
  pages: string;
  /** 取る項目 */
  items: string;
  /** 職員・社内のデータとの紐づけ方（任意） */
  linkKey: string;
  /** Excel への書き出し方（任意） */
  output: string;
  /** ログインが必要なとき、だれの ID でログインするか */
  loginAccount: '' | LoginAccount;
  /** ログインが必要なサイトでも、ログインなしで見られる公開ページ（アプリが直接読む。任意） */
  publicPages: string;
  /** 職員などの個人情報を扱う */
  personalInfo: boolean;
  /** 確認：利用規約で、読み取り・書き出し・社内での利用が禁止されていない */
  termsChecked: boolean;
  /** 確認：ログイン・書き出し・ログアウトは担当者が行い、アプリはログイン後の画面にアクセスしない */
  manualLogin: boolean;
}

export const LOGIN_ACCOUNTS = {
  admin: '会社（法人）の管理者用の ID',
  own: '担当者本人の ID（自分の情報だけを扱う）',
  staff: '職員一人ひとりの ID を預かってログインする',
} as const;
export type LoginAccount = keyof typeof LOGIN_ACCOUNTS;

export const WEB_METHODS = {
  file: 'サイトから書き出したファイル（CSV・保存したページ・PDF）をアプリに入れる',
  paste: 'サイトの画面の表をコピーして、アプリに貼り付ける（書き出しの機能がない画面用）',
  ai: 'PDF・画像を AI で読み取る（AI担当の登録が必要・費用がかかる）',
  official: 'サービス会社から公式にデータをもらう（契約窓口に依頼。ログイン作業も不要）',
} as const;
export type WebMethod = keyof typeof WEB_METHODS;

export const EMPTY: Requirements = {
  appName: '',
  summary: '',
  access: '全社員',
  accessDetail: '',
  currentWork: '',
  hoursPerMonth: '',
  dept: '',
  slug: '',
  readFrom: '',
  members: '',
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

/** ログインが必要で、担当者がサイトから情報を取り出す方法か（公式のデータ提供以外） */
export const needsManualLogin = (r: Requirements) => r.useWeb && r.login === 'yes' && r.webMethods.some((m) => m !== 'official');

/** ページの欄から URL だけを取り出す（「トップ → ○○」のような説明は除く） */
const urlsIn = (text: string) => text.match(/https?:\/\/[^\s、，,）)」]+/g) ?? [];

/** アプリが直接読む（基盤の読み取り API を使う）サイトのホスト名。ログインが必要なサイトは読めないので入れない */
export function readFromHosts(r: Requirements): { hosts: string[]; invalid: string[] } {
  const web = !r.useWeb ? '' : r.login === 'no' ? [r.siteUrl, ...urlsIn(r.pages)].join(' ') : r.login === 'yes' ? urlsIn(r.publicPages).join(' ') : '';
  return parseReadFrom(`${r.readFrom} ${web}`);
}

/** 以前の下書き（「読むサイト」欄だけ）を、新しい欄に移す */
export function migrateDraft(input: Requirements): Requirements {
  // 以前の下書き：取り込み方は1つだけ（webMethod）、表のコピーは別のチェック（pasteToo）
  const old = input as Requirements & { webMethod?: string; pasteToo?: boolean };
  let r: Requirements = input;
  if (!Array.isArray(r.webMethods) || old.webMethod !== undefined || old.pasteToo !== undefined) {
    const methods = (Array.isArray(r.webMethods) ? r.webMethods : []).filter((m) => m in WEB_METHODS);
    if (old.webMethod && old.webMethod in WEB_METHODS && !methods.includes(old.webMethod as WebMethod)) methods.push(old.webMethod as WebMethod);
    if (old.webMethod === 'file' && old.pasteToo !== false && !methods.includes('paste')) methods.push('paste');
    const { webMethod: _m, pasteToo: _p, ...rest } = old;
    r = { ...rest, webMethods: methods };
  }
  if (!r.readFrom.trim() || r.useWeb) return r;
  return { ...r, useWeb: true, siteUrl: r.readFrom.trim().split(/[\s,、]+/)[0], login: 'no', readFrom: '' };
}

/** 利用者のメールアドレスは何人まで書けるか */
export const MAX_MEMBERS = 200;
const EMAIL = /^[^@\s,;<>()"']+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HOSTNAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** 読むサイトの入力（URL でもホスト名でも可）を、ホスト名の一覧にする。読めないものは invalid に入れる */
export function parseReadFrom(input: string): { hosts: string[]; invalid: string[] } {
  const hosts: string[] = [];
  const invalid: string[] = [];
  for (const raw of input.split(/[\s,、]+/).map((x) => x.trim()).filter(Boolean)) {
    let host = raw.toLowerCase();
    if (/^https?:\/\//.test(host)) {
      try {
        host = new URL(host).hostname;
      } catch {
        invalid.push(raw);
        continue;
      }
    }
    host = host.replace(/\/.*$/, '');
    if (HOSTNAME.test(host) && !/\.(local|internal|localhost|lan|corp)$/.test(host)) {
      if (!hosts.includes(host)) hosts.push(host);
    } else {
      invalid.push(raw);
    }
  }
  return { hosts, invalid };
}

/** 利用者のメールアドレスの入力（カンマ・読点・改行・空白区切り）を、小文字にそろえた一覧にする */
export function parseMembers(input: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const raw of input.split(/[\s,、，;；]+/).map((x) => x.trim()).filter(Boolean)) {
    const email = raw.replace(/^<|>$/g, '').toLowerCase();
    if (!EMAIL.test(email)) invalid.push(raw);
    else if (!emails.includes(email)) emails.push(email);
  }
  return { emails, invalid };
}

/** 利用者を限るアプリか（③ が全社員以外） */
export const isRestricted = (r: Requirements) => r.access !== '全社員';

/**
 * 利用者を限るアプリのロール名（app.manifest.json の access と、環境変数 ROLE_MEMBERS に使う）
 * - 部署全員：<部署コード>_members（その部署のアプリで共通。例：hr_members）
 * - 特定メンバー：<部署コード>_<アプリの英字名>（そのアプリだけ。例：hr_salary_check）
 */
export function roleFor(r: Requirements): string {
  const u = (s: string) => s.trim().toLowerCase().replace(/-/g, '_');
  return r.access === '部署全員' ? `${u(r.dept)}_members` : `${u(r.dept)}_${u(r.slug)}`;
}

/** 入力チェック。項目ごとのエラー文を返す（空なら OK） */
export function validate(r: Requirements): Partial<Record<keyof Requirements, string>> {
  const e: Partial<Record<keyof Requirements, string>> = {};
  if (!r.appName.trim()) e.appName = '① アプリ名を入力してください';
  if (!r.summary.trim()) e.summary = '② 機能概要を入力してください';
  if (r.access !== '全社員' && !r.accessDetail.trim()) e.accessDetail = '③ 対象の部署やメンバーを入力してください';
  if (isRestricted(r)) {
    const m = parseMembers(r.members);
    if (m.invalid.length) e.members = `メールアドレスとして読めないものがあります：${m.invalid.slice(0, 5).join('、')}`;
    else if (m.emails.length === 0) e.members = '③ 利用者のメールアドレスを入力してください（カンマ区切り）';
    else if (m.emails.length > MAX_MEMBERS) e.members = `利用者のメールアドレスは ${MAX_MEMBERS} 件までです`;
  }
  if (!r.currentWork.trim()) e.currentWork = '④ 削減される既存業務を入力してください';
  const h = Number(r.hoursPerMonth);
  if (r.hoursPerMonth.trim() === '' || !Number.isFinite(h) || h <= 0) e.hoursPerMonth = '⑤ 削減が期待される時間を、0より大きい数で入力してください';
  if (!SLUG.test(r.dept)) e.dept = '部署コードは半角英小文字・数字・ハイフンで入力してください（例：bm）';
  if (!SLUG.test(r.slug)) e.slug = 'アプリの英字名は半角英小文字・数字・ハイフンで入力してください（例：meeting-room）';
  const rf = readFromHosts(r);
  if (rf.invalid.length) e.readFrom = `読むサイトに使えないものがあります：${rf.invalid.join('、')}（https の公開サイトの URL かホスト名）`;
  else if (rf.hosts.length > 10) e.readFrom = '読むサイトは10件までです';
  if (r.useWeb) {
    if (!/^https?:\/\/[^\s/]+\.[^\s]+$/.test(r.siteUrl.trim())) e.siteUrl = 'サイトのトップページの URL を入れてください（例：https://www.example.co.jp/）';
    if (!r.login) e.login = 'ログインが必要かどうかを選んでください';
    else if (r.login === 'yes' && r.webMethods.length === 0) e.webMethods = '情報をアプリに入れる方法を、1つ以上選んでください';
    if (needsManualLogin(r)) {
      if (!r.loginAccount) e.loginAccount = 'だれの ID でログインするかを選んでください';
      else if (r.loginAccount === 'staff')
        e.loginAccount = '職員一人ひとりの ID を預かってログインする方法は使えません（規約・本人の同意の問題）。会社の管理者用 ID か、サービス会社からのデータ提供を検討してください';
      if (!r.manualLogin) e.manualLogin = 'ログイン・ログアウトの確認にチェックを入れてください';
    }
    if (r.login === 'yes' && r.publicPages.trim() && urlsIn(r.publicPages).length === 0) e.publicPages = '公開ページは URL（https://…）で書いてください';
    if (!r.pages.trim()) e.pages = '情報があるページ（URL か、たどり方）を入れてください';
    if (!r.items.trim()) e.items = '取る項目を入れてください';
    if (!r.termsChecked) e.termsChecked = '利用規約の確認にチェックを入れてください';
  }
  return e;
}

export function accessText(r: Requirements): string {
  return r.access === '全社員' ? '全社員' : `${r.access}（${r.accessDetail.trim()}）`;
}

/** PR 本文の「申請内容（必須）」欄（テンプレートと同じ形） */
export function requirementsSection(r: Requirements): string {
  return [
    '## 申請内容（必須）',
    `- ① アプリ名：${r.appName.trim()}`,
    `- ② 機能概要：${r.summary.trim().replace(/\s*\n\s*/g, ' ')}`,
    `- ③ 利用可能ユーザー：${accessText(r)}`,
    `- ④ 削減される既存業務：${r.currentWork.trim().replace(/\s*\n\s*/g, ' ')}`,
    `- ⑤ 削減が期待される時間（時間/月）：${Number(r.hoursPerMonth)}`,
    `- フォルダ：apps/${r.dept}/${r.slug}/`,
    `- 読むサイト（任意。外部サイトを読む場合だけ）：${readFromHosts(r).hosts.join(' ')}`,
  ].join('\n');
}

/** app.manifest.json の request 欄（②〜⑤） */
export function manifestRequestJson(r: Requirements): string {
  return JSON.stringify({
    summary: r.summary.trim().replace(/\s*\n\s*/g, ' '),
    access: accessText(r),
    currentWork: r.currentWork.trim().replace(/\s*\n\s*/g, ' '),
    hoursPerMonth: Number(r.hoursPerMonth),
  });
}

function accessSteps(r: Requirements): string[] {
  if (!isRestricted(r)) return ['   利用可能ユーザーは全社員なので、access は ["authenticated"] にする'];
  return [
    `   利用可能ユーザーを限るので、access は ["${roleFor(r)}"] にする（利用者のメールアドレスは、私から AI担当に別に伝える。`,
    '   メールアドレスはリポジトリ・PR・コードに書かない）',
  ];
}

/** 依頼文の「情報の取り方」欄（Web サイトの情報を使うアプリだけ） */
export function webSection(r: Requirements): string[] {
  if (!r.useWeb) return [];
  const multi = (s: string) => s.trim().split(/\n+/).map((l) => `  ${l.trim()}`).filter((l) => l.trim());
  return [
    '',
    '## 情報の取り方（Web サイト）',
    `- 情報を取るサイト：${r.siteUrl.trim()}`,
    `- ログイン：${r.login === 'yes' ? '必要' : '不要（公開されているページ）'}`,
    ...(r.login === 'yes' && r.webMethods.length ? ['- 情報をアプリに入れる方法（複数のときは、すべてに対応する）：', ...r.webMethods.map((m) => `  ${WEB_METHODS[m]}`)] : []),
    ...(needsManualLogin(r) && r.loginAccount ? [`- ログインする ID：${LOGIN_ACCOUNTS[r.loginAccount]}`] : []),
    '- 情報があるページ：',
    ...multi(r.pages),
    ...(r.login === 'yes' && r.publicPages.trim() ? ['- アプリが直接読む公開ページ（ログイン不要）：', ...multi(r.publicPages)] : []),
    '- 取る項目：',
    ...multi(r.items),
    ...(r.linkKey.trim() ? ['- 職員・社内のデータとの紐づけ方：', ...multi(r.linkKey)] : []),
    ...(r.output.trim() ? ['- Excel への書き出し方：', ...multi(r.output)] : []),
    `- 個人情報：${r.personalInfo ? '扱う（職員などの情報）' : '扱わない'}`,
    '- 確認済み：',
    '  サイトの利用規約で、読み取り・書き出し・社内での利用が禁止されていないことを確認した',
    ...(needsManualLogin(r)
      ? ['  ログイン・書き出し・ログアウトは担当者が行い、アプリはログイン後の画面にアクセスしない。「ロボットではありません」などの確認を回避する自動操作はしない']
      : []),
  ];
}

function webSteps(r: Requirements): string[] {
  if (!r.useWeb) return [];
  const steps: string[] = [];
  if (r.login === 'yes') {
    steps.push(
      r.publicPages.trim()
        ? '   ログイン後のページには、アプリから接続しない（基盤では読めない。ID・パスワードも扱わない）。readFrom には、上の公開ページのホストだけを書く'
        : '   情報を取るサイトはログインが必要なので、アプリからサイトに接続しない（基盤では読めない。ID・パスワードも扱わない）。readFrom も書かない。',
    );
    if (needsManualLogin(r))
      steps.push(
        '   アプリの画面に、担当者の作業手順（① サイトにログイン → ② 情報を取り出す → ③ ログアウト → ④ アプリに入れる）と、',
        '   「サイトからログアウトしました」の確認欄を出す。数字を手で打ち込む作業が残らないようにする',
      );
    const has = (m: WebMethod) => r.webMethods.includes(m);
    if (r.webMethods.length > 1)
      steps.push('   取り込み方を複数選んでいるので、どの方法で入れても同じように使えるようにする（どの情報をどの方法で取るかは「情報があるページ」を見て判断し、わからなければ私に聞く）');
    if (has('file'))
      steps.push('   担当者が自分でログインして書き出したファイル（CSV・保存したページ（HTML）など）を、アプリに入れて読む。ファイルはブラウザの中だけで読み、どこにも送らない');
    if (has('paste')) steps.push('   担当者がサイトの画面の表をコピーし、アプリの入力欄に貼り付けて読む（表のコピーは、タブ区切りの文字になる）');
    if (has('ai'))
      steps.push('   PDF・画像は CLAUDE.md の「AI で文書から項目を読み取る」の API で読む。AI担当の登録（ai-document）が必要なので、作る前に私に確認する');
    if (has('official'))
      steps.push(
        `   データはサービス会社から公式にもらう（受け取り方は AI担当と相談中${r.webMethods.length > 1 ? '。始まるまでは、ほかの方法で取り込む' : ''}）。届いたファイルをアプリに入れて読む形にし、`,
        '   形式がわかるまでは、上の「取る項目」を列にした架空の CSV で作る',
      );
  }
  steps.push(
    '   「情報の取り方」に書いたページの開き方・項目を、画面の説明（使い方）にも短く書く',
    '   Excel への書き出しは、Excel で開けるファイル（.xlsx、または Excel で開ける CSV）をダウンロードする形にする。外部のスクリプトや CDN は使わない',
    ...(r.personalInfo
      ? ['   個人情報を扱うので、テスト・見本・プレビューは架空のデータだけで作る。データはブラウザの中（localStorage）だけに置き、どこにも送らない。実データを使う前に AI担当の確認を受ける']
      : ['   テスト・見本は架空のデータで作る']),
    '   見本のファイル（個人情報を消したもの）があると作りやすい場合は、作り始める前に私に聞く',
    '   PR の「補足（任意）」欄に、上の「情報の取り方」をそのまま書く',
  );
  return steps;
}

function readFromSteps(r: Requirements): string[] {
  const { hosts } = readFromHosts(r);
  if (hosts.length === 0) return [];
  return [
    `   外部サイトを読むので、app.manifest.json に "readFrom": ${JSON.stringify(hosts)} も書く（申請不要・宣言制）。`,
    `   読むときは CLAUDE.md の「外部サイトを読む」のとおり、基盤の読み取り API（/api/read/${r.dept}-${r.slug}?url=...）だけを使う`,
  ];
}

/** Claude Code に貼る依頼文 */
export function buildRequest(r: Requirements): string {
  return [
    'このリポジトリのルール（CLAUDE.md）に従って、次の社内アプリを作ってください。',
    '',
    requirementsSection(r),
    ...webSection(r),
    '',
    '進め方：',
    `1. npm run new-app -- ${r.dept} ${r.slug} でテンプレートから作る`,
    '2. ② の機能を実装し、テストを書く。npm test と npm run build が通ることを確認する',
    `3. app.manifest.json を書く。name は ① にし、申請内容を request に記録する（管理画面の一覧・CSV に使われる）：`,
    `   "request": ${manifestRequestJson(r)}`,
    ...accessSteps(r),
    ...readFromSteps(r),
    ...webSteps(r),
    '4. PR テンプレートの欄をすべて残し、「申請内容（必須）」欄に上の内容をそのまま書いて、下書き（Draft）PR を出す',
    '   （部内テスト用の URL を作るためのもの。この時点では AI担当への申請にはならない）',
    '5. 部内テスト用の URL（プレビュー1）ができたら、その URL を私に伝える',
    '6. 私が変更点を伝えたら、修正して、同じ URL が新しくなってから「変更しました」と伝える（何度でも）',
    '7. 私が「テスト確定」と伝えたら、ポータルの申請フォームの URL を教える。',
    '   申請フォームで部内テストの結果を書いて申請するのは私（押すと AI担当に申請が届く）',
    '',
    '5〜7 の進め方と伝え方は、CLAUDE.md の「市民開発者とのやりとり」のとおりにしてください。',
    '私はプログラミングや GitHub に詳しくないので、専門用語を使わず、やさしい日本語で話してください。',
    'わからない点や、ルール上できないこと（外部との通信など）があれば、作る前に質問してください。',
  ].join('\n');
}

/**
 * AI担当への連絡文（利用者を限るアプリだけ）。AI担当は最後の行を App Service の環境変数 ROLE_MEMBERS に足す。
 * メールアドレスを含むので、Claude Code・GitHub には貼らない。
 */
export function buildMembersNotice(r: Requirements): string {
  const role = roleFor(r);
  const { emails } = parseMembers(r.members);
  return [
    '【利用者を限るアプリの、利用者登録のお願い】',
    `アプリ：${r.appName.trim()}（/${r.dept}/${r.slug}/）`,
    `利用可能ユーザー：${accessText(r)}`,
    `ロール：${role}`,
    `利用者（${emails.length}人）：`,
    ...emails.map((e) => `- ${e}`),
    '',
    '環境変数 ROLE_MEMBERS に追加する値（AI担当用）：',
    `${role}=${emails.join(',')}`,
  ].join('\n');
}
