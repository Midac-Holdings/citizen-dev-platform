import { describe, expect, it } from 'vitest';
import { TESTER_ROLE as TOOLS_TESTER_ROLE } from '../../../tools/manifests.mjs';
import { TESTER_ROLE, withTesterRole } from './previewRoles.js';

describe('プレビュー1のロール', () => {
  it('どのアプリにもテスト担当を足す（重ねない・元は変えない）', () => {
    const src = { 'sgp-jinji': ['sgp_members'], 'ac-ca': ['authenticated', 'preview_tester'] };
    expect(withTesterRole(src)).toEqual({ 'sgp-jinji': ['sgp_members', 'preview_tester'], 'ac-ca': ['authenticated', 'preview_tester'] });
    expect(src['sgp-jinji']).toEqual(['sgp_members']);
  });

  it('ページの入口（tools/manifests.mjs）と同じロール名', () => {
    expect(TESTER_ROLE).toBe(TOOLS_TESTER_ROLE);
  });
});
