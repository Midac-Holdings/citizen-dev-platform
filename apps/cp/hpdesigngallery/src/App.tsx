import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  addComment,
  addDesign,
  baseName,
  formatTime,
  loadGallery,
  titleOf,
  validateHtmlFile,
  type Comment,
  type Design,
  type Gallery,
} from './store';

type Status = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string };

export default function App() {
  const [gallery, setGallery] = useState<Gallery>({ mode: 'remote', designs: [], comments: [] });
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setStatus({ kind: 'loading' });
    try {
      setGallery(await loadGallery());
      setStatus({ kind: 'ready' });
    } catch (e) {
      setStatus({ kind: 'error', message: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const commentCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of gallery.comments) m.set(c.designId, (m.get(c.designId) ?? 0) + 1);
    return m;
  }, [gallery.comments]);

  const selected = gallery.designs.find((d) => d.id === selectedId) ?? null;

  return (
    <div className="page">
      {status.kind !== 'loading' && (
        <p className="notice" role="note">
          {gallery.mode === 'remote'
            ? 'デザイン案とコメントは社内の保存場所（Azure）に保存され、全社員が見られます。消したいときは AI担当に連絡してください。'
            : 'この画面（テスト用）では社内の保存場所に保存しません。このブラウザの中にだけ保存され、ほかの人には見えません。'}
        </p>
      )}
      <header className="header">
        <a className="back" href="/">← ポータルに戻る</a>
        <h1>🎨 HPデザイン案ギャラリー</h1>
        <p className="lead">HP のデザイン案（HTML）をアップして、みんなで見比べ、コメントを残せます。</p>
      </header>

      {selected ? (
        <DesignDetail
          design={selected}
          comments={gallery.comments.filter((c) => c.designId === selected.id)}
          onBack={() => setSelectedId(null)}
          onReload={reload}
          loading={status.kind === 'loading'}
          onAddComment={async (text) => {
            const c = await addComment(gallery.mode, selected.id, text);
            setGallery((g) => ({ ...g, comments: [...g.comments, c] }));
          }}
        />
      ) : (
        <main className="main">
          <UploadForm
            onUpload={async (input) => {
              const d = await addDesign(gallery.mode, input);
              setGallery((g) => ({ ...g, designs: [d, ...g.designs] }));
              return d;
            }}
            disabled={status.kind === 'loading'}
          />
          <section className="card wide" aria-labelledby="list-title">
            <div className="row">
              <h2 id="list-title">デザイン案の一覧</h2>
              <button type="button" className="sub" onClick={() => void reload()} disabled={status.kind === 'loading'}>
                最新にする
              </button>
            </div>
            {status.kind === 'loading' && <p className="muted">読み込み中…</p>}
            {status.kind === 'error' && <p className="error">{status.message}</p>}
            {status.kind === 'ready' && gallery.designs.length === 0 && <p className="muted">まだデザイン案がありません。左の「デザイン案をアップする」から追加してください。</p>}
            <ul className="designs">
              {gallery.designs.map((d) => (
                <li key={d.id}>
                  <button type="button" className="design" onClick={() => setSelectedId(d.id)}>
                    <span className="design-title">{d.title || d.fileName}</span>
                    {d.note && <span className="design-note">{d.note}</span>}
                    <span className="meta">
                      {formatTime(d.uploadedAt)}・{d.uploadedBy}・💬 {commentCount.get(d.id) ?? 0}件
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </main>
      )}
    </div>
  );
}

function UploadForm({ onUpload, disabled }: { onUpload: (input: { title: string; note: string; fileName: string; html: string }) => Promise<Design>; disabled: boolean }) {
  const [file, setFile] = useState<{ name: string; html: string } | null>(null);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const [inputKey, setInputKey] = useState(0);

  async function pick(f: File | undefined) {
    setError('');
    setDone('');
    setFile(null);
    if (!f) return;
    const html = await f.text();
    const problem = validateHtmlFile(f.name, html);
    if (problem) {
      setError(problem);
      return;
    }
    setFile({ name: f.name, html });
    if (!title.trim()) setTitle(titleOf(html) || baseName(f.name));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setDone('');
    if (!file) return setError('HTML ファイルを選んでください');
    if (!title.trim()) return setError('案の名前を入れてください');
    setBusy(true);
    try {
      const d = await onUpload({ title, note, fileName: file.name, html: file.html });
      setDone(`「${d.title}」をアップしました`);
      setFile(null);
      setTitle('');
      setNote('');
      setInputKey((k) => k + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit} aria-labelledby="upload-title">
      <h2 id="upload-title">デザイン案をアップする</h2>
      <p className="muted">パソコンに保存した HTML ファイルを選んでください。</p>
      <label>
        HTML ファイル
        <input key={inputKey} type="file" accept=".html,.htm,text/html" onChange={(e) => void pick(e.target.files?.[0])} />
      </label>
      <label>
        案の名前
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder="例：トップページ A案（青系）" />
      </label>
      <label>
        説明（任意）
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} placeholder="例：AI で作成。ヘッダーを大きくした案" />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      {done && <p className="done" role="status">{done}</p>}
      <button type="submit" disabled={busy || disabled}>
        {busy ? 'アップ中…' : 'アップする'}
      </button>
    </form>
  );
}

function DesignDetail({
  design,
  comments,
  onBack,
  onReload,
  loading,
  onAddComment,
}: {
  design: Design;
  comments: Comment[];
  onBack: () => void;
  onReload: () => Promise<void>;
  loading: boolean;
  onAddComment: (text: string) => Promise<void>;
}) {
  const [width, setWidth] = useState<'pc' | 'sp'>('pc');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!text.trim()) return setError('コメントを入れてください');
    setBusy(true);
    try {
      await onAddComment(text);
      setText('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function download() {
    // 画面に開かず、ファイルとして保存する（案の中のプログラムをこのサイトで動かさないため）
    const url = URL.createObjectURL(new Blob([design.html], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = design.fileName || 'design.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main className="detail">
      <button type="button" className="sub back-button" onClick={onBack}>
        ← 一覧に戻る
      </button>
      <section className="card">
        <h2>{design.title || design.fileName}</h2>
        {design.note && <p className="note">{design.note}</p>}
        <p className="meta">
          {formatTime(design.uploadedAt)}・{design.uploadedBy}・ファイル：{design.fileName}
        </p>
        <div className="row">
          <div className="toggle" role="group" aria-label="表示の幅">
            <button type="button" className={width === 'pc' ? 'on' : 'sub'} aria-pressed={width === 'pc'} onClick={() => setWidth('pc')}>
              パソコン
            </button>
            <button type="button" className={width === 'sp' ? 'on' : 'sub'} aria-pressed={width === 'sp'} onClick={() => setWidth('sp')}>
              スマホ
            </button>
          </div>
          <button type="button" className="sub" onClick={download}>
            HTML をダウンロード
          </button>
        </div>
        <div className={`frame-wrap ${width}`}>
          <DesignFrame key={design.id} title={`デザイン案：${design.title}`} html={design.html} />
        </div>
        <p className="muted small">※ 案は安全な囲いの中で表示します（動きも再現されます）。案の外にある画像・フォント・動画などは読み込まれません。</p>
      </section>

      <section className="card" aria-labelledby="comments-title">
        <div className="row">
          <h2 id="comments-title">コメント（{comments.length}件）</h2>
          <button type="button" className="sub" onClick={() => void onReload()} disabled={loading}>
            最新にする
          </button>
        </div>
        {comments.length === 0 && <p className="muted">まだコメントはありません。</p>}
        <ul className="comments">
          {comments.map((c) => (
            <li key={c.id}>
              <p className="comment-text">{c.text}</p>
              <p className="meta">
                {formatTime(c.uploadedAt)}・{c.uploadedBy}
              </p>
            </li>
          ))}
        </ul>
        <form onSubmit={submit} className="comment-form">
          <label>
            コメントを書く
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={3} placeholder="例：色味がよい。ボタンをもう少し大きく" />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" disabled={busy}>
            {busy ? '送信中…' : 'コメントを追加'}
          </button>
        </form>
      </section>
    </main>
  );
}

/**
 * デザイン案の表示。viewer.html（サイトとは別の出どころとして隔離されるページ）を埋め込み、
 * 準備ができた合図を受けてから HTML を渡す。案の中の動き（スクリプト）は viewer.html の中だけで動く。
 */
export function DesignFrame({ title, html }: { title: string; html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const win = ref.current?.contentWindow;
      if (!win || e.source !== win || e.data?.type !== 'viewer-ready') return;
      // viewer.html は隔離された（出どころが null の）ページなので、宛先は '*' で送る。中身は表示する HTML だけ
      win.postMessage({ type: 'design', html }, '*');
    }
    addEventListener('message', onMessage);
    return () => removeEventListener('message', onMessage);
  }, [html]);
  return <iframe ref={ref} title={title} src="viewer.html" sandbox="allow-scripts" className="frame" />;
}
