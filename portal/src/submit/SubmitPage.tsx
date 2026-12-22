import { useEffect, useState, type FormEvent } from 'react';
import { BrandBar } from '../components/BrandBar';
import { acceptSampleWith } from '../lib/sampleInput';

/** GET /api/pr-submit/{番号} の結果 */
export interface PrInfo {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  /** 申請済み（下書きが解除された、または申請フォームから AI担当にレビュー依頼を出した） */
  submitted: boolean;
  submittable: boolean;
  problem: string;
  app: { dept: string; app: string } | null;
  previewUrl: string;
  requirements: {
    appName: string;
    summary: string;
    access: string;
    currentWork: string;
    hoursPerMonth: string;
    folder: string;
    readFrom: string;
  };
  missingRequirements: string[];
}

interface Form {
  deptRole: string;
  checked: string;
  tested: boolean;
  ledger: boolean;
  noSecrets: boolean;
  noExternal: boolean;
}

const EMPTY_FORM: Form = { deptRole: '', checked: '', tested: false, ledger: false, noSecrets: false, noExternal: false };

/** 「＋ アプリを作る」の申請書と同じ項目名 */
const REQUIREMENT_FIELDS: [keyof PrInfo['requirements'], string, boolean][] = [
  ['appName', '① アプリ名', false],
  ['summary', '② 機能概要', true],
  ['access', '③ 利用可能ユーザー', false],
  ['currentWork', '④ 削減される既存業務', true],
  ['hoursPerMonth', '⑤ 削減が期待される時間（時間/月）', false],
];

const CHECKS: [keyof Form, string][] = [
  ['ledger', '管理台帳（Excel）に記入した'],
  ['noSecrets', 'パスワード・APIキー・個人情報をアプリに書いていない'],
  ['noExternal', '社外のサービスにデータを送っていない'],
];

