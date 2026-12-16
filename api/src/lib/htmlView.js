// HTML 表示 API：アプリの画面から送られた HTML（デザイン案など）を、そのまま「隔離した場所」として返す。
// - 使えるのは、AI担当が tools/app-capabilities.json で html-preview を許可したアプリだけ
// - 返すページには CSP の sandbox を付ける。ページは「どこでもない場所」（opaque origin）として扱われ、
//   サイトのログイン情報（Cookie）・localStorage・ほかのアプリの API には触れられない
// - ページの中のプログラム（スクリプト・WebGL など）は動く。インターネットの部品（three.js など）も読み込める。
//   ただし、外への通信（fetch 等）・フォームの送信・画面全体の切り替え・ポップアップは止める
// - 自分のサイトの画面の中の枠（iframe）からの送信だけを受け付ける（ほかのサイトからの悪用を防ぐ）
// - HTML は保存しない。ログにも中身は残さない
//
//   POST /api/html-view/<アプリID>   （フォーム送信：html=<HTML>）→ その HTML（隔離して表示）
import { readPrincipal } from './taskuri.js';

export const MAX_HTML_BYTES = 8 * 1024 * 1024;

/** 返すページの CSP。sandbox に allow-same-origin を付けないので、ページはサイトとは別の場所として扱われる */
export const VIEW_CSP = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https: blob:",
  "style-src 'unsafe-inline' https:",
  'img-src data: blob: https:',
  'font-src data: https:',
  'media-src data: blob: https:',
  "worker-src blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join('; ');

/** 返すページのヘッダー（Static Web Apps のルート設定でも同じものを使う） */
export const VIEW_HEADERS = {
  'Content-Security-Policy': VIEW_CSP,
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const message = (status, text) => ({
  status,
  body: `<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;color:#c0392b">${text}</p>`,
  headers: { ...VIEW_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
});

/**
 * fetchSite / fetchDest：ブラウザが付ける Sec-Fetch-Site / Sec-Fetch-Dest（ページからは書き換えられない）
 * rawBody：フォーム送信の本文（application/x-www-form-urlencoded）
 */
export function handleHtmlView({ appId, principalHeader, rawBody, fetchSite, fetchDest, allowlist, log = () => {} }) {
  const p = readPrincipal(principalHeader);
  if (!p || !p.userRoles?.includes('authenticated')) return message(401, 'ログインが必要です');
  const roles = Object.hasOwn(allowlist, appId) ? allowlist[appId] : null;
  if (!roles) return message(403, 'このアプリには HTML 表示の許可がありません（AI担当に相談してください）');
  const userRoles = Array.isArray(p.userRoles) ? p.userRoles : [];
  if (!roles.some((r) => userRoles.includes(r))) return message(403, 'このアプリを使う権限がありません');
  // ほかのサイトから送らせる使い方を止める（ブラウザが付けた値があるときは、自分のサイトの枠からだけ）
  if ((fetchSite && fetchSite !== 'same-origin') || (fetchDest && fetchDest !== 'iframe')) {
    log(`html-view: app=${appId} refused site=${fetchSite} dest=${fetchDest}`);
    return message(403, 'このページは、アプリの画面の中でだけ表示できます');
  }
  const raw = String(rawBody ?? '');
  if (Buffer.byteLength(raw) > MAX_HTML_BYTES * 3) return message(413, 'HTML が大きすぎます（8MB まで）');
  const html = new URLSearchParams(raw).get('html') ?? '';
  if (!html) return message(400, 'HTML がありません');
  if (Buffer.byteLength(html) > MAX_HTML_BYTES) return message(413, 'HTML が大きすぎます（8MB まで）');
  log(`html-view: app=${appId} bytes=${Buffer.byteLength(html)} user=${p.userDetails ?? p.userId}`);
  return {
    status: 200,
    body: html,
    headers: { ...VIEW_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  };
}
