import { useState, type FormEvent } from 'react';
import {
  ACCESS_OPTIONS,
  CHANGE_KINDS,
  EMPTY_UPDATE,
  OTHER_APP,
  buildUpdateMembersNotice,
  buildUpdateRequest,
  changesToRestricted,
  splitAppPath,
  updateRoleFor,
  validateUpdate,
  type ChangeKind,
  type UpdateRequest,
} from './updateRequest';
import { parseMembers, type AccessOption } from '../create/requirements';
import { BrandBar } from '../components/BrandBar';
import { portalApps, type AppEntry } from '../data/apps';
import { acceptSampleWith } from '../lib/sampleInput';
import { loadSettings, mailtoUrl, outlookComposeUrl } from '../lib/settings';

const LINKS = {
  claudeCode: 'https://claude.ai/code',
  repo: 'https://github.com/Midac-Holdings/citizen-dev-platform',
  myPulls: 'https://github.com/Midac-Holdings/citizen-dev-platform/pulls/@me',
};

const DRAFT_KEY = 'portal.update.draft.v2';
/** 公開前のテストで保存された下書き。残っていると、サンプル（薄い字）の代わりに表示されるので消す */
const OLD_DRAFT_KEY = 'portal.update.draft';

function loadDraft(): UpdateRequest {
  try {
    localStorage.removeItem(OLD_DRAFT_KEY);
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return EMPTY_UPDATE;
    const d = { ...EMPTY_UPDATE, ...(JSON.parse(raw) as Partial<UpdateRequest>) };
    return { ...d, kinds: Array.isArray(d.kinds) ? d.kinds.filter((k) => (CHANGE_KINDS as readonly string[]).includes(k)) : [] };
  } catch {
    return EMPTY_UPDATE;
  }
}

function saveDraft(u: UpdateRequest) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(u));
  } catch {
    // 保存できなくても入力は続けられる
  }
}

const STEPS = [
  ['アップデートの申請書を書く', 'このページで、変えるアプリ・変える機能・期待効果を入力し、「Claude Code への依頼文を作る」を押します。管理台帳（Excel）にも同じ内容を記入してください。'],
  ['Claude Code に貼る', '依頼文をコピーし、「Claude Code を開く」から Claude Code に貼り付けます。Claude Code が今のアプリを読み、変え方を説明してから作業します。'],
  ['部内テスト用の URL が届く', '変更が終わると、Claude Code から「部内テスト用の URL ができました」と URL が届きます。公開中のアプリは、承認されるまで今のまま使えます。'],
  ['直したいところを伝える', '部内で試して、直したいところを Claude Code にチャットで伝えます。何度でも直せます。'],
  ['テストを確定して申請する', '問題がなければ「テスト確定。これでいいです」とチャットします。Claude Code が出す申請フォームの URL を開き、部内テストの結果を書いて「AI担当に申請する」を押します。'],
  ['新しい版を公開', 'AI担当が確認して承認すると、公開中のアプリが新しい版に置き換わります。'],
] as const;

/** 一覧に出すアプリ（部署コード・英字名がわかるもの） */
function selectableApps(apps: readonly AppEntry[]) {
  return apps
    .map((a) => ({ app: a, path: splitAppPath(a.path) }))
    .filter((x): x is { app: AppEntry; path: { dept: string; slug: string } } => x.path !== null)
    .sort((a, b) => a.app.name.localeCompare(b.app.name, 'ja'));
}

