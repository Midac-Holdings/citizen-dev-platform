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
