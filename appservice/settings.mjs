// ポータルの設定の保存先（App Service）。永続ディスク（/home）上の JSON に保存する（公開しても消えない）。
// ファイルを指定しない（ローカル・テスト）ときはメモリだけ。
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * file: 保存先の JSON（なければメモリだけ）
 * defaults: 保存された値がないときに使う値（環境変数 MEMBERS_NOTICE_TO など）
 */
export function createSettingsStore({ file = null, defaults = {}, log = () => {} } = {}) {
  let saved = {};
  if (file) {
    try {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (data && typeof data === 'object') saved = data;
    } catch {
      // 初回（ファイルなし）または壊れている：保存された値なしで始める
    }
  }
  return {
    get() {
      return { membersNoticeTo: typeof saved.membersNoticeTo === 'string' ? saved.membersNoticeTo : (defaults.membersNoticeTo ?? '') };
    },
    /** アーカイブしたアプリ（id → { at: アーカイブした日時 }） */
    archived() {
      const a = saved.archivedApps;
      return a && typeof a === 'object' && !Array.isArray(a) ? { ...a } : {};
    },
    /** アプリをアーカイブする（on=false で元に戻す） */
    setArchived(id, on) {
      const next = this.archived();
      if (on) next[id] = next[id] ?? { at: new Date().toISOString() };
      else delete next[id];
      this.set({ archivedApps: next });
    },
    set(patch) {
      saved = { ...saved, ...patch, updatedAt: new Date().toISOString() };
      if (!file) return;
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(`${file}.tmp`, JSON.stringify(saved, null, 2));
        renameSync(`${file}.tmp`, file);
      } catch (e) {
        log(`settings: 保存できませんでした ${e.message}`);
        throw Object.assign(new Error('設定を保存できませんでした'), { status: 500 });
      }
    },
  };
}
