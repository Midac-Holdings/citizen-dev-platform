import { useMemo, useState } from 'react';
import { APPLICATION_FIELDS, EMPLOYEE_FIELDS, detectHeader, mapHeader, missingRequired, type FieldDef, type Mapping } from './lib/columns';
import { OUTPUT_HEADERS, matchRows, toApplications, toCsv, toEmployees, toTsv } from './lib/convert';
import { ReadError, tablesFromFile, tablesFromPaste } from './lib/read';
import type { Table } from './lib/table';

/** 読み込んだ表と、見出しの位置・列の対応 */
export type Loaded = { label: string; tables: Table[]; tableIndex: number; headerRow: number; mapping: Mapping };

export function loadTables(label: string, tables: Table[], fields: FieldDef[]): Loaded {
  const nonEmpty = tables.filter((t) => t.length > 0);
  if (!nonEmpty.length) throw new ReadError('表が見つかりませんでした。書き出したファイルか、コピーした表かを確認してください。');
  const found = detectHeader(nonEmpty, fields);
  if (found) return { label, tables: nonEmpty, ...found };
  // 見出しが見つからないときは、いちばん大きい表の1行目を見出しとして、列の対応を選んでもらう
  const tableIndex = nonEmpty.reduce((best, t, i) => (t.length > nonEmpty[best].length ? i : best), 0);
  return { label, tables: nonEmpty, tableIndex, headerRow: 0, mapping: mapHeader(nonEmpty[tableIndex][0], fields) };
}

