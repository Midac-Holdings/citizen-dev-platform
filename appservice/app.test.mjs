import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toSwaConfig } from '../tools/manifests.mjs';
import { createHandler } from './app.mjs';
import { parseRoleMembers, principalFromEasyAuth } from './principal.mjs';
import { createSettingsStore } from './settings.mjs';
import { matches } from './routes.mjs';
import { createUsageStore } from './usage.mjs';

const manifest = (access) => ({ name: 'x', description: 'x', category: '管理', owner: 'x', status: 'available', access });
const apps = [
  { dept: 'cp', app: 'hpwatcher', manifest: { ...manifest(['authenticated']), readFrom: ['www.midac.jp'] } },
  { dept: 'cp', app: 'contract', manifest: manifest(['cp_contract']) },
];
const config = toSwaConfig(apps, { 'cp-contract': ['ai-document', 'file-storage', 'html-preview'] });

/** Easy Auth が付けるヘッダー（テスト用） */
const easyAuth = (roles = [], extra = {}) => ({
  'x-ms-client-principal': Buffer.from(
    JSON.stringify({
      auth_typ: 'aad',
      role_typ: 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role',
      claims: [
        { typ: 'http://schemas.microsoft.com/identity/claims/objectidentifier', val: 'oid-1' },
        { typ: 'preferred_username', val: 'taro@midac.example' },
        ...roles.map((r) => ({ typ: 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role', val: r })),
      ],
    }),
  ).toString('base64'),
  ...extra,
});

describe('ログイン情報の変換（Easy Auth → Static Web Apps の形）', () => {
  it('アプリ ロールを userRoles にする', () => {
    const p = principalFromEasyAuth(easyAuth(['cp_contract', 'Bad Role']), { trust: true });
    expect(p).toEqual({ identityProvider: 'aad', userId: 'oid-1', userDetails: 'taro@midac.example', userRoles: ['anonymous', 'authenticated', 'cp_contract'] });
  });

  it('ROLE_MEMBERS のメールアドレス（大文字・小文字は区別しない）に、ロールを付ける', () => {
    const { members } = parseRoleMembers('hr_members=Taro@Midac.example, hanako@midac.example; ga_members=taro@midac.example');
    const p = principalFromEasyAuth(easyAuth(['cp_contract']), { trust: true, roleMembers: members });
    expect(p.userRoles).toEqual(['anonymous', 'authenticated', 'cp_contract', 'hr_members', 'ga_members']);
    const jiro = {
      'x-ms-client-principal': Buffer.from(
        JSON.stringify({ claims: [{ typ: 'oid', val: 'oid-2' }, { typ: 'preferred_username', val: 'jiro@midac.example' }] }),
      ).toString('base64'),
    };
    const other = principalFromEasyAuth(jiro, { trust: true, roleMembers: members });
    expect(other.userRoles).toEqual(['anonymous', 'authenticated']);
    // 認証が無効なときは、メールアドレスでも付けない
    expect(principalFromEasyAuth(easyAuth(), { trust: false, roleMembers: members })).toBeNull();
  });

  it('ROLE_MEMBERS の書き方：改行・全角の区切りも読み、誤りは知らせる', () => {
    const { members, errors } = parseRoleMembers('hr_members＝a@x.jp、b@x.jp\nhr_members=a@x.jp\nBad Role=c@x.jp\nauthenticated=d@x.jp\nga_members=not-mail');
    expect(Object.fromEntries(members)).toEqual({ 'a@x.jp': ['hr_members'], 'b@x.jp': ['hr_members'] });
    expect(errors).toHaveLength(3);
    expect(parseRoleMembers('').members.size).toBe(0);
  });

  it('認証が無効なとき（偽装できるとき）は信用しない', () => {
    expect(principalFromEasyAuth(easyAuth(['portal_admin']), { trust: false })).toBeNull();
    expect(principalFromEasyAuth({ 'x-ms-client-principal': 'not-base64-json' }, { trust: true })).toBeNull();
  });
});

describe('ルールの当てはめ', () => {
  it('末尾の * はその下すべて。スラッシュなしにも当てはまる', () => {
    expect(matches('/cp/contract/*', '/cp/contract/')).toBe(true);
    expect(matches('/cp/contract/*', '/cp/contract/assets/a.js')).toBe(true);
    expect(matches('/cp/contract/*', '/cp/contract')).toBe(true);
    expect(matches('/cp/contract/*', '/cp/contractor/')).toBe(false);
    expect(matches('/admin*', '/admin/')).toBe(true);
  });
});

describe('Web サーバー', () => {
  let base = '';
  let server;
  const calls = [];
  const usage = createUsageStore();

  beforeAll(async () => {
    const dist = mkdtempSync(join(tmpdir(), 'dist-'));
    writeFileSync(join(dist, 'index.html'), '<h1>portal</h1>');
    writeFileSync(join(dist, '403.html'), '<h1>403</h1>');
    writeFileSync(join(dist, '404.html'), '<h1>404</h1>');
    mkdirSync(join(dist, 'cp', 'contract'), { recursive: true });
    writeFileSync(join(dist, 'cp', 'contract', 'index.html'), '<h1>contract</h1>');
    mkdirSync(join(dist, 'cp', 'hpwatcher'), { recursive: true });
    writeFileSync(join(dist, 'cp', 'hpwatcher', 'index.html'), '<h1>hpwatcher</h1>');
    writeFileSync(join(dist, 'secret.txt'), 'x');
    const handler = createHandler({
      settings: createSettingsStore({ defaults: { membersNoticeTo: 'env@midac.example' } }),
      distDir: dist,
      config,
      trustPrincipal: true,
      usage,
      api: {
        tasukuriExtract: async () => ({ status: 200, jsonBody: { tasks: [] } }),
        read: async ({ appId, url }) => ({ status: 200, jsonBody: { appId, url } }),
        aiExtract: async ({ appId, principalHeader, body }) => {
          calls.push({ appId, principalHeader, body });
          return { status: 200, jsonBody: { values: {}, note: '' } };
        },
        files: async ({ action, appId, principalHeader, body, query }) => {
          calls.push({ action, appId, principalHeader, body, query });
          if (action === 'download') return { status: 200, body: Buffer.from('a,b'), headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="x.csv"' } };
          return { status: 200, jsonBody: { action } };
        },
        htmlView: async ({ appId, rawBody, fetchSite, fetchDest }) => {
          calls.push({ appId, rawBody, fetchSite, fetchDest });
          return { status: 200, body: new URLSearchParams(rawBody).get('html'), headers: { 'Content-Type': 'text/html; charset=utf-8' } };
        },
        prInfo: async ({ prNumber, principalHeader }) => ({ status: 200, jsonBody: { prNumber, hasPrincipal: !!principalHeader } }),
        prSubmit: async ({ prNumber, body }) => ({ status: 200, jsonBody: { prNumber, body } }),
        devStatus: async ({ principalHeader }) => ({ status: 200, jsonBody: { hasPrincipal: !!principalHeader } }),
      },
    });
    server = createServer((req, res) => void handler(req, res));
    await new Promise((r) => server.listen(0, r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => new Promise((r) => server.close(r)));

  const get = (path, headers = {}) => fetch(base + path, { headers, redirect: 'manual' });

  it('ログインしていなければ、ログイン画面へ移動する（API は 401）', async () => {
    const r = await get('/cp/contract/');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/.auth/login/aad?post_login_redirect_uri=%2Fcp%2Fcontract%2F');
    expect((await get('/api/read/cp-hpwatcher?url=x')).status).toBe(401);
  });

  it('ログインしていればポータルが開け、CSP が付く', async () => {
    const r = await get('/', easyAuth());
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('portal');
    expect(r.headers.get('content-security-policy')).toContain("connect-src 'self'");
  });

  it('ロール限定のアプリは、ロールがなければ 403、あれば開ける', async () => {
    const no = await get('/cp/contract/', easyAuth());
    expect(no.status).toBe(403);
    expect(await no.text()).toContain('403');
    const yes = await get('/cp/contract/', easyAuth(['cp_contract']));
    expect(yes.status).toBe(200);
    expect(await yes.text()).toContain('contract');
    expect((await get('/cp/contract', easyAuth(['cp_contract']))).status).toBe(301);
  });

  it('管理画面は portal_admin だけ', async () => {
    expect((await get('/admin/', easyAuth())).status).toBe(403);
  });

  it('dist/ の外のファイルは読めない。ないページは 404', async () => {
    expect((await get('/%2e%2e/%2e%2e/etc/passwd', easyAuth())).status).toBe(404);
    expect((await get('/nothing/', easyAuth())).status).toBe(404);
  });

  it('API にログイン情報（Static Web Apps と同じ形）を渡す', async () => {
    const r = await fetch(`${base}/api/ai/cp-contract/extract`, {
      method: 'POST',
      headers: { ...easyAuth(['cp_contract']), 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: [] }),
    });
    expect(r.status).toBe(200);
    const p = JSON.parse(Buffer.from(calls[0].principalHeader, 'base64').toString('utf8'));
    expect(p.userRoles).toContain('cp_contract');
    expect(calls[0].appId).toBe('cp-contract');
    const bad = await fetch(`${base}/api/ai/cp-contract/extract`, { method: 'POST', headers: easyAuth(['cp_contract']), body: 'not json' });
    expect(bad.status).toBe(400);
  });

  it('ファイル保存：アップ・一覧・ダウンロードを API に渡す（ダウンロードはファイルそのものを返す）', async () => {
    calls.length = 0;
    const up = await fetch(`${base}/api/files/cp-contract`, {
      method: 'POST',
      headers: { ...easyAuth(['cp_contract']), 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'receivables', file: { name: 'a.csv', data: 'eA==' } }),
    });
    expect(await up.json()).toEqual({ action: 'upload' });
    expect(calls[0]).toMatchObject({ action: 'upload', appId: 'cp-contract', body: { kind: 'receivables' } });
    expect(await (await get('/api/files/cp-contract?month=2026-12', easyAuth())).json()).toEqual({ action: 'list' });
    expect(calls[1].query).toEqual({ month: '2026-12' });
    const dl = await get('/api/files/cp-contract/download?id=receivables%2F2026%2F12%2F11%2Fa.csv', easyAuth());
    expect(dl.status).toBe(200);
    expect(dl.headers.get('content-disposition')).toBe('attachment; filename="x.csv"');
    expect(await dl.text()).toBe('a,b');
    expect(calls[2]).toMatchObject({ action: 'download', query: { id: 'receivables/2026/12/11/a.csv' } });
    // 許可のないアプリかどうかは API の中で確かめる（files.test.js）。ログインしていなければ入口で 401
    expect((await get('/api/files/cp-contract')).status).toBe(401);
    expect((await fetch(`${base}/api/files/cp-contract`, { method: 'DELETE', headers: easyAuth() })).status).toBe(404);
  });

  it('HTML 表示：送られた HTML を API に渡し、隔離（sandbox）の CSP を付けて返す', async () => {
    calls.length = 0;
    const r = await fetch(`${base}/api/html-view/cp-contract`, {
      method: 'POST',
      headers: { ...easyAuth(['cp_contract']), 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'iframe' },
      body: new URLSearchParams({ html: '<h1>案</h1>' }).toString(),
    });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('<h1>案</h1>');
    expect(r.headers.get('content-security-policy')).toMatch(/^sandbox allow-scripts;/);
    expect(r.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(calls[0]).toMatchObject({ appId: 'cp-contract', fetchSite: 'same-origin', fetchDest: 'iframe' });
    // アプリの画面は、同じサイトの枠（html-view）を表示できる
    const page = await get('/cp/contract/', easyAuth(['cp_contract']));
    expect(page.headers.get('content-security-policy')).toContain("frame-src 'self'");
    // ログインしていなければ入口で 401。GET は受け付けない
    expect((await fetch(`${base}/api/html-view/cp-contract`, { method: 'POST', body: 'html=x' })).status).toBe(401);
    expect((await get('/api/html-view/cp-contract', easyAuth(['cp_contract']))).status).toBe(404);
  });

  it('設定：だれでも読めるが、変えられるのは portal_admin だけ。メールアドレスの形を確かめる', async () => {
    expect(await (await get('/api/settings', easyAuth())).json()).toEqual({ membersNoticeTo: 'env@midac.example', editable: true });
    const put = (roles, body) =>
      fetch(`${base}/api/settings`, { method: 'PUT', headers: { ...easyAuth(roles), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    expect((await put([], { membersNoticeTo: 'x@midac.example' })).status).toBe(403);
    expect((await put(['portal_admin'], { membersNoticeTo: 'not-mail' })).status).toBe(400);
    const ok = await put(['portal_admin'], { membersNoticeTo: 'Apps@Midac.example, ai@midac.example' });
    expect(await ok.json()).toEqual({ membersNoticeTo: 'apps@midac.example,ai@midac.example', editable: true });
    expect((await get('/api/settings', easyAuth())).status).toBe(200);
    expect((await get('/api/settings')).status).toBe(401);
  });

  it('アーカイブ：管理者だけが切り替えられ、ページ・API は 410、一覧とランキングから外れる', async () => {
    const put = (id, roles, body) =>
      fetch(`${base}/api/app-status/${id}`, { method: 'PUT', headers: { ...easyAuth(roles), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    expect((await put('cp-hpwatcher', [], { archived: true })).status).toBe(403);
    expect((await put('cp-nothing', ['portal_admin'], { archived: true })).status).toBe(404);
    expect((await put('cp-hpwatcher', ['portal_admin'], { archived: 'yes' })).status).toBe(400);
    await get('/cp/hpwatcher/', easyAuth());
    expect((await (await get('/api/usage/ranking', easyAuth())).json()).items.map((i) => i.path)).toContain('/cp/hpwatcher/');

    const ok = await put('cp-hpwatcher', ['portal_admin'], { archived: true });
    expect(await ok.json()).toMatchObject({ id: 'cp-hpwatcher', archived: true });
    const status = await (await get('/api/app-status', easyAuth())).json();
    expect(status.archived.map((a) => a.id)).toEqual(['cp-hpwatcher']);
    const page = await get('/cp/hpwatcher/', easyAuth());
    expect(page.status).toBe(410);
    expect(await page.text()).toContain('公開を終了しました');
    expect((await get('/api/read/cp-hpwatcher?url=https://www.midac.jp/', easyAuth())).status).toBe(410);
    expect((await (await get('/api/usage/ranking', easyAuth())).json()).items.map((i) => i.path)).not.toContain('/cp/hpwatcher/');
    // ほかのアプリ・ポータルは今までどおり
    expect((await get('/cp/contract/', easyAuth(['cp_contract']))).status).toBe(200);
    expect((await get('/', easyAuth())).status).toBe(200);

    await put('cp-hpwatcher', ['portal_admin'], { archived: false });
    expect((await get('/cp/hpwatcher/', easyAuth())).status).toBe(200);
    expect((await get('/api/app-status')).status).toBe(401);
  });

  it('開発の状況の API にログイン情報を渡す', async () => {
    expect(await (await get('/api/dev-status', easyAuth(['portal_admin']))).json()).toEqual({ hasPrincipal: true });
  });

  it('申請フォームの API に PR 番号・ログイン情報・入力を渡す', async () => {
    const info = await get('/api/pr-submit/32', easyAuth());
    expect(await info.json()).toEqual({ prNumber: '32', hasPrincipal: true });
    const sent = await fetch(`${base}/api/pr-submit/32`, { method: 'POST', headers: { ...easyAuth(), 'Content-Type': 'application/json' }, body: '{"tested":true}' });
    expect(await sent.json()).toEqual({ prNumber: '32', body: { tested: true } });
    expect((await get('/api/pr-submit/32')).status).toBe(401);
  });

  it('読み取り API に appId と URL を渡す', async () => {
    const r = await get(`/api/read/cp-hpwatcher?url=${encodeURIComponent('https://www.midac.jp/news/')}`, easyAuth());
    expect(await r.json()).toEqual({ appId: 'cp-hpwatcher', url: 'https://www.midac.jp/news/' });
  });

  it('アプリを開いた回数を数え、ランキングはその人が使えるアプリだけ返す', async () => {
    const other = (roles = []) => easyAuth(roles, { 'x-ms-client-principal-id': 'oid-2' });
    await get('/cp/hpwatcher/', easyAuth());
    await get('/cp/hpwatcher/', easyAuth()); // 同じ人・同じ日は 1 回
    await get('/cp/hpwatcher/', other());
    await get('/cp/hpwatcher/', other());
    await get('/cp/contract/', other(['cp_contract']));
    await get('/cp/contract/', easyAuth()); // 403 は数えない
    await get('/', easyAuth()); // ポータルは数えない
    await get('/cp/hpwatcher/'); // 未ログインは数えない

    const all = await (await get('/api/usage/ranking', easyAuth(['cp_contract']))).json();
    expect(all).toEqual({
      available: true,
      days: 30,
      // contract は前のテストで oid-1 も開いている。同じ回数なら パスの順
      items: [
        { path: '/cp/contract/', count: 2 },
        { path: '/cp/hpwatcher/', count: 2 },
      ],
    });
    const limited = await (await get('/api/usage/ranking', easyAuth())).json();
    expect(limited.items).toEqual([{ path: '/cp/hpwatcher/', count: 2 }]);
    expect((await get('/api/usage/ranking')).status).toBe(401);
  });
});
