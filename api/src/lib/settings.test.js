import { describe, expect, it } from 'vitest';
import { handleGetSettingsFromEnv, normalizeNoticeTo } from './settings.js';

const principal = Buffer.from(JSON.stringify({ userId: 'u1', userRoles: ['anonymous', 'authenticated'] })).toString('base64');

describe('ポータルの設定（利用者登録の連絡先）', () => {
  it('カンマ・読点・空白区切りを読み、小文字にそろえ、重複を除く', () => {
    expect(normalizeNoticeTo('Apps@Midac.jp、ai@midac.jp apps@midac.jp')).toEqual({ value: 'apps@midac.jp,ai@midac.jp' });
    expect(normalizeNoticeTo('')).toEqual({ value: '' });
    expect(normalizeNoticeTo('apps').error).toContain('apps');
    expect(normalizeNoticeTo('a@x.jp,b@x.jp,c@x.jp,d@x.jp,e@x.jp,f@x.jp').error).toContain('5 件まで');
  });

  it('静的 Web アプリでは環境変数を返すだけ（変更不可）。ログインが必要', () => {
    expect(handleGetSettingsFromEnv({ principalHeader: principal, env: { MEMBERS_NOTICE_TO: 'Apps@midac.jp' } })).toEqual({
      status: 200,
      jsonBody: { membersNoticeTo: 'apps@midac.jp', editable: false },
    });
    expect(handleGetSettingsFromEnv({ principalHeader: principal, env: {} }).jsonBody.membersNoticeTo).toBe('');
    expect(handleGetSettingsFromEnv({ principalHeader: null, env: {} }).status).toBe(401);
  });
});
