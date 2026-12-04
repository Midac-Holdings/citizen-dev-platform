import { createVerify, generateKeyPairSync } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  appOfFiles,
  applySubmission,
  checkPr,
  createAppJwt,
  handleDevStatus,
  handlePrInfo,
  handlePrSubmit,
  normalizePem,
  ownersFromCodeowners,
  normalizeSubmission,
  parseRequirements,
  readGitHubConfig,
  replaceSection,
  resetDevStatusCache,
  resetTokenCache,
  reviewStateOf,
} from './prSubmit.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs1', format: 'pem' });
const env = { GITHUB_APP_ID: '123', GITHUB_APP_PRIVATE_KEY: pem };
const REPO = 'Midac-Holdings/citizen-dev-platform';
const principal = (roles = ['authenticated']) =>
  Buffer.from(JSON.stringify({ userId: 'u1', userDetails: 'cd@example.com', userRoles: roles })).toString('base64');

const BODY = [
  '<!-- テンプレートの説明 -->',
  '',
  '## 申請内容（必須）',
  '- ① アプリ名：会議室予約',
  '- ② 機能概要：空き状況を見て予約・取消できる',
  '- ③ 利用可能ユーザー：全社員',
  '- ④ 削減される既存業務：Excel の予約表への手入力',
  '- ⑤ 削減が期待される時間（時間/月）：10',
  '- フォルダ：apps/bm/meeting-room/',
  '- 読むサイト（任意。外部サイトを読む場合だけ）：',
  '',
  '## 補足（任意）',
  'とくになし',
  '',
  '## 部内テスト（必須）',
  '<!-- 説明 -->',
  '- テストした部署・役割：',
  '- 確認した内容：',
  '- [ ] 部内テストを実施し、問題がないことを確認した',
  '',
  '## 申請者の確認',
  '- [ ] 管理台帳（Excel）に記入した',
  '- [ ] パスワード・APIキー・個人情報をコードに書いていない',
  '- [ ] 社外のサービスにデータを送っていない',
  '',
  '## AI担当の確認（承認する前に）',
  '- [ ] 自動チェックがすべて成功している',
].join('\n');

const FORM = { deptRole: 'BM部 予約担当', checked: '予約・取消ができること', tested: true, ledger: true, noSecrets: true, noExternal: true };

const pr = (over = {}) => ({
  number: 7,
  node_id: 'PR_node7',
  title: '会議室予約',
  html_url: `https://github.com/${REPO}/pull/7`,
  state: 'open',
  draft: true,
  body: BODY,
  base: { ref: 'main' },
  head: { repo: { full_name: REPO } },
  ...over,
});

/** GitHub API の偽物。呼ばれた内容を calls に記録する */
function fakeGitHub({ prData = pr(), files = ['apps/bm/meeting-room/src/App.tsx', 'package-lock.json'], gqlErrors = null, extraComments = [], codeowners = '# AI担当\n* @jnxjent\n' } = {}) {
  const calls = [];
  const fetchFn = async (url, opts) => {
    const path = url.replace('https://api.github.com', '');
    const method = opts?.method ?? 'GET';
    calls.push({ method, path, body: opts?.body ? JSON.parse(opts.body) : undefined, auth: opts?.headers?.Authorization });
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (path === `/repos/${REPO}/installation`) return json({ id: 99 });
    if (path === '/app/installations/99/access_tokens') return json({ token: 'inst-token', expires_at: new Date(Date.now() + 3600e3).toISOString() });
    if (path === `/repos/${REPO}/pulls/7` && method === 'GET') return json(prData);
    if (path === `/repos/${REPO}/pulls/7` && method === 'PATCH') return json({ ...prData, body: JSON.parse(opts.body).body });
    if (path.startsWith(`/repos/${REPO}/pulls/7/files`)) return json(files.map((filename) => ({ filename })));
    if (path.startsWith(`/repos/${REPO}/issues/7/comments`) && method === 'POST') return json({ id: 1 }, 201);
    if (path === `/repos/${REPO}/contents/.github/CODEOWNERS`) return json({ content: Buffer.from(codeowners).toString('base64') });
    if (path === `/repos/${REPO}/pulls/7/requested_reviewers`) return json({}, 201);
    if (path.startsWith(`/repos/${REPO}/issues/7/comments`)) {
      return json([...extraComments, { body: '<!-- preview1-url -->\n**プレビュー1**\n\n- https://x-7.azurestaticapps.net/bm/meeting-room/\n\nコミット：`abc1234`' }]);
    }
    if (path === '/graphql') return json(gqlErrors ? { errors: gqlErrors } : { data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } });
    return json({ message: 'Not Found' }, 404);
  };
  return { fetchFn, calls };
}

