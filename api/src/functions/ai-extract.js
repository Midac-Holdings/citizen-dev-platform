import { readFileSync } from 'node:fs';
import { app } from '@azure/functions';
import { handleAiExtract } from '../lib/aiExtract.js';
import { withTesterRole } from '../lib/previewRoles.js';

// POST /api/ai/{アプリID}/extract
// PDF・画像から、アプリが指定した項目を社内の Azure OpenAI で読み取る（AI担当が許可したアプリだけ）。
// 「使ってよいアプリと、使えるロール」は、ビルド時に tools/generate.mjs が
// tools/app-capabilities.json と app.manifest.json の access から作る。ロールの照合はこの API の中で行う。
let allowlist = {};
try {
  // 静的 Web アプリはプレビュー1専用：テスト担当（preview_tester）も、利用者を限るアプリを試せる
  allowlist = withTesterRole(JSON.parse(readFileSync(new URL('../generated/ai-apps.json', import.meta.url), 'utf8')));
} catch {
  allowlist = {};
}

app.http('ai-extract', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'ai/{appId}/extract',
  handler: async (request, context) => {
    let body;
    try {
      body = await request.json();
    } catch {
      return { status: 400, jsonBody: { error: 'JSON を送ってください' } };
    }
    return handleAiExtract({
      appId: request.params.appId,
      principalHeader: request.headers.get('x-ms-client-principal'),
      body,
      allowlist,
      env: process.env,
      log: (m) => context.log(m),
    });
  },
});
