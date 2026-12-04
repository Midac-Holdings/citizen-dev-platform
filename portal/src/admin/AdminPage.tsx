import { Fragment, useEffect, useState } from 'react';
import generated from '../generated/admin-apps.json';
import { csvFileName, statusLabel, toCsv, totalHours, type AdminApp, type ArchivedSet } from './csv';
import { BrandBar } from '../components/BrandBar';
import { SettingsSection } from './SettingsSection';
import { DevStatusSection } from './DevStatusSection';
import type { DevStatus } from '../lib/devStatus';
import { buildDeleteRequest, loadAppStatus as loadFromServer, saveArchived as saveToServer, type AppStatus } from '../lib/appStatus';

const allApps = generated as AdminApp[];

function download(apps: AdminApp[], archived: ArchivedSet) {
  const blob = new Blob([toCsv(apps, archived)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = csvFileName(new Date());
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

interface Props {
  apps?: AdminApp[];
  onDownload?: (apps: AdminApp[], archived: ArchivedSet) => void;
  loadAppStatus?: () => Promise<AppStatus | null>;
  saveArchived?: (id: string, archived: boolean) => Promise<unknown>;
  loadDevStatus?: () => Promise<DevStatus | { error: string }>;
}

const defaultLoadAppStatus = () => loadFromServer();
const defaultSaveArchived = (id: string, archived: boolean) => saveToServer(id, archived);

const formatDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};

export default function AdminPage({
  apps = allApps,
  onDownload = download,
  loadAppStatus = defaultLoadAppStatus,
  saveArchived = defaultSaveArchived,
  loadDevStatus,
}: Props) {
  const missing = apps.filter((a) => !a.request).length;
  /** undefined：読み込み中、null：この環境ではアーカイブできない */
  const [status, setStatus] = useState<AppStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleteFor, setDeleteFor] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    loadAppStatus().then((s) => alive && setStatus(s));
    return () => {
      alive = false;
    };
  }, [loadAppStatus]);

  const archivedAt = new Map((status?.archived ?? []).map((a) => [a.id, a.at]));
  const archived: ArchivedSet = new Set(archivedAt.keys());
  const canArchive = !!status?.editable;
  const active = apps.filter((a) => !archived.has(a.id)).length;
  const released = apps.filter((a) => a.status === 'available' && !archived.has(a.id)).length;

  async function toggle(app: AdminApp) {
    const on = !archived.has(app.id);
    if (on && !window.confirm(`「${app.name}」をアーカイブしますか？\nポータルから消え、開いても「公開を終了しました」と表示されます（あとで公開に戻せます）。`)) return;
    setBusy(app.id);
    setMessage(null);
    try {
      await saveArchived(app.id, on);
      setStatus(await loadAppStatus());
      setMessage({ ok: true, text: on ? `「${app.name}」をアーカイブしました` : `「${app.name}」を公開に戻しました` });
      if (!on && deleteFor === app.id) setDeleteFor('');
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : '変更できませんでした' });
    } finally {
      setBusy('');
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="page">
      <BrandBar />
      <header className="hero">
        <div className="hero__inner">
          <a className="hero__back" href="/">← アプリ一覧に戻る</a>
          <h1 className="hero__title">管理画面</h1>
          <p className="hero__lead">公開されている市民アプリと、その申請内容（①〜⑤）の一覧です。</p>
        </div>
      </header>

      <main className="main create">
        <DevStatusSection releasedCount={released} load={loadDevStatus} />

        <section className="create-card" aria-label="集計">
          <div className="stats">
            <div className="stat">
              <span className="stat__num">{active}</span>
              <span className="stat__label">アプリ数{archived.size > 0 && `（ほかにアーカイブ ${archived.size}件）`}</span>
            </div>
            <div className="stat">
              <span className="stat__num">{totalHours(apps, archived)}</span>
              <span className="stat__label">削減が期待される時間（時間/月・公開中の合計）</span>
            </div>
          </div>
          <div className="actions">
            <button type="button" className="primary" onClick={() => onDownload(apps, archived)}>
              CSV をダウンロード
            </button>
          </div>
          <p className="hint">
            CSV は Excel でそのまま開けます。対象は main にマージ済みのアプリです（申請中の PR は含みません）。
            {missing > 0 && ` 申請内容が記録されていないアプリ（この仕組みより前に作ったもの）が ${missing} 件あります。`}
          </p>
        </section>

        <section className="create-card" aria-label="アプリ一覧">
          <p className="hint">
            <strong>アーカイブ</strong>：すぐにポータルから消え、開いても「公開を終了しました」と表示されます。データ（利用者のブラウザ内）やアプリ本体は残り、「公開に戻す」で元に戻せます。
            <strong>削除</strong>：アーカイブしたアプリだけ。「削除の依頼文」を Claude Code に貼ると、アプリ本体を消す PR ができます（マージすると削除）。
          </p>
          {status === null && <p className="hint">この環境（静的 Web アプリ）ではアーカイブできません。本番（App Service）の管理画面で操作してください。</p>}
          {message && (
            <p className={message.ok ? 'done' : 'field-error'} role={message.ok ? 'status' : 'alert'}>
              {message.text}
            </p>
          )}
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>① アプリ名</th>
                  <th>状態</th>
                  <th>操作</th>
                  <th>② 機能概要</th>
                  <th>③ 利用可能ユーザー</th>
                  <th>④ 削減される既存業務</th>
                  <th>⑤ 時間/月</th>
                  <th>URL</th>
                </tr>
              </thead>
              <tbody>
                {apps.map((a) => (
                  <Fragment key={a.id}>
                  <tr className={archived.has(a.id) ? 'is-archived' : undefined}>
                    <td>{a.name}</td>
                    <td>
                      {statusLabel(a, archived)}
                      {archivedAt.get(a.id) && <small className="nowrap">（{formatDate(archivedAt.get(a.id)!)}）</small>}
                    </td>
                    <td className="ops">
                      {canArchive && (
                        <button type="button" className="button-link small" disabled={busy !== ''} onClick={() => toggle(a)}>
                          {busy === a.id ? '変更中…' : archived.has(a.id) ? '公開に戻す' : 'アーカイブ'}
                        </button>
                      )}
                      {archived.has(a.id) && (
                        <button
                          type="button"
                          className="button-link small danger"
                          aria-expanded={deleteFor === a.id}
                          onClick={() => {
                            setDeleteFor(deleteFor === a.id ? '' : a.id);
                            setCopied(false);
                          }}
                        >
                          削除の依頼文
                        </button>
                      )}
                    </td>
                    <td>{a.request?.summary ?? '—'}</td>
                    <td>{a.request?.access ?? '—'}</td>
                    <td>{a.request?.currentWork ?? '—'}</td>
                    <td className="num">{a.request?.hoursPerMonth ?? '—'}</td>
                    <td><code>{a.path}</code></td>
                  </tr>
                  {deleteFor === a.id && (
                    <tr className="delete-row">
                      <td colSpan={8}>
                        <p className="hint">
                          下の依頼文を Claude Code（このリポジトリを選んだ状態）に貼ると、アプリ本体を消す PR ができます。PR をマージすると削除されます（元に戻すには、GitHub の履歴から戻します）。
                        </p>
                        <textarea className="request" rows={8} readOnly value={buildDeleteRequest(a)} aria-label="削除の依頼文" />
                        <div className="actions">
                          <button type="button" className="primary" onClick={() => copy(buildDeleteRequest(a))}>
                            依頼文をコピー
                          </button>
                        </div>
                        {copied && <p className="done" role="status">コピーしました</p>}
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <SettingsSection />
      </main>
    </div>
  );
}
