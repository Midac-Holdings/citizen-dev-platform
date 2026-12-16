// 静的 Web アプリ（PR のプレビュー1）でだけ使う：API の中のロール照合で、テスト担当（preview_tester）も通す。
// ページの入口は tools/manifests.mjs の restrictToTesters が同じ扱いにしている。
// App Service（本番・検証用）では使わない（そちらは app.manifest.json の access のとおり）。
export const TESTER_ROLE = 'preview_tester';

/** 「アプリ ID → 使えるロール」の一覧に、テスト担当のロールを足す */
export function withTesterRole(allowlist, role = TESTER_ROLE) {
  return Object.fromEntries(Object.entries(allowlist).map(([appId, roles]) => [appId, roles.includes(role) ? [...roles] : [...roles, role]]));
}