function SourceInput(props: {
  id: string;
  title: string;
  hint: string;
  accept: string;
  fields: FieldDef[];
  disabled?: boolean;
  disabledText?: string;
  loaded: Loaded | null;
  onLoaded: (l: Loaded | null) => void;
}) {
  const { id, title, hint, accept, fields, disabled, disabledText, loaded, onLoaded } = props;
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [inputKey, setInputKey] = useState(0);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      onLoaded(loadTables(`ファイル「${file.name}」`, await tablesFromFile(file), fields));
    } catch (e) {
      onLoaded(null);
      setError(e instanceof ReadError ? e.message : 'ファイルを読み込めませんでした。');
    }
  }

  function onPaste() {
    setError('');
    if (!paste.trim()) {
      setError('貼り付け欄が空です。サイトの表を選んでコピーし、貼り付けてください。');
      return;
    }
    try {
      onLoaded(loadTables('貼り付けた表', tablesFromPaste(paste), fields));
    } catch (e) {
      onLoaded(null);
      setError(e instanceof ReadError ? e.message : '貼り付けた内容を読み込めませんでした。');
    }
  }

  const header = loaded ? loaded.tables[loaded.tableIndex][loaded.headerRow] : [];
  const missing = loaded ? missingRequired(loaded.mapping, fields) : [];

  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <p className="muted">{hint}</p>
      {disabled ? (
        <p className="warn">{disabledText}</p>
      ) : (
        <>
          <label>
            ファイルで入れる
            <input key={inputKey} type="file" accept={accept} onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          <label>
            貼り付けて入れる（表を選んでコピーし、ここに貼り付け）
            <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="ここに貼り付け（Ctrl + V）" />
          </label>
          <button type="button" onClick={onPaste}>
            貼り付けた表を読む
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loaded && (
        <div className="loaded">
          <p className="done">
            {loaded.label}を読み込みました（見出しを含めて {loaded.tables[loaded.tableIndex].length - loaded.headerRow} 行）
          </p>
          <details open={missing.length > 0}>
            <summary>列の対応を確認・変更する</summary>
            <div className="mapping">
              {fields.map((f) => (
                <label key={f.key}>
                  {f.label}
                  {f.required ? '' : '（なくても可）'}
                  <select
                    aria-label={`${title}：${f.label}の列`}
                    value={loaded.mapping[f.key] ?? -1}
                    onChange={(e) => onLoaded({ ...loaded, mapping: { ...loaded.mapping, [f.key]: Number(e.target.value) } })}
                  >
                    <option value={-1}>（なし）</option>
                    {header.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `${i + 1}列目`}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </details>
          {missing.length > 0 && (
            <p className="error" role="alert">
              「{missing.join('」「')}」の列が見つかりません。上の「列の対応」で選んでください。
            </p>
          )}
          <button
            type="button"
            className="sub"
            onClick={() => {
              onLoaded(null);
              setPaste('');
              setInputKey((k) => k + 1);
            }}
          >
            入れ直す
          </button>
        </div>
      )}
    </section>
  );
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

export default function App() {
  const [loggedOut, setLoggedOut] = useState(false);
  const [apps, setApps] = useState<Loaded | null>(null);
  const [emps, setEmps] = useState<Loaded | null>(null);
  const [copied, setCopied] = useState('');

  const result = useMemo(() => {
    if (!apps || !emps) return null;
    if (missingRequired(apps.mapping, APPLICATION_FIELDS).length || missingRequired(emps.mapping, EMPLOYEE_FIELDS).length) return null;
    const applications = toApplications(apps.tables[apps.tableIndex], apps.headerRow, apps.mapping);
    const employees = toEmployees(emps.tables[emps.tableIndex], emps.headerRow, emps.mapping);
    const useMember = emps.mapping.member >= 0;
    return { rows: matchRows(applications, employees, useMember), useMember, employeeCount: employees.length };
  }, [apps, emps]);

  const problems = result ? result.rows.filter((r) => r.notes.length > 0).length : 0;

  function download() {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([toCsv(result.rows)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `福利厚生転記_${today()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(toTsv(result.rows));
      setCopied('コピーしました。Excel の貼り付けたい場所（A列）を選んで貼り付けてください。');
    } catch {
      setCopied('コピーできませんでした。ファイルのダウンロードを使ってください。');
    }
  }

  return (
    <div className="page">
      <header className="header">
        <a className="back" href="/">
          ← ポータルに戻る
        </a>
        <h1>🧾 福利厚生web転記補助アプリ</h1>
      </header>
      <p className="notice">入れたファイル・貼り付けた内容は、このブラウザの中だけで読み、どこにも送りません。保存もしません（画面を閉じると消えます）。</p>
      <main className="main">
        <section className="card wide" aria-labelledby="steps-title">
          <h2 id="steps-title">使い方（作業の手順）</h2>
          <ol className="steps">
            <li>
              <b>① サイトにログイン</b>：ベネフィット・ステーションを開き、担当者本人の ID でログインします。
              <span className="muted">（このアプリはサイトに接続しません。ID・パスワードもここには入れません）</span>
            </li>
            <li>
              <b>② 情報を取り出す</b>：トップ → ログイン → 「利用履歴」→「申込一覧」を開きます。
              書き出し（CSV など）があればファイルを保存、なければ表を選んでコピーします。
              <br />
              取る項目：申込日、会員番号、氏名、メニュー名、補助金額
            </li>
            <li>
              <b>③ ログアウト</b>：サイトからログアウトし、下の確認欄にチェックを入れます。
            </li>
            <li>
              <b>④ アプリに入れる</b>：「申込一覧」と「職員一覧（Excel）」を入れると、会員番号で職員番号・所属と突き合わせ、Excel 用のファイルを作ります。
            </li>
          </ol>
          <label className="check">
            <input type="checkbox" checked={loggedOut} onChange={(e) => setLoggedOut(e.target.checked)} />
            サイトからログアウトしました
          </label>
        </section>

        <SourceInput
          id="apps"
          title="申込一覧を入れる"
          hint="サイトから書き出したファイル（CSV・保存したページ・Excel）か、画面の表をコピーしたものを入れます。PDF の場合は、PDF を開いて表をコピーし、貼り付けてください。"
          accept=".csv,.txt,.tsv,.html,.htm,.mhtml,.mht,.xlsx,.pdf"
          fields={APPLICATION_FIELDS}
          disabled={!loggedOut}
          disabledText="先に、サイトからログアウトして「サイトからログアウトしました」にチェックを入れてください。"
          loaded={apps}
          onLoaded={setApps}
        />
        <SourceInput
          id="emps"
          title="職員一覧を入れる"
          hint="職員一覧の Excel ファイル（.xlsx）か CSV を入れます。表をコピーして貼り付けても使えます。会員番号の列があればそれで、なければ職員番号で突き合わせます。"
          accept=".xlsx,.csv,.txt,.tsv"
          fields={EMPLOYEE_FIELDS}
          loaded={emps}
          onLoaded={setEmps}
        />

        <section className="card wide" aria-labelledby="result-title">
          <h2 id="result-title">結果（Excel に転記する内容）</h2>
          {!result ? (
            <p className="muted">「申込一覧」と「職員一覧」の両方を入れると、ここに結果が出ます。</p>
          ) : (
            <>
              <p className="summary">
                申込 {result.rows.length} 件（職員一覧と一致 {result.rows.filter((r) => r.matched).length} 件）。
                突き合わせ：{result.useMember ? '職員一覧の「会員番号」の列' : '会員番号＝職員番号'}
              </p>
              {problems > 0 && (
                <p className="warn" role="alert">
                  確認が必要な行が {problems} 件あります（黄色の行）。職員一覧やサイトの情報を確認してください。
                </p>
              )}
              <div className="actions">
                <button type="button" onClick={download} disabled={!result.rows.length}>
                  Excel 用のファイルをダウンロード（CSV）
                </button>
                <button type="button" className="sub" onClick={copy} disabled={!result.rows.length}>
                  表をコピー（Excel に貼り付け用・見出しなし）
                </button>
              </div>
              {copied && <p className="done">{copied}</p>}
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {OUTPUT_HEADERS.map((h, i) => (
                        <th key={h}>
                          {String.fromCharCode(65 + i)}列 {h}
                        </th>
                      ))}
                      <th>確認</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((r, i) => (
                      <tr key={i} className={r.notes.length ? 'ng' : undefined}>
                        <td>{r.staff}</td>
                        <td>{r.name}</td>
                        <td>{r.dept}</td>
                        <td>{r.date}</td>
                        <td>{r.menu}</td>
                        <td className="num">{r.amount === null ? '' : r.amount.toLocaleString('ja-JP')}</td>
                        <td>{r.notes.join('／')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
