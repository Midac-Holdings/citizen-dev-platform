import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appPathOf, createUsageStore, jstDay } from './usage.mjs';

const at = (iso) => () => Date.parse(iso);

describe('利用回数', () => {
  it('アプリのページのパスだけを対象にする', () => {
    expect(appPathOf('/cp/hpwatcher/')).toBe('/cp/hpwatcher/');
    expect(appPathOf('/cp/hpwatcher/index.html')).toBe('/cp/hpwatcher/');
    expect(appPathOf('/')).toBeNull();
    expect(appPathOf('/create/')).toBeNull();
    expect(appPathOf('/cp/hpwatcher/assets/a.js')).toBeNull();
  });

  it('日付は日本時間で区切る', () => {
    expect(jstDay(Date.parse('2026-12-01T14:59:00Z'))).toBe('2026-12-01');
    expect(jstDay(Date.parse('2026-12-01T15:00:00Z'))).toBe('2026-12-02');
  });

  it('同じ人・同じ日・同じアプリは 1 回。日が変われば数え直す', () => {
    let now = Date.parse('2026-12-01T01:00:00Z');
    const store = createUsageStore({ now: () => now });
    expect(store.record('/a/x/', 'u1')).toBe(true);
    expect(store.record('/a/x/', 'u1')).toBe(false);
    expect(store.record('/a/x/', 'u2')).toBe(true);
    expect(store.record('/b/y/', 'u1')).toBe(true);
    expect(store.record(null, 'u1')).toBe(false);
    now = Date.parse('2026-12-02T01:00:00Z');
    expect(store.record('/a/x/', 'u1')).toBe(true);
    expect(store.ranking(30)).toEqual([
      { path: '/a/x/', count: 3 },
      { path: '/b/y/', count: 1 },
    ]);
  });

  it('ランキングは指定した日数より前を含めない', () => {
    let now = Date.parse('2026-10-01T01:00:00Z');
    const store = createUsageStore({ now: () => now });
    store.record('/old/app/', 'u1');
    now = Date.parse('2026-12-01T01:00:00Z');
    store.record('/new/app/', 'u1');
    expect(store.ranking(30)).toEqual([{ path: '/new/app/', count: 1 }]);
  });

  it('ファイルに保存し、次の起動で読み込む（誰が開いたかは保存しない）', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'usage-')), 'sub', 'usage.json');
    const a = createUsageStore({ file, now: at('2026-12-01T01:00:00Z') });
    a.record('/a/x/', 'secret-user-id');
    a.flush();
    expect(readFileSync(file, 'utf8')).not.toContain('secret-user-id');
    const b = createUsageStore({ file, now: at('2026-12-01T02:00:00Z') });
    expect(b.ranking(30)).toEqual([{ path: '/a/x/', count: 1 }]);
  });
});
