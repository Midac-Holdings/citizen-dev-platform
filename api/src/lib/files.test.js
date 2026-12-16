import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStore } from './blobStore.js';
import { handleFiles, jstParts, LIMITS, normalizeUpload, resetRate, safeFileName } from './files.js';

const principal = (roles = ['authenticated'], user = 'taro@midac.example') =>
  Buffer.from(JSON.stringify({ userId: 'u1', userDetails: user, userRoles: ['anonymous', ...roles] })).toString('base64');
const b64 = (s) => Buffer.from(s).toString('base64');
// 2026-12-10 23:30（UTC）＝ 日本時間 12/11 08:30
const NOW = Date.UTC(2026, 11, 10, 23, 30, 0);

let store;
const call = (over) =>
  handleFiles({ appId: 'ac-ca', principalHeader: principal(), allowlist: { 'ac-ca': ['authenticated'], 'hr-x': ['hr_members'] }, store, now: NOW, ...over });

beforeEach(async () => {
  resetRate();
  store = createMemoryStore();
  await store.ensureContainer('ac-ca');
  await store.ensureContainer('hr-x');
});

describe('入力の確認', () => {
  it('ファイル名：フォルダ区切りや危ない文字は _ に', () => {
    expect(safeFileName('../..\\債権:一覧?.csv')).toBe('_.._債権_一覧_.csv');
    expect(safeFileName('')).toBe('file');
  });

  it('保存できる形式・大きさ・種類の書き方', () => {
    expect(normalizeUpload({ kind: 'receivables', file: { name: 'a.csv', data: b64('x') } })).toMatchObject({ kind: 'receivables', contentType: 'text/csv' });
    expect(normalizeUpload({ file: { name: 'a.csv', data: b64('x') } }).kind).toBe('uploads');
    expect(normalizeUpload({ file: { name: 'a.html', data: b64('x') } })).toMatchObject({ contentType: 'text/html' });
    expect(normalizeUpload({ file: { name: 'a.htm', data: b64('x') } })).toMatchObject({ contentType: 'text/html' });
    expect(normalizeUpload({ file: { name: 'a.exe', data: b64('x') } }).error).toMatch(/形式/);
    expect(normalizeUpload({ kind: 'Bad Kind', file: { name: 'a.csv', data: b64('x') } }).error).toMatch(/kind/);
    expect(normalizeUpload({ file: { name: 'a.csv', data: '' } }).error).toBeTruthy();
    const big = Buffer.alloc(LIMITS.maxBytes + 1).toString('base64');
    expect(normalizeUpload({ file: { name: 'a.csv', data: big } }).error).toMatch(/MB/);
  });

  it('日付は日本時間', () => {
    expect(jstParts(NOW)).toEqual({ y: '2026', m: '12', d: '11', time: '083000' });
  });
});

