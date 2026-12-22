import { useEffect, useState, type FormEvent } from 'react';
import {
  DEFAULT_RULES,
  ROLES,
  describeRange,
  loadMembers,
  loadRules,
  membersToCsv,
  normalizeEmail,
  parseMembersCsv,
  parseRulesCsv,
  rulesToCsv,
  saveMembers,
  saveRules,
  type AuthorityRule,
  type Member,
  type Members,
  type Role,
} from './authority';
import {
  KINDS,
  createRequest,
  currentStep,
  decide,
  isMyTurn,
  loadRequests,
  resubmit,
  saveRequests,
  statusText,
  validate,
  yen,
  type Decision,
  type EquipmentRequest,
  type Kind,
} from './requests';

interface Me {
  email: string;
}
const ME_KEY = 'bm-equipment.me';

function loadMe(): Me {
  try {
    const raw = localStorage.getItem(ME_KEY);
    const me = raw ? (JSON.parse(raw) as Partial<Me>) : null;
    // 以前の版で自分で選んだ役職は使わない（グレードは名簿でだけ決まる）
    return { email: typeof me?.email === 'string' ? me.email : '' };
  } catch {
    return { email: '' };
  }
}
function saveMe(me: Me) {
  try {
    localStorage.setItem(ME_KEY, JSON.stringify(me));
  } catch {
    // 保存できない環境では画面上だけで保持する
  }
}

/** 名前とグレードは、管理者ページの名簿とメールアドレスの照合でだけ決まる（自己申告はできない） */
function findMember(me: Me, members: Members): Member | null {
  return (me.email.trim() && members[normalizeEmail(me.email)]) || null;
}

type Route = { page: 'home' } | { page: 'request'; id: string } | { page: 'admin' };

function parseHash(hash: string): Route {
  const m = /^#\/request\/([\w-]+)$/.exec(hash);
  if (m) return { page: 'request', id: m[1] };
  if (hash === '#/admin') return { page: 'admin' };
  return { page: 'home' };
}

export function requestUrl(id: string): string {
  return `${window.location.origin}${window.location.pathname}#/request/${id}`;
}

export function mailText(r: EquipmentRequest): string {
  const step = currentStep(r);
  return [
    `件名：【備品申請】承認のお願い（${r.item}）`,
    '',
    `${step ? `${step.role}様` : 'ご担当者様'}`,
    '備品申請が届いています。内容を確認し、次の画面から承認・差し戻し・却下をお願いします。',
    '',
    `申請日：${r.createdAt}`,
    `種類：${r.kind}`,
    `品名：${r.item}`,
    `数量：${r.quantity}`,
    `金額（合計）：${yen(r.amount)}`,
    `理由：${r.reason || '（なし）'}`,
    '',
    `承認画面：${requestUrl(r.id)}`,
  ].join('\n');
}

