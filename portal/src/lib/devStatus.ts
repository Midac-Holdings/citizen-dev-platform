/** 管理画面の「開発の状況」：GitHub の PR から集めた、開発中・申請中・最近のリリース */
export interface DevPr {
  number: number;
  title: string;
  url: string;
  author: string;
  app: { dept: string; app: string };
  appName: string;
  stage: 'developing' | 'submitted';
  review: 'none' | 'approved' | 'changes_requested';
  previewUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReleasedPr {
  number: number;
  title: string;
  url: string;
  app: { dept: string; app: string };
  appName: string;
  mergedAt: string;
}

export interface DevStatus {
  open: DevPr[];
  recentlyReleased: ReleasedPr[];
  fetchedAt: string;
}

/** 読み込めなかったときは { error } */
export async function loadDevStatus(fetchFn: typeof fetch = fetch): Promise<DevStatus | { error: string }> {
  try {
    const res = await fetchFn('/api/dev-status', { headers: { Accept: 'application/json' } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: String(data?.error ?? `読み込めませんでした（${res.status}）`) };
    if (!Array.isArray(data?.open) || !Array.isArray(data?.recentlyReleased)) return { error: '読み込めませんでした' };
    return data as DevStatus;
  } catch {
    return { error: '読み込めませんでした。通信の状態を確認してください' };
  }
}

export const REVIEW_LABEL: Record<DevPr['review'], string> = {
  none: 'AI担当の確認待ち',
  approved: '承認済み（公開待ち）',
  changes_requested: '修正の依頼中',
};
