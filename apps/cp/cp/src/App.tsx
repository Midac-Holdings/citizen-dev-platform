import { useEffect, useState } from 'react';
import { exportFileName, toXlsxBlob } from './excel';
import { extractPage } from './extract';
import { FIELDS, type FieldKey, type Values } from './fields';
import { MAX_PAGES, checkFile, splitPages } from './pdf';

type Page = {
  page: number;
  bytes: Uint8Array;
  status: 'waiting' | 'reading' | 'done' | 'failed';
  values: Values | null;
  note: string;
  error: string;
};

function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : '読み取りに失敗しました。');

export default function App({ download = saveFile }: { download?: (blob: Blob, fileName: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [resultName, setResultName] = useState('');
  const [busy, setBusy] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // 結果は保存されないので、Excel に出力する前にページを閉じようとしたら確認する
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const patch = (page: number, change: Partial<Page>) =>
    setPages((prev) => prev.map((p) => (p.page === page ? { ...p, ...change } : p)));

  const pick = (f: File | null) => {
    setMessage('');
    setError((f && checkFile(f)) || '');
    setFile(f);
  };

  // 1ページずつ順番に読み取る（1分あたりの回数の上限を超えないように）
  const readPages = async (targets: Page[], name: string) => {
    for (const t of targets) {
      patch(t.page, { status: 'reading', error: '' });
      try {
        const r = await extractPage(t.bytes, name);
        patch(t.page, { status: 'done', values: r.values, note: r.note });
        setUnsaved(true);
      } catch (e) {
        patch(t.page, { status: 'failed', error: messageOf(e) });
      }
    }
  };

  const start = async () => {
    if (!file) return;
    if (unsaved && !window.confirm('まだ Excel に出力していない結果があります。消して、新しく読み取りますか？')) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const parts = await splitPages(new Uint8Array(await file.arrayBuffer()));
      const next = parts.map((bytes, i): Page => ({ page: i + 1, bytes, status: 'waiting', values: null, note: '', error: '' }));
      setPages(next);
      setResultName(file.name);
      setUnsaved(false);
      await readPages(next, file.name);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const retry = async (p: Page) => {
    setBusy(true);
    setMessage('');
    await readPages([p], resultName);
    setBusy(false);
  };

  const edit = (p: Page, key: FieldKey, value: string) => {
    if (!p.values) return;
    patch(p.page, { values: { ...p.values, [key]: value } });
    setUnsaved(true);
    setMessage('');
  };

  const exportExcel = async () => {
    setError('');
    try {
      download(await toXlsxBlob(pages), exportFileName(resultName));
      setUnsaved(false);
      setMessage(`Excel に出力しました（${pages.length}シート）。`);
    } catch {
      setError('Excel の出力に失敗しました。もう一度お試しください。');
    }
  };

  const finished = pages.filter((p) => p.status === 'done' || p.status === 'failed').length;
  const failed = pages.filter((p) => p.status === 'failed').length;
  const hasResult = pages.some((p) => p.values);

  return (
    <div className="page">
      <p className="notice">【見本版】まだ文字は読み取りません。どの PDF を選んでも、決まった見本の内容が出ます。</p>
      <p className="notice">PDF と読み取った内容は、このアプリには保存されません。ページを閉じる前に Excel に出力してください。</p>
      <header className="header">
        <a className="back" href="/">← ポータルに戻る</a>
        <h1>✍️ マニフェスト読み・書きだし</h1>
        <p className="lead">手書きのマニフェスト（PDF）を AI が読み取り、Excel にします。PDF の1ページが、Excel の1シートになります。</p>
      </header>
      <main className="main">
        <section className="card">
          <h2>1. PDF を選んで読み取る</h2>
          <label>
            マニフェストの PDF（{MAX_PAGES}ページまで）
            <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          </label>
          <button type="button" disabled={!file || busy || !!checkFile(file)} onClick={() => void start()}>
            {busy ? '読み取り中…' : '読み取る'}
          </button>
          {error && <p className="error" role="alert">{error}</p>}
          <p role="status" className="muted">
            {pages.length > 0 && `${pages.length}ページ中 ${finished}ページが終わりました${failed ? `（失敗 ${failed}ページ）` : ''}。`}
          </p>
          <p className="muted small">見本版では、選んだ PDF はどこにも送られません。</p>
        </section>

        {pages.length > 0 && (
          <section className="card">
            <h2>2. 確認・修正して Excel に出力する</h2>
            <p className="warn">AI は手書きの文字を読みまちがえることがあります。必ず PDF と見比べて、ちがうところは直してください。</p>
            <p className="muted small">担当者の氏名は読み取りません。備考などに氏名が出たときは消してください。</p>
            {pages.map((p) => (
              <details key={p.page} className="result" open={pages.length === 1 || undefined}>
                <summary>
                  {p.page}ページ目：{{ waiting: '順番待ち', reading: '読み取り中…', done: '読み取りました', failed: '読み取れませんでした' }[p.status]}
                </summary>
                {p.status === 'failed' && (
                  <div className="fields">
                    <p className="error">{p.error}</p>
                    <button type="button" className="secondary" disabled={busy} onClick={() => void retry(p)}>
                      {p.page}ページ目をもう一度読み取る
                    </button>
                  </div>
                )}
                {p.values && (
                  <div className="fields">
                    {p.note && <p className="warn">AI からの補足：{p.note}</p>}
                    {FIELDS.map((f) => (
                      <label key={f.key}>
                        {f.label}
                        <textarea rows={1} value={p.values![f.key]} placeholder="（読み取れませんでした・記入なし）" onChange={(e) => edit(p, f.key, e.target.value)} />
                      </label>
                    ))}
                  </div>
                )}
              </details>
            ))}
            {!busy && failed > 0 && hasResult && <p className="muted small">読み取れなかったページは、「読み取れませんでした」と書いたシートになります。</p>}
            <button type="button" disabled={busy || !hasResult} onClick={() => void exportExcel()}>
              Excel に出力する
            </button>
            {message && <p className="done">{message}</p>}
          </section>
        )}
      </main>
    </div>
  );
}
