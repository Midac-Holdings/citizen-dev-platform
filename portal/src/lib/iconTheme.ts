/**
 * アプリアイコンの配色。似た色が並ばないよう、色相の離れたグラデーションを順に割り当てる。
 * 割り当ては台帳（全アプリ）での並び順で決まるため、検索・絞り込みで色が変わらない。
 */
export interface IconTheme {
  from: string;
  to: string;
}

export const ICON_THEMES: readonly IconTheme[] = [
  { from: '#3b6fe0', to: '#27489f' }, // ブルー（MIDAC）
  { from: '#ff9a4d', to: '#e2561a' }, // オレンジ
  { from: '#2fd0b5', to: '#0f8f86' }, // ティール
  { from: '#a77bff', to: '#6a3fd6' }, // バイオレット
  { from: '#ff7a9c', to: '#d93d6a' }, // ローズ
  { from: '#4cc3f0', to: '#1c86c7' }, // シアン
  { from: '#ffc94d', to: '#e09a12' }, // アンバー
  { from: '#6fd36f', to: '#2e9a4a' }, // グリーン
];

export function iconThemeFor(index: number): IconTheme {
  const n = ICON_THEMES.length;
  return ICON_THEMES[((index % n) + n) % n];
}
