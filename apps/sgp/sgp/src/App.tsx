import { useEffect, useMemo, useState } from 'react';
import {
  filterMemos,
  isWebAddress,
  loadMemos,
  newId,
  saveMemos,
  sortMemos,
  tagsOf,
  toCsv,
  toExcelRow,
  today,
  type Memo,
} from './memos';

type Draft = { title: string; source: string; content: string; checkedOn: string; tag: string };

const emptyDraft = (): Draft => ({ title: '', source: '', content: '', checkedOn: today(), tag: '' });

export default function App() {
  const [memos, setMemos] = useState<Memo[]>(() => loadMemos());
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [keyword, setKeyword] = useState('');
  const [tag, setTag] = useState('');

  useEffect(() => saveMemos(memos), [memos]);

  const tags = useMemo(() => tagsOf(memos), [memos]);
  const shown = useMemo(() => sortMemos(filterMemos(memos, keyword, tag)), [memos, keyword, tag]);

  const set = (key: keyof Draft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [key]: e.target.value }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const title = draft.title.trim();
    const content = draft.content.trim();
    if (!title) return setError('見出しを入力してください');
    if (!content) return setError('内容を入力してください');
    const memo: Memo = {
      id: editingId ?? newId(),
      title,
      content,
      source: draft.source.trim(),
      tag: draft.tag.trim(),
      checkedOn: draft.checkedOn || today(),
      updatedAt: new Date().toISOString(),
    };
    setMemos((list) => (editingId ? list.map((m) => (m.id === editingId ? memo : m)) : [...list, memo]));
    setMessage(editingId ? 'メモを更新しました' : 'メモを保存しました');
    setError('');
    setEditingId(null);
    setDraft(emptyDraft());
  }

  function edit(m: Memo) {
    setEditingId(m.id);
    setDraft({ title: m.title, source: m.source, content: m.content, checkedOn: m.checkedOn, tag: m.tag });
    setError('');
    setMessage('');
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft(emptyDraft());
    setError('');
  }

  function remove(m: Memo) {
    if (!window.confirm(`「${m.title}」を削除しますか？`)) return;
    setMemos((list) => list.filter((x) => x.id !== m.id));
    if (editingId === m.id) cancelEdit();
    setMessage('メモを削除しました');
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(`${label}をコピーしました`);
    } catch {
      setMessage('コピーできませんでした。文字を選んでコピーしてください');
    }
  }

  function downloadCsv() {
    const blob = new Blob([toCsv(shown)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `転記メモ_${today()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage('CSV ファイルを保存しました（Excel で開けます）');
  }

  return (
    <div className="page">
      <p className="notice">メモはこのブラウザの中だけに保存されます（ほかのパソコン・スマホとは共有されません）</p>
      <header className="header">
        <a className="back" href="/">← ポータルに戻る</a>
        <h1>📝 HPから転記補助アプリ</h1>
      </header>
      <main className="main">
        <section className="card">
          <h2>{editingId ? 'メモを直す' : 'メモを書く'}</h2>
          <p className="muted">ホームページで調べた情報を、ここに貼り付けてメモしておけます。</p>
          <form className="form" onSubmit={submit} noValidate>
            <label>
              見出し（必須）
              <input value={draft.title} onChange={set('title')} placeholder="例：○○会館 12月の空き状況" />
            </label>
            <label>
              内容（必須）
              <textarea value={draft.content} onChange={set('content')} rows={6} placeholder="ホームページからコピーした内容を貼り付けます" />
            </label>
            <label>
              取ってきたページ（アドレスやサイト名）
              <input value={draft.source} onChange={set('source')} placeholder="ページのアドレスを貼り付けます" />
            </label>
            <div className="row">
              <label>
                確認した日
                <input type="date" value={draft.checkedOn} onChange={set('checkedOn')} />
              </label>
              <label>
                分類
                <input value={draft.tag} onChange={set('tag')} list="sgp-tags" placeholder="例：施設予約" />
                <datalist id="sgp-tags">
                  {tags.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </label>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit">{editingId ? '更新する' : '保存する'}</button>
            {editingId && (
              <button type="button" className="sub" onClick={cancelEdit}>
                やめる
              </button>
            )}
          </form>
          {message && <p className="done" role="status">{message}</p>}
        </section>

        <section className="card">
          <h2>メモの一覧（{shown.length}件）</h2>
          <div className="row">
            <label>
              さがす
              <input type="search" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="ことばを入力" />
            </label>
            <label>
              分類でしぼる
              <select value={tag} onChange={(e) => setTag(e.target.value)}>
                <option value="">すべて</option>
                {tags.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </label>
          </div>
          {memos.length > 0 && (
            <button type="button" className="sub" onClick={downloadCsv} disabled={shown.length === 0}>
              表示中のメモを CSV（Excel）で保存
            </button>
          )}
          {memos.length === 0 && <p className="muted">まだメモがありません。左（スマホでは上）の欄から書いてください。</p>}
          {memos.length > 0 && shown.length === 0 && <p className="muted">条件に合うメモがありません。</p>}
          <ul className="list">
            {shown.map((m) => (
              <li key={m.id} className="memo">
                <div className="memo-head">
                  <strong>{m.title}</strong>
                  <span className="muted small">
                    {m.checkedOn} 確認{m.tag && <span className="tag">{m.tag}</span>}
                  </span>
                </div>
                <p className="content">{m.content}</p>
                {m.source && (
                  <p className="muted small source">
                    取得元：
                    {isWebAddress(m.source) ? (
                      <a href={m.source.trim()} target="_blank" rel="noopener noreferrer">{m.source}</a>
                    ) : (
                      m.source
                    )}
                  </p>
                )}
                <div className="actions">
                  <button type="button" className="sub" onClick={() => copy(m.content, '内容')}>内容をコピー</button>
                  <button type="button" className="sub" onClick={() => copy(toExcelRow(m), 'Excel用の1行')}>Excel用にコピー</button>
                  <button type="button" className="sub" onClick={() => edit(m)}>直す</button>
                  <button type="button" className="danger" onClick={() => remove(m)}>削除</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
