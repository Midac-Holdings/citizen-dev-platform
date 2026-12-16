import { describe, expect, it } from 'vitest';
import { handleHtmlView, MAX_HTML_BYTES, VIEW_CSP } from './htmlView.js';

const principal = (roles = ['authenticated'], user = 'taro@midac.example') =>
  Buffer.from(JSON.stringify({ userId: 'u1', userDetails: user, userRoles: ['anonymous', ...roles] })).toString('base64');
const form = (html) => new URLSearchParams({ html }).toString();
const allowlist = { 'cp-hpdesignkakunin': ['authenticated'], 'hr-x': ['hr_members'] };
const call = (over) =>
  handleHtmlView({ appId: 'cp-hpdesignkakunin', principalHeader: principal(), rawBody: form('<h1>案A</h1><script>x()</script>'), fetchSite: 'same-origin', fetchDest: 'iframe', allowlist, ...over });

describe('HTML 表示 API', () => {
  it('送られた HTML を、隔離（sandbox）した形でそのまま返す', () => {
    const logs = [];
    const r = call({ log: (m) => logs.push(m) });
    expect(r.status).toBe(200);
    expect(r.body).toBe('<h1>案A</h1><script>x()</script>');
    expect(r.headers['Content-Type']).toBe('text/html; charset=utf-8');
    expect(r.headers['Content-Security-Policy']).toBe(VIEW_CSP);
    expect(r.headers['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(r.headers['Cache-Control']).toBe('no-store');
    // ログに中身は残さない
    expect(logs.join('\n')).not.toContain('案A');
  });

  it('CSP：スクリプトは動くが、サイトとは別の場所として扱い、外への通信・送信・埋め込み元の制限をかける', () => {
    expect(VIEW_CSP).toMatch(/^sandbox allow-scripts;/);
    expect(VIEW_CSP).not.toContain('allow-same-origin');
    expect(VIEW_CSP).not.toContain('allow-top-navigation');
    expect(VIEW_CSP).not.toContain('allow-popups');
    expect(VIEW_CSP).not.toContain('allow-forms');
    expect(VIEW_CSP).toContain("connect-src 'none'");
    expect(VIEW_CSP).toContain("form-action 'none'");
    expect(VIEW_CSP).toContain("frame-ancestors 'self'");
  });

  it('ほかのサイトからの送信や、枠の外（画面全体）での表示は断る', () => {
    expect(call({ fetchSite: 'cross-site' }).status).toBe(403);
    expect(call({ fetchSite: 'same-site' }).status).toBe(403);
    expect(call({ fetchDest: 'document' }).status).toBe(403);
  });

  it('ログイン・許可・利用者の確認', () => {
    expect(call({ principalHeader: undefined }).status).toBe(401);
    expect(call({ appId: 'ac-ca' }).status).toBe(403);
    expect(call({ appId: 'hr-x' }).status).toBe(403);
    expect(call({ appId: 'hr-x', principalHeader: principal(['authenticated', 'hr_members']) }).status).toBe(200);
  });

  it('HTML がない・大きすぎるときは断る', () => {
    expect(call({ rawBody: '' }).status).toBe(400);
    expect(call({ rawBody: form('a'.repeat(MAX_HTML_BYTES + 1)) }).status).toBe(413);
  });
});