beforeEach(() => resetTokenCache());

describe('PR 申請：設定と認証', () => {
  it('App ID と秘密鍵がなければ不足を返す。\\n で書いた鍵も読める', () => {
    expect(readGitHubConfig({}).missing).toEqual(['GITHUB_APP_ID', 'GITHUB_APP_PRIVATE_KEY']);
    const { cfg } = readGitHubConfig({ GITHUB_APP_ID: '1', GITHUB_APP_PRIVATE_KEY: 'a\\nb' });
    expect(cfg).toEqual({ appId: '1', privateKey: 'a\nb', repo: REPO });
  });

  it('GitHub App の JWT を RS256 で署名する（有効期限は10分以内）', () => {
    const jwt = createAppJwt('123', pem, 1_000_000);
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url'))).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(JSON.parse(Buffer.from(p, 'base64url'))).toEqual({ iat: 999_940, exp: 1_000_540, iss: '123' });
    expect(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true);
  });
});

describe('PR 申請：秘密鍵の貼り付け', () => {
  it('改行が空白に変わっても、消えても、\\n と書いても、BEGIN・END の行を消しても読める', () => {
    const bodyOnly = pem.replace(/-----[A-Z ]+-----/g, '').trim();
    for (const v of [pem, bodyOnly, bodyOnly.replace(/\n/g, ' '), pem.replace(/\n/g, ' '), pem.replace(/\n/g, ''), pem.replace(/\n/g, '\\n'), `  ${pem.replace(/\n/g, '\r\n')}  `]) {
      expect(normalizePem(v)).toBe(pem);
      expect(() => createAppJwt('1', readGitHubConfig({ GITHUB_APP_ID: '1', GITHUB_APP_PRIVATE_KEY: v }).cfg.privateKey)).not.toThrow();
    }
  });

  it('読めない鍵・App の取り違え・未インストールは、管理者向けの原因を返す', async () => {
    const bad = await handlePrInfo({ principalHeader: principal(), prNumber: '7', env: { GITHUB_APP_ID: '1', GITHUB_APP_PRIVATE_KEY: 'abc' } });
    expect(bad.status).toBe(502);
    expect(bad.jsonBody.error).toContain('GITHUB_APP_PRIVATE_KEY を読めません');
    for (const [status, text] of [[401, 'GITHUB_APP_ID と秘密鍵'], [404, 'インストールされていません'], [403, 'Pull requests']]) {
      resetTokenCache();
      const fetchFn = async () => new Response(JSON.stringify({ message: 'x' }), { status });
      const r = await handlePrInfo({ principalHeader: principal(), prNumber: '7', env, fetchFn });
      expect(r.status).toBe(502);
      expect(r.jsonBody.error).toContain(text);
    }
  });
});

