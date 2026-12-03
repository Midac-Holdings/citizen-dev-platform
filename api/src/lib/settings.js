// ポータルの設定（管理画面で変える値）。いまは「利用者登録の連絡先」（AI担当・システムの転送用メールアドレス）だけ。
// - App Service：永続ディスクの JSON に保存し、管理画面（portal_admin）から変更できる（appservice/settings.mjs）
// - Static Web Apps：保存先がないため、環境変数 MEMBERS_NOTICE_TO を読むだけ（管理画面からは変更できない）
// メールアドレスは公開リポジトリには書かない。
import { readPrincipal } from './taskuri.js';

export const ADMIN_ROLE = 'portal_admin';
export const MAX_NOTICE_TO = 5;
const EMAIL = /^[^@\s,;<>()"']+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** 連絡先の入力（カンマ・読点・空白区切り、5件まで）を整える。問題があれば { error } */
export function normalizeNoticeTo(value) {
  const list = [];
  for (const raw of String(value ?? '').split(/[\s,、;；]+/).map((x) => x.trim()).filter(Boolean)) {
    const email = raw.toLowerCase();
    if (!EMAIL.test(email)) return { error: `「${raw.slice(0, 60)}」はメールアドレスではありません` };
    if (!list.includes(email)) list.push(email);
  }
  if (list.length > MAX_NOTICE_TO) return { error: `連絡先は ${MAX_NOTICE_TO} 件までです` };
  return { value: list.join(',') };
}

/** GET /api/settings（Static Web Apps 用。環境変数を読むだけ） */
export function handleGetSettingsFromEnv({ principalHeader, env }) {
  const principal = readPrincipal(principalHeader);
  if (!principal?.userRoles?.includes('authenticated')) return { status: 401, jsonBody: { error: 'ログインが必要です' } };
  const n = normalizeNoticeTo(env.MEMBERS_NOTICE_TO);
  return { status: 200, jsonBody: { membersNoticeTo: n.value ?? '', editable: false } };
}
