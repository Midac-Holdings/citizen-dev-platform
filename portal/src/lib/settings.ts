/** ポータルの設定（GET /api/settings）。管理画面で変える値 */
export interface PortalSettings {
  /** 利用者登録の連絡先（AI担当・システムの転送用メールアドレス。カンマ区切り） */
  membersNoticeTo: string;
  /** この環境の管理画面から変更できるか（App Service は可、静的 Web アプリは環境変数のみ） */
  editable: boolean;
}

export async function loadSettings(): Promise<PortalSettings | null> {
  try {
    const res = await fetch('/api/settings', { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<PortalSettings>;
    return { membersNoticeTo: String(data.membersNoticeTo ?? ''), editable: !!data.editable };
  } catch {
    return null;
  }
}

/** Outlook on the web の新規メール画面（宛先・件名・本文入り）。メールアプリの設定がなくても開ける */
export function outlookComposeUrl(to: string, subject: string, body: string): string {
  const q = new URLSearchParams({ to, subject, body });
  return `https://outlook.office.com/mail/deeplink/compose?${q.toString().replace(/\+/g, '%20')}`;
}

/** メールアプリ（mailto）の新規メール */
export function mailtoUrl(to: string, subject: string, body: string): string {
  return `mailto:${to.split(',').map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