/** URL の ?pr= から申請番号を読む（PR の URL を貼られても番号を取り出す） */
export function prNumberFrom(value: string | null): string {
  const m = String(value ?? '').trim().match(/(?:\/pull\/)?(\d{1,7})\/?$/);
  return m ? m[1] : '';
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export default function SubmitPage() {
  const pr = prNumberFrom(new URLSearchParams(window.location.search).get('pr'));
  const [entered, setEntered] = useState('');
  const [info, setInfo] = useState<PrInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!pr) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/pr-submit/${pr}`, { headers: { Accept: 'application/json' } });
        const data = await readJson(res);
        if (!alive) return;
        if (!res.ok) setLoadError(String(data.error ?? `読み込めませんでした（${res.status}）`));
        else setInfo(data as unknown as PrInfo);
      } catch {
        if (alive) setLoadError('読み込めませんでした。通信の状態を確認して、再読み込みしてください');
      }
    })();
    return () => {
      alive = false;
    };
  }, [pr]);

  function open(e: FormEvent) {
    e.preventDefault();
    const n = prNumberFrom(entered);
    if (n) window.location.search = `?pr=${n}`;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSendError('');
    if (!form.deptRole.trim() || !form.checked.trim() || !form.tested || !form.ledger || !form.noSecrets || !form.noExternal) {
      setSendError('すべての欄を入力し、すべてにチェックを入れてください');
      return;
    }
    setSending(true);
    try {
      const res = await fetch(`/api/pr-submit/${pr}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await readJson(res);
      if (res.ok) setDone(true);
      else setSendError(String(data.error ?? `申請できませんでした（${res.status}）`));
    } catch {
      setSendError('申請できませんでした。通信の状態を確認して、もう一度押してください');
    } finally {
      setSending(false);
    }
  }

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <div className="page">
      <BrandBar />
      <header className="hero">
        <div className="hero__inner">
          <a className="hero__back" href="/">← アプリ一覧に戻る</a>
          <h1 className="hero__title">アプリを申請する</h1>
          <p className="hero__lead">部内テストが終わったら、このフォームで AI担当に申請します。</p>
        </div>
      </header>

      <main className="main create">
        {!pr && (
          <form className="create-card" aria-label="申請番号" onSubmit={open}>
            <h2>申請番号を入れる</h2>
            <p className="hint">Claude Code が教えた「申請フォームの URL」を開くと、ここは自動で入ります。</p>
            <label>
              申請番号（PR の番号か URL）
              <input value={entered} onChange={(e) => setEntered(e.target.value)} placeholder="例：32" />
            </label>
            <button type="submit" className="primary" disabled={!prNumberFrom(entered)}>
              開く
            </button>
          </form>
        )}

        {pr && !info && !loadError && <p className="hint" role="status">読み込んでいます…</p>}
        {loadError && (
          <p className="field-error" role="alert">
            {loadError}
          </p>
        )}

        {info && (
          <>
            <section className="create-card" aria-label="申請内容">
              <h2>申請内容（Claude Code が記入済み）</h2>
              <p className="hint">
                申請番号 {info.number}
                {info.app && `（/${info.app.dept}/${info.app.app}/）`}。直したいところがあれば、申請する前に Claude Code に伝えてください。
              </p>
              {REQUIREMENT_FIELDS.map(([key, label, multi]) => (
                <label key={key}>
                  {label}
                  {multi ? <textarea rows={2} readOnly value={info.requirements[key]} /> : <input readOnly value={info.requirements[key]} />}
                </label>
              ))}
              {info.requirements.readFrom && (
                <label>
                  読むサイト
                  <input readOnly value={info.requirements.readFrom} />
                </label>
              )}
              {info.previewUrl && (
                <p className="hint">
                  部内テスト用の URL：
                  <a href={info.previewUrl} target="_blank" rel="noopener noreferrer">
                    {info.previewUrl}
                  </a>
                </p>
              )}
              {info.missingRequirements.length > 0 && (
                <p className="field-error" role="alert">
                  申請内容（{info.missingRequirements.join('、')}）が書かれていません。Claude Code に伝えて直してもらってください。
                </p>
              )}
            </section>

            {done ? (
              <section className="create-card" aria-label="申請しました">
                <h2>申請しました</h2>
                <p className="done" role="status">
                  AI担当に申請が届きました。AI担当が確認して承認すると、ポータルに公開されます。
                </p>
                <p className="hint">申請後に直したくなったときは、Claude Code に伝えれば直せます（AI担当にも伝わります）。</p>
              </section>
            ) : info.submitted ? (
              <p className="done" role="status">
                この申請は、すでに AI担当に届いています。
              </p>
            ) : info.problem ? (
              <p className="field-error" role="alert">
                {info.problem}
              </p>
            ) : (
              <form className="create-card" aria-label="部内テストと申請" onSubmit={submit} noValidate>
                <h2>部内テストの結果</h2>
                <p className="hint">ヒント：空欄で <kbd>Tab</kbd> キーを押すと、薄い字の例がそのまま入ります。必ず、実際にテストした内容に書き直してください。</p>
                <label>
                  テストした部署・役割（個人名ではなく、部署名・役割）
                  <input value={form.deptRole} onKeyDown={acceptSampleWith((s) => set('deptRole', s))} onChange={(e) => set('deptRole', e.target.value)} placeholder="例：BM部 予約担当" />
                </label>
                <label>
                  確認した内容
                  <textarea rows={3} value={form.checked} onKeyDown={acceptSampleWith((s) => set('checked', s))} onChange={(e) => set('checked', e.target.value)} placeholder="例：予約・取消ができること、スマートフォンで見られること" />
                </label>
                <label className="check">
                  <input type="checkbox" checked={form.tested} onChange={(e) => set('tested', e.target.checked)} />
                  部内テストを実施し、問題がないことを確認した
                </label>

                <h2>申請者の確認</h2>
                {CHECKS.map(([key, label]) => (
                  <label key={key} className="check">
                    <input type="checkbox" checked={form[key] as boolean} onChange={(e) => set(key, e.target.checked)} />
                    {label}
                  </label>
                ))}

                {sendError && (
                  <p className="field-error" role="alert">
                    {sendError}
                  </p>
                )}
                <button type="submit" className="primary" disabled={sending || info.missingRequirements.length > 0}>
                  {sending ? '申請しています…' : 'AI担当に申請する'}
                </button>
                <p className="hint">押すと、AI担当にレビュー依頼が届きます。</p>
              </form>
            )}
          </>
        )}
      </main>
    </div>
  );
}