export default function UpdatePage({ apps = portalApps }: { apps?: readonly AppEntry[] }) {
  const [form, setForm] = useState<UpdateRequest>(loadDraft);
  const [errors, setErrors] = useState<ReturnType<typeof validateUpdate>>({});
  const [request, setRequest] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeCopied, setNoticeCopied] = useState(false);
  const [noticeTo, setNoticeTo] = useState<string | null>(null);
  const choices = selectableApps(apps);

  function apply(next: UpdateRequest) {
    setForm(next);
    saveDraft(next);
    setRequest(null);
    setCopied(false);
    setNotice(null);
    setNoticeCopied(false);
  }

  function update<K extends keyof UpdateRequest>(key: K, value: UpdateRequest[K]) {
    apply({ ...form, [key]: value });
  }

  /** 空欄で Tab キーを押すと、例をそのまま入れる（メールアドレスの欄は、架空の例が入ると困るので除く） */
  const acceptSample = (key: 'appName' | 'dept' | 'slug' | 'feature' | 'change' | 'reason' | 'accessDetail' | 'effect' | 'hoursPerMonth') =>
    acceptSampleWith((s) => update(key, s));

  /** 対象アプリを選ぶ（一覧のアプリなら、名前・部署コード・英字名を自動で入れる） */
  function selectTarget(target: string) {
    const found = choices.find((c) => c.app.id === target);
    if (found) apply({ ...form, target, appName: found.app.name, dept: found.path.dept, slug: found.path.slug });
    else apply({ ...form, target, ...(target === OTHER_APP && form.target !== OTHER_APP ? { appName: '', dept: '', slug: '' } : {}) });
  }

  function toggleKind(kind: ChangeKind, on: boolean) {
    update('kinds', CHANGE_KINDS.filter((k) => (k === kind ? on : form.kinds.includes(k))));
  }

  function clearAll() {
    if (!window.confirm('入力した内容をすべて消して、新しく書き始めますか？')) return;
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // 消せなくても画面はリセットする
    }
    setForm(EMPTY_UPDATE);
    setErrors({});
    setRequest(null);
    setCopied(false);
    setNotice(null);
    setNoticeCopied(false);
  }

  const hasInput = JSON.stringify(form) !== JSON.stringify(EMPTY_UPDATE);

  function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateUpdate(form);
    setErrors(found);
    const ok = Object.keys(found).length === 0;
    const restricted = ok && changesToRestricted(form);
    setRequest(ok ? buildUpdateRequest(form) : null);
    setNotice(restricted ? buildUpdateMembersNotice(form) : null);
    if (restricted && noticeTo === null) loadSettings().then((s) => setNoticeTo(s?.membersNoticeTo ?? ''));
    setCopied(false);
    setNoticeCopied(false);
  }

  async function copyText(text: string | null, done: (v: boolean) => void) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      done(true);
    } catch {
      done(false);
    }
  }

  const memberCount = parseMembers(form.members).emails.length;
  const noticeSubject = `【利用者変更のお願い】${form.appName.trim()}`;
  const field = (key: keyof UpdateRequest) => (errors[key] ? <p className="field-error" role="alert">{errors[key]}</p> : null);

  return (
    <div className="page">
      <BrandBar />
      <header className="hero">
        <div className="hero__inner">
          <a className="hero__back" href="/">← アプリ一覧に戻る</a>
          <h1 className="hero__title">↻ 既存アプリをアップデートする</h1>
          <p className="hero__lead">公開中のアプリに機能を足したり、使い勝手を直したりする申請ができます。</p>
        </div>
      </header>

      <main className="main create">
        <section className="create-card" aria-label="アップデートの流れ">
          <h2>アップデートの流れ</h2>
          <ol className="steps">
            {STEPS.map(([title, text]) => (
              <li key={title}>
                <strong>{title}</strong>
                <span>{text}</span>
              </li>
            ))}
          </ol>
        </section>

        <form className="create-card" aria-label="アップデートの申請内容" onSubmit={submit} noValidate>
          <h2>1. アップデートの内容を書く</h2>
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
            ① アップデートするアプリ
            <select value={form.target} onChange={(e) => selectTarget(e.target.value)}>
              <option value="">選んでください</option>
              {choices.map(({ app }) => (
                <option key={app.id} value={app.id}>
                  {app.name}（{app.path}）
                </option>
              ))}
              <option value={OTHER_APP}>一覧にないアプリ（準備中など）</option>
            </select>
          </label>
          {field('target')}
          {form.target === OTHER_APP && (
            <>
              <label>
                アプリ名
                <input value={form.appName} onKeyDown={acceptSample('appName')} onChange={(e) => update('appName', e.target.value)} placeholder="例：会議室予約" />
              </label>
              {field('appName')}
              <div className="two">
                <label>
                  部署コード（URL の1つ目）
                  <input value={form.dept} onKeyDown={acceptSample('dept')} onChange={(e) => update('dept', e.target.value.trim().toLowerCase())} placeholder="例：bm" />
                </label>
                <label>
                  アプリの英字名（URL の2つ目）
                  <input value={form.slug} onKeyDown={acceptSample('slug')} onChange={(e) => update('slug', e.target.value.trim().toLowerCase())} placeholder="例：meeting-room" />
                </label>
              </div>
              {field('dept')}
              {field('slug')}
            </>
          )}
          {form.dept && form.slug && <p className="hint">対象：/{form.dept}/{form.slug}/（フォルダ apps/{form.dept}/{form.slug}/）</p>}

          <div className="radios" role="group" aria-label="変更の種類">
            <span className="radios__label">変更の種類（複数選べます）</span>
            {CHANGE_KINDS.map((k) => (
              <label key={k} className="check">
                <input type="checkbox" checked={form.kinds.includes(k)} onChange={(e) => toggleKind(k, e.target.checked)} />
                {k}
              </label>
            ))}
          </div>
          {field('kinds')}

          <label>
            ② 変える機能（どの画面・どの機能か）
            <textarea rows={2} value={form.feature} onKeyDown={acceptSample('feature')} onChange={(e) => update('feature', e.target.value)} placeholder="例：備品申請のトップページに「自分が承認するもの」の欄を追加" />
          </label>
          {field('feature')}
          <label>
            ② どう変えたいか
            <textarea rows={3} value={form.change} onKeyDown={acceptSample('change')} onChange={(e) => update('change', e.target.value)} placeholder="例：自分に承認権限がある申請が一覧に出て、申請内容を見て、承認・差し戻し（理由欄）・却下ができるようにする" />
          </label>
          {field('change')}
          <label>
            変える理由・今困っていること（任意）
            <textarea rows={2} value={form.reason} onKeyDown={acceptSample('reason')} onChange={(e) => update('reason', e.target.value)} placeholder="例：「自分が申請中」の欄しかなく、承認する人が、自分あての申請に気づきにくい" />
          </label>

          <fieldset>
            <legend>③ 利用できる人</legend>
            <div className="radios">
              <label className="radio">
                <input type="radio" name="accessChange" checked={!form.accessChange} onChange={() => update('accessChange', false)} />
                変えない（今の利用者のまま）
              </label>
              <label className="radio">
                <input type="radio" name="accessChange" checked={form.accessChange} onChange={() => update('accessChange', true)} />
                変える
              </label>
            </div>
            {form.accessChange && (
              <>
                <div className="radios" role="radiogroup" aria-label="変更後の利用可能ユーザー">
                  <span className="radios__label">変更後の利用可能ユーザー</span>
                  {ACCESS_OPTIONS.map((o) => (
                    <label key={o} className="radio">
                      <input type="radio" name="access" checked={form.access === o} onChange={() => update('access', o as AccessOption)} />
                      {o}
                    </label>
                  ))}
                </div>
                {form.access !== '全社員' && (
                  <>
                    <label>
                      対象（部署名・グループ・役職など）
                      <input value={form.accessDetail} onKeyDown={acceptSample('accessDetail')} onChange={(e) => update('accessDetail', e.target.value)} placeholder="例：BM部の全員" />
                    </label>
                    {field('accessDetail')}
                    <label>
                      変更後の利用者のメールアドレス（カンマ区切り。全員分）
                      <textarea rows={3} value={form.members} onChange={(e) => update('members', e.target.value)} placeholder="例：yamada@midac.jp, sato@midac.jp" />
                    </label>
                    <p className="hint">
                      {memberCount > 0 ? `${memberCount}人。` : ''}
                      このメールアドレスは Claude Code への依頼文には入らず、AI担当への連絡文にだけ入ります（公開されないように）。
                    </p>
                    {field('members')}
                  </>
                )}
              </>
            )}
          </fieldset>

          <label>
            ④ 期待効果（楽になる業務・減る手間）
            <textarea rows={2} value={form.effect} onKeyDown={acceptSample('effect')} onChange={(e) => update('effect', e.target.value)} placeholder="例：申請から承認までがアプリの中で済み（ワークフロー化）、承認の確認の手間が減る" />
          </label>
          {field('effect')}
          <label>
            ⑤ アップデートで新たに削減が期待される時間（時間/月）
            <input type="number" min={0} step={0.5} inputMode="decimal" value={form.hoursPerMonth} onKeyDown={acceptSample('hoursPerMonth')} onChange={(e) => update('hoursPerMonth', e.target.value)} placeholder="例：3" />
          </label>
          <p className="hint">今のアプリで減っている時間に、上乗せされる分を書いてください。</p>
          {field('hoursPerMonth')}

          <button type="submit" className="primary">Claude Code への依頼文を作る</button>
        </form>

        {request && (
          <section className="create-card" aria-label="Claude Code への依頼文">
            <h2>2. Claude Code に依頼する</h2>
            <p className="hint">下の依頼文をコピーし、Claude Code（このリポジトリを選んだ状態）に貼り付けてください。</p>
            <textarea className="request" rows={16} readOnly value={request} aria-label="依頼文" />
            <div className="actions">
              <button type="button" className="primary" onClick={() => copyText(request, setCopied)}>
                依頼文をコピー
              </button>
              <a className="button-link" href={LINKS.claudeCode} target="_blank" rel="noopener noreferrer">
                Claude Code を開く
              </a>
            </div>
            {copied && <p className="done" role="status">コピーしました</p>}
          </section>
        )}

        {request && notice && (
          <section className="create-card" aria-label="AI担当への連絡">
            <h2>3. AI担当に利用者を伝える</h2>
            <p className="hint">
              利用できる人を変えるので、AI担当が利用者を登録し直します（ロール：{updateRoleFor(form)}）。下の連絡文を、
              「Outlook で開く」から AI担当にメールで送ってください。メールアドレスが入っているので、<strong>Claude Code や GitHub には貼らないでください</strong>。
            </p>
            <textarea className="request" rows={10} readOnly value={notice} aria-label="AI担当への連絡文" />
            {noticeTo && <p className="hint">宛先：{noticeTo.split(',').join('、')}</p>}
            <div className="actions">
              <a className="primary" href={outlookComposeUrl(noticeTo ?? '', noticeSubject, notice)} target="_blank" rel="noopener noreferrer">
                Outlook で開く
              </a>
              <a className="button-link" href={mailtoUrl(noticeTo ?? '', noticeSubject, notice)}>
                メールアプリで開く
              </a>
              <button type="button" className="button-link" onClick={() => copyText(notice, setNoticeCopied)}>
                連絡文をコピー
              </button>
            </div>
            {noticeCopied && <p className="done" role="status">コピーしました</p>}
          </section>
        )}

        <section className="create-card" aria-label="リンク">
          <h2>リンク</h2>
          <ul className="links">
            <li><a href="/create/">新しいアプリを作る</a></li>
            <li><a href="/submit/">アプリを申請する（部内テストが終わったら）</a></li>
            <li><a href={LINKS.myPulls} target="_blank" rel="noopener noreferrer">自分が出した PR の一覧（部内テスト・承認の状況）</a></li>
            <li><a href={LINKS.repo} target="_blank" rel="noopener noreferrer">GitHub のリポジトリ（市民開発基盤APP）</a></li>
          </ul>
        </section>
      </main>
    </div>
  );
}