export default function App() {
  const [rules, setRules] = useState<AuthorityRule[]>(loadRules);
  const [members, setMembers] = useState<Members>(loadMembers);
  const [requests, setRequests] = useState<EquipmentRequest[]>(() => loadRequests(loadRules()));
  const [me, setMe] = useState<Me>(loadMe);
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo?.(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  function update(next: EquipmentRequest[]) {
    setRequests(next);
    saveRequests(next);
  }
  function updateMe(next: Me) {
    setMe(next);
    saveMe(next);
  }

  const member = findMember(me, members);
  const role = member?.grade ?? null;

  return (
    <div className="page">
      <p className="notice" role="note">
        試作版：申請内容はこのブラウザ内にだけ保存されます（総務Gや承認者には届きません。メールも自動では送られません）
      </p>
      <header className="header">
        <div className="header-top">
          {route.page === 'home' ? (
            <a className="back" href="/">← ポータルに戻る</a>
          ) : (
            <a className="back" href="#">← 備品申請のトップに戻る</a>
          )}
          <Who me={me} member={member} updateMe={updateMe} />
        </div>
        <h1>📦 備品申請{route.page === 'admin' ? '（管理者ページ）' : ''}</h1>
      </header>

      {route.page === 'home' && (
        <Home
          rules={rules}
          requests={requests}
          update={update}
          role={role}
          member={member}
        />
      )}
      {route.page === 'request' && (
        <RequestPage request={requests.find((r) => r.id === route.id)} role={role} requests={requests} update={update} />
      )}
      {route.page === 'admin' && (
        <Admin
          rules={rules}
          setRules={(r) => {
            setRules(r ?? DEFAULT_RULES);
            saveRules(r);
          }}
          members={members}
          setMembers={(m) => {
            setMembers(m);
            saveMembers(m);
          }}
        />
      )}
    </div>
  );
}

/* ───────── 右上：ログイン中の人（名前とグレード） ───────── */

function Who(props: { me: Me; member: Member | null; updateMe: (me: Me) => void }) {
  const { me, member, updateMe } = props;
  const [open, setOpen] = useState(me.email.trim() === '');
  const [email, setEmail] = useState(me.email);

  function submit(e: FormEvent) {
    e.preventDefault();
    updateMe({ email: email.trim() });
    setOpen(false);
  }

  return (
    <div className="who" aria-label="ログイン中の人">
      {me.email.trim() !== '' && !open && (
        <p className="who-name">
          {member ? (
            <>
              👤 <strong>{member.name || me.email}</strong>
              <span className="who-grade">{member.grade}</span>
            </>
          ) : (
            <>👤 {me.email}（名簿にありません）</>
          )}
        </p>
      )}
      {open ? (
        <form className="who-form" onSubmit={submit}>
          <label>
            あなたのメールアドレス（試作用）
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="例：taro@example.com" />
          </label>
          <button type="submit">決定</button>
          <p className="who-note">本番では Microsoft 365 のログインから自動で読み取る予定です（試作の間だけ手で入れます）</p>
        </form>
      ) : (
        <button type="button" className="who-change" onClick={() => setOpen(true)}>
          メールアドレスを変える（試作用）
        </button>
      )}
    </div>
  );
}

/* ───────── トップページ ───────── */

function Home(props: {
  rules: AuthorityRule[];
  requests: EquipmentRequest[];
  update: (next: EquipmentRequest[]) => void;
  role: Role | null;
  member: Member | null;
}) {
  const { rules, requests, update, role, member } = props;
  const [kind, setKind] = useState<Kind>(KINDS[0]);
  const [item, setItem] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<EquipmentRequest | null>(null);
  const [editing, setEditing] = useState<EquipmentRequest | null>(null);

  const toApprove = requests.filter((r) => isMyTurn(r, role));

  function submit(e: FormEvent) {
    e.preventDefault();
    const qty = Number(quantity);
    const amt = Number(amount.replace(/[,，円\s]/g, ''));
    const message = validate({ item, quantity: qty, amount: amt });
    setError(message);
    setDone(null);
    if (message) return;
    const input = { kind, item, quantity: qty, reason, amount: amt };
    let saved: EquipmentRequest;
    if (editing) {
      saved = resubmit(editing, input, rules);
      update(requests.map((r) => (r.id === editing.id ? saved : r)));
      setEditing(null);
    } else {
      saved = createRequest(input, rules, crypto.randomUUID());
      update([saved, ...requests]);
    }
    setItem('');
    setQuantity('1');
    setAmount('');
    setReason('');
    setDone(saved);
  }

  function startEdit(r: EquipmentRequest) {
    setEditing(r);
    setKind(r.kind);
    setItem(r.item);
    setQuantity(String(r.quantity));
    setAmount(r.amount === undefined ? '' : String(r.amount));
    setReason(r.reason);
    setError(null);
    setDone(null);
    window.scrollTo?.(0, 0);
  }

  return (
    <main className="main">
      <form className="card" onSubmit={submit} noValidate>
        <h2>{editing ? '差し戻された申請を直す' : '新しく申請する'}</h2>
        <label>
          種類
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          品名
          <input value={item} onChange={(e) => setItem(e.target.value)} placeholder="例：ボールペン（黒）" />
        </label>
        <label>
          数量
          <input type="number" min={1} max={99} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </label>
        <label>
          金額（合計・円）
          <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="例：3000" />
        </label>
        <label>
          理由（任意）
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例：在庫切れのため" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        {done && (
          <div className="done-box" role="status">
            <p className="done">{done.history.length > 1 ? '再申請しました' : '申請しました'}</p>
            <p className="muted small">
              承認の順番：{done.route.map((s) => `${s.role}（${s.kind}）`).join(' → ')}
            </p>
            <a href={`#/request/${done.id}`}>承認者に送るメール文面を見る</a>
          </div>
        )}
        <button type="submit">{editing ? '直して再申請する' : '申請する'}</button>
        {editing && (
          <button type="button" className="secondary" onClick={() => setEditing(null)}>
            直すのをやめる
          </button>
        )}
      </form>

      <section className="card" aria-labelledby="approve-title">
        <h2 id="approve-title">自分が承認するもの</h2>
        {member && (
          <p className="muted small">
            {member.name || 'あなた'}さん（{member.grade}）が承認する番の申請です。
          </p>
        )}
        {role === null ? (
          <p className="muted">名簿に登録されている人には、承認する番の申請がここに出ます（右上に名前とグレードが出ていない人は、名簿にありません）。</p>
        ) : toApprove.length === 0 ? (
          <p className="muted">いま、あなたが承認する申請はありません。</p>
        ) : (
          <table aria-label="自分が承認するもの">
            <thead>
              <tr>
                <th>申請日</th>
                <th>品名</th>
                <th>金額</th>
                <th>役割</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {toApprove.map((r) => (
                <tr key={r.id}>
                  <td>{r.createdAt}</td>
                  <td>
                    {r.item}×{r.quantity}
                  </td>
                  <td>{yen(r.amount)}</td>
                  <td>{currentStep(r)?.kind}</td>
                  <td>
                    <a href={`#/request/${r.id}`}>開く</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card wide">
        <h2>申請履歴</h2>
        {requests.length === 0 ? (
          <p className="muted">まだ申請はありません。</p>
        ) : (
          <table aria-label="申請履歴">
            <thead>
              <tr>
                <th>申請日</th>
                <th>種類</th>
                <th>品名</th>
                <th>数量</th>
                <th>金額</th>
                <th>状態</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td>{r.createdAt}</td>
                  <td>{r.kind}</td>
                  <td>{r.item}</td>
                  <td>{r.quantity}</td>
                  <td>{yen(r.amount)}</td>
                  <td className={`st st-${r.status}`}>{statusText(r)}</td>
                  <td className="actions">
                    <a href={`#/request/${r.id}`}>くわしく</a>
                    {r.status === '差し戻し' && (
                      <button type="button" className="small-btn" onClick={() => startEdit(r)}>
                        直して再申請
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <p className="footer-link">
        <a href="#/admin">管理者ページ（決裁権限の表）</a>
      </p>
    </main>
  );
}

/* ───────── 申請画面（承認・差し戻し・却下） ───────── */

function RequestPage(props: {
  request: EquipmentRequest | undefined;
  role: Role | null;
  requests: EquipmentRequest[];
  update: (next: EquipmentRequest[]) => void;
}) {
  const { request: r, role, requests, update } = props;
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!r) {
    return (
      <main className="main single">
        <section className="card">
          <h2>申請が見つかりません</h2>
          <p className="muted">
            試作版では、申請はそれを入力したブラウザの中にだけ保存されています。別のパソコンやブラウザでは開けません。
          </p>
        </section>
      </main>
    );
  }
  const req = r;
  const step = currentStep(req);
  const myTurn = isMyTurn(req, role);

  function act(decision: Decision) {
    const result = decide(req, role as Role, decision, comment);
    if (typeof result === 'string') {
      setError(result);
      return;
    }
    setError(null);
    setComment('');
    update(requests.map((x) => (x.id === req.id ? result : x)));
    setMessage(
      decision === '承認'
        ? result.status === '承認済み'
          ? '承認しました。この申請は承認済みになりました。'
          : `承認しました。次は ${currentStep(result)?.role} の番です。`
        : `${decision}しました。`,
    );
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(mailText(req));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <main className="main single">
      <section className="card">
        <h2>申請内容</h2>
        <dl className="detail">
          <dt>状態</dt>
          <dd className={`st st-${req.status}`}>{statusText(req)}</dd>
          <dt>申請日</dt>
          <dd>{req.createdAt}</dd>
          <dt>種類</dt>
          <dd>{req.kind}</dd>
          <dt>品名</dt>
          <dd>{req.item}</dd>
          <dt>数量</dt>
          <dd>{req.quantity}</dd>
          <dt>金額（合計）</dt>
          <dd>{yen(req.amount)}</dd>
          <dt>理由</dt>
          <dd>{req.reason || '（なし）'}</dd>
        </dl>

        <h3>承認の順番</h3>
        <ol className="route" aria-label="承認の順番">
          {req.route.map((s, i) => {
            const state =
              req.status === '承認済み' || i < req.step ? '済' : i === req.step && req.status === '申請中' ? 'いま' : '';
            return (
              <li key={i} className={state === 'いま' ? 'now' : state === '済' ? 'past' : ''}>
                {s.role}（{s.kind}）{state && <span className="tag">{state}</span>}
              </li>
            );
          })}
        </ol>

        {req.history.length > 0 && (
          <>
            <h3>経過</h3>
            <ul className="history" aria-label="経過">
              {req.history.map((h, i) => (
                <li key={i}>
                  {h.at}　{h.by}：{h.action}
                  {h.comment && <span className="comment">　理由：{h.comment}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card">
        <h2>承認する</h2>
        {message && (
          <p className="done" role="status">
            {message}
          </p>
        )}
        {myTurn ? (
          <>
            <p className="muted">あなた（{role}）が{step?.kind}をする番です。</p>
            <label>
              コメント（差し戻しのときは理由を必ず書いてください）
              <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="buttons">
              <button type="button" onClick={() => act('承認')}>
                承認
              </button>
              <button type="button" className="warn" onClick={() => act('差し戻し')}>
                差し戻し
              </button>
              <button type="button" className="danger" onClick={() => act('却下')}>
                却下
              </button>
            </div>
          </>
        ) : (
          <p className="muted">
            {step
              ? `いまは「${step.role}」の${step.kind}待ちです。${role ? `あなた（${role}）の番ではありません。` : '名簿に登録された人が、自分の番のときに承認できます。'}`
              : `この申請は「${req.status}」です。`}
          </p>
        )}
      </section>

      {step && (
        <section className="card">
          <h2>承認者に送るメール文面</h2>
          <p className="muted small">
            試作版では、メールは自動では送られません。下の文面をコピーして、{step.role}の方にメールで送ってください。
            （試作版では、同じブラウザでしか申請画面は開けません）
          </p>
          <textarea readOnly value={mailText(req)} rows={12} aria-label="メール文面" />
          <button type="button" onClick={copy}>
            文面をコピー
          </button>
          {copied && <p className="done">コピーしました</p>}
        </section>
      )}
    </main>
  );
}

/* ───────── 管理者ページ（決裁権限の表） ───────── */

function Admin(props: {
  rules: AuthorityRule[];
  setRules: (r: AuthorityRule[] | null) => void;
  members: Members;
  setMembers: (m: Members) => void;
}) {
  const { rules, setRules, members, setMembers } = props;
  const [rulesText, setRulesText] = useState(() => rulesToCsv(rules));
  const [membersText, setMembersText] = useState(() => membersToCsv(members));
  const [rulesMsg, setRulesMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [membersMsg, setMembersMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function loadRulesText() {
    const result = parseRulesCsv(rulesText);
    if ('error' in result) {
      setRulesMsg({ ok: false, text: result.error });
      return;
    }
    setRules(result.rules);
    setRulesMsg({ ok: true, text: '決裁権限の表を読み込みました（これからの申請に使われます）' });
  }

  function resetRules() {
    setRules(null);
    setRulesText(rulesToCsv(DEFAULT_RULES));
    setRulesMsg({ ok: true, text: '初期値（職務権限規程 別表１）に戻しました' });
  }

  function loadMembersText() {
    const result = parseMembersCsv(membersText);
    if ('error' in result) {
      setMembersMsg({ ok: false, text: result.error });
      return;
    }
    setMembers(result.members);
    setMembersMsg({ ok: true, text: `${Object.keys(result.members).length}人分を読み込みました` });
  }

  return (
    <main className="main single">
      <p className="warn-box">
        試作版：この管理者ページは、まだだれでも開けます。本番で管理者だけが開けるようにするには、AI担当に相談します。
        読み込んだ内容は、このブラウザの中にだけ保存されます。
      </p>

      <section className="card">
        <h2>決裁権限の表（書籍・事務用品・その他什器の購入）</h2>
        <p className="muted small">
          職務権限規程 別表１「決裁項目一覧表」（2026年11月1日）の該当行を、読みやすく書き直したものです。
          申請の金額（合計）で、承認の順番（起案承認者 → 合議者 → 決裁者）が決まります。
        </p>
        <table aria-label="決裁権限の表">
          <thead>
            <tr>
              <th>金額（合計）</th>
              <th>起案承認者（○）</th>
              <th>合議者</th>
              <th>決裁者（◎）</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r, i) => (
              <tr key={i}>
                <td>{describeRange(rules, i)}</td>
                <td>{r.drafter ?? '—'}</td>
                <td>{r.council ?? '—'}</td>
                <td>{r.decider}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <label>
          表を差し替える（CSV。Excel からコピーして貼り付けても使えます）
          <textarea value={rulesText} onChange={(e) => setRulesText(e.target.value)} rows={6} />
        </label>
        <p className="muted small">使えるグレード（役職）：{ROLES.join('、')}</p>
        {rulesMsg && (
          <p className={rulesMsg.ok ? 'done' : 'error'} role={rulesMsg.ok ? 'status' : 'alert'}>
            {rulesMsg.text}
          </p>
        )}
        <div className="buttons">
          <button type="button" onClick={loadRulesText}>
            この表を読み込む
          </button>
          <button type="button" className="secondary" onClick={resetRules}>
            初期値に戻す
          </button>
        </div>
      </section>

      <section className="card">
        <h2>名前・メールアドレス・グレードの名簿</h2>
        <p className="muted small">
          ログイン中の人のメールアドレスをこの名簿と照合し、画面右上に名前とグレードを出します（自分でグレードを選ぶことはできません）。
          1行に「名前,メールアドレス,グレード」を書きます。グレードは決裁権限の表の役職（G長、部長・室長 など）です。Excel からコピーして貼り付けても使えます。
          （試作版のため、このブラウザの中にだけ保存されます。本番で社員の一覧を使うときは AI担当に相談します）
        </p>
        <label>
          名簿（CSV：名前,メールアドレス,グレード）
          <textarea value={membersText} onChange={(e) => setMembersText(e.target.value)} rows={6} />
        </label>
        {membersMsg && (
          <p className={membersMsg.ok ? 'done' : 'error'} role={membersMsg.ok ? 'status' : 'alert'}>
            {membersMsg.text}
          </p>
        )}
        <button type="button" onClick={loadMembersText}>
          一覧を読み込む
        </button>
      </section>
    </main>
  );
}