describe('ファイル保存 API', () => {
  it('ログインしていなければ 401、許可のないアプリ・ロールがなければ 403', async () => {
    expect((await call({ action: 'list', principalHeader: null })).status).toBe(401);
    expect((await call({ action: 'list', appId: 'cp-other' })).status).toBe(403);
    expect((await call({ action: 'list', appId: 'hr-x' })).status).toBe(403);
    expect((await call({ action: 'list', appId: 'hr-x', principalHeader: principal(['authenticated', 'hr_members']) })).status).toBe(200);
  });

  it('保存先がない環境（プレビュー）では 503・not-configured', async () => {
    const r = await call({ action: 'upload', store: null, body: { file: { name: 'a.csv', data: b64('x') } } });
    expect(r.status).toBe(503);
    expect(r.jsonBody.code).toBe('not-configured');
  });

  it('アップすると、種類/年/月/日 のフォルダに入り、誰が・いつ・元の名前が残る', async () => {
    const logs = [];
    const r = await call({ action: 'upload', body: { kind: 'receivables', file: { name: '債権 12月.csv', data: b64('請求番号,金額\n1,100') } }, log: (m) => logs.push(m) });
    expect(r.status).toBe(200);
    expect(r.jsonBody.file).toMatchObject({ kind: 'receivables', name: '債権 12月.csv', uploadedBy: 'taro@midac.example', uploadedAt: '2026-12-10T23:30:00.000Z', size: Buffer.byteLength('請求番号,金額\n1,100') });
    expect(r.jsonBody.file.id).toMatch(/^receivables\/2026\/12\/11\/083000_[0-9a-f]{6}_債権 12月\.csv$/);
    expect(r.jsonBody.file.sha256).toMatch(/^[0-9a-f]{64}$/);
    const saved = [...store.containers.get('ac-ca').values()][0];
    expect(saved.contentType).toBe('text/csv');
    expect(saved.metadata.uploadedby).toBe('taro%40midac.example');
    // ログに中身は残さない
    expect(logs.join('\n')).not.toContain('請求番号');
  });

  it('一覧：その月のものを新しい順に。種類でも絞れる', async () => {
    await call({ action: 'upload', body: { kind: 'receivables', file: { name: 'r.csv', data: b64('a') } } });
    await call({ action: 'upload', now: NOW + 1000, body: { kind: 'payments', file: { name: 'p.csv', data: b64('b') } } });
    await call({ action: 'upload', now: Date.UTC(2026, 10, 5), body: { kind: 'payments', file: { name: 'old.csv', data: b64('c') } } });
    const all = await call({ action: 'list' });
    expect(all.jsonBody.month).toBe('2026-12');
    expect(all.jsonBody.files.map((f) => f.name)).toEqual(['p.csv', 'r.csv']);
    expect((await call({ action: 'list', query: { kind: 'payments' } })).jsonBody.files.map((f) => f.name)).toEqual(['p.csv']);
    expect((await call({ action: 'list', query: { month: '2026-11' } })).jsonBody.files.map((f) => f.name)).toEqual(['old.csv']);
    expect((await call({ action: 'list', query: { month: '2026-13' } })).status).toBe(400);
  });

  it('ダウンロード：必ず「保存」になる形で返す。おかしな id は 400', async () => {
    const up = await call({ action: 'upload', body: { kind: 'payments', file: { name: '入金.csv', data: b64('a,b') } } });
    const r = await call({ action: 'download', query: { id: up.jsonBody.file.id } });
    expect(r.status).toBe(200);
    expect(r.body.toString()).toBe('a,b');
    expect(r.headers['Content-Disposition']).toBe(`attachment; filename="__.csv"; filename*=UTF-8''${encodeURIComponent('入金.csv')}`);
    expect(r.headers['X-Content-Type-Options']).toBe('nosniff');
    expect((await call({ action: 'download', query: { id: '../x' } })).status).toBe(400);
    expect((await call({ action: 'download', query: { id: 'payments/2026/12/11/none.csv' } })).status).toBe(404);
  });

  it('HTML も保存できるが、ダウンロードは必ず「保存」になり、サイトの中で開かれない', async () => {
    const up = await call({ action: 'upload', body: { kind: 'designs', file: { name: 'top.html', data: b64('<h1>案A</h1>') } } });
    expect(up.status).toBe(200);
    const r = await call({ action: 'download', query: { id: up.jsonBody.file.id } });
    expect(r.headers['Content-Type']).toBe('text/html');
    expect(r.headers['Content-Disposition']).toMatch(/^attachment;/);
    expect(r.headers['X-Content-Type-Options']).toBe('nosniff');
  });

  it('アップは1人1分に決まった回数まで', async () => {
    for (let i = 0; i < LIMITS.uploadsPerUserPerMinute; i++) {
      expect((await call({ action: 'upload', body: { file: { name: `${i}.csv`, data: b64('x') } } })).status).toBe(200);
    }
    expect((await call({ action: 'upload', body: { file: { name: 'x.csv', data: b64('x') } } })).status).toBe(429);
  });

  it('保存先のエラーは 502 にして、中身を返さない', async () => {
    const broken = { ...store, put: async () => Promise.reject(Object.assign(new Error('boom'), { status: 403 })) };
    const r = await call({ action: 'upload', store: broken, body: { file: { name: 'a.csv', data: b64('x') } } });
    expect(r.status).toBe(502);
    expect(r.jsonBody.error).not.toContain('boom');
  });
});
