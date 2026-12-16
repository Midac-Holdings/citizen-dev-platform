// App Service（F1）で、ポータル・市民アプリ（dist/）と基盤の API（api/src/lib）をまとめて動かす Web サーバー。
// - ログインは App Service の認証（Easy Auth・ミダックのテナント限定）。ロールは Entra のアプリ ロール
// - どのパスを誰が使えるか・CSP などのヘッダーは、Static Web Apps 用に自動生成した設定をそのまま使う
// - 外部のライブラリは使わない（Node.js の標準機能だけ）
import { statSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { authorize } from './routes.mjs';
import { principalFromEasyAuth, toSwaHeader } from './principal.mjs';
import { appPathOf } from './usage.mjs';
import { ADMIN_ROLE, normalizeNoticeTo } from '../api/src/lib/settings.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export const MAX_BODY_BYTES = 12 * 1024 * 1024; // AI 読み取り（8MB の PDF を Base64 にしたもの）が入る大きさ

function send(res, status, headers, body = '') {
  res.writeHead(status, headers);
  res.end(body);
}

function sendJson(res, status, headers, obj) {
  send(res, status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, JSON.stringify(obj));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('送るデータが大きすぎます'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** dist/ の中のファイルを探す（dist/ の外は見ない） */
async function resolveFile(distDir, path) {
  let rel;
  try {
    rel = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  const full = normalize(join(distDir, rel));
  if (full !== distDir && !full.startsWith(distDir.endsWith(sep) ? distDir : distDir + sep)) return null;
  try {
    const s = await stat(full);
    if (s.isFile()) return { file: full };
    if (s.isDirectory()) {
      if (!path.endsWith('/')) return { redirect: `${path}/` };
      const index = join(full, 'index.html');
      if ((await stat(index).catch(() => null))?.isFile()) return { file: index };
    }
  } catch {
    return null;
  }
  return null;
}

/** 設定（routes）にあるアプリの id（<部署コード>-<アプリ名>）と、そのパス */
export function appsInConfig(config) {
  const apps = new Map();
  for (const { route } of config.routes ?? []) {
    const m = /^\/([a-z0-9-]+)\/([a-z0-9-]+)\/\*$/.exec(route ?? '');
    if (m) apps.set(`${m[1]}-${m[2]}`, `/${m[1]}/${m[2]}/`);
  }
  return apps;
}

/** このパスが、どのアプリのページ・API か（アプリでなければ null） */
export function appIdOfPath(path, appIds) {
  const page = /^\/([a-z0-9-]+)\/([a-z0-9-]+)(?:\/|$)/.exec(path);
  if (page && appIds.has(`${page[1]}-${page[2]}`)) return `${page[1]}-${page[2]}`;
  const api = /^\/api\/(?:read\/|ai\/|files\/|html-view\/)?([a-z0-9-]+)(?:[/?]|$)/.exec(path);
  if (api && appIds.has(api[1])) return api[1];
  return null;
}

const ARCHIVED_PAGE = `<!doctype html>
<html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>公開を終了しました</title>
<style>body{font-family:system-ui,sans-serif;background:#f3fbf6;color:#1d2b24;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px}main{background:#fff;border-radius:18px;padding:32px;max-width:480px;box-shadow:0 8px 24px rgba(13,79,43,.08)}a{color:#1f8a4c}</style></head>
<body><main><h1>このアプリは公開を終了しました</h1><p>再開の予定や代わりのアプリについては、AI担当にお問い合わせください。</p><p><a href="/">ポータルに戻る</a></p></main></body></html>`;

/**
 * リクエストを処理する関数を作る。
 * api: { tasukuriExtract, read, aiExtract, files, htmlView, prInfo, prSubmit }（api/src/lib の処理。テストでは差し替える）
 * usage: アプリの利用回数（usage.mjs の createUsageStore）。なければ数えない
 */
export function createHandler({ distDir, config, api, trustPrincipal, roleMembers = null, usage = null, settings = null, log = () => {} }) {
  const root = normalize(distDir);
  const appPaths = appsInConfig(config);
  const archivedIds = () => new Set(Object.keys(settings?.archived?.() ?? {}));

  async function sendPage(res, status, page, headers) {
    try {
      const body = await readFile(join(root, page));
      send(res, status, { ...headers, 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' }, body);
    } catch {
      send(res, status, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }, String(status));
    }
  }

  /** 人気ランキング（過去30日）。この人が使えるアプリだけ返す */
  function usageRanking(principal) {
    if (!usage) return { available: false, days: 30, items: [] };
    const items = usage
      .ranking(30)
      .filter((item) => { const id = appIdOfPath(item.path, appPaths); return !id || !archivedIds().has(id); })
      .filter((item) => authorize(config, item.path, principal).action === 'allow')
      .filter(({ path }) => { try { return !!statSync(join(root, path, 'index.html')).isFile(); } catch { return false; } });
    return { available: true, days: 30, items };
  }

  async function handleApi(req, res, url, principal, headers) {
    const principalHeader = toSwaHeader(principal);
    const reply = (r) =>
      r.body !== undefined
        ? send(res, r.status ?? 200, { ...headers, ...(r.headers ?? {}) }, req.method === 'HEAD' ? '' : r.body)
        : sendJson(res, r.status ?? 200, headers, r.jsonBody ?? {});
    const jsonBody = async () => {
      try {
        return JSON.parse(await readBody(req));
      } catch (e) {
        if (e.status === 413) throw e;
        throw Object.assign(new Error('JSON を送ってください'), { status: 400 });
      }
    };
    let m;
    if (url.pathname === '/api/settings' && settings) {
      if (req.method === 'GET') return sendJson(res, 200, headers, { ...settings.get(), editable: true });
      if (req.method === 'PUT') {
        if (!principal?.userRoles.includes(ADMIN_ROLE)) return sendJson(res, 403, headers, { error: '設定を変えられるのは管理者だけです' });
        const body = await jsonBody();
        const n = normalizeNoticeTo(body?.membersNoticeTo);
        if (n.error) return sendJson(res, 400, headers, { error: n.error });
        settings.set({ membersNoticeTo: n.value });
        log(`settings: 利用者登録の連絡先を変更しました（${n.value ? n.value.split(',').length : 0}件）`);
        return sendJson(res, 200, headers, { ...settings.get(), editable: true });
      }
    }
    // アプリのアーカイブ（公開の一時停止）。一覧はログインした人なら読める（ポータルのカードを隠すため）
    if (url.pathname === '/api/app-status' && req.method === 'GET') {
      const archived = settings?.archived?.() ?? {};
      return sendJson(res, 200, headers, { editable: !!settings, archived: Object.entries(archived).map(([id, v]) => ({ id, at: v?.at ?? '' })) });
    }
    if ((m = url.pathname.match(/^\/api\/app-status\/([^/]+)$/)) && req.method === 'PUT' && settings) {
      if (!principal?.userRoles.includes(ADMIN_ROLE)) return sendJson(res, 403, headers, { error: 'アーカイブできるのは管理者だけです' });
      const id = m[1];
      if (!appPaths.has(id)) return sendJson(res, 404, headers, { error: `アプリ「${id}」が見つかりません` });
      const body = await jsonBody();
      if (typeof body?.archived !== 'boolean') return sendJson(res, 400, headers, { error: 'archived（true / false）を送ってください' });
      settings.setArchived(id, body.archived);
      log(`app-status: ${id} を${body.archived ? 'アーカイブしました' : '公開に戻しました'}`);
      const a = settings.archived()[id];
      return sendJson(res, 200, headers, { id, archived: !!a, at: a?.at ?? '' });
    }
    if (req.method === 'GET' && url.pathname === '/api/usage/ranking') {
      return sendJson(res, 200, headers, usageRanking(principal));
    }
    if (req.method === 'POST' && url.pathname === '/api/cp-tasukuri/extract') {
      return reply(await api.tasukuriExtract({ principalHeader, body: await jsonBody() }));
    }
    if (req.method === 'GET' && (m = url.pathname.match(/^\/api\/read\/([a-z0-9-]+)$/))) {
      return reply(await api.read({ appId: m[1], url: url.searchParams.get('url'), principalHeader }));
    }
    if (req.method === 'POST' && (m = url.pathname.match(/^\/api\/ai\/([a-z0-9-]+)\/extract$/))) {
      return reply(await api.aiExtract({ appId: m[1], principalHeader, body: await jsonBody() }));
    }
    // ファイル保存（AI担当が許可したアプリだけ）：アップ・一覧・ダウンロード
    if ((m = url.pathname.match(/^\/api\/files\/([a-z0-9-]+)(\/download)?$/)) && api.files) {
      const query = Object.fromEntries(url.searchParams);
      if (m[2] && req.method === 'GET') return reply(await api.files({ action: 'download', appId: m[1], principalHeader, query }));
      if (!m[2] && req.method === 'GET') return reply(await api.files({ action: 'list', appId: m[1], principalHeader, query }));
      if (!m[2] && req.method === 'POST') return reply(await api.files({ action: 'upload', appId: m[1], principalHeader, body: await jsonBody() }));
    }
    // HTML 表示（AI担当が許可したアプリだけ）：送られた HTML を、sandbox の CSP で隔離して返す
    if (req.method === 'POST' && (m = url.pathname.match(/^\/api\/html-view\/([a-z0-9-]+)$/)) && api.htmlView) {
      return reply(
        await api.htmlView({
          appId: m[1],
          principalHeader,
          rawBody: await readBody(req),
          fetchSite: req.headers['sec-fetch-site'],
          fetchDest: req.headers['sec-fetch-dest'],
        }),
      );
    }
    if (req.method === 'GET' && url.pathname === '/api/dev-status' && api.devStatus) {
      return reply(await api.devStatus({ principalHeader }));
    }
    if ((m = url.pathname.match(/^\/api\/pr-submit\/([^/]+)$/)) && api.prInfo && api.prSubmit) {
      if (req.method === 'GET') return reply(await api.prInfo({ prNumber: m[1], principalHeader }));
      if (req.method === 'POST') return reply(await api.prSubmit({ prNumber: m[1], principalHeader, body: await jsonBody() }));
    }
    return sendJson(res, 404, headers, { error: '見つかりません' });
  }

  return async function handler(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const principal = principalFromEasyAuth(req.headers, { trust: trustPrincipal, roleMembers });
    const isApi = path.startsWith('/api/');
    const decision = authorize(config, path, principal);
    const headers = decision.headers;
    try {
      if (decision.action === 'status') {
        return isApi ? sendJson(res, decision.status, headers, { error: String(decision.status) }) : sendPage(res, decision.status, '404.html', headers);
      }
      if (decision.action === 'login') {
        if (isApi || req.method !== 'GET') return sendJson(res, 401, headers, { error: 'ログインが必要です' });
        const back = encodeURIComponent(path + url.search);
        return send(res, 302, { ...headers, Location: `/.auth/login/aad?post_login_redirect_uri=${back}`, 'Cache-Control': 'no-store' });
      }
      if (decision.action === 'forbidden') {
        return isApi ? sendJson(res, 403, headers, { error: 'このアプリを使う権限がありません' }) : sendPage(res, 403, '403.html', headers);
      }
      // アーカイブしたアプリ：ページも API も使えない（管理画面で元に戻せる）
      const appId = appIdOfPath(path, appPaths);
      if (appId && archivedIds().has(appId)) {
        if (isApi) return sendJson(res, 410, headers, { error: 'このアプリは公開を終了しました' });
        return send(res, 410, { ...headers, 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' }, req.method === 'HEAD' ? '' : ARCHIVED_PAGE);
      }
      if (isApi) return await handleApi(req, res, url, principal, headers);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ...headers, Allow: 'GET, HEAD' });

      const found = await resolveFile(root, path);
      if (!found) return sendPage(res, 404, '404.html', headers);
      if (found.redirect) return send(res, 301, { ...headers, Location: found.redirect + url.search });
      const type = TYPES[extname(found.file).toLowerCase()] ?? 'application/octet-stream';
      const immutable = /[\\/]assets[\\/][^\\/]+-[A-Za-z0-9_-]{6,}\.[a-z0-9]+$/.test(found.file);
      const body = await readFile(found.file);
      // アプリのページを開いた回数（人気ランキング用）
      if (usage && principal && req.method === 'GET' && found.file.endsWith('index.html')) {
        usage.record(appPathOf(path), principal.userId);
      }
      return send(
        res,
        200,
        { ...headers, 'Content-Type': type, 'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' },
        req.method === 'HEAD' ? '' : body,
      );
    } catch (e) {
      const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 500;
      if (status === 500) log(`server: ${e?.message ?? e}`);
      return isApi ? sendJson(res, status, headers, { error: status === 500 ? 'サーバーでエラーが発生しました' : e.message }) : sendPage(res, status, '404.html', headers);
    }
  };
}
