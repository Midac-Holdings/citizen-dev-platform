// PR 申請 API：市民開発者（CD）が、ポータルの申請フォームから下書き PR を「申請（Ready for review）」にする。
// - GET  /api/pr-submit/{PR番号}：申請フォームに出す内容（申請内容 ①〜⑤、プレビュー1の URL など）
// - POST /api/pr-submit/{PR番号}：部内テスト欄・申請者の確認欄を PR 本文に書き、AI担当に回す
//   1. 下書きの解除（Ready for review）を試す。できれば CODEOWNERS に自動でレビュー依頼が届く
//   2. GitHub App では下書きを解除できない（GitHub の制限：Resource not accessible by integration）ときは、
//      App が CODEOWNERS にレビュー依頼を出す（下書きのまま）。AI担当が「Ready for review」を押してから承認する
//   どちらの場合も、申請済みの印のコメントを PR に残す
//
// GitHub の操作は、AI担当が作った GitHub App の権限で行う（CD の GitHub アカウントは使わない）。
// App が操作するので、AI担当（CODEOWNERS）には通常どおりレビュー依頼の通知・メールが届く。
// 環境変数（鍵はコードに書かない。Static Web Apps / App Service の「環境変数」に設定する）：
//   GITHUB_APP_ID          GitHub App の App ID
//   GITHUB_APP_PRIVATE_KEY GitHub App の秘密鍵（.pem の中身。改行が空白に変わったり消えたりしていても読める）
//   GITHUB_REPOSITORY      対象のリポジトリ（省略時 Midac-Holdings/citizen-dev-platform）
import { createSign } from 'node:crypto';
import { readPrincipal } from './taskuri.js';

export const DEFAULT_REPO = 'Midac-Holdings/citizen-dev-platform';
const API = 'https://api.github.com';
export const PREVIEW_MARKER = '<!-- preview1-url -->';
export const SUBMITTED_MARKER = '<!-- portal-submitted -->';
export const LIMITS = { deptRole: 100, checked: 500 };

// ---- 設定と GitHub App の認証 ----

/**
 * 秘密鍵（PEM）を正しい形に整える。Azure の環境変数の欄は1行なので、貼ると改行が空白に変わったり消えたりする。
 * 「-----BEGIN ...-----」と「-----END ...-----」の間の文字だけを取り出し、64文字ごとに改行し直す。
 */
export function normalizePem(value) {
  const text = String(value ?? '').replace(/\\n/g, '\n').trim();
  let m = text.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  // BEGIN・END の行を消して貼った場合は、GitHub App の鍵の形（RSA PRIVATE KEY）として扱う
  if (!m && /^[A-Za-z0-9+/=\s]{100,}$/.test(text)) m = [text, 'RSA PRIVATE KEY', text];
  if (!m) return text;
  const body = m[2].replace(/[^A-Za-z0-9+/=]/g, '');
  return `-----BEGIN ${m[1]}-----\n${body.match(/.{1,64}/g)?.join('\n') ?? ''}\n-----END ${m[1]}-----\n`;
}

export function readGitHubConfig(env) {
  const appId = String(env.GITHUB_APP_ID ?? '').trim();
  const privateKey = normalizePem(env.GITHUB_APP_PRIVATE_KEY);
  const repo = String(env.GITHUB_REPOSITORY ?? '').trim() || DEFAULT_REPO;
  const missing = [!appId && 'GITHUB_APP_ID', !privateKey && 'GITHUB_APP_PRIVATE_KEY'].filter(Boolean);
  return missing.length ? { missing } : { cfg: { appId, privateKey, repo } };
}

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

/** GitHub App として名乗るための JWT（10分以内の有効期限） */
export function createAppJwt(appId, privateKey, nowSec = Math.floor(Date.now() / 1000)) {
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ iat: nowSec - 60, exp: nowSec + 540, iss: appId })}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(privateKey).toString('base64url');
  return `${unsigned}.${signature}`;
}

let tokenCache = null; // { key, token, expiresAt }
export function resetTokenCache() {
  tokenCache = null;
}

