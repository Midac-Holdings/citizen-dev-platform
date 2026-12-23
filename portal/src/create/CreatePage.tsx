import { useEffect, useState, type FormEvent } from 'react';
import {
  ACCESS_OPTIONS,
  EMPTY,
  LOGIN_ACCOUNTS,
  WEB_METHODS,
  needsManualLogin,
  buildMembersNotice,
  buildRequest,
  isRestricted,
  migrateDraft,
  parseMembers,
  readFromHosts,
  roleFor,
  validate,
  type AccessOption,
  type Requirements,
  type LoginAccount,
  type WebMethod,
} from './requirements';
import { BrandBar } from '../components/BrandBar';
import { acceptSampleWith } from '../lib/sampleInput';
import { loadSettings, mailtoUrl, outlookComposeUrl } from '../lib/settings';

const LINKS = {
  claudeCode: 'https://claude.ai/code',
  repo: 'https://github.com/Midac-Holdings/citizen-dev-platform',
  myPulls: 'https://github.com/Midac-Holdings/citizen-dev-platform/pulls/@me',
};

const DRAFT_KEY = 'portal.create.draft';

function loadDraft(): Requirements {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? migrateDraft({ ...EMPTY, ...(JSON.parse(raw) as Partial<Requirements>) }) : EMPTY;
  } catch {
    return EMPTY;
  }
}

function saveDraft(r: Requirements) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(r));
  } catch {
    // 保存できなくても入力は続けられる
  }
}

function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // 消せなくても画面は使える
  }
}

/** 例をそのまま入れられる欄（メールアドレス・URL の欄は、架空の例が入ると困るので除く） */
const SAMPLE_FIELDS = ['appName', 'summary', 'accessDetail', 'currentWork', 'hoursPerMonth', 'dept', 'slug', 'pages', 'items', 'linkKey', 'output'] as const;
type SampleField = (typeof SAMPLE_FIELDS)[number];

const STEPS = [
  ['申請書を書く', 'このページで ①〜⑤ を入力し、「Claude Code への依頼文を作る」を押します。利用者を限るアプリは、利用者のメールアドレスも入れ、できた連絡文を AI担当に送ります。管理台帳（Excel）にも同じ内容を記入してください。'],
  ['Claude Code に貼る', '依頼文をコピーし、「Claude Code を開く」から Claude Code に貼り付けます。Claude Code がアプリを作り始めます。'],
  ['部内テスト用の URL が届く', 'できあがると、Claude Code から「部内テスト用の URL ができました」と URL が届きます。この時点では、まだ AI担当への申請にはなりません。試す人は、事前に AI担当へ招待を依頼してください。'],
  ['直したいところを伝える', '部内で試して、直したいところを Claude Code にチャットで伝えます。「変更しました」と返ってきたら、同じ URL で確認できます。何度でも直せます。'],
  ['テストを確定して申請する', '問題がなければ「テスト確定。これでいいです」とチャットします。Claude Code が申請フォームの URL を出すので、開いて部内テストの結果を書き、「AI担当に申請する」を押すと、AI担当に申請が届きます。'],
  ['公開', 'AI担当が確認して承認すると、自動で公開され、このポータルにカードが並びます。'],
] as const;

