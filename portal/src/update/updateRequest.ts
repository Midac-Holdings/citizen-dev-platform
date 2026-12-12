/**
 * アプリのアップデート（公開中のアプリの変更）の申請内容。
 * PR 本文の「申請内容（必須）」欄は、新しいアプリと同じ項目名（①〜⑤）にそろえる
 * （PR の自動チェック tools/check-dept-test.mjs と、申請フォーム /submit/ がそのまま使えるように）。
 */
import { ACCESS_OPTIONS, EMPTY, buildMembersNotice, isRestricted, parseMembers, roleFor, MAX_MEMBERS, type AccessOption, type Requirements } from '../create/requirements';

export const CHANGE_KINDS = ['機能の追加', '機能の変更・改善', '不具合の修正', '画面・使い勝手の改善'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** 対象アプリを一覧から選ばない（一覧にない）とき */
export const OTHER_APP = 'other';

export interface UpdateRequest {
  /** 対象アプリ（一覧のアプリの id。一覧にないときは OTHER_APP） */
  target: string;
  /** ① 対象アプリの名前（一覧から選ぶと自動で入る） */
  appName: string;
  /** 部署コード（一覧から選ぶと自動で入る） */
  dept: string;
  /** アプリの英字名（一覧から選ぶと自動で入る） */
  slug: string;
  /** 変更の種類（複数可） */
  kinds: ChangeKind[];
  /** 変える機能（どの画面・どの機能か） */
  feature: string;
  /** どう変えたいか */
  change: string;
  /** 変える理由・今困っていること（任意） */
  reason: string;
  /** ④ 期待効果（楽になる業務・減る手間） */
  effect: string;
  /** ⑤ 新たに削減が期待される時間（時間/月） */
  hoursPerMonth: string;
  /** ③ 利用できる人を変えるか */
  accessChange: boolean;
  /** ③ 変更後の利用可能ユーザー */
  access: AccessOption;
  accessDetail: string;
  /** 変更後の利用者のメールアドレス（AI担当への連絡文にだけ入れる） */
  members: string;
}

export const EMPTY_UPDATE: UpdateRequest = {
  target: '',
  appName: '',
  dept: '',
  slug: '',
  kinds: [],
  feature: '',
  change: '',
  reason: '',
  effect: '',
  hoursPerMonth: '',
  accessChange: false,
  access: '全社員',
  accessDetail: '',
  members: '',
};

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** 公開中のアプリのパス（/bm/equipment/）から部署コードと英字名を取り出す */
export function splitAppPath(path: string): { dept: string; slug: string } | null {
  const m = path.match(/^\/([^/]+)\/([^/]+)\/?$/);
  return m ? { dept: m[1], slug: m[2] } : null;
}

/** 利用者のロール・連絡文を作るために、新しいアプリの申請内容の形にする */
function asRequirements(u: UpdateRequest): Requirements {
  return { ...EMPTY, appName: u.appName, dept: u.dept, slug: u.slug, access: u.access, accessDetail: u.accessDetail, members: u.members };
}

/** 利用者を限る形に変えるか */
export const changesToRestricted = (u: UpdateRequest) => u.accessChange && isRestricted(asRequirements(u));

export const updateRoleFor = (u: UpdateRequest) => roleFor(asRequirements(u));

const oneLine = (s: string) => s.trim().replace(/\s*\n\s*/g, ' ');

export function accessTextOf(u: UpdateRequest): string {
  if (!u.accessChange) return '変更なし（今の利用者のまま）';
  const after = u.access === '全社員' ? '全社員' : `${u.access}（${u.accessDetail.trim()}）`;
  return `${after} に変更`;
}

/** 入力チェック。項目ごとのエラー文を返す（空なら OK） */
export function validateUpdate(u: UpdateRequest): Partial<Record<keyof UpdateRequest, string>> {
  const e: Partial<Record<keyof UpdateRequest, string>> = {};
  if (!u.target) e.target = 'アップデートするアプリを選んでください';
  else if (u.target === OTHER_APP) {
    if (!u.appName.trim()) e.appName = 'アプリ名を入力してください';
    if (!SLUG.test(u.dept)) e.dept = '部署コードは半角英小文字・数字・ハイフンで入力してください（例：bm）';
    if (!SLUG.test(u.slug)) e.slug = 'アプリの英字名は半角英小文字・数字・ハイフンで入力してください（例：meeting-room）';
  }
  if (u.kinds.length === 0) e.kinds = '変更の種類を1つ以上選んでください';
  if (!u.feature.trim()) e.feature = '変える機能（どの画面・どの機能か）を入力してください';
  if (!u.change.trim()) e.change = 'どう変えたいかを入力してください';
  if (!u.effect.trim()) e.effect = '④ 期待効果を入力してください';
  const h = Number(u.hoursPerMonth);
  if (u.hoursPerMonth.trim() === '' || !Number.isFinite(h) || h <= 0) e.hoursPerMonth = '⑤ 削減が期待される時間を、0より大きい数で入力してください';
  if (u.accessChange) {
    if (u.access !== '全社員' && !u.accessDetail.trim()) e.accessDetail = '③ 対象の部署やメンバーを入力してください';
    if (u.access !== '全社員') {
      const m = parseMembers(u.members);
      if (m.invalid.length) e.members = `メールアドレスとして読めないものがあります：${m.invalid.slice(0, 5).join('、')}`;
      else if (m.emails.length === 0) e.members = '③ 利用者のメールアドレスを入力してください（カンマ区切り）';
      else if (m.emails.length > MAX_MEMBERS) e.members = `利用者のメールアドレスは ${MAX_MEMBERS} 件までです`;
    }
  }
  return e;
}

/** PR 本文の「申請内容（必須）」欄（新しいアプリと同じ項目名） */
export function updateRequirementsSection(u: UpdateRequest): string {
  return [
    '## 申請内容（必須）',
    `- ① アプリ名：${u.appName.trim()}（アップデート）`,
    `- ② 機能概要：【${u.kinds.join('・')}】${oneLine(u.feature)}：${oneLine(u.change)}`,
    `- ③ 利用可能ユーザー：${accessTextOf(u)}`,
    `- ④ 削減される既存業務：${oneLine(u.effect)}`,
    `- ⑤ 削減が期待される時間（時間/月）：${Number(u.hoursPerMonth)}`,
    `- フォルダ：apps/${u.dept}/${u.slug}/`,
    '- 読むサイト（任意。外部サイトを読む場合だけ）：',
  ].join('\n');
}

/** 依頼文・PR の「補足」欄に書く、変更の詳細 */
export function updateDetailSection(u: UpdateRequest): string {
  const multi = (s: string) => s.trim().split(/\n+/).map((l) => `  ${l.trim()}`).filter((l) => l.trim());
  return [
    '## 変更の詳細',
    `- 変更の種類：${u.kinds.join('、')}`,
    '- 変える機能（どの画面・どの機能か）：',
    ...multi(u.feature),
    '- どう変えたいか：',
    ...multi(u.change),
    ...(u.reason.trim() ? ['- 変える理由（今困っていること）：', ...multi(u.reason)] : []),
    '- 期待効果：',
    ...multi(u.effect),
  ].join('\n');
}

function accessSteps(u: UpdateRequest): string[] {
  if (!u.accessChange) return ['   利用できる人は変えないので、access はそのままにする'];
  if (u.access === '全社員')
    return [`   利用できる人を全社員に変えるので、access を ["authenticated"] にし、request の access を「全社員」にする`];
  return [
    `   利用できる人を変えるので、access を ["${updateRoleFor(u)}"] にし、request の access を「${u.access}（${u.accessDetail.trim()}）」にする`,
    '   （利用者のメールアドレスは、私から AI担当に別に伝える。メールアドレスはリポジトリ・PR・コードに書かない）',
  ];
}

/** Claude Code に貼る依頼文（アップデート） */
export function buildUpdateRequest(u: UpdateRequest): string {
  const folder = `apps/${u.dept}/${u.slug}/`;
  return [
    'このリポジトリのルール（CLAUDE.md）に従って、公開中の次の社内アプリをアップデート（変更）してください。',
    '新しいアプリは作らず、今のアプリを直します。CLAUDE.md の「公開中のアプリを変えるとき（アップデート）」のとおりに進めてください。',
    '',
    '## 対象のアプリ',
    `- アプリ名：${u.appName.trim()}`,
    `- フォルダ：${folder}`,
    `- 公開中の URL：/${u.dept}/${u.slug}/`,
    '',
    updateRequirementsSection(u),
    '',
    updateDetailSection(u),
    '',
    '進め方：',
    `1. ${folder} の今の作りを読み、どう変えるかを短く私に説明してから作業する（わからない点があれば、作る前に質問する）。`,
    '   フォルダが見つからないときは、作業せずに私に知らせる',
    `2. 変更は ${folder} の中だけで行う。今ある機能や、ブラウザに保存されているデータ（localStorage）が使えなくならないようにする`,
    '3. 変更に合わせてテストを足し・直し、npm test と npm run build が通ることを確認する',
    '4. app.manifest.json の name と request（最初の申請の記録）は変えない。',
    ...accessSteps(u),
    `5. PR のタイトルは「${u.appName.trim()}のアップデート（${u.kinds.join('・')}）」にする。PR テンプレートの欄をすべて残し、`,
    '   「申請内容（必須）」欄に上の内容をそのまま書き、「補足（任意）」欄に上の「変更の詳細」を書いて、下書き（Draft）PR を出す',
    '   （部内テスト用の URL を作るためのもの。この時点では AI担当への申請にはならない。公開中のアプリは、承認されるまで今のまま使える）',
    '6. 部内テスト用の URL（プレビュー1）ができたら、その URL を私に伝える',
    '7. 私が変更点を伝えたら、修正して、同じ URL が新しくなってから「変更しました」と伝える（何度でも）',
    '8. 私が「テスト確定」と伝えたら、ポータルの申請フォームの URL を教える。',
    '   申請フォームで部内テストの結果を書いて申請するのは私（押すと AI担当に申請が届く）',
    '',
    '6〜8 の進め方と伝え方は、CLAUDE.md の「市民開発者とのやりとり」のとおりにしてください。',
    '私はプログラミングや GitHub に詳しくないので、専門用語を使わず、やさしい日本語で話してください。',
    'わからない点や、ルール上できないこと（外部との通信など）があれば、作る前に質問してください。',
  ].join('\n');
}

/** 利用者を限る形に変えるときの、AI担当への連絡文。メールアドレスを含むので、Claude Code・GitHub には貼らない */
export function buildUpdateMembersNotice(u: UpdateRequest): string {
  return ['【アップデートで利用者を変更します】', buildMembersNotice(asRequirements(u))].join('\n');
}

export { ACCESS_OPTIONS };