describe('PR 申請：本文の読み書き', () => {
  it('申請内容 ①〜⑤ を読む', () => {
    expect(parseRequirements(BODY)).toMatchObject({ appName: '会議室予約', access: '全社員', hoursPerMonth: '10', folder: 'apps/bm/meeting-room/' });
  });

  it('部内テスト欄と申請者の確認欄だけを書き換え、ほかの欄は残す', () => {
    const out = applySubmission(BODY, FORM);
    expect(out).toContain('- テストした部署・役割：BM部 予約担当\n- 確認した内容：予約・取消ができること\n- [x] 部内テストを実施し、問題がないことを確認した');
    expect(out).toContain('- [x] 管理台帳（Excel）に記入した');
    expect(out).toContain('## 補足（任意）\nとくになし');
    expect(out).toContain('## AI担当の確認（承認する前に）\n- [ ] 自動チェックがすべて成功している');
    expect(out).toContain('- ① アプリ名：会議室予約');
    expect(out.match(/## 部内テスト/g)).toHaveLength(1);
  });

  it('欄がなければ末尾に足す', () => {
    expect(replaceSection('## 申請内容\n- a', /^##\s*部内テスト[^\n]*$/m, '## 部内テスト（必須）\n- x')).toBe('## 申請内容\n- a\n\n## 部内テスト（必須）\n- x\n');
  });

  it('入力の不足を指摘し、改行や見出し記号は1行に整える', () => {
    expect(normalizeSubmission({}).error).toContain('テストした部署・役割');
    expect(normalizeSubmission({ ...FORM, ledger: false }).error).toContain('管理台帳');
    expect(normalizeSubmission({ ...FORM, deptRole: '## BM部\n予約担当' })).toEqual({ deptRole: 'BM部 予約担当', checked: '予約・取消ができること' });
  });
});

describe('PR 申請：申請できる PR か', () => {
  it('1つのアプリのフォルダの変更だけなら、そのアプリ', () => {
    expect(appOfFiles(['apps/bm/meeting-room/a.ts', 'package-lock.json'])).toEqual({ dept: 'bm', app: 'meeting-room' });
    expect(appOfFiles(['apps/bm/a/x.ts', 'apps/bm/b/x.ts'])).toBeNull();
    expect(appOfFiles(['portal/src/App.tsx'])).toBeNull();
    expect(appOfFiles(['apps/_template/x.ts'])).toBeNull();
  });

  it('閉じた PR・main 以外・フォークからの PR は扱わない', () => {
    const files = ['apps/bm/meeting-room/a.ts'];
    expect(checkPr(pr(), files, REPO)).toBeNull();
    expect(checkPr(pr({ state: 'closed' }), files, REPO).status).toBe(409);
    expect(checkPr(pr({ base: { ref: 'dev' } }), files, REPO).status).toBe(400);
    expect(checkPr(pr({ head: { repo: { full_name: 'other/fork' } } }), files, REPO).status).toBe(400);
  });
});

describe('PR 申請：API', () => {
  it('ログインしていなければ 401、番号が変なら 400、設定がなければ 503', async () => {
    expect((await handlePrInfo({ principalHeader: null, prNumber: '7', env })).status).toBe(401);
    expect((await handlePrInfo({ principalHeader: principal(), prNumber: '7/../x', env })).status).toBe(400);
    expect((await handlePrInfo({ principalHeader: principal(), prNumber: '7', env: {} })).status).toBe(503);
  });

  it('GET：申請内容・プレビュー1の URL・申請できるかを返す', async () => {
    const { fetchFn, calls } = fakeGitHub();
    const r = await handlePrInfo({ principalHeader: principal(), prNumber: '7', env, fetchFn });
    expect(r.status).toBe(200);
    expect(r.jsonBody).toMatchObject({
      number: 7,
      draft: true,
      submitted: false,
      submittable: true,
      app: { dept: 'bm', app: 'meeting-room' },
      previewUrl: 'https://x-7.azurestaticapps.net/bm/meeting-room/',
      missingRequirements: [],
    });
    expect(r.jsonBody.requirements.appName).toBe('会議室予約');
    // GitHub App のトークン（JWT ではなくインストールのトークン）で PR を読む
    expect(calls.find((c) => c.path === `/repos/${REPO}/pulls/7`).auth).toBe('Bearer inst-token');
  });

  it('POST：本文を書き換えてから、下書きを解除する', async () => {
    const { fetchFn, calls } = fakeGitHub();
    const logs = [];
    const r = await handlePrSubmit({ principalHeader: principal(), prNumber: '7', body: FORM, env, fetchFn, log: (m) => logs.push(m) });
    expect(r).toEqual({ status: 200, jsonBody: { ok: true, number: 7, url: `https://github.com/${REPO}/pull/7`, mode: 'ready' } });
    // 申請済みの印のコメントを残す（レビュー依頼は GitHub が自動で出すので、App からは出さない）
    expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/issues/7/comments')).body.body).toMatch(/^<!-- portal-submitted -->/);
    expect(calls.some((c) => c.path.endsWith('/requested_reviewers'))).toBe(false);
    const patch = calls.findIndex((c) => c.method === 'PATCH');
    const gql = calls.findIndex((c) => c.path === '/graphql');
    expect(patch).toBeGreaterThan(-1);
    expect(gql).toBeGreaterThan(patch);
    expect(calls[patch].body.body).toContain('- [x] 部内テストを実施し、問題がないことを確認した');
    expect(calls[gql].body.variables).toEqual({ id: 'PR_node7' });
    // 申請者はサーバーの記録にだけ残し、PR（公開）には書かない
    expect(logs.join()).toContain('cd@example.com');
    expect(calls[patch].body.body).not.toContain('cd@example.com');
  });

  it('POST：入力が足りなければ GitHub を呼ばない', async () => {
    const { fetchFn, calls } = fakeGitHub();
    const r = await handlePrSubmit({ principalHeader: principal(), prNumber: '7', body: { ...FORM, tested: false }, env, fetchFn });
    expect(r.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('POST：申請済み・ほかのフォルダの変更・申請内容の不足は断る（本文は書き換えない）', async () => {
    for (const [opts, status] of [
      [{ prData: pr({ draft: false }) }, 409],
      [{ files: ['apps/bm/meeting-room/a.ts', 'portal/src/App.tsx'] }, 400],
      [{ prData: pr({ body: BODY.replace('10', '') }) }, 400],
    ]) {
      resetTokenCache();
      const { fetchFn, calls } = fakeGitHub(opts);
      const r = await handlePrSubmit({ principalHeader: principal(), prNumber: '7', body: FORM, env, fetchFn });
      expect(r.status).toBe(status);
      expect(calls.some((c) => c.method === 'PATCH' || c.path === '/graphql')).toBe(false);
    }
  });

  it('POST：App で下書きを解除できないときは、CODEOWNERS（作成者を除く）にレビュー依頼を出す', async () => {
    const { fetchFn, calls } = fakeGitHub({
      gqlErrors: [{ message: 'Resource not accessible by integration' }],
      codeowners: '# 承認者\n* @jnxjent @jentjentjent @Midac-Holdings/team\n',
      prData: pr({ user: { login: 'jentjentjent' } }),
    });
    const r = await handlePrSubmit({ principalHeader: principal(), prNumber: '7', body: FORM, env, fetchFn });
    expect(r.status).toBe(200);
    expect(r.jsonBody.mode).toBe('review');
    expect(calls.find((c) => c.path.endsWith('/requested_reviewers')).body).toEqual({ reviewers: ['jnxjent'] });
    expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/issues/7/comments')).body.body).toContain('Ready for review」を押してから承認');
  });

  it('POST：そのほかの理由で下書きの解除に失敗したら 502（理由を表示）', async () => {
    const { fetchFn } = fakeGitHub({ gqlErrors: [{ message: 'Pull request is closed' }] });
    const r = await handlePrSubmit({ principalHeader: principal(), prNumber: '7', body: FORM, env, fetchFn });
    expect(r.status).toBe(502);
    expect(r.jsonBody.error).toContain('Pull request is closed');
  });

  it('申請フォームの印のコメントがあれば申請済み（もう一度は申請できない）', async () => {
    const extraComments = [{ body: '<!-- portal-submitted -->\n申請されました' }];
    const info = await handlePrInfo({ principalHeader: principal(), prNumber: '7', env, fetchFn: fakeGitHub({ extraComments }).fetchFn });
    expect(info.jsonBody).toMatchObject({ draft: true, submitted: true, submittable: false });
    resetTokenCache();
    const { fetchFn, calls } = fakeGitHub({ extraComments });
    const r = await handlePrSubmit({ principalHeader: principal(), prNumber: '7', body: FORM, env, fetchFn });
    expect(r.status).toBe(409);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('CODEOWNERS の「*」の行から、ユーザー名だけを読む', () => {
    expect(ownersFromCodeowners('# x\n/docs/ @a\n* @jnxjent @org/team # 承認者\n')).toEqual(['jnxjent']);
    expect(ownersFromCodeowners('')).toEqual([]);
  });

  it('存在しない PR は 404', async () => {
    const { fetchFn } = fakeGitHub();
    const r = await handlePrInfo({ principalHeader: principal(), prNumber: '8', env, fetchFn });
    expect(r.status).toBe(404);
  });
});

describe('管理画面：開発の状況', () => {
  const gh = () => {
    const calls = [];
    const json = (d) => new Response(JSON.stringify(d), { status: 200 });
    const files = { 7: ['apps/bm/meeting-room/a.ts', 'package-lock.json'], 8: ['apps/cp/x/a.ts'], 9: ['portal/src/a.ts'], 32: ['apps/cp/wnw/a.ts'], 33: ['tools/a.mjs'] };
    const fetchFn = async (url) => {
      const path = url.replace('https://api.github.com', '');
      calls.push(path);
      if (path === `/repos/${REPO}/installation`) return json({ id: 99 });
      if (path === '/app/installations/99/access_tokens') return json({ token: 't', expires_at: new Date(Date.now() + 3600e3).toISOString() });
      if (path.startsWith(`/repos/${REPO}/pulls?state=open`)) return json([pr(), pr({ number: 8, draft: false, title: 'X', body: '' }), pr({ number: 9, title: '基盤' })]);
      if (path.startsWith(`/repos/${REPO}/pulls?state=closed`))
        return json([
          { number: 33, merged_at: '2026-12-02T00:00:00Z', title: '基盤', body: '' },
          { number: 32, merged_at: '2026-12-01T00:00:00Z', title: '株価', body: BODY.replace('会議室予約', '株価ウォッチャー'), html_url: 'u32' },
          { number: 31, merged_at: null, title: '閉じた' },
        ]);
      let m;
      if ((m = path.match(/\/pulls\/(\d+)\/files/))) return json(files[m[1]].map((filename) => ({ filename })));
      if (path.match(/\/issues\/\d+\/comments/)) return json([]);
      if ((m = path.match(/\/pulls\/(\d+)\/reviews/))) return json(m[1] === '8' ? [{ user: { login: 'j' }, state: 'APPROVED' }] : []);
      return new Response('{}', { status: 404 });
    };
    return { fetchFn, calls };
  };

  beforeEach(() => resetDevStatusCache());

  it('アプリの PR だけを、開発中（下書き）・申請中に分け、最近のリリースを並べる。1分は使い回す', async () => {
    const { fetchFn, calls } = gh();
    const r = await handleDevStatus({ principalHeader: principal(['authenticated', 'portal_admin']), env, fetchFn });
    expect(r.status).toBe(200);
    expect(r.jsonBody.open.map((p) => [p.number, p.stage, p.review, p.appName])).toEqual([
      [7, 'developing', 'none', '会議室予約'],
      [8, 'submitted', 'approved', 'X'],
    ]);
    expect(r.jsonBody.recentlyReleased).toEqual([{ number: 32, title: '株価', url: 'u32', app: { dept: 'cp', app: 'wnw' }, appName: '株価ウォッチャー', mergedAt: '2026-12-01T00:00:00Z' }]);
    const n = calls.length;
    await handleDevStatus({ principalHeader: principal(['authenticated', 'portal_admin']), env, fetchFn });
    expect(calls.length).toBe(n);
  });

  it('管理者だけ。設定がなければ知らせる', async () => {
    expect((await handleDevStatus({ principalHeader: principal(), env, fetchFn: gh().fetchFn })).status).toBe(403);
    expect((await handleDevStatus({ principalHeader: null, env, fetchFn: gh().fetchFn })).status).toBe(401);
    expect((await handleDevStatus({ principalHeader: principal(['authenticated', 'portal_admin']), env: {}, fetchFn: gh().fetchFn })).status).toBe(503);
  });

  it('レビューの結果は、人ごとの最後のレビューで判断する', () => {
    expect(reviewStateOf([])).toBe('none');
    expect(reviewStateOf([{ user: { login: 'a' }, state: 'CHANGES_REQUESTED' }, { user: { login: 'a' }, state: 'APPROVED' }])).toBe('approved');
    expect(reviewStateOf([{ user: { login: 'a' }, state: 'APPROVED' }, { user: { login: 'b' }, state: 'CHANGES_REQUESTED' }])).toBe('changes_requested');
    expect(reviewStateOf([{ user: { login: 'a' }, state: 'COMMENTED' }])).toBe('none');
  });
});
