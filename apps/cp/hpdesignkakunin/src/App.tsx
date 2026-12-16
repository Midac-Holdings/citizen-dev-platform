import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SAMPLE_HTML, SAMPLE_ID } from './sample';
import { formatTime, openStore, type Comment, type Design, type Store } from './store';

/** 案を表示する基盤の API（送った HTML を、隔離した場所として返す） */
export const VIEW_API = '/api/html-view/cp-hpdesignkakunin';
const FRAME_NAME = 'design-frame';

/** アップできる大きさ（保存先の上限 8MB より少し小さく） */
const MAX_BYTES = 6 * 1024 * 1024;

type Props = { now?: () => number };

export default function App({ now = Date.now }: Props) {
  const [store, setStore] = useState<Store | null>(null);
  const [designs, setDesigns] = useState<Design[]>([]);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState<Design | null>(null);

  useEffect(() => {
    let alive = true;
    openStore(now)
      .then(({ store, designs }) => {
        if (!alive) return;
        setStore(store);
        setDesigns(designs);
      })
      .catch((e: Error) => alive && setLoadError(`案の一覧を読み込めませんでした（${e.message}）`));
    return () => {
      alive = false;
    };
  }, [now]);

  return (
    <div className="page">
      {store?.mode === 'local' && (
        <p className="notice">
          この画面はテスト用です。案とコメントは、このブラウザ内（localStorage）にだけ保存され、ほかの人には見えません。
        </p>
      )}
      <header className="header">
        <a className="back" href="/">← ポータルに戻る</a>
        <h1>🖥️ 会社HPデザイン案確認</h1>
        <p className="lead">AI などで作ったホームページのデザイン案（HTML）をアップして、みんなで見比べ、コメントを付けられます。</p>
      </header>

      {selected && store ? (
        <Viewer store={store} design={selected} onBack={() => setSelected(null)} />
      ) : (
        <main className="main">
          <Upload
            store={store}
            onAdded={(d) => {
              setDesigns((ds) => [d, ...ds]);
              setSelected(d);
            }}
            onSample={() => setSelected({ id: SAMPLE_ID, name: '表示の見本', uploadedAt: '', uploadedBy: '保存されません' })}
          />
          <section className="card">
            <h2>デザイン案の一覧</h2>
            {loadError && <p className="error">{loadError}</p>}
            {!store && !loadError && <p className="muted">読み込み中…</p>}
            {store && designs.length === 0 && <p className="muted">まだ案はありません。左（スマートフォンでは上）からアップしてください。</p>}
            {designs.length > 0 && (
              <ul className="list">
                {designs.map((d) => (
                  <li key={d.id}>
                    <button className="item" onClick={() => setSelected(d)}>
                      <span className="item-name">{d.name}</span>
                      <span className="item-meta">
                        {formatTime(d.uploadedAt)}・{d.uploadedBy}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="muted small">
              {store?.mode === 'shared'
                ? '案とコメントは社内の保存先に残り、このアプリを使える全員が見られます（直近12か月分を表示）。消すときは AI担当に依頼してください。'
                : '保存先：このブラウザ内（localStorage）'}
            </p>
          </section>
        </main>
      )}
    </div>
  );
}

function Upload({ store, onAdded, onSample }: { store: Store | null; onAdded: (d: Design) => void; onSample: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = (f: File | null) => {
    setError('');
    setFile(f);
    if (f) setName(f.name.replace(/\.html?$/i, ''));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!store || !file) return;
    if (!/\.html?$/i.test(file.name)) return setError('HTML ファイル（.html）を選んでください');
    if (file.size > MAX_BYTES) return setError('ファイルが大きすぎます（6MB まで）。画像を小さくしてお試しください');
    setBusy(true);
    setError('');
    try {
      const html = await file.text();
      const d = await store.addDesign(name, html);
      setFile(null);
      setName('');
      onAdded(d);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>デザイン案をアップする</h2>
      <form className="form" onSubmit={submit}>
        <label>
          HTML ファイル
          <input type="file" accept=".html,.htm,text/html" aria-label="HTML ファイル" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
        </label>
        <label>
          案の名前
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例：A案（青系・写真大きめ）" maxLength={80} />
        </label>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={!store || !file || busy}>
          {busy ? 'アップ中…' : 'アップする'}
        </button>
      </form>
      <p className="muted small">パソコン（C ドライブなど）に保存した HTML ファイルを選んでください。</p>
      <p className="muted small">
        案の動きが表示されないときは、
        <button type="button" className="link" onClick={onSample}>
          見本で表示を確かめる
        </button>
      </p>
    </section>
  );
}

function Viewer({ store, design, onBack }: { store: Store; design: Design; onBack: () => void }) {
  const [html, setHtml] = useState<string | null>(null);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [error, setError] = useState('');
  const [width, setWidth] = useState<'pc' | 'sp'>('pc');
  const [text, setText] = useState('');
  const [place, setPlace] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  // 案を読み込んだら、表示用の API に送って、枠の中に表示する
  useEffect(() => {
    if (html !== null) formRef.current?.submit();
  }, [html]);

  useEffect(() => {
    let alive = true;
    if (design.id === SAMPLE_ID) {
      setHtml(SAMPLE_HTML);
      setComments([]);
      return;
    }
    store
      .getHtml(design)
      .then((h) => alive && setHtml(h))
      .catch((e: Error) => alive && setError(`案を読み込めませんでした（${e.message}）`));
    store
      .listComments(design)
      .then((c) => alive && setComments(c))
      .catch((e: Error) => alive && setError(`コメントを読み込めませんでした（${e.message}）`));
    return () => {
      alive = false;
    };
  }, [store, design]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setSending(true);
    setSendError('');
    try {
      const c = await store.addComment(design, t.slice(0, 2000), place.trim().slice(0, 100));
      setComments((cs) => [...(cs ?? []), c]);
      setText('');
      setPlace('');
    } catch (err) {
      setSendError((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="viewer">
      <div className="viewer-bar">
        <button className="ghost" onClick={onBack}>
          ← 一覧に戻る
        </button>
        <h2>{design.name}</h2>
        <span className="item-meta">
          {design.uploadedAt ? `${formatTime(design.uploadedAt)}・` : ''}
          {design.uploadedBy}
        </span>
        <div className="toggle" role="group" aria-label="表示の幅">
          <button className={width === 'pc' ? 'on' : ''} aria-pressed={width === 'pc'} onClick={() => setWidth('pc')}>
            パソコン幅
          </button>
          <button className={width === 'sp' ? 'on' : ''} aria-pressed={width === 'sp'} onClick={() => setWidth('sp')}>
            スマホ幅
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className={`viewer-body${design.id === SAMPLE_ID ? " solo" : ""}`}>
        <div className="frame-wrap">
          {html === null && <p className="muted">読み込み中…</p>}
          {/* 案は「隔離した場所」として表示する。案の中の動き（スクリプト・WebGL など）は動くが、
              このアプリやサイトのログイン情報・データには触れられず、外への送信もできない */}
          <iframe
            className={`frame ${width}`}
            name={FRAME_NAME}
            title={`デザイン案：${design.name}`}
            sandbox="allow-scripts"
            hidden={html === null}
          />
          {html !== null && (
            <form ref={formRef} method="post" action={VIEW_API} target={FRAME_NAME} hidden>
              <input type="hidden" name="html" value={html} />
            </form>
          )}
          <p className="muted small">
            ※ 案は、このアプリとは切り離した安全な枠の中で表示します（動きも表示されます）。案の中からインターネットへのデータの送信はできません。
          </p>
        </div>
        {design.id !== SAMPLE_ID && (
        <aside className="card comments">
          <h2>コメント{comments ? `（${comments.length}件）` : ''}</h2>
          {comments === null ? (
            <p className="muted">読み込み中…</p>
          ) : comments.length === 0 ? (
            <p className="muted">まだコメントはありません。</p>
          ) : (
            <ul className="comment-list">
              {comments.map((c) => (
                <li key={c.id}>
                  <div className="item-meta">
                    {c.uploadedBy}・{formatTime(c.uploadedAt)}
                  </div>
                  {c.place && <div className="place">📍 {c.place}</div>}
                  <div className="comment-text">{c.text}</div>
                </li>
              ))}
            </ul>
          )}
          <form className="form" onSubmit={send}>
            <label>
              場所（任意）
              <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="例：トップの見出し、お問い合わせボタン" maxLength={100} />
            </label>
            <label>
              コメント
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={2000} placeholder="気づいたこと・意見を書いてください" />
            </label>
            {sendError && <p className="error">{sendError}</p>}
            <button type="submit" disabled={sending || !text.trim()}>
              {sending ? '送信中…' : 'コメントを追加'}
            </button>
          </form>
        </aside>
        )}
      </div>
    </main>
  );
}
