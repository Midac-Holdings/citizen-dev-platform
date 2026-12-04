import { useCallback, useEffect, useState } from 'react';
import { REVIEW_LABEL, loadDevStatus as loadFromServer, type DevPr, type DevStatus } from '../lib/devStatus';

const formatDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()}`;
};

const daysSince = (iso: string, now: number) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : Math.floor((now - t) / 86400000);
};

interface Props {
  /** 本番に公開中のアプリ（main にあり、アーカイブしていないもの）の数 */
  releasedCount: number;
  load?: () => Promise<DevStatus | { error: string }>;
}

function PrItem({ pr, now }: { pr: DevPr; now: number }) {
  const idle = daysSince(pr.updatedAt, now);
  return (
    <li>
      <a href={pr.url} target="_blank" rel="noopener noreferrer">
        {pr.appName}
      </a>
      <span className="dev-meta">
        /{pr.app.dept}/{pr.app.app}/ ・ #{pr.number} ・ 更新 {formatDate(pr.updatedAt)}
        {idle >= 14 && <span className="dev-badge dev-badge--idle">{idle}日 動きなし</span>}
      </span>
      {pr.stage === 'submitted' ? (
        <span className={`dev-badge dev-badge--${pr.review}`}>{REVIEW_LABEL[pr.review]}</span>
      ) : (
        pr.previewUrl && (
          <a className="dev-meta" href={pr.previewUrl} target="_blank" rel="noopener noreferrer">
            部内テスト用の URL
          </a>
        )
      )}
    </li>
  );
}

/** 管理画面の「開発の状況」：① 開発中 ② 申請中 ③ 本番リリース済み */
export function DevStatusSection({ releasedCount, load = loadFromServer }: Props) {
  const [data, setData] = useState<DevStatus | { error: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setData(await load());
    setLoading(false);
  }, [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const status = data && 'open' in data ? data : null;
  const developing = status?.open.filter((p) => p.stage === 'developing') ?? [];
  const submitted = status?.open.filter((p) => p.stage === 'submitted') ?? [];
  const now = status ? Date.parse(status.fetchedAt) || Date.now() : Date.now();

  return (
    <section className="create-card" aria-label="開発の状況">
      <h2>開発の状況</h2>
      <div className="dev-board">
        <div className="dev-col dev-col--developing">
          <h3>
            ① 開発中<span className="dev-count">{status ? developing.length : '—'}</span>
          </h3>
          <p className="hint">下書き PR（部内テスト中）。まだ申請されていません。</p>
          <ul>
            {developing.map((pr) => (
              <PrItem key={pr.number} pr={pr} now={now} />
            ))}
          </ul>
        </div>
        <div className="dev-col dev-col--submitted">
          <h3>
            ② PR 申請中<span className="dev-count">{status ? submitted.length : '—'}</span>
          </h3>
          <p className="hint">申請フォームから申請され、AI担当の確認・承認を待っています。</p>
          <ul>
            {submitted.map((pr) => (
              <PrItem key={pr.number} pr={pr} now={now} />
            ))}
          </ul>
        </div>
        <div className="dev-col dev-col--released">
          <h3>
            ③ 本番リリース済み<span className="dev-count">{releasedCount}</span>
          </h3>
          <p className="hint">公開中のアプリ（下の一覧）。最近のリリース：</p>
          <ul>
            {status?.recentlyReleased.map((r) => (
              <li key={r.number}>
                <a href={r.url} target="_blank" rel="noopener noreferrer">
                  {r.appName}
                </a>
                <span className="dev-meta">
                  /{r.app.dept}/{r.app.app}/ ・ #{r.number} ・ {formatDate(r.mergedAt)} 公開
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {data && 'error' in data && (
        <p className="field-error" role="alert">
          開発中・申請中の状況を {data.error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-link small" onClick={() => void reload()} disabled={loading}>
          {loading ? '読み込み中…' : '最新にする'}
        </button>
        {status && <span className="hint">GitHub の PR から集計（{formatDate(status.fetchedAt)} {new Date(status.fetchedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })} 時点。1分ごとに更新）</span>}
      </div>
    </section>
  );
}
