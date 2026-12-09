/**
 * 決裁権限（だれが承認するか）の表。
 * 初期値は「職務権限規程 別表１ 決裁項目一覧表（2026年11月1日）」の
 * 「書籍・事務用品・その他什器の購入」の行を、読みやすく書き直したもの。
 * 管理者ページで CSV を貼り付けて差し替えられる（このブラウザ内にだけ保存）。
 */

export const ROLES = ['取締役会', '社長', '管掌役員', '総務部長', '部長・室長', '副部長・次長', 'G長', '従業員'] as const;
export type Role = (typeof ROLES)[number];

export interface AuthorityRule {
  /** この金額（円・合計）以下なら、このルール。null は上限なし */
  upTo: number | null;
  /** 起案承認者（○）。いなければ null */
  drafter: Role | null;
  /** 合議者。いなければ null */
  council: Role | null;
  /** 決裁者（◎） */
  decider: Role;
}

export type StepKind = '起案承認' | '合議' | '決裁';
export interface Step {
  kind: StepKind;
  role: Role;
}

export const DEFAULT_RULES: AuthorityRule[] = [
  { upTo: 50000, drafter: null, council: null, decider: 'G長' },
  { upTo: 500000, drafter: '副部長・次長', council: '総務部長', decider: '部長・室長' },
  { upTo: null, drafter: '部長・室長', council: '総務部長', decider: '社長' },
];

export const RULES_CSV_HEADER = '上限金額（円・空欄は上限なし）,起案承認者,合議者,決裁者';
export const MEMBERS_CSV_HEADER = '名前,メールアドレス,グレード';

const RULES_KEY = 'bm-equipment.authority-rules';
const MEMBERS_KEY = 'bm-equipment.members';

function isRole(v: string): v is Role {
  return (ROLES as readonly string[]).includes(v);
}

/** 金額に合う承認の順番（起案承認 → 合議 → 決裁）を返す */
export function routeFor(amount: number, rules: AuthorityRule[]): Step[] {
  const rule = rules.find((r) => r.upTo === null || amount <= r.upTo) ?? rules[rules.length - 1];
  const steps: Step[] = [];
  if (rule.drafter) steps.push({ kind: '起案承認', role: rule.drafter });
  if (rule.council) steps.push({ kind: '合議', role: rule.council });
  steps.push({ kind: '決裁', role: rule.decider });
  return steps;
}

export function describeRange(rules: AuthorityRule[], i: number): string {
  const lower = i === 0 ? null : rules[i - 1].upTo;
  const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
  const upTo = rules[i].upTo;
  if (lower === null && upTo === null) return 'すべての金額';
  if (lower === null) return `${yen(upTo as number)}以下`;
  if (upTo === null) return `${yen(lower)}超`;
  return `${yen(lower)}超～${yen(upTo)}以下`;
}

function splitLines(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => l.split(/[,\t]/).map((c) => c.trim()));
}

export function rulesToCsv(rules: AuthorityRule[]): string {
  return [
    RULES_CSV_HEADER,
    ...rules.map((r) => [r.upTo ?? '', r.drafter ?? '', r.council ?? '', r.decider].join(',')),
  ].join('\n');
}

/** CSV（またはExcelからのコピー）を読み、ルールかエラー文を返す */
export function parseRulesCsv(text: string): { rules: AuthorityRule[] } | { error: string } {
  const rows = splitLines(text).filter((cells) => !cells[0].startsWith('上限'));
  if (rows.length === 0) return { error: '表が空です' };
  const rules: AuthorityRule[] = [];
  for (const [i, cells] of rows.entries()) {
    const line = `${i + 1}行目`;
    const [upToText = '', drafter = '', council = '', decider = ''] = cells;
    const upToClean = upToText.replace(/[円,，\s]/g, '');
    const upTo = upToClean === '' ? null : Number(upToClean);
    if (upTo !== null && (!Number.isFinite(upTo) || upTo < 0)) return { error: `${line}：上限金額は数字で書いてください` };
    for (const [name, v] of [['起案承認者', drafter], ['合議者', council]] as const) {
      if (v !== '' && !isRole(v)) return { error: `${line}：${name}「${v}」は役職の一覧にありません` };
    }
    if (!isRole(decider)) return { error: `${line}：決裁者は必ず役職の一覧から書いてください` };
    rules.push({
      upTo,
      drafter: drafter === '' ? null : (drafter as Role),
      council: council === '' ? null : (council as Role),
      decider,
    });
  }
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (r.upTo === null && i !== rules.length - 1) return { error: '上限なし（空欄）は最後の行だけにしてください' };
    if (i > 0 && r.upTo !== null && (rules[i - 1].upTo as number) >= r.upTo) {
      return { error: '上限金額は、上の行から小さい順に並べてください' };
    }
  }
  if (rules[rules.length - 1].upTo !== null) return { error: '最後の行の上限金額は空欄（上限なし）にしてください' };
  return { rules };
}

export function loadRules(): AuthorityRule[] {
  try {
    const raw = localStorage.getItem(RULES_KEY);
    if (!raw) return DEFAULT_RULES;
    const parsed = parseRulesCsv(rulesToCsv(JSON.parse(raw) as AuthorityRule[]));
    return 'rules' in parsed ? parsed.rules : DEFAULT_RULES;
  } catch {
    return DEFAULT_RULES;
  }
}

export function saveRules(rules: AuthorityRule[] | null): void {
  try {
    if (rules === null) localStorage.removeItem(RULES_KEY);
    else localStorage.setItem(RULES_KEY, JSON.stringify(rules));
  } catch {
    // 保存できない環境では画面上だけで保持する
  }
}

/** 名前・メールアドレス・グレードの名簿（このブラウザ内にだけ保存）。キーはメールアドレス（小文字） */
export interface Member {
  name: string;
  grade: Role;
}
export type Members = Record<string, Member>;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function membersToCsv(members: Members): string {
  return [MEMBERS_CSV_HEADER, ...Object.entries(members).map(([email, m]) => `${m.name},${email},${m.grade}`)].join('\n');
}

/** 「名前,メールアドレス,グレード」（以前の「メールアドレス,グレード」も可）を読む */
export function parseMembersCsv(text: string): { members: Members } | { error: string } {
  const members: Members = {};
  const rows = splitLines(text).filter((cells) => !/^(名前|氏名|メール)/.test(cells[0]));
  for (const [i, cells] of rows.entries()) {
    const line = `${i + 1}行目`;
    const [name, email, grade] = cells.length >= 3 ? cells : ['', cells[0] ?? '', cells[1] ?? ''];
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) return { error: `${line}：メールアドレスの形ではありません` };
    if (!isRole(grade)) return { error: `${line}：グレード「${grade}」は一覧にありません` };
    members[normalizeEmail(email)] = { name, grade };
  }
  return { members };
}

export function loadMembers(): Members {
  try {
    const raw = localStorage.getItem(MEMBERS_KEY);
    const data = raw ? (JSON.parse(raw) as Record<string, Member | string>) : {};
    const members: Members = {};
    for (const [email, v] of Object.entries(data)) {
      // 以前の版は「メールアドレス → グレード」だけを保存していた
      const m = typeof v === 'string' ? { name: '', grade: v } : v;
      if (m && isRole(m.grade)) members[email] = { name: typeof m.name === 'string' ? m.name : '', grade: m.grade };
    }
    return members;
  } catch {
    return {};
  }
}

export function saveMembers(members: Members): void {
  try {
    localStorage.setItem(MEMBERS_KEY, JSON.stringify(members));
  } catch {
    // 保存できない環境では画面上だけで保持する
  }
}
