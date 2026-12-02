/**
 * アプリの人気ランキング（利用回数）。App Service のサーバーが数えている（appservice/usage.mjs）。
 * - 利用回数＝ログインした人がアプリを開いた回数（同じ人・同じ日・同じアプリは 1 回）
 * - 数える仕組みがない環境（プレビュー1・ローカル）では null（ランキングを出さない）
 */
export interface RankingItem {
  path: string;
  count: number;
}

export interface Ranking {
  days: number;
  items: RankingItem[];
}

export async function loadRankingFromServer(fetchFn: typeof fetch = fetch): Promise<Ranking | null> {
  try {
    const res = await fetchFn('/api/usage/ranking', { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.available || !Array.isArray(data.items)) return null;
    const items = (data.items as unknown[])
      .filter((i): i is RankingItem => typeof (i as RankingItem)?.path === 'string' && Number.isFinite((i as RankingItem)?.count))
      .map(({ path, count }) => ({ path, count }));
    return { days: Number(data.days) || 30, items };
  } catch {
    return null;
  }
}

/** ローカル開発（npm run dev）用の見本の数字 */
export const demoRanking: Ranking = {
  days: 30,
  items: [
    { path: '/bm/equipment/', count: 128 },
    { path: '/cp/tasukuri/', count: 96 },
    { path: '/cp/hpwatcher/', count: 71 },
    { path: '/ac/ca/', count: 42 },
    { path: '/bm/admin/', count: 15 },
  ],
};
