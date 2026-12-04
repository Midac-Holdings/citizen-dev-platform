import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSettingsStore } from './settings.mjs';

describe('設定の保存先（App Service）', () => {
  it('保存した値がなければ既定値（環境変数）を返し、保存した値はファイルに残る', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'settings-')), 'sub', 'settings.json');
    const a = createSettingsStore({ file, defaults: { membersNoticeTo: 'env@midac.jp' } });
    expect(a.get()).toEqual({ membersNoticeTo: 'env@midac.jp' });
    a.set({ membersNoticeTo: 'apps@midac.jp' });
    expect(JSON.parse(readFileSync(file, 'utf8')).membersNoticeTo).toBe('apps@midac.jp');
    // 再起動しても残る
    expect(createSettingsStore({ file, defaults: { membersNoticeTo: 'env@midac.jp' } }).get()).toEqual({ membersNoticeTo: 'apps@midac.jp' });
    // 空にした場合は、既定値ではなく空のまま
    a.set({ membersNoticeTo: '' });
    expect(createSettingsStore({ file, defaults: { membersNoticeTo: 'env@midac.jp' } }).get()).toEqual({ membersNoticeTo: '' });
  });
});

describe('アーカイブしたアプリの保存', () => {
  it('アーカイブ・元に戻すが保存され、再起動しても残る', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'settings-')), 'settings.json');
    const a = createSettingsStore({ file });
    expect(a.archived()).toEqual({});
    a.setArchived('cp-wnw', true);
    a.setArchived('cp-x', true);
    const at = a.archived()['cp-wnw'].at;
    a.setArchived('cp-wnw', true); // 2回目は日時を変えない
    expect(a.archived()['cp-wnw'].at).toBe(at);
    a.setArchived('cp-x', false);
    expect(Object.keys(createSettingsStore({ file }).archived())).toEqual(['cp-wnw']);
    expect(createSettingsStore({ file }).get().membersNoticeTo).toBe('');
  });
});
