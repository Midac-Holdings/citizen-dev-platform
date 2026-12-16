// ファイル保存 API：アプリでアップしたファイルを Blob Storage に残し、あとから一覧・ダウンロードできるようにする。
// - 使えるのは、AI担当が tools/app-capabilities.json で file-storage を許可したアプリだけ
// - 保存先：コンテナ <部署コード>-<アプリ名> の中に、<種類>/<年>/<月>/<日>/<時分秒>_<乱数>_<ファイル名>
//   （日付は日本時間。フォルダは自動でできる）
// - 誰が・いつ・何をアップしたかを Blob のメタデータに残す。同じ名前で上書きはしない（消すのは AI担当だけ）
// - ログには件数・大きさ・アップした人だけを残し、中身は残さない
//
//   POST /api/files/<アプリID>                 { kind, file: { name, data(Base64) } } → { file }
//   GET  /api/files/<アプリID>?month=YYYY-MM&kind=… → { month, files: [...] }（新しい順）
//   GET  /api/files/<アプリID>/download?id=…    → ファイルそのもの
import { randomBytes } from 'node:crypto';
import { readPrincipal } from './taskuri.js';
import { sha256 } from './blobStore.js';

export const LIMITS = {
  maxBytes: 8 * 1024 * 1024,
  maxList: 500,
  uploadsPerUserPerMinute: 30,
};

// 保存できるファイル（拡張子で決める。送られてきた種類は信用しない）
export const FILE_TYPES = {
  csv: 'text/csv',
  txt: 'text/plain',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  // HTML（ホームページのデザイン案など）。ダウンロードは必ず attachment・nosniff で返すので、
  // サイトの中で HTML として開かれることはない。表示はアプリ側でサンドボックスの枠に入れる
  html: 'text/html',
  htm: 'text/html',
};

const KIND = /^[a-z][a-z0-9-]{0,31}$/;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ID = /^([a-z][a-z0-9-]{0,31})\/\d{4}\/\d{2}\/\d{2}\/[^/]{1,220}$/;

/** 日本時間の年・月・日・時分秒 */
export function jstParts(ms) {
  const d = new Date(ms + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return { y: String(d.getUTCFullYear()), m: p(d.getUTCMonth() + 1), d: p(d.getUTCDate()), time: `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}` };
}

/** ファイル名を、保存先の名前に使える形にする（フォルダ区切りや制御文字を _ に） */
export function safeFileName(name) {
  const s = String(name ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|#%]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 100);
  return s || 'file';
}

const extOf = (name) => (/\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1] ?? '').toLowerCase();

/** アップの中身の検証。問題があれば { error } */
export function normalizeUpload(body) {
  if (!body || typeof body !== 'object') return { error: 'リクエストの形式が正しくありません' };
  const kind = body.kind === undefined ? 'uploads' : String(body.kind);
  if (!KIND.test(kind)) return { error: 'kind（ファイルの種類）は、半角英小文字で始まる英小文字・数字・ハイフンで書いてください（32 文字まで）' };
  const file = body.file;
  if (!file || typeof file !== 'object') return { error: 'file がありません' };
  const name = safeFileName(file.name);
  const ext = extOf(name);
  if (!FILE_TYPES[ext]) return { error: `この形式のファイルは保存できません（使える形式：${Object.keys(FILE_TYPES).join('・')}）` };
  const b64 = String(file.data ?? '').replace(/^data:[^,]*,/, '');
  if (!b64 || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) return { error: 'ファイルの中身（data）が正しくありません' };
  if (b64.length > Math.ceil((LIMITS.maxBytes * 4) / 3) + 8) return { error: `ファイルは ${LIMITS.maxBytes / 1024 / 1024}MB までです` };
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length === 0) return { error: '空のファイルは保存できません' };
  if (bytes.length > LIMITS.maxBytes) return { error: `ファイルは ${LIMITS.maxBytes / 1024 / 1024}MB までです` };
  return { kind, name, contentType: FILE_TYPES[ext], bytes };
}

/** 保存したファイルの情報（画面に返す形） */
export function toEntry(item) {
  const m = item.metadata ?? {};
  const dec = (v) => {
    try {
      return decodeURIComponent(v ?? '');
    } catch {
      return String(v ?? '');
    }
  };
  return {
    id: item.name,
    kind: m.kind || item.name.split('/')[0],
    name: dec(m.originalname) || item.name.split('/').pop(),
    size: item.size ?? 0,
    uploadedAt: m.uploadedat || '',
    uploadedBy: dec(m.uploadedby),
    sha256: m.sha256 || '',
  };
}

const rate = new Map(); // userId → { minute, count }
export function resetRate() {
  rate.clear();
}
function allowRate(userId, now) {
  const minute = Math.floor(now / 60000);
  const r = rate.get(userId);
  if (!r || r.minute !== minute) {
    rate.set(userId, { minute, count: 1 });
    return true;
  }
  r.count++;
  return r.count <= LIMITS.uploadsPerUserPerMinute;
}

