import { readFileSync } from 'node:fs';
import { app } from '@azure/functions';
import { handleFiles } from '../lib/files.js';
import { withTesterRole } from '../lib/previewRoles.js';

// /api/files/{アプリID}（アップ・一覧）と /api/files/{アプリID}/download（ダウンロード）
// 静的 Web アプリ（PR のプレビュー）では、本物の保存先（Blob Storage）につながない。
// マネージド ID が使えず、鍵を置くことになるため。保存先がないときは 503（code: not-configured）を返し、
// アプリ側は「この画面では保存しません」と表示する。本物の保存は App Service（本番・検証）だけで行う。
let allowlist = {};
try {
  // 静的 Web アプリはプレビュー1専用：テスト担当（preview_tester）も、利用者を限るアプリを試せる
  allowlist = withTesterRole(JSON.parse(readFileSync(new URL('../generated/file-apps.json', import.meta.url), 'utf8')));
} catch {
  allowlist = {};
}

app.http('files', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'files/{appId}/{action?}',
  handler: async (request, context) => {
    const { appId, action } = request.params;
    let body;
    if (request.method === 'POST') {
      try {
        body = await request.json();
      } catch {
        return { status: 400, jsonBody: { error: 'JSON を送ってください' } };
      }
    }
    const kind = request.method === 'POST' && !action ? 'upload' : request.method === 'GET' && action === 'download' ? 'download' : request.method === 'GET' && !action ? 'list' : null;
    if (!kind) return { status: 404, jsonBody: { error: '見つかりません' } };
    return handleFiles({
      action: kind,
      appId,
      principalHeader: request.headers.get('x-ms-client-principal'),
      body,
      query: Object.fromEntries(request.query),
      allowlist,
      store: null,
      log: (m) => context.log(m),
    });
  },
});
