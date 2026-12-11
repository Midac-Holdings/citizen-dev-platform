// アップしたファイルを、基盤のファイル保存 API（/api/files/ac-ca）で社内の保存先（Azure）に残す。
// 保存先では「種類/年/月/日」のフォルダに、アップした人と日時つきで記録される。
// テスト用の画面（プレビュー）では保存しない（API が not-configured を返す）。
const API = '/api/files/ac-ca';

export type FileKind = 'receivables' | 'payments';
export const KIND_LABELS: Record<string, string> = { receivables: '債権', payments: '入金' };

export type StoredFile = { id: string; kind: string; name: string; size: number; uploadedAt: string; uploadedBy: string };
type Fail = { ok: false; notConfigured: boolean; message: string };

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function fail(res: Response): Promise<Fail> {
  const data = await res.json().catch(() => ({}) as { error?: string; code?: string });
  // 静的 Web アプリ（テスト用）で API がない場合も、保存しない環境として扱う
  const notConfigured = data?.code === 'not-configured' || res.status === 404;
  return { ok: false, notConfigured, message: notConfigured ? 'この画面（テスト用）ではファイルを保存しません' : (data?.error ?? `保存できませんでした（${res.status}）`) };
}

export async function saveFile(kind: FileKind, file: File): Promise<{ ok: true; file: StoredFile } | Fail> {
  try {
    const data = toBase64(new Uint8Array(await file.arrayBuffer()));
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, file: { name: file.name, data } }),
    });
    if (!res.ok) return fail(res);
    return { ok: true, file: (await res.json()).file as StoredFile };
  } catch {
    return { ok: false, notConfigured: false, message: '保存先に接続できませんでした' };
  }
}

export async function listFiles(month: string): Promise<{ ok: true; files: StoredFile[] } | Fail> {
  try {
    const res = await fetch(`${API}?month=${encodeURIComponent(month)}`);
    if (!res.ok) return fail(res);
    return { ok: true, files: ((await res.json()).files ?? []) as StoredFile[] };
  } catch {
    return { ok: false, notConfigured: false, message: '保存先に接続できませんでした' };
  }
}

export const downloadUrl = (id: string) => `${API}/download?id=${encodeURIComponent(id)}`;

/** 日本時間の「YYYY-MM」 */
export function currentMonth(now = Date.now()): string {
  return new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 7);
}

/** 日本時間の「12/11 08:30」 */
export function formatTime(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t + 9 * 3600 * 1000).toISOString();
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${d.slice(11, 16)}`;
}
