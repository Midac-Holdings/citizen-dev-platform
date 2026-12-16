import { readFileSync } from 'node:fs';
import { app } from '@azure/functions';
import { handleHtmlView } from '../lib/htmlView.js';
import { withTesterRole } from '../lib/previewRoles.js';

// /api/html-view/{アプリID}：アプリの画面の枠（iframe）に、送られた HTML を隔離して表示する
let allowlist = {};
try {
  // 静的 Web アプリはプレビュー1専用：テスト担当（preview_tester）も、利用者を限るアプリを試せる
  allowlist = withTesterRole(JSON.parse(readFileSync(new URL('../generated/html-view-apps.json', import.meta.url), 'utf8')));
} catch {
  allowlist = {};
}

app.http('html-view', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'html-view/{appId}',
  handler: async (request, context) => {
    const r = handleHtmlView({
      appId: request.params.appId,
      principalHeader: request.headers.get('x-ms-client-principal'),
      rawBody: await request.text(),
      fetchSite: request.headers.get('sec-fetch-site'),
      fetchDest: request.headers.get('sec-fetch-dest'),
      allowlist,
      log: (m) => context.log(m),
    });
    return { status: r.status, body: r.body, headers: r.headers };
  },
});
