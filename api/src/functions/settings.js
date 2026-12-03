import { app } from '@azure/functions';
import { handleGetSettingsFromEnv } from '../lib/settings.js';

// GET /api/settings：ポータルの設定（利用者登録の連絡先）。
// Static Web Apps には保存先がないため、環境変数 MEMBERS_NOTICE_TO を返すだけ（管理画面からの変更は App Service で）。
app.http('settings', {
  methods: ['GET', 'PUT'],
  authLevel: 'anonymous',
  route: 'settings',
  handler: async (request) => {
    if (request.method === 'PUT') {
      return { status: 501, jsonBody: { error: 'この環境では管理画面から変更できません。App Service の管理画面で変更するか、環境変数 MEMBERS_NOTICE_TO を設定してください' } };
    }
    return handleGetSettingsFromEnv({ principalHeader: request.headers.get('x-ms-client-principal'), env: process.env });
  },
});
