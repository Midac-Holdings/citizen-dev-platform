/**
 * アプリのアーカイブ（公開の一時停止）。App Service のサーバーが保存している（管理画面で変更）。
 * 仕組みがない環境（プレビュー1・ローカル）では null。
 */
export interface ArchivedApp {
  id: string;
  /** アーカイブした日時（ISO） */
  at: string;
}

export interface AppStatus {
  editable: boolean;
  archived: ArchivedApp[];
}

export async function loadAppStatus(fetchFn: typeof fetch = fetch): Promise<AppStatus | null> {
  try {
    const res = await fetchFn('/api/app-status', { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data?.archived)) return null;
    const archived = (data.archived as unknown[])
      .filter((a): a is ArchivedApp => typeof (a as ArchivedApp)?.id === 'string')
      .map(({ id, at }) => ({ id, at: typeof at === 'string' ? at : '' }));
    return { editable: data.editable === true, archived };
  } catch {
    return null;
  }
}

/** アーカイブする（archived=false で公開に戻す）。失敗したときはエラー文を投げる */
export async function saveArchived(id: string, archived: boolean, fetchFn: typeof fetch = fetch): Promise<ArchivedApp | null> {
  const res = await fetchFn(`/api/app-status/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ archived }),
  });
  const data = (await res.json().catch(() => ({}))) as { archived?: boolean; at?: string; error?: string };
  if (!res.ok) throw new Error(data.error ?? `変更できませんでした（${res.status}）`);
  return data.archived ? { id, at: data.at ?? '' } : null;
}

/** 削除を Claude Code に頼む依頼文（AI担当が使う） */
export function buildDeleteRequest(app: { name: string; folder: string; path: string; access: string[] }): string {
  const restricted = app.access.filter((r) => r !== 'authenticated');
  return [
    `このリポジトリから、アーカイブ済みのアプリ「${app.name}」（${app.folder}）を削除してください。AI担当からの依頼です。`,
    '',
    `1. ${app.folder} のフォルダを削除し、npm install を実行して package-lock.json を更新する`,
    '2. ほかのファイルに、このアプリへの参照（tools/app-capabilities.json など）が残っていれば知らせる（AI担当が直す）',
    '3. npm test と npm run build が通ることを確かめる',
    `4. PR を出す（タイトル：アプリの削除：${app.name}。下書きにはしない。本文は「削除するアプリ：${app.path}」と理由を短く）`,
    ...(restricted.length
      ? ['', `※ 利用者を限るアプリです（ロール：${restricted.join('、')}）。ほかに同じロールを使うアプリがなければ、AI担当が環境変数 ROLE_MEMBERS から消します。`]
      : []),
  ].join('\n');
}