const json = (status, jsonBody) => ({ status, jsonBody });

/**
 * HTTP 呼び出し1回分の処理。
 * action：'upload' | 'list' | 'download'
 * store：blobStore.js の保存先（null なら保存しない＝プレビューなど）
 * 戻り値：{ status, jsonBody } か、ダウンロードは { status, body(Buffer), headers }
 */
export async function handleFiles({ action, appId, principalHeader, body, query = {}, allowlist, store, now = Date.now(), log = () => {} }) {
  const p = readPrincipal(principalHeader);
  if (!p || !p.userRoles?.includes('authenticated')) return json(401, { error: 'ログインが必要です' });
  const roles = Object.hasOwn(allowlist, appId) ? allowlist[appId] : null;
  if (!roles) return json(403, { error: `アプリ「${String(appId).slice(0, 60)}」はファイル保存の許可がありません（AI担当に相談してください）` });
  const userRoles = Array.isArray(p.userRoles) ? p.userRoles : [];
  if (!roles.some((r) => userRoles.includes(r))) {
    log(`files: app=${appId} denied user=${p.userDetails ?? p.userId}`);
    return json(403, { error: 'このアプリを使う権限がありません' });
  }
  if (!store) return json(503, { error: 'この環境ではファイルを保存しません（テスト用の画面などでは保存されません）', code: 'not-configured' });
  const who = p.userDetails ?? p.userId;

  try {
    if (action === 'upload') {
      if (!allowRate(p.userId, now)) return json(429, { error: `ファイルの保存は1人1分に ${LIMITS.uploadsPerUserPerMinute} 回までです` });
      const input = normalizeUpload(body);
      if (input.error) return json(400, { error: input.error });
      const t = jstParts(now);
      const name = `${input.kind}/${t.y}/${t.m}/${t.d}/${t.time}_${randomBytes(3).toString('hex')}_${input.name}`;
      const metadata = {
        app: appId,
        kind: input.kind,
        originalname: encodeURIComponent(input.name),
        uploadedby: encodeURIComponent(who),
        uploadedat: new Date(now).toISOString(),
        sha256: sha256(input.bytes),
      };
      await store.put(appId, name, input.bytes, { contentType: input.contentType, metadata });
      log(`files: upload app=${appId} kind=${input.kind} bytes=${input.bytes.length} user=${who}`);
      return json(200, { file: toEntry({ name, size: input.bytes.length, metadata }) });
    }

    if (action === 'list') {
      const t = jstParts(now);
      const month = query.month ? String(query.month) : `${t.y}-${t.m}`;
      const mm = MONTH.exec(month);
      if (!mm) return json(400, { error: 'month は YYYY-MM の形で指定してください' });
      const kinds = query.kind ? [String(query.kind)] : null;
      if (kinds && !KIND.test(kinds[0])) return json(400, { error: 'kind の書き方が正しくありません' });
      // 種類の指定がなければ、アプリの全部の種類から、その月のものを集める
      const items = kinds
        ? await store.list(appId, `${kinds[0]}/${mm[1]}/${mm[2]}/`, LIMITS.maxList)
        : (await store.list(appId, '', 5000)).filter((i) => i.name.split('/').slice(1, 3).join('-') === month);
      const files = items
        .map(toEntry)
        .sort((a, b) => (a.uploadedAt < b.uploadedAt ? 1 : a.uploadedAt > b.uploadedAt ? -1 : 0))
        .slice(0, LIMITS.maxList);
      return json(200, { month, files });
    }

    if (action === 'download') {
      const id = String(query.id ?? '');
      if (!ID.test(id) || id.includes('..')) return json(400, { error: 'id が正しくありません' });
      const found = await store.get(appId, id);
      if (!found) return json(404, { error: 'ファイルが見つかりません' });
      const entry = toEntry({ name: id, size: found.bytes.length, metadata: found.metadata });
      log(`files: download app=${appId} bytes=${found.bytes.length} user=${who}`);
      const ascii = entry.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
      return {
        status: 200,
        body: found.bytes,
        headers: {
          'Content-Type': FILE_TYPES[extOf(entry.name)] ?? 'application/octet-stream',
          // 画面に表示させず、必ずダウンロードにする（HTML などを開かせない）
          'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(entry.name)}`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      };
    }
    return json(404, { error: '見つかりません' });
  } catch (e) {
    log(`files: ${action} app=${appId} error=${e.status ?? ''} ${e.message} user=${who}`);
    if (e.status === 409) return json(409, { error: '同じ名前のファイルがあります。もう一度お試しください' });
    return json(502, { error: 'ファイルの保存先に接続できませんでした。時間をおいてお試しください' });
  }
}
