// App Service（F1）の起動ファイル。npm start → node appservice/server.mjs
// 環境変数（App Service の「環境変数」に設定する。鍵はコードに書かない）：
//   AZURE_OPENAI_ENDPOINT / AZURE_OPENAI_API_KEY / AZURE_OPENAI_DEPLOYMENT（タスクリ・AI 読み取り）
//   GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY（ポータルの申請フォーム。PR を Ready for review にする GitHub App）
//   ROLE_MEMBERS（任意。メールアドレスでロールを付ける。例：hr_members=yamada@midac.jp,sato@midac.jp; ga_members=suzuki@midac.jp）
//   DATA_BLOB_URL（任意。アプリがアップしたファイルの保存先。例：https://midaccitizenprod.blob.core.windows.net
//                  鍵は使わず、App Service のマネージド ID で接続する。なければファイルは保存しない）
//   WEBSITE_AUTH_ENABLED（App Service が認証を有効にすると自動で付く。True のときだけログイン情報を信用する）
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { handleExtract } from '../api/src/lib/taskuri.js';
import { handleRead } from '../api/src/lib/readProxy.js';
import { handleAiExtract } from '../api/src/lib/aiExtract.js';
import { handleFiles } from '../api/src/lib/files.js';
import { handleHtmlView } from '../api/src/lib/htmlView.js';
import { storeFromEnv } from '../api/src/lib/blobStore.js';
import { handleDevStatus, handlePrInfo, handlePrSubmit } from '../api/src/lib/prSubmit.js';
import { createHandler } from './app.mjs';
import { parseRoleMembers } from './principal.mjs';
import { createUsageStore } from './usage.mjs';
import { createSettingsStore } from './settings.mjs';
import { normalizeNoticeTo } from '../api/src/lib/settings.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p, fallback) => {
  try {
    return JSON.parse(readFileSync(join(root, p), 'utf8'));
  } catch {
    return fallback;
  }
};

// App Service 用の設定（tools/build.mjs が作る）。静的 Web アプリ用（テスト担当だけ）とは別
const config = readJson('appservice/generated/config.json', null);
if (!config) {
  console.error('appservice/generated/config.json がありません（npm run build のあとに起動してください）');
  process.exit(1);
}
const readAllowlist = readJson('api/src/generated/read-from.json', {});
const aiAllowlist = readJson('api/src/generated/ai-apps.json', {});
const filesAllowlist = readJson('api/src/generated/file-apps.json', {});
const htmlViewAllowlist = readJson('api/src/generated/html-view-apps.json', {});
const log = (m) => console.log(m);

// ファイルの保存先（Blob Storage）。許可されたアプリのコンテナを、起動時に作っておく（あれば何もしない）
let fileStore = null;
try {
  fileStore = storeFromEnv(process.env);
} catch (e) {
  console.error(`files: ${e.message}`);
}
if (fileStore) {
  for (const appId of Object.keys(filesAllowlist)) {
    fileStore
      .ensureContainer(appId)
      .then((created) => created && log(`files: コンテナ ${appId} を作りました`))
      .catch((e) => console.error(`files: コンテナ ${appId} を準備できません（${e.message}）`));
  }
} else if (Object.keys(filesAllowlist).length) {
  console.warn('files: DATA_BLOB_URL が未設定のため、ファイルは保存しません');
}

const trustPrincipal = String(process.env.WEBSITE_AUTH_ENABLED).toLowerCase() === 'true';
if (!trustPrincipal) console.warn('App Service の認証が無効です。全員を未ログインとして扱います（ログインが必要なページは開けません）');

// アプリの利用回数（人気ランキング）。App Service では永続ディスク（/home）に保存する（公開しても消えない）
// USAGE_FILE で保存先を変えられる。App Service 以外（ローカル）ではメモリだけ
const usageFile = process.env.USAGE_FILE || (process.env.WEBSITE_SITE_NAME ? '/home/data/citizen-portal/usage.json' : null);
const usage = createUsageStore({ file: usageFile, log });
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    usage.flush();
    process.exit(0);
  });
}

// メールアドレスで付けるロール（環境変数 ROLE_MEMBERS）。記録にはメールアドレスを出さず、件数と書き方の誤りだけを出す
const { members: roleMembers, errors: roleErrors } = parseRoleMembers(process.env.ROLE_MEMBERS);
for (const e of roleErrors) console.warn(`ROLE_MEMBERS：${e}`);
if (roleMembers.size) console.log(`ROLE_MEMBERS：${roleMembers.size}人にロールを付けます`);

// ポータルの設定（管理画面で変える。利用者登録の連絡先）。永続ディスクに保存。SETTINGS_FILE で保存先を変えられる
const settingsFile = process.env.SETTINGS_FILE || (process.env.WEBSITE_SITE_NAME ? '/home/data/citizen-portal/settings.json' : null);
const settings = createSettingsStore({ file: settingsFile, defaults: { membersNoticeTo: normalizeNoticeTo(process.env.MEMBERS_NOTICE_TO).value ?? '' }, log });

const handler = createHandler({
  settings,
  roleMembers,
  usage,
  distDir: join(root, 'dist'),
  config,
  trustPrincipal,
  log,
  api: {
    tasukuriExtract: ({ principalHeader, body }) => handleExtract({ principalHeader, body, env: process.env, log }),
    read: ({ appId, url, principalHeader }) => handleRead({ appId, url, principalHeader, allowlist: readAllowlist, log }),
    aiExtract: ({ appId, principalHeader, body }) => handleAiExtract({ appId, principalHeader, body, allowlist: aiAllowlist, env: process.env, log }),
    files: ({ action, appId, principalHeader, body, query }) =>
      handleFiles({ action, appId, principalHeader, body, query, allowlist: filesAllowlist, store: fileStore, log }),
    htmlView: ({ appId, principalHeader, rawBody, fetchSite, fetchDest }) =>
      handleHtmlView({ appId, principalHeader, rawBody, fetchSite, fetchDest, allowlist: htmlViewAllowlist, log }),
    prInfo: ({ prNumber, principalHeader }) => handlePrInfo({ prNumber, principalHeader, env: process.env, log }),
    prSubmit: ({ prNumber, principalHeader, body }) => handlePrSubmit({ prNumber, principalHeader, body, env: process.env, log }),
    devStatus: ({ principalHeader }) => handleDevStatus({ principalHeader, env: process.env, log }),
  },
});

const port = Number(process.env.PORT) || 8080;
createServer((req, res) => void handler(req, res)).listen(port, () => console.log(`listening on ${port}`));
