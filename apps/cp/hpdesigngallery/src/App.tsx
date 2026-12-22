import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  addComment,
  addDesign,
  baseName,
  formatTime,
  loadGallery,
  myName,
  NO_LIKES,
  setLike,
  summarizeLikes,
  titleOf,
  validateHtmlFile,
  type Comment,
  type Design,
  type Gallery,
  type LikeSummary,
} from './store';

type Status = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string };

/** 名前（メールアドレス）の頭文字 */
export const initialOf = (who: string) => (who.trim()[0] ?? '?').toUpperCase();
/** メールアドレスなら @ の前だけ */
export const shortName = (who: string) => who.split('@')[0] || who;

export default function App() {
  const [gallery, setGallery] = useState<Gallery>({ mode: 'remote', designs: [], comments: [], likes: [] });
  const [order, setOrder] = useState<'new' | 'likes'>('new');
  const [likeError, setLikeError] = useState('');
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

  const likes = useMemo(() => summarizeLikes(gallery.likes, myName(gallery.mode)), [gallery.likes, gallery.mode]);
  const likeOf = (id: string) => likes.get(id) ?? NO_LIKES;
  const totalLikes = [...likes.values()].reduce((n, s) => n + s.count, 0);

  async function toggleLike(id: string) {
    setLikeError('');
    try {
      const l = await setLike(gallery.mode, id, !likeOf(id).mine);
      setGallery((g) => ({ ...g, likes: [...g.likes, l] }));
    } catch (e) {
      setLikeError((e as Error).message);
    }
  }

  // 一覧の並び。No. はアップした順の番号のまま
  const total = gallery.designs.length;
  const noOf = new Map(gallery.designs.map((d, i) => [d.id, total - i]));
  const shown =
    order === 'likes'
      ? [...gallery.designs].sort((a, b) => likeOf(b.id).count - likeOf(a.id).count || (noOf.get(b.id) ?? 0) - (noOf.get(a.id) ?? 0))
      : gallery.designs;
  // いいね順の上位3つ（いいねが1つ以上のもの）に順位を付ける。同じ数なら同じ順位
  const rankOf = (id: string) => {
    const c = likeOf(id).count;
    if (order !== 'likes' || c === 0) return 0;
    const r = 1 + shown.filter((d) => likeOf(d.id).count > c).length;
    return r <= 3 ? r : 0;
  };

  const selectedIndex = gallery.designs.findIndex((d) => d.id === selectedId);
  const selected = selectedIndex >= 0 ? gallery.designs[selectedIndex] : null;

  function open(id: string | null) {
    setSelectedId(id);
    window.scrollTo?.({ top: 0 });
  }

  return (
    <div className="page">
      {status.kind !== 'loading' && (
        <p className={`notice ${gallery.mode}`} role="note">
          {gallery.mode === 'remote'
            ? 'デザイン案・コメント・いいねは社内の保存場所（Azure）に保存され、全社員が見られます。消したいときは AI担当に連絡してください。'
            : 'この画面（テスト用）では社内の保存場所に保存しません。このブラウザの中にだけ保存され、ほかの人には見えません。'}
        </p>
      )}
      {likeError && (
        <p className="error toast" role="alert">
          {likeError}
        </p>
      )}

      {selected ? (
        <DesignDetail
          design={selected}
          no={total - selectedIndex}
          like={likeOf(selected.id)}
          onLike={() => toggleLike(selected.id)}
          comments={gallery.comments.filter((c) => c.designId === selected.id)}
          onBack={() => open(null)}
          onPrev={selectedIndex > 0 ? () => open(gallery.designs[selectedIndex - 1].id) : undefined}
          onNext={selectedIndex < total - 1 ? () => open(gallery.designs[selectedIndex + 1].id) : undefined}
          onReload={reload}
          loading={status.kind === 'loading'}
          onAddComment={async (text) => {
            const c = await addComment(gallery.mode, selected.id, text);
            setGallery((g) => ({ ...g, comments: [...g.comments, c] }));
          }}
        />
      ) : (
        <>
          <header className="hero">
            <div className="hero-inner">
              <a className="back" href="/">← ポータルに戻る</a>
              <p className="eyebrow">HP DESIGN GALLERY</p>
              <h1>
                <span className="nowrap">HPデザイン案</span>
                <em className="nowrap">ギャラリー</em>
              </h1>
              <span className="rule" aria-hidden="true" />
              <p className="lead">
                AI で生まれたアイデアも、こだわりの一枚も。
                <br />
                HTML をアップして、並べて、語り合おう。
              </p>
              <dl className="stats">
                <div>
                  <dt>デザイン案</dt>
                  <dd>{total}</dd>
                </div>
                <div>
                  <dt>コメント</dt>
                  <dd>{gallery.comments.length}</dd>
                </div>
                <div>
                  <dt>いいね</dt>
                  <dd>{totalLikes}</dd>
                </div>
              </dl>
            </div>
          </header>

          <main className="main">
            <UploadForm
              onUpload={async (input) => {
                const d = await addDesign(gallery.mode, input);
                setGallery((g) => ({ ...g, designs: [d, ...g.designs] }));
                return d;
              }}
              disabled={status.kind === 'loading'}
            />

            <section className="gallery" aria-labelledby="list-title">
              <div className="section-head">
                <h2 id="list-title">
                  <span className="en">EXHIBITION</span>デザイン案の一覧
                </h2>
                <div className="list-tools">
                  <div className="segmented small" role="group" aria-label="並べ方">
                    <button type="button" className={order === 'new' ? 'on' : ''} aria-pressed={order === 'new'} onClick={() => setOrder('new')}>
                      新しい順
                    </button>
                    <button type="button" className={order === 'likes' ? 'on' : ''} aria-pressed={order === 'likes'} onClick={() => setOrder('likes')}>
                      ♥ いいね順
                    </button>
                  </div>
                  <button type="button" className="ghost" onClick={() => void reload()} disabled={status.kind === 'loading'}>
                    ↻ 最新にする
                  </button>
                </div>
              </div>
              {status.kind === 'loading' && <p className="muted">読み込み中…</p>}
              {status.kind === 'error' && <p className="error">{status.message}</p>}
              {status.kind === 'ready' && total === 0 && (
                <div className="empty">
                  <p className="empty-title">まだ展示がありません</p>
                  <p className="muted">最初の1枚を飾りましょう。上の「デザイン案をアップする」から追加できます。</p>
                </div>
              )}
              <ul className="cards">
                {shown.map((d) => (
                  <li key={d.id}>
                    <article className="card">
                      <span className="thumb">
                        <span className="chrome" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                        <Thumbnail html={d.html} title={`${d.title || d.fileName} の縮小表示`} />
                        <span className="no">No.{String(noOf.get(d.id) ?? 0).padStart(2, '0')}</span>
                        {rankOf(d.id) > 0 && <span className={`rank r${rankOf(d.id)}`}>{rankOf(d.id)}位</span>}
                      </span>
                      <span className="card-body">
                        <span className="design-title">{d.title || d.fileName}</span>
                        {d.note && <span className="design-note">{d.note}</span>}
                        <span className="meta">
                          <span className="avatar" aria-hidden="true">
                            {initialOf(d.uploadedBy)}
                          </span>
                          {shortName(d.uploadedBy)}・{formatTime(d.uploadedAt)}
                          <span className="count">💬 {commentCount.get(d.id) ?? 0}件</span>
                        </span>
                      </span>
                      {/* カード全体を押せるように、上に透明なボタンを重ねる */}
                      <button type="button" className="card-button" onClick={() => open(d.id)} aria-label={`${d.title || d.fileName} を開く`} />
                      {/* いいねは、カードを開くボタンより手前に置く */}
                      <LikeButton like={likeOf(d.id)} name={d.title || d.fileName} onToggle={() => toggleLike(d.id)} />
                    </article>
                  </li>
                ))}
              </ul>
            </section>
          </main>
        </>
      )}
      <footer className="footer">HP DESIGN GALLERY — CP</footer>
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
  const [over, setOver] = useState(false);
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

  function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    void pick(e.dataTransfer.files?.[0]);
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
      setDone(`「${d.title}」を展示しました`);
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
    <form className="upload" onSubmit={submit} aria-labelledby="upload-title">
      <h2 id="upload-title">
        <span className="en">SUBMIT</span>デザイン案をアップする
      </h2>
      <div className="upload-grid">
        <label
          className={`drop ${over ? 'over' : ''} ${file ? 'has-file' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
        >
          <span className="drop-icon" aria-hidden="true">
            {file ? '✓' : '＋'}
          </span>
          <span className="drop-text">{file ? file.name : 'HTML ファイルをここにドロップ'}</span>
          <span className="drop-sub">{file ? 'ほかのファイルにするときは、もう一度選んでください' : 'または クリックして選ぶ（.html / .htm）'}</span>
          <input key={inputKey} className="visually-hidden" aria-label="HTML ファイル" type="file" accept=".html,.htm,text/html" onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
        <div className="fields">
          <label>
            案の名前
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} placeholder="例：トップページ A案（青系）" />
          </label>
          <label>
            説明（任意）
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} placeholder="例：AI で作成。ヘッダーを大きくした案" />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {done && (
            <p className="done" role="status">
              {done}
            </p>
          )}
          <button type="submit" className="primary" disabled={busy || disabled}>
            {busy ? 'アップ中…' : 'アップする'}
          </button>
        </div>
      </div>
    </form>
  );
}

/** いいねボタン。押すと いいね／取り消し */
function LikeButton({
  like,
  name,
  onToggle,
  big = false,
  className = '',
}: {
  like: LikeSummary;
  name: string;
  onToggle: () => Promise<void>;
  big?: boolean;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={`like ${like.mine ? 'on' : ''} ${big ? 'big' : ''} ${className}`}
      aria-pressed={like.mine}
      aria-label={`${name} にいいね（${like.count}件）`}
      title={like.mine ? 'いいねを取り消す' : 'いいね'}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await onToggle();
        } finally {
          setBusy(false);
        }
      }}
    >
      <span className="heart" aria-hidden="true">
        {like.mine ? '♥' : '♡'}
      </span>
      {big && <span className="like-label">{like.mine ? 'いいね済み' : 'いいね'}</span>}
      <span className="like-count">{like.count}</span>
    </button>
  );
}

function DesignDetail({
  design,
  no,
  like,
  onLike,
  comments,
  onBack,
  onPrev,
  onNext,
  onReload,
  loading,
  onAddComment,
}: {
  design: Design;
  no: number;
  like: LikeSummary;
  onLike: () => Promise<void>;
  comments: Comment[];
  onBack: () => void;
  onPrev?: () => void;
  onNext?: () => void;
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
    <div className="detail">
      <div className="detail-bar">
        <button type="button" className="ghost light" onClick={onBack}>
          ← 一覧に戻る
        </button>
        <div className="pager">
          <button type="button" className="ghost light" onClick={onPrev} disabled={!onPrev} aria-label="新しい案へ">
            ‹ 新しい案
          </button>
          <button type="button" className="ghost light" onClick={onNext} disabled={!onNext} aria-label="前の案へ">
            前の案 ›
          </button>
        </div>
      </div>

      <section className="stage">
        <div className="stage-head">
          <p className="eyebrow">No.{String(no).padStart(2, '0')}</p>
          <h2>{design.title || design.fileName}</h2>
          {design.note && <p className="note">{design.note}</p>}
          <p className="meta light">
            <span className="avatar" aria-hidden="true">
              {initialOf(design.uploadedBy)}
            </span>
            {shortName(design.uploadedBy)}・{formatTime(design.uploadedAt)}・{design.fileName}
          </p>
          <div className="like-row">
            <LikeButton like={like} name={design.title || design.fileName} onToggle={onLike} big />
            <p className="like-users light">
              {like.count === 0 ? 'この案が気に入ったら、いいねを押してください' : `いいねした人：${like.users.map(shortName).join('、')}`}
            </p>
          </div>
        </div>
        <div className="stage-tools">
          <div className="segmented" role="group" aria-label="表示の幅">
            <button type="button" className={width === 'pc' ? 'on' : ''} aria-pressed={width === 'pc'} onClick={() => setWidth('pc')}>
              🖥 パソコン
            </button>
            <button type="button" className={width === 'sp' ? 'on' : ''} aria-pressed={width === 'sp'} onClick={() => setWidth('sp')}>
              📱 スマホ
            </button>
          </div>
          <button type="button" className="ghost light" onClick={download}>
            ⤓ HTML をダウンロード
          </button>
        </div>
        <div className={`device ${width}`}>
          <span className="chrome" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <DesignFrame key={design.id} title={`デザイン案：${design.title}`} html={design.html} />
        </div>
        <p className="muted small light">※ 案は安全な囲いの中で表示します（動きも再現されます）。案の外にある画像・フォント・動画などは読み込まれません。</p>
      </section>

      {/* 案を見ながら・見終わってから押せるように、画面の右下にいつも出しておく */}
      <LikeButton like={like} name={`${design.title || design.fileName}（右下）`} onToggle={onLike} big className="fab" />

      <section className="talk" aria-labelledby="comments-title">
        <div className="section-head">
          <h2 id="comments-title">
            <span className="en">COMMENTS</span>コメント（{comments.length}件）
          </h2>
          <button type="button" className="ghost" onClick={() => void onReload()} disabled={loading}>
            ↻ 最新にする
          </button>
        </div>
        {comments.length === 0 && <p className="muted">まだコメントはありません。最初のひとことをどうぞ。</p>}
        <ul className="comments">
          {comments.map((c) => (
            <li key={c.id}>
              <span className="avatar big" aria-hidden="true">
                {initialOf(c.uploadedBy)}
              </span>
              <div>
                <p className="comment-text">{c.text}</p>
                <p className="meta">
                  {shortName(c.uploadedBy)}・{formatTime(c.uploadedAt)}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <form onSubmit={submit} className="comment-form">
          <label>
            コメントを書く
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={3} placeholder="例：色味がよい。ボタンをもう少し大きく" />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? '送信中…' : 'コメントを追加'}
          </button>
        </form>
      </section>
    </div>
  );
}

/**
 * 一覧の縮小表示。パソコンの幅（1280px）で表示し、カードの幅に合わせて縮める。
 * 画面に見えてから読み込む（案がたくさんあっても重くならないように）。
 */
function Thumbnail({ html, title }: { html: string; title: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined');
  const [scale, setScale] = useState(0.25);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setScale((el.clientWidth || 320) / 1280);
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io?.disconnect();
        }
      }, { rootMargin: '300px' });
      io.observe(el);
    }
    return () => {
      ro?.disconnect();
      io?.disconnect();
    };
  }, []);

  return (
    <span className="thumb-view" ref={ref}>
      {visible && (
        <span className="thumb-scale" style={{ transform: `scale(${scale})` }}>
          <DesignFrame title={title} html={html} decorative />
        </span>
      )}
    </span>
  );
}

/**
 * デザイン案の表示。viewer.html（サイトとは別の出どころとして隔離されるページ）を埋め込み、
 * 準備ができた合図を受けてから HTML を渡す。案の中の動き（スクリプト）は viewer.html の中だけで動く。
 */
export function DesignFrame({ title, html, decorative = false }: { title: string; html: string; decorative?: boolean }) {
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
  return (
    <iframe
      ref={ref}
      title={title}
      src="viewer.html"
      // 縮小表示ではリンクを開かせない。大きく表示したときだけ、案の中のリンクを新しいタブで開けるようにする
      sandbox={decorative ? 'allow-scripts' : 'allow-scripts allow-popups allow-popups-to-escape-sandbox'}
      className="frame"
      loading={decorative ? 'lazy' : undefined}
      tabIndex={decorative ? -1 : undefined}
      aria-hidden={decorative || undefined}
    />
  );
}