class GitHubError extends Error {
  constructor(message, status, detail = '') {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

async function call(fetchFn, path, { token, method = 'GET', body } = {}) {
  const res = await fetchFn(path.startsWith('http') ? path : `${API}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'citizen-dev-platform',
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new GitHubError(`GitHub の呼び出しに失敗しました（${res.status}）`, res.status, `${method} ${path}: ${data?.message ?? text.slice(0, 200)}`);
  return data;
}

/** リポジトリにインストールされた GitHub App のトークン（約1時間有効。期限の5分前まで使い回す） */
async function installationToken(cfg, fetchFn, nowMs = Date.now()) {
  const key = `${cfg.appId}:${cfg.repo}`;
  if (tokenCache?.key === key && tokenCache.expiresAt - 5 * 60 * 1000 > nowMs) return tokenCache.token;
  let jwt;
  try {
    jwt = createAppJwt(cfg.appId, cfg.privateKey, Math.floor(nowMs / 1000));
  } catch (e) {
    throw Object.assign(new GitHubError('秘密鍵を読めません', 500, e.message), { reason: 'GITHUB_APP_PRIVATE_KEY を読めません（.pem の中身を BEGIN から END まで全部貼ってください）' });
  }
  const inst = await call(fetchFn, `/repos/${cfg.repo}/installation`, { token: jwt }).catch((e) => {
    if (e.status === 401) e.reason = 'GitHub App の認証に失敗しました（GITHUB_APP_ID と秘密鍵が同じ App のものか確認してください）';
    if (e.status === 404) e.reason = `GitHub App が ${cfg.repo} にインストールされていません`;
    throw e;
  });
  const t = await call(fetchFn, `/app/installations/${inst.id}/access_tokens`, { token: jwt, method: 'POST' });
  tokenCache = { key, token: t.token, expiresAt: Date.parse(t.expires_at) || nowMs + 50 * 60 * 1000 };
  return t.token;
}

// ---- PR 本文の読み書き ----

const stripComments = (s) => String(s ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n/g, '\n');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 「## 見出し」の欄の中身（なければ null） */
function sectionOf(body, heading) {
  const text = stripComments(body);
  const m = text.match(heading);
  if (!m) return null;
  const rest = text.slice(m.index + m[0].length);
  const end = rest.search(/^##\s/m);
  return end < 0 ? rest : rest.slice(0, end);
}

function fieldOf(section, label) {
  const m = section.match(new RegExp(`^[ \\t]*[-*][ \\t]*${escapeRe(label)}[ \\t]*[:：][ \\t]*(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}

const REQUIREMENTS = /^##\s*申請内容[^\n]*$/m;
const DEPT_TEST = /^##\s*部内テスト[^\n]*$/m;
const APPLICANT = /^##\s*申請者の確認[^\n]*$/m;

/** PR 本文の「申請内容（必須）」欄を読む（申請フォームに表示する） */
export function parseRequirements(body) {
  const s = sectionOf(body, REQUIREMENTS) ?? '';
  return {
    appName: fieldOf(s, '① アプリ名'),
    summary: fieldOf(s, '② 機能概要'),
    access: fieldOf(s, '③ 利用可能ユーザー'),
    currentWork: fieldOf(s, '④ 削減される既存業務'),
    hoursPerMonth: fieldOf(s, '⑤ 削減が期待される時間（時間/月）'),
    folder: fieldOf(s, 'フォルダ'),
    readFrom: fieldOf(s, '読むサイト（任意。外部サイトを読む場合だけ）'),
  };
}

/** 申請内容 ①〜⑤ の不足（tools/check-dept-test.mjs と同じ基準） */
export function requirementProblems(req) {
  const problems = [];
  if (!req.appName) problems.push('① アプリ名');
  if (!req.summary) problems.push('② 機能概要');
  if (!req.access) problems.push('③ 利用可能ユーザー');
  if (!req.currentWork) problems.push('④ 削減される既存業務');
  const n = Number((req.hoursPerMonth.normalize('NFKC').match(/\d+(\.\d+)?/) ?? [''])[0]);
  if (!(n > 0)) problems.push('⑤ 削減が期待される時間');
  return problems;
}

/** 「## 見出し」の欄を、新しい欄で置き換える（なければ末尾に足す） */
export function replaceSection(body, heading, newSection) {
  const text = String(body ?? '').replace(/\r\n/g, '\n');
  const m = text.match(heading);
  if (!m) return `${text.trimEnd()}\n\n${newSection}\n`;
  const after = m.index + m[0].length;
  const next = text.slice(after).search(/^##\s/m);
  const tail = next < 0 ? '' : text.slice(after + next);
  return `${text.slice(0, m.index)}${newSection}\n\n${tail}`.trimEnd() + '\n';
}

/** 1行の文字にする（改行・見出し記号を取り除き、長さを制限） */
const oneLine = (v, max) => String(v ?? '').replace(/\s+/g, ' ').replace(/^[#>\-*\s]+/, '').trim().slice(0, max);

/** 申請フォームの入力を検証する。問題があれば { error }、なければ整えた値 */
export function normalizeSubmission(input) {
  const v = input && typeof input === 'object' ? input : {};
  const deptRole = oneLine(v.deptRole, LIMITS.deptRole);
  const checked = oneLine(v.checked, LIMITS.checked);
  const missing = [];
  if (!deptRole) missing.push('テストした部署・役割');
  if (!checked) missing.push('確認した内容');
  if (v.tested !== true) missing.push('「部内テストを実施し、問題がないことを確認した」のチェック');
  if (v.ledger !== true) missing.push('「管理台帳（Excel）に記入した」のチェック');
  if (v.noSecrets !== true) missing.push('「パスワード・APIキー・個人情報をコードに書いていない」のチェック');
  if (v.noExternal !== true) missing.push('「社外のサービスにデータを送っていない」のチェック');
  if (missing.length) return { error: `次を入力・チェックしてください：${missing.join('、')}` };
  return { deptRole, checked };
}

/** PR 本文に、部内テスト欄と申請者の確認欄を書き込む */
export function applySubmission(body, sub) {
  const dept = [
    '## 部内テスト（必須）',
    `- テストした部署・役割：${sub.deptRole}`,
    `- 確認した内容：${sub.checked}`,
    '- [x] 部内テストを実施し、問題がないことを確認した',
  ].join('\n');
  const applicant = [
    '## 申請者の確認',
    '- [x] 管理台帳（Excel）に記入した',
    '- [x] パスワード・APIキー・個人情報をコードに書いていない',
    '- [x] 社外のサービスにデータを送っていない',
    '',
    '<!-- この2つの欄は、ポータルの申請フォームから記入されました -->',
  ].join('\n');
  return replaceSection(replaceSection(body, DEPT_TEST, dept), APPLICANT, applicant);
}

// ---- PR の確認 ----

/** 変更されたファイルから、申請するアプリのフォルダを1つ決める（ほかの場所の変更があれば null） */
export function appOfFiles(filenames) {
  const apps = new Set();
  for (const f of filenames) {
    if (f === 'package-lock.json') continue;
    const m = f.match(/^apps\/([a-z0-9-]+)\/([a-z0-9-]+)\//);
    if (!m || m[1].startsWith('_')) return null;
    apps.add(`${m[1]}/${m[2]}`);
  }
  if (apps.size !== 1) return null;
  const [dept, app] = [...apps][0].split('/');
  return { dept, app };
}

/** 申請できる PR か。問題があれば { status, error } */
export function checkPr(pr, filenames, repo) {
  if (!pr || pr.state !== 'open') return { status: 409, error: 'この申請は、すでに終わっているか、取り下げられています' };
  if (pr.base?.ref !== 'main' || pr.head?.repo?.full_name !== repo) return { status: 400, error: 'この PR は申請フォームでは扱えません（AI担当に相談してください）' };
  if (!appOfFiles(filenames)) return { status: 400, error: '変更が1つのアプリのフォルダに収まっていないため、申請フォームでは申請できません（Claude Code に確認してください）' };
  return null;
}

/** CODEOWNERS の「*」の行から、レビューを頼む人（GitHub のユーザー名。チームは除く）を読む */
export function ownersFromCodeowners(text) {
  const line = String(text ?? '')
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .find((l) => l.split(/\s+/)[0] === '*');
  return line ? line.split(/\s+/).slice(1).filter((x) => /^@[A-Za-z0-9-]+$/.test(x)).map((x) => x.slice(1)) : [];
}

/** 申請済みか（下書きが解除されている、または申請フォームの印のコメントがある） */
export function isSubmitted(pr, comments) {
  return !pr.draft || (comments ?? []).some((x) => String(x?.body ?? '').startsWith(SUBMITTED_MARKER));
}

function previewUrlOf(comments) {
  const c = (comments ?? []).find((x) => String(x?.body ?? '').startsWith(PREVIEW_MARKER));
  return c ? (String(c.body).match(/^- (https:\/\/\S+)$/m)?.[1] ?? '') : '';
}

async function loadPr(cfg, fetchFn, number) {
  const token = await installationToken(cfg, fetchFn);
  const [pr, files, comments] = await Promise.all([
    call(fetchFn, `/repos/${cfg.repo}/pulls/${number}`, { token }),
    call(fetchFn, `/repos/${cfg.repo}/pulls/${number}/files?per_page=100`, { token }),
    call(fetchFn, `/repos/${cfg.repo}/issues/${number}/comments?per_page=100`, { token }),
  ]);
  return { token, pr, filenames: (files ?? []).map((f) => f.filename), comments };
}

// ---- HTTP の処理 ----

function common({ principalHeader, prNumber, env }) {
  const principal = readPrincipal(principalHeader);
  if (!principal || !principal.userRoles?.includes('authenticated')) return { reply: { status: 401, jsonBody: { error: 'ログインが必要です' } } };
  if (!/^[1-9][0-9]{0,6}$/.test(String(prNumber ?? ''))) return { reply: { status: 400, jsonBody: { error: '申請番号（PR 番号）が正しくありません' } } };
  const { cfg, missing } = readGitHubConfig(env);
  if (missing) return { reply: { status: 503, jsonBody: { error: `申請フォームの設定がまだありません（管理者向け：${missing.join(', ')}）` } } };
  return { principal, cfg, number: Number(prNumber) };
}

function failure(e, log, what) {
  log(`pr-submit ${what}: ${e.message} ${e.detail ?? ''}`);
  if (e.status === 404 && !e.reason) return { status: 404, jsonBody: { error: 'この番号の申請（PR）が見つかりません' } };
  // 管理者向けの原因（鍵の中身などの秘密は含めない）
  const reason = e.reason ?? (e.status === 403 ? 'GitHub App の権限が足りません（Pull requests：Read and write）' : e.status ? `GitHub の応答 ${e.status}` : '');
  return {
    status: 502,
    jsonBody: { error: `GitHub との連携に失敗しました。時間をおいてもう一度試すか、AI担当に連絡してください${reason ? `（管理者向け：${reason}）` : ''}` },
  };
}

/** GET：申請フォームに出す内容 */
export async function handlePrInfo({ principalHeader, prNumber, env, fetchFn = fetch, log = () => {} }) {
  const c = common({ principalHeader, prNumber, env });
  if (c.reply) return c.reply;
  try {
    const { pr, filenames, comments } = await loadPr(c.cfg, fetchFn, c.number);
    const problem = checkPr(pr, filenames, c.cfg.repo);
    const requirements = parseRequirements(pr.body);
    return {
      status: 200,
      jsonBody: {
        number: pr.number,
        title: pr.title,
        url: pr.html_url,
        draft: !!pr.draft,
        submitted: isSubmitted(pr, comments),
        submittable: !problem && !isSubmitted(pr, comments),
        problem: problem?.error ?? '',
        app: appOfFiles(filenames),
        previewUrl: previewUrlOf(comments),
        requirements,
        missingRequirements: requirementProblems(requirements),
      },
    };
  } catch (e) {
    return failure(e, log, 'info');
  }
}

/** POST：部内テスト欄・申請者の確認欄を書き、AI担当に回す */
export async function handlePrSubmit({ principalHeader, prNumber, body, env, fetchFn = fetch, log = () => {} }) {
  const c = common({ principalHeader, prNumber, env });
  if (c.reply) return c.reply;
  const sub = normalizeSubmission(body);
  if (sub.error) return { status: 400, jsonBody: { error: sub.error } };
  try {
    const { token, pr, filenames, comments } = await loadPr(c.cfg, fetchFn, c.number);
    const problem = checkPr(pr, filenames, c.cfg.repo);
    if (problem) return { status: problem.status, jsonBody: { error: problem.error } };
    if (isSubmitted(pr, comments)) return { status: 409, jsonBody: { error: 'この申請は、すでに AI担当に届いています' } };
    const missing = requirementProblems(parseRequirements(pr.body));
    if (missing.length) {
      return { status: 400, jsonBody: { error: `申請内容（${missing.join('、')}）が PR に書かれていません。Claude Code に伝えて直してもらってください` } };
    }
    await call(fetchFn, `/repos/${c.cfg.repo}/pulls/${c.number}`, { token, method: 'PATCH', body: { body: applySubmission(pr.body, sub) } });
    const gql = await call(fetchFn, '/graphql', {
      token,
      method: 'POST',
      body: {
        query: 'mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }',
        variables: { id: pr.node_id },
      },
    });
    let mode = 'ready';
    if (gql?.errors?.length) {
      const messages = gql.errors.map((x) => String(x.message ?? '')).join('; ');
      if (!/not accessible by integration/i.test(messages)) {
        throw Object.assign(new GitHubError('下書きの解除に失敗しました', 502, messages), {
          reason: `部内テスト欄は記入済み。下書きの解除に失敗しました：${messages.slice(0, 200)}`,
        });
      }
      // GitHub App では下書きを解除できない → CODEOWNERS にレビュー依頼を出す（下書きのまま）
      mode = 'review';
      const file = await call(fetchFn, `/repos/${c.cfg.repo}/contents/.github/CODEOWNERS`, { token });
      const author = String(pr.user?.login ?? '').toLowerCase();
      const reviewers = ownersFromCodeowners(Buffer.from(String(file?.content ?? ''), 'base64').toString('utf8')).filter((u) => u.toLowerCase() !== author);
      if (reviewers.length === 0) {
        throw Object.assign(new GitHubError('レビューを頼む人がいません', 502), { reason: '部内テスト欄は記入済み。.github/CODEOWNERS の「*」の行に、AI担当の GitHub ユーザー名がありません' });
      }
      await call(fetchFn, `/repos/${c.cfg.repo}/pulls/${c.number}/requested_reviewers`, { token, method: 'POST', body: { reviewers } }).catch((e) => {
        e.reason = `部内テスト欄は記入済み。AI担当へのレビュー依頼に失敗しました（GitHub の応答 ${e.status}）`;
        throw e;
      });
    }
    const note =
      mode === 'ready'
        ? '**ポータルの申請フォームから申請されました**（部内テスト欄・申請者の確認欄を記入し、Ready for review にしました）。'
        : [
            '**ポータルの申請フォームから申請されました**（部内テスト欄・申請者の確認欄を記入済み）。',
            '',
            'AI担当の方へ：GitHub の仕組み上、申請フォーム（GitHub App）からは下書きを解除できないため、レビュー依頼だけを送りました。',
            '内容を確認し、この PR の下の「Ready for review」を押してから承認してください（押すと自動チェックが動きます）。',
          ].join('\n');
    await call(fetchFn, `/repos/${c.cfg.repo}/issues/${c.number}/comments`, { token, method: 'POST', body: { body: `${SUBMITTED_MARKER}\n${note}` } });
    // 誰が申請したかは、公開リポジトリには書かずに、サーバーの記録にだけ残す
    log(`pr-submit: PR #${c.number} を申請しました（${mode === 'ready' ? 'Ready for review' : 'レビュー依頼'}）。申請者=${c.principal.userDetails ?? c.principal.userId}`);
    return { status: 200, jsonBody: { ok: true, number: pr.number, url: pr.html_url, mode } };
  } catch (e) {
    return failure(e, log, 'submit');
  }
}

// ---- 管理画面：開発の状況（ダッシュボード） ----

const DEV_STATUS_TTL_MS = 60 * 1000;
let devStatusCache = null; // { key, at, data }
export function resetDevStatusCache() {
  devStatusCache = null;
}

/** レビューの結果（人ごとの最後のレビューで判断） */
export function reviewStateOf(reviews) {
  const last = new Map();
  for (const r of reviews ?? []) {
    if (!r?.user?.login || !['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) continue;
    last.set(r.user.login, r.state);
  }
  const states = [...last.values()];
  if (states.includes('CHANGES_REQUESTED')) return 'changes_requested';
  if (states.includes('APPROVED')) return 'approved';
  return 'none';
}

/**
 * 開発中（下書き）・申請中・最近のリリースを、GitHub の PR から集める。
 * 対象は、変更が1つのアプリのフォルダに収まっている PR だけ（基盤の変更は除く）。
 */
export async function loadDevStatus(cfg, fetchFn = fetch, nowMs = Date.now()) {
  if (devStatusCache?.key === cfg.repo && nowMs - devStatusCache.at < DEV_STATUS_TTL_MS) return devStatusCache.data;
  const token = await installationToken(cfg, fetchFn, nowMs);
  const get = (path) => call(fetchFn, `/repos/${cfg.repo}${path}`, { token });
  const [open, closed] = await Promise.all([
    get('/pulls?state=open&per_page=50&sort=updated&direction=desc'),
    get('/pulls?state=closed&per_page=30&sort=updated&direction=desc'),
  ]);
  const openItems = await Promise.all(
    (open ?? []).slice(0, 30).map(async (pr) => {
      const [files, comments, reviews] = await Promise.all([
        get(`/pulls/${pr.number}/files?per_page=100`),
        get(`/issues/${pr.number}/comments?per_page=100`),
        get(`/pulls/${pr.number}/reviews?per_page=100`),
      ]);
      const app = appOfFiles((files ?? []).map((f) => f.filename));
      if (!app) return null;
      const submitted = isSubmitted(pr, comments);
      return {
        number: pr.number,
        title: pr.title,
        url: pr.html_url,
        author: pr.user?.login ?? '',
        app,
        appName: parseRequirements(pr.body).appName || pr.title,
        stage: submitted ? 'submitted' : 'developing',
        review: submitted ? reviewStateOf(reviews) : 'none',
        previewUrl: previewUrlOf(comments),
        createdAt: pr.created_at,
        updatedAt: pr.updated_at,
      };
    }),
  );
  const merged = (closed ?? []).filter((pr) => pr.merged_at).slice(0, 10);
  const releasedItems = await Promise.all(
    merged.map(async (pr) => {
      const files = await get(`/pulls/${pr.number}/files?per_page=100`);
      const app = appOfFiles((files ?? []).map((f) => f.filename));
      return app ? { number: pr.number, title: pr.title, url: pr.html_url, app, appName: parseRequirements(pr.body).appName || pr.title, mergedAt: pr.merged_at } : null;
    }),
  );
  const data = {
    open: openItems.filter(Boolean),
    recentlyReleased: releasedItems.filter(Boolean).sort((a, b) => String(b.mergedAt).localeCompare(String(a.mergedAt))),
    fetchedAt: new Date(nowMs).toISOString(),
  };
  devStatusCache = { key: cfg.repo, at: nowMs, data };
  return data;
}

/** GET：管理画面の「開発の状況」（管理者だけ） */
export async function handleDevStatus({ principalHeader, env, fetchFn = fetch, log = () => {} }) {
  const principal = readPrincipal(principalHeader);
  if (!principal || !principal.userRoles?.includes('authenticated')) return { status: 401, jsonBody: { error: 'ログインが必要です' } };
  if (!principal.userRoles.includes('portal_admin')) return { status: 403, jsonBody: { error: '管理者だけが見られます' } };
  const { cfg, missing } = readGitHubConfig(env);
  if (missing) return { status: 503, jsonBody: { error: `GitHub との連携の設定がまだありません（管理者向け：${missing.join(', ')}）` } };
  try {
    return { status: 200, jsonBody: await loadDevStatus(cfg, fetchFn) };
  } catch (e) {
    log(`dev-status: ${e.message} ${e.detail ?? ''}`);
    return { status: 502, jsonBody: { error: `GitHub から読み込めませんでした${e.reason ? `（管理者向け：${e.reason}）` : e.status ? `（GitHub の応答 ${e.status}）` : ''}` } };
  }
}
