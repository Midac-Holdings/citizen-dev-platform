import { routeFor, type AuthorityRule, type Role, type Step } from './authority';

export const KINDS = ['文房具', 'PC周辺機器', '事務用品', 'その他'] as const;
export type Kind = (typeof KINDS)[number];

export type Status = '申請中' | '承認済み' | '差し戻し' | '却下';
export type Action = '申請' | '再申請' | '承認' | '差し戻し' | '却下';

export interface HistoryEntry {
  at: string;
  action: Action;
  /** だれ（役職）が行ったか。申請・再申請は「申請者」 */
  by: string;
  comment?: string;
}

export interface EquipmentRequest {
  id: string;
  createdAt: string;
  kind: Kind;
  item: string;
  quantity: number;
  reason: string;
  /** 金額（合計・円）。以前の申請には無い */
  amount?: number;
  status: Status;
  /** 承認の順番（申請したときの権限表で決まる） */
  route: Step[];
  /** いま何番目の人の番か（route の位置） */
  step: number;
  history: HistoryEntry[];
}

const KEY = 'bm-equipment.requests';

const today = () => new Date().toLocaleDateString('ja-JP');

/** 以前の形式（状態・承認の順番が無い）で保存された申請も、そのまま使えるようにする */
export function normalize(raw: Partial<EquipmentRequest> & Pick<EquipmentRequest, 'id'>, rules: AuthorityRule[]): EquipmentRequest {
  const route = Array.isArray(raw.route) && raw.route.length > 0 ? raw.route : routeFor(raw.amount ?? 0, rules);
  return {
    id: raw.id,
    createdAt: raw.createdAt ?? '',
    kind: raw.kind ?? 'その他',
    item: raw.item ?? '',
    quantity: raw.quantity ?? 1,
    reason: raw.reason ?? '',
    amount: typeof raw.amount === 'number' ? raw.amount : undefined,
    status: raw.status ?? '申請中',
    route,
    step: typeof raw.step === 'number' ? Math.min(raw.step, route.length - 1) : 0,
    history: Array.isArray(raw.history) ? raw.history : [{ at: raw.createdAt ?? '', action: '申請', by: '申請者' }],
  };
}

/** デモ用：申請はこのブラウザ内（localStorage）にだけ保存する。 */
export function loadRequests(rules: AuthorityRule[]): EquipmentRequest[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as EquipmentRequest[]) : [];
    return Array.isArray(list) ? list.filter((r) => r && typeof r.id === 'string').map((r) => normalize(r, rules)) : [];
  } catch {
    return [];
  }
}

export function saveRequests(requests: EquipmentRequest[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(requests));
  } catch {
    // 保存できない環境（プライベートモード等）では画面上だけで保持する
  }
}

export function validate(input: { item: string; quantity: number; amount: number }): string | null {
  if (input.item.trim() === '') return '品名を入力してください';
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 99) {
    return '数量は1〜99で入力してください';
  }
  if (!Number.isInteger(input.amount) || input.amount < 1) return '金額（合計・円）を入力してください';
  return null;
}

export interface NewRequestInput {
  kind: Kind;
  item: string;
  quantity: number;
  reason: string;
  amount: number;
}

export function createRequest(input: NewRequestInput, rules: AuthorityRule[], id: string): EquipmentRequest {
  return {
    id,
    createdAt: today(),
    kind: input.kind,
    item: input.item.trim(),
    quantity: input.quantity,
    reason: input.reason.trim(),
    amount: input.amount,
    status: '申請中',
    route: routeFor(input.amount, rules),
    step: 0,
    history: [{ at: today(), action: '申請', by: '申請者' }],
  };
}

/** 差し戻された申請を直して、最初の承認者から出し直す */
export function resubmit(req: EquipmentRequest, input: NewRequestInput, rules: AuthorityRule[]): EquipmentRequest {
  return {
    ...req,
    kind: input.kind,
    item: input.item.trim(),
    quantity: input.quantity,
    reason: input.reason.trim(),
    amount: input.amount,
    status: '申請中',
    route: routeFor(input.amount, rules),
    step: 0,
    history: [...req.history, { at: today(), action: '再申請', by: '申請者' }],
  };
}

export function currentStep(req: EquipmentRequest): Step | null {
  return req.status === '申請中' ? req.route[req.step] ?? null : null;
}

/** この役職の人が、いま承認する番か */
export function isMyTurn(req: EquipmentRequest, role: Role | null): boolean {
  return role !== null && currentStep(req)?.role === role;
}

export type Decision = '承認' | '差し戻し' | '却下';

export function decide(req: EquipmentRequest, role: Role, decision: Decision, comment = ''): EquipmentRequest | string {
  const step = currentStep(req);
  if (!step || step.role !== role) return 'この申請は、いまあなたの承認の番ではありません';
  const text = comment.trim();
  if (decision === '差し戻し' && text === '') return '差し戻しの理由を入力してください';
  const entry: HistoryEntry = { at: today(), action: decision, by: `${role}（${step.kind}）`, ...(text ? { comment: text } : {}) };
  const history = [...req.history, entry];
  if (decision === '差し戻し') return { ...req, status: '差し戻し', history };
  if (decision === '却下') return { ...req, status: '却下', history };
  const last = req.step >= req.route.length - 1;
  return last ? { ...req, status: '承認済み', history } : { ...req, step: req.step + 1, history };
}

/** 一覧に出す「状態」の文 */
export function statusText(req: EquipmentRequest): string {
  const step = currentStep(req);
  return step ? `申請中（${step.role}の${step.kind}待ち）` : req.status;
}

export function yen(amount: number | undefined): string {
  return amount === undefined ? '未入力' : `${amount.toLocaleString('ja-JP')}円`;
}
