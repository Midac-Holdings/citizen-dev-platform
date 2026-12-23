// 基盤の AI 読み取り API で、マニフェスト1ページ分の項目を読み取る
import { FIELDS, toValues, type Values } from './fields';

export const API_PATH = '/api/ai/cp-cp/extract';
export const MAX_PAGE_BYTES = 8 * 1024 * 1024;

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function extractPage(bytes: Uint8Array, name: string): Promise<{ values: Values; note: string }> {
  if (bytes.length > MAX_PAGE_BYTES) throw new Error('このページは大きすぎます（1ページ 8MB まで）。画質を下げてスキャンし直してください。');
  let res: Response;
  try {
    res = await fetch(API_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: FIELDS, file: { name, type: 'application/pdf', data: toBase64(bytes) } }),
    });
  } catch {
    throw new Error('通信できませんでした。時間をおいて、もう一度お試しください。');
  }
  const data = (await res.json().catch(() => null)) as { values?: Record<string, unknown>; note?: unknown; error?: string } | null;
  if (!res.ok || !data?.values) throw new Error(data?.error ?? `読み取りに失敗しました（${res.status}）。`);
  return { values: toValues(data.values), note: typeof data.note === 'string' ? data.note : '' };
}