export default function CreatePage() {
  const [form, setForm] = useState<Requirements>(loadDraft);
  const [errors, setErrors] = useState<ReturnType<typeof validate>>({});
  const [request, setRequest] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeCopied, setNoticeCopied] = useState(false);
  /** 連絡文を Outlook・メールアプリで開いた */
  const [noticeOpened, setNoticeOpened] = useState(false);
  /** 利用者登録の連絡先（管理画面で設定。連絡文ができたときに読み込む） */
  const [noticeTo, setNoticeTo] = useState<string | null>(null);

  function update<K extends keyof Requirements>(key: K, value: Requirements[K]) {
    const next = { ...form, [key]: value };
    setForm(next);
    saveDraft(next);
    setRequest(null);
    setCopied(false);
    setNotice(null);
    setNoticeCopied(false);
    setNoticeOpened(false);
  }

  /** 空欄で Tab キーを押すと、例をそのまま入れる */
  const acceptSample = (key: SampleField) => acceptSampleWith((s) => update(key, key === 'dept' || key === 'slug' ? s.toLowerCase() : s));

  /** 入力をすべて消して、新しく書き始める（保存していた下書きも消す） */
  function clearAll() {
    if (!window.confirm('入力した内容をすべて消して、新しく書き始めますか？')) return;
    clearDraft();
    setForm(EMPTY);
    setErrors({});
    setRequest(null);
    setCopied(false);
    setNotice(null);
    setNoticeCopied(false);
    setNoticeOpened(false);
  }

  const hasInput = JSON.stringify(form) !== JSON.stringify(EMPTY);

  function submit(e: FormEvent) {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    const ok = Object.keys(found).length === 0;
    setRequest(ok ? buildRequest(form) : null);
    setNotice(ok && isRestricted(form) ? buildMembersNotice(form) : null);
    if (ok && isRestricted(form) && noticeTo === null) loadSettings().then((s) => setNoticeTo(s?.membersNoticeTo ?? ''));
    setCopied(false);
    setNoticeCopied(false);
    setNoticeOpened(false);
  }

  async function copy() {
    if (!request) return;
    try {
      await navigator.clipboard.writeText(request);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function copyNotice() {
    if (!notice) return;
    try {
      await navigator.clipboard.writeText(notice);
      setNoticeCopied(true);
    } catch {
      setNoticeCopied(false);
    }
  }

  // 依頼文をコピーし、（利用者を限るアプリなら）連絡文も渡したら、保存していた下書きを消す。
  // 次に開いたときは空から始まり、薄い字の例が見える。今の画面の内容は残り、書き直せばまた保存される
  const finished = copied && (!notice || noticeCopied || noticeOpened);
  useEffect(() => {
    if (finished) clearDraft();
  }, [finished]);

  const memberCount = parseMembers(form.members).emails.length;
  const noticeSubject = `【利用者登録のお願い】${form.appName.trim()}`;

  const field = (key: keyof Requirements) => (errors[key] ? <p className="field-error" role="alert">{errors[key]}</p> : null);

  return (
    <div className="page">
      <BrandBar />
      <header className="hero">
        <div className="hero__inner">
          <a className="hero__back" href="/">← アプリ一覧に戻る</a>
          <h1 className="hero__title">＋ アプリを作る</h1>
          <p className="hero__lead">業務を楽にするアプリを、Claude Code で作って申請できます。</p>
        </div>
      </header>

      <main className="main create">
        <section className="create-card" aria-label="作り方の流れ">
          <h2>作り方の流れ</h2>
          <ol className="steps">
            {STEPS.map(([title, text]) => (
              <li key={title}>
                <strong>{title}</strong>
                <span>{text}</span>
              </li>
            ))}
          </ol>
        </section>

        <form className="create-card" aria-label="申請内容" onSubmit={submit} noValidate>
          <h2>1. 申請内容を書く</h2>
          {hasInput && (
            <div className="draft-bar">
              <span className="hint">前回の入力の続きです（この端末に自動で保存されています）。</span>
              <button type="button" className="button-link small" onClick={clearAll}>
                入力をすべて消す
              </button>
            </div>
          )}
          <p className="hint">ヒント：空欄で <kbd>Tab</kbd> キーを押すと、薄い字の例がそのまま入ります（そこから書き直せます。もう一度 <kbd>Tab</kbd> で次の欄へ）。</p>
          <label>
            ① アプリ名
            <input value={form.appName} onKeyDown={acceptSample('appName')} onChange={(e) => update('appName', e.target.value)} placeholder="例：会議室予約" />
          </label>
          {field('appName')}
          <label>
            ② 機能概要
            <textarea rows={3} value={form.summary} onKeyDown={acceptSample('summary')} onChange={(e) => update('summary', e.target.value)} placeholder="例：会議室の空き状況を一覧で見て、予約・取消ができる" />
          </label>
          {field('summary')}
          <fieldset>
            <legend>③ 利用可能ユーザー</legend>
            <div className="radios">
              {ACCESS_OPTIONS.map((o) => (
                <label key={o} className="radio">
                  <input type="radio" name="access" checked={form.access === o} onChange={() => update('access', o as AccessOption)} />
                  {o}
                </label>
              ))}
            </div>
            {form.access !== '全社員' && (
              <label>
                対象（部署名・グループ・役職など）
                <input value={form.accessDetail} onKeyDown={acceptSample('accessDetail')} onChange={(e) => update('accessDetail', e.target.value)} placeholder="例：BM部の全員" />
              </label>
            )}
          </fieldset>
          {field('accessDetail')}
          {isRestricted(form) && (
            <>
              <label>
                利用者のメールアドレス（カンマ区切り。関係会社などドメインが違っても可）
                <textarea
                  rows={3}
                  value={form.members}
                  onChange={(e) => update('members', e.target.value)}
                  placeholder="例：yamada@midac.jp, sato@midac.jp, suzuki@example-kanren.co.jp"
                />
              </label>
              <p className="hint">
                {memberCount > 0 ? `${memberCount}人。` : ''}
                サインインに使うメールアドレスを、フルで書いてください。このメールアドレスは Claude Code への依頼文には入らず、
                AI担当への連絡文にだけ入ります（公開されないように）。
              </p>
              {field('members')}
            </>
          )}
          <label>
            ④ 削減される既存業務
            <textarea rows={2} value={form.currentWork} onKeyDown={acceptSample('currentWork')} onChange={(e) => update('currentWork', e.target.value)} placeholder="例：Excel の予約表への手入力と、空き状況の電話での問い合わせ" />
          </label>
          {field('currentWork')}
          <label>
            ⑤ 削減が期待される時間（時間/月）
            <input type="number" min={0} step={0.5} inputMode="decimal" value={form.hoursPerMonth} onKeyDown={acceptSample('hoursPerMonth')} onChange={(e) => update('hoursPerMonth', e.target.value)} placeholder="例：10" />
          </label>
          {field('hoursPerMonth')}

          <fieldset>
            <legend>Web サイトの情報を使う（任意）</legend>
            <label className="check">
              <input type="checkbox" checked={form.useWeb} onChange={(e) => update('useWeb', e.target.checked)} />
              会社HP・取引先・福利厚生サイトなど、Web サイトの情報を使うアプリ
            </label>
            {form.useWeb && (
              <>
                <label>
                  情報を取るサイト（トップページの URL）
                  <input value={form.siteUrl} onChange={(e) => update('siteUrl', e.target.value.trim())} placeholder="例：https://www.example.co.jp/" inputMode="url" />
                </label>
                {field('siteUrl')}
                <div className="radios" role="radiogroup" aria-label="ログイン">
                  <span className="radios__label">そのサイトを見るのに、ログインが必要ですか？</span>
                  <label className="radio">
                    <input type="radio" name="login" checked={form.login === 'no'} onChange={() => update('login', 'no')} />
                    不要（だれでも見られるページ）
                  </label>
                  <label className="radio">
                    <input type="radio" name="login" checked={form.login === 'yes'} onChange={() => update('login', 'yes')} />
                    必要（ID・パスワードで入る会員サイトなど）
                  </label>
                </div>
                {field('login')}
                {form.login === 'no' && (
                  <p className="hint">アプリが直接そのサイトを読みます（読むだけなら AI担当への申請は不要。読むサイト：{readFromHosts(form).hosts.join('、') || '—'}）。</p>
                )}
                {form.login === 'yes' && (
                  <>
                    <p className="hint">
                      ログインが必要なサイトは、アプリから直接は読めません（ID・パスワードをアプリに持たせられないため）。担当者がログインして取り出した情報を、アプリに入れる方法を選んでください。
                    </p>
                    <div className="radios" role="group" aria-label="情報をアプリに入れる方法">
                      <span className="radios__label">情報をアプリに入れる方法（複数選べます）</span>
                      {(Object.keys(WEB_METHODS) as WebMethod[]).map((k) => (
                        <label key={k} className="check">
                          <input
                            type="checkbox"
                            checked={form.webMethods.includes(k)}
                            onChange={(e) =>
                              update('webMethods', (Object.keys(WEB_METHODS) as WebMethod[]).filter((m) => (m === k ? e.target.checked : form.webMethods.includes(m))))
                            }
                          />
                          {WEB_METHODS[k]}
                        </label>
                      ))}
                    </div>
                    <p className="hint">例：CSV で書き出せる画面は「書き出したファイル」、書き出せない画面は「表のコピー」。公式のデータ提供が始まるまでの間は、ほかの方法も選んでおけます。</p>
                    {field('webMethods')}
                    {form.webMethods.includes('official') && (
                      <p className="hint">サービス会社（契約窓口）に、法人向けの利用データの提供を依頼してください。受け取り方は AI担当と相談します。形式がわかるまでは、架空のデータで作ります。</p>
                    )}
                    {needsManualLogin(form) && (
                      <>
                        <div className="radios" role="radiogroup" aria-label="ログインする ID">
                          <span className="radios__label">だれの ID でログインしますか？</span>
                          {(Object.keys(LOGIN_ACCOUNTS) as LoginAccount[]).map((k) => (
                            <label key={k} className="radio">
                              <input type="radio" name="loginAccount" checked={form.loginAccount === k} onChange={() => update('loginAccount', k)} />
                              {LOGIN_ACCOUNTS[k]}
                            </label>
                          ))}
                        </div>
                        {field('loginAccount')}
                        <label>
                          アプリが直接読む公開ページ（任意。同じサイトでログインなしで見られるページ）
                          <textarea rows={2} value={form.publicPages} onChange={(e) => update('publicPages', e.target.value)} placeholder="例：https://www.example.co.jp/menu/" />
                        </label>
                        {field('publicPages')}
                      </>
                    )}
                  </>
                )}
                <label>
                  情報があるページ（URL、またはトップからのたどり方）
                  <textarea
                    rows={3}
                    value={form.pages}
                    onKeyDown={acceptSample('pages')} onChange={(e) => update('pages', e.target.value)}
                    placeholder={'例：トップ → ログイン → 「利用履歴」→「申込一覧」\nhttps://www.example.co.jp/member/history'}
                  />
                </label>
                {field('pages')}
                <label>
                  取る項目
                  <textarea rows={2} value={form.items} onKeyDown={acceptSample('items')} onChange={(e) => update('items', e.target.value)} placeholder="例：申込日、会員番号、氏名、メニュー名、補助金額" />
                </label>
                {field('items')}
                <label>
                  職員・社内のデータとの紐づけ方（任意）
                  <textarea rows={2} value={form.linkKey} onKeyDown={acceptSample('linkKey')} onChange={(e) => update('linkKey', e.target.value)} placeholder="例：会員番号で、職員一覧（Excel）の職員番号・所属と突き合わせる" />
                </label>
                <label>
                  Excel への書き出し方（任意）
                  <textarea
                    rows={2}
                    value={form.output}
                    onKeyDown={acceptSample('output')} onChange={(e) => update('output', e.target.value)}
                    placeholder="例：1行1件。A列 職員番号、B列 氏名、C列 所属、D列 申込日、E列 メニュー名、F列 補助金額"
                  />
                </label>
                <label className="check">
                  <input type="checkbox" checked={form.personalInfo} onChange={(e) => update('personalInfo', e.target.checked)} />
                  職員などの個人情報（氏名・利用状況など）を扱う
                </label>
                {form.personalInfo && (
                  <p className="hint">テスト・部内テストは架空のデータで行い、実データを使う前に AI担当に相談してください。データは利用者のブラウザの中だけに置かれ、どこにも送られません。</p>
                )}
                <p className="hint">見本のファイル（個人情報を消したもの）があれば、Claude Code のチャットで渡せます。</p>
                <div className="confirms">
                  <span className="radios__label">確認</span>
                  <label className="check">
                    <input type="checkbox" checked={form.termsChecked} onChange={(e) => update('termsChecked', e.target.checked)} />
                    サイトの利用規約で、情報の読み取り・書き出し・社内での利用が禁止されていないことを確認した
                  </label>
                  {field('termsChecked')}
                  {needsManualLogin(form) && (
                    <>
                      <label className="check">
                        <input type="checkbox" checked={form.manualLogin} onChange={(e) => update('manualLogin', e.target.checked)} />
                        ログイン・情報の取り出し・ログアウトは担当者が自分で行う（アプリはサイトにログインしない。「ロボットではありません」などの確認を回避する自動操作はしない）
                      </label>
                      {field('manualLogin')}
                    </>
                  )}
                </div>
              </>
            )}
          </fieldset>
          {field('readFrom')}

          <div className="two">
            <label>
              部署コード（URL に使う）
              <input value={form.dept} onKeyDown={acceptSample('dept')} onChange={(e) => update('dept', e.target.value.trim().toLowerCase())} placeholder="例：bm" />
            </label>
            <label>
              アプリの英字名（URL に使う）
              <input value={form.slug} onKeyDown={acceptSample('slug')} onChange={(e) => update('slug', e.target.value.trim().toLowerCase())} placeholder="例：meeting-room" />
            </label>
          </div>
          {field('dept')}
          {field('slug')}
          {form.dept && form.slug && <p className="hint">公開後の URL：/{form.dept}/{form.slug}/</p>}

          <button type="submit" className="primary">Claude Code への依頼文を作る</button>
        </form>

        {request && (
          <section className="create-card" aria-label="Claude Code への依頼文">
            <h2>2. Claude Code に依頼する</h2>
            <p className="hint">下の依頼文をコピーし、Claude Code（このリポジトリを選んだ状態）に貼り付けてください。</p>
            <textarea className="request" rows={16} readOnly value={request} aria-label="依頼文" />
            <div className="actions">
              <button type="button" className="primary" onClick={copy}>
                依頼文をコピー
              </button>
              <a className="button-link" href={LINKS.claudeCode} target="_blank" rel="noopener noreferrer">
                Claude Code を開く
              </a>
            </div>
            {copied && <p className="done" role="status">コピーしました{finished && '（次にこのページを開くと、空の状態から始まります）'}</p>}
          </section>
        )}

        {request && notice && (
          <section className="create-card" aria-label="AI担当への連絡">
            <h2>3. AI担当に利用者を伝える</h2>
            <p className="hint">
              このアプリは利用者を限るので、AI担当が利用者を登録します（ロール：{roleFor(form)}）。下の連絡文を、
              「Outlook で開く」から AI担当にメールで送ってください（コピーして Teams で送っても構いません）。メールアドレスが入っているので、<strong>Claude Code や GitHub には貼らないでください</strong>。
            </p>
            <textarea className="request" rows={10} readOnly value={notice} aria-label="AI担当への連絡文" />
            {noticeTo && <p className="hint">宛先：{noticeTo.split(',').join('、')}</p>}
            <div className="actions">
              <a className="primary" href={outlookComposeUrl(noticeTo ?? '', noticeSubject, notice)} onClick={() => setNoticeOpened(true)} target="_blank" rel="noopener noreferrer">
                Outlook で開く
              </a>
              <a className="button-link" href={mailtoUrl(noticeTo ?? '', noticeSubject, notice)} onClick={() => setNoticeOpened(true)}>
                メールアプリで開く
              </a>
              <button type="button" className="button-link" onClick={copyNotice}>
                連絡文をコピー
              </button>
            </div>
            <p className="hint">「Outlook で開く」は、宛先・件名・本文が入った新しいメールを Outlook（ブラウザ）で開きます。内容を確認して送信してください。</p>
            {noticeCopied && <p className="done" role="status">コピーしました</p>}
          </section>
        )}

        <section className="create-card" aria-label="リンク">
          <h2>リンク</h2>
          <ul className="links">
            <li><a href={LINKS.repo} target="_blank" rel="noopener noreferrer">GitHub のリポジトリ（市民開発基盤APP）</a></li>
            <li><a href="/submit/">アプリを申請する（部内テストが終わったら）</a></li>
            <li><a href={LINKS.myPulls} target="_blank" rel="noopener noreferrer">自分が出した PR の一覧（部内テスト・承認の状況）</a></li>
          </ul>
        </section>
      </main>
    </div>
  );
}
