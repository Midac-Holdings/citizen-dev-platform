import { app } from '@azure/functions';
import { handlePrInfo, handlePrSubmit } from '../lib/prSubmit.js';

// GET  /api/pr-submit/{PR番号}：申請フォームに出す内容
// POST /api/pr-submit/{PR番号}：部内テスト欄を記入して、下書き PR を申請（Ready for review）にする
// GitHub の操作は GitHub App の権限で行う（環境変数 GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY）。
app.http('pr-submit', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'pr-submit/{pr}',
  handler: async (request, context) => {
    const common = {
      principalHeader: request.headers.get('x-ms-client-principal'),
      prNumber: request.params.pr,
      env: process.env,
      log: (m) => context.log(m),
    };
    if (request.method === 'GET') return handlePrInfo(common);
    let body;
    try {
      body = await request.json();
    } catch {
      return { status: 400, jsonBody: { error: 'JSON を送ってください' } };
    }
    return handlePrSubmit({ ...common, body });
  },
});
