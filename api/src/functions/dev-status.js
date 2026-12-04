import { app } from '@azure/functions';
import { handleDevStatus } from '../lib/prSubmit.js';

// GET /api/dev-status：管理画面の「開発の状況」（開発中・申請中・最近のリリース）。管理者だけ
app.http('dev-status', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'dev-status',
  handler: async (request, context) =>
    handleDevStatus({ principalHeader: request.headers.get('x-ms-client-principal'), env: process.env, log: (m) => context.log(m) }),
});
