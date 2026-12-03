import { useRef, useState } from 'react';
import Chart from './Chart';
import CompareChart, { type SeriesStyle } from './CompareChart';
import { buildComparison } from './compare';
import {
  COMPANIES,
  filterPeriod,
  historyUrl,
  loadHistory,
  NIKKEI,
  periodStart,
  PERIODS,
  todayJst,
  type History,
  type PeriodKey,
} from './stock';

type Props = { fetchFn?: typeof fetch; now?: () => Date };

const systemNow = () => new Date();

const fmtDate = (d: string) => {
  const w = '日月火水木金土'[new Date(`${d}T00:00:00`).getDay()];
  return `${d.replace(/-/g, '/')}（${w}）`;
};
const yen = (n: number) => n.toLocaleString('ja-JP', { maximumFractionDigits: 1 });
const signed = (n: number) => (n > 0 ? `+${yen(n)}` : n < 0 ? `−${yen(-n)}` : '±0');
const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toFixed(1)}%`;
const trend = (n: number | null | undefined) => (n == null ? '' : n > 0 ? 'up' : n < 0 ? 'down' : '');

/** 比較できる会社（日経平均は常に参考として重ねるので、選ぶ対象には入れない） */
const PEERS = COMPANIES.filter((c) => c.code !== NIKKEI);
/** 比較の線の色（会社ごとに固定。並べ替えや選び方で色が変わらないように） */
const COLORS: Record<string, string> = { '6564.T': '#257de0', '9336.T': '#f47230', '9793.T': '#00b894', '9247.T': '#f2a600' };
const NIKKEI_COLOR = '#8a8f98';

type Mode = 'single' | 'compare';

const fmtTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export default function App({ fetchFn, now = systemNow }: Props) {
  const [period, setPeriod] = useState<PeriodKey>('1m');
  const [code, setCode] = useState(COMPANIES[0].code);
  // 会社ごとに、読み込んだデータを覚えておく（ページを閉じると消える）
  const [histories, setHistories] = useState<Record<string, History>>({});
  const [mode, setMode] = useState<Mode>('single');
  // 比較する会社（最初は「すべて」）
  const [picked, setPicked] = useState<string[]>(PEERS.map((c) => c.code));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const store = useRef(histories);
  const started = Object.keys(histories).length > 0;

  const history = histories[code] ?? null;
  const company = COMPANIES.find((c) => c.code === code)!;

  /** 画面に必要な会社（と参考の日経平均）を、1社ずつ順に読む。fresh のときは読み直す */
  const ensure = async (m: Mode, c: string, sel: string[], p: PeriodKey, fresh = false) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError('');
    const codes = m === 'single' ? (c === NIKKEI ? [c] : [c, NIKKEI]) : [...sel, NIKKEI];
    if (fresh) store.current = {};
    try {
      const today = todayJst(now());
      for (const k of codes) {
        const h = await loadHistory({
          code: k,
          since: periodStart(p, today),
          today,
          prev: store.current[k] ?? null,
          fetchFn: fetchFn ?? fetch,
        });
        store.current = { ...store.current, [k]: h };
        setHistories(store.current);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '読み取りに失敗しました。');
    } finally {
      setHistories(store.current);
      busy.current = false;
      setLoading(false);
    }
  };

  // 一度「株価を読み込む」を押したあとは、切り替えたときに足りない分だけ読む
  const choose = (p: PeriodKey) => {
    setPeriod(p);
    if (started) void ensure(mode, code, picked, p);
  };
  const chooseCompany = (c: string) => {
    setCode(c);
    if (started) void ensure(mode, c, picked, period);
  };
  const chooseMode = (m: Mode) => {
    setMode(m);
    if (started) void ensure(m, code, picked, period);
  };
  const togglePeer = (c: string) => {
    const has = picked.includes(c);
    if (has && picked.length === 1) return; // 1社は残す
    const next = PEERS.map((x) => x.code).filter((x) => (x === c ? !has : picked.includes(x)));
    setPicked(next);
    if (started) void ensure(mode, code, next, period);
  };
  const pickAll = () => {
    const next = PEERS.map((x) => x.code);
    setPicked(next);
    if (started) void ensure(mode, code, next, period);
  };

  const today = todayJst(now());
  const shown = history ? filterPeriod(history.points, period, today) : [];
  const newestFirst = [...shown].reverse();
  const prevClose = (date: string) => history?.points.find((x) => x.date < date)?.close;
  const latest = history?.points[0];
  const latestPrev = latest ? prevClose(latest.date) : undefined;
  const first = shown[0];
  const lastShown = shown[shown.length - 1];
  const label = PERIODS.find((x) => x.key === period)!.label;
  // 期間の始まりから1週間以上あとのデータしか読めなかったときは、その旨を表示する
  const startPlus7 = (() => {
    const [y, m, d] = periodStart(period, today).split('-').map(Number);
    const t = new Date(y, m - 1, d + 7);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  })();
  const short = !!history && shown.length > 0 && shown[0].date > startPlus7;

  // 参考：同じ期間の日経平均の動き
  const nikkeiShown = histories[NIKKEI] ? filterPeriod(histories[NIKKEI].points, period, today) : [];
  const nikkeiChange =
    nikkeiShown.length > 1 ? Math.round((nikkeiShown[nikkeiShown.length - 1].close / nikkeiShown[0].close - 1) * 10000) / 100 : null;
  const ownChange = shown.length > 1 ? Math.round((lastShown.close / first.close - 1) * 10000) / 100 : null;

  // 比較モード
  const cmpCodes = [...picked, NIKKEI].filter((k) => histories[k]);
  const cmp = buildComparison(
    cmpCodes.map((k) => ({ code: k, points: histories[k].points })),
    period,
    today,
  );
  const styles: SeriesStyle[] = [
    ...PEERS.map((c) => ({ code: c.code, name: c.short, color: COLORS[c.code] })),
    { code: NIKKEI, name: '日経平均', color: NIKKEI_COLOR, dashed: true },
  ];
  const nameOf = (k: string) => styles.find((x) => x.code === k)!.name;
  const anyLoaded = mode === 'single' ? !!history : cmpCodes.length > 0;
  const fetchedAt = mode === 'single' ? history?.fetchedAt : cmpCodes.map((k) => histories[k].fetchedAt).sort()[0];

  return (
    <div className="page">
      <p className="notice">このアプリはデータを保存しません（開くたびに Yahoo!ファイナンスから読み込みます）。</p>
      <header className="header">
        <a className="back" href="/">
          ← ポータルに戻る
        </a>
        <h1>📈 株価ウォッチャー</h1>
        <p className="lead">当社・同業他社（大栄環境・ダイセキ・TRE）の株価と日経平均の、日々の終値を表とグラフで確認できます。</p>
      </header>
      <main className="main">
        <section className="card summary" aria-live="polite">
          <div className="modes" role="group" aria-label="表示">
            <button
              type="button"
              className={mode === 'single' ? 'on' : undefined}
              aria-pressed={mode === 'single'}
              onClick={() => chooseMode('single')}
              disabled={loading}
            >
              1社ずつ見る
            </button>
            <button
              type="button"
              className={mode === 'compare' ? 'on' : undefined}
              aria-pressed={mode === 'compare'}
              onClick={() => chooseMode('compare')}
              disabled={loading}
            >
              くらべる
            </button>
          </div>
          {mode === 'compare' ? (
            <>
              <div className="companies" role="group" aria-label="くらべる会社">
                <button
                  type="button"
                  className={picked.length === PEERS.length ? 'on' : undefined}
                  aria-pressed={picked.length === PEERS.length}
                  onClick={pickAll}
                  disabled={loading}
                >
                  すべて
                </button>
                {PEERS.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    className={`pick${picked.includes(c.code) ? ' on' : ''}`}
                    aria-pressed={picked.includes(c.code)}
                    onClick={() => togglePeer(c.code)}
                    disabled={loading}
                  >
                    <i className="swatch" style={{ background: COLORS[c.code] }} />
                    {c.short}
                  </button>
                ))}
              </div>
              <p className="muted small">
                会社を押すと、くらべる・くらべないを切り替えます。日経平均（灰色の点線）は、参考として常に重ねます。
              </p>
            </>
          ) : (
            <>
              <div className="companies" role="group" aria-label="会社">
                {COMPANIES.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    className={c.code === code ? 'on' : undefined}
                    aria-pressed={c.code === code}
                    onClick={() => chooseCompany(c.code)}
                    disabled={loading}
                  >
                    {c.short}
                    {c.own && <small>（当社）</small>}
                  </button>
                ))}
              </div>
              <h2 className="company">
                {company.name}
                <span className="muted small">（{company.label}）</span>
              </h2>
              {latest ? (
                <div className="latest">
                  <span className="muted small">直近の終値（{fmtDate(latest.date)}）</span>
                  <div className="price">
                    <span className="num">{yen(latest.close)}</span>
                    <span>円</span>
                    {latestPrev !== undefined && (
                      <span className={`diff ${latest.close > latestPrev ? 'up' : latest.close < latestPrev ? 'down' : ''}`}>
                        前日比 {signed(latest.close - latestPrev)} 円（
                        {signed(Math.round(((latest.close - latestPrev) / latestPrev) * 10000) / 100)}%）
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <p className="muted">
                  {loading ? '読み込み中…' : '「株価を読み込む」を押すと、Yahoo!ファイナンスから選んだ会社の株価を読み込みます。'}
                </p>
              )}
            </>
          )}
          <div className="periods" role="group" aria-label="期間">
            {PERIODS.map((x) => (
              <button
                key={x.key}
                type="button"
                className={x.key === period ? 'on' : undefined}
                aria-pressed={x.key === period}
                onClick={() => choose(x.key)}
                disabled={loading}
              >
                {x.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void ensure(mode, code, picked, period, started)} disabled={loading}>
            {loading ? '読み込み中…' : started ? '最新の株価を読み込む' : '株価を読み込む'}
          </button>
          {anyLoaded && fetchedAt && (
            <p className="muted small">
              取得：{fmtTime(fetchedAt)}（出典：
              <a href={historyUrl(mode === 'single' ? code : PEERS[0].code)} target="_blank" rel="noopener noreferrer">
                Yahoo!ファイナンス
              </a>
              ）
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>

        {mode === 'compare' && cmpCodes.length > 0 && (
          <section className="card">
            <h2>騰落率の比較（{label}）</h2>
            {cmp.dates.length === 0 ? (
              <p className="muted">この期間のデータがありません。</p>
            ) : (
              <>
                <p className="muted small">
                  {fmtDate(cmp.dates[0])} の終値を 0% として、そこから何 %
                  上がった・下がったかでくらべます（株価の水準が違っても比べられます）。
                </p>
                <ul className="legend">
                  {cmp.series.map((x) => {
                    const st = styles.find((y) => y.code === x.code)!;
                    return (
                      <li key={x.code}>
                        <i className={`key${st.dashed ? ' ref' : ''}`} style={{ borderColor: st.color }} />
                        <span className="lname">
                          {st.name}
                          {st.dashed && <small>（参考）</small>}
                        </span>
                        <span className={`lval ${trend(x.change)}`}>{x.change === null ? '−' : pct(x.change)}</span>
                        <span className="muted small">{x.lastClose === null ? '' : `終値 ${yen(x.lastClose)} 円`}</span>
                      </li>
                    );
                  })}
                </ul>
                <CompareChart data={cmp} styles={styles} />
              </>
            )}
          </section>
        )}

        {mode === 'compare' && cmp.dates.length > 0 && (
          <section className="card">
            <h2>日々の騰落率（{label}）</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">日付</th>
                    {cmp.series.map((x) => (
                      <th key={x.code} scope="col" className="r">
                        {nameOf(x.code)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cmp.dates
                    .map((d, i) => ({ d, i }))
                    .reverse()
                    .map(({ d, i }) => (
                      <tr key={d}>
                        <td>{fmtDate(d)}</td>
                        {cmp.series.map((x) => (
                          <td key={x.code} className={`r ${trend(x.values[i])}`}>
                            {x.values[i] === null ? '−' : pct(x.values[i]!)}
                          </td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {mode === 'single' && history && (
          <section className="card">
            <h2>終値の推移（{label}）</h2>
            {shown.length === 0 ? (
              <p className="muted">この期間のデータがありません。</p>
            ) : (
              <>
                <p className="muted small">
                  {fmtDate(first.date)} 〜 {fmtDate(lastShown.date)}（{shown.length}営業日）
                  {shown.length > 1 && (
                    <>
                      ／ 期間中の変化 {signed(lastShown.close - first.close)} 円・最高 {yen(Math.max(...shown.map((x) => x.close)))}{' '}
                      円・最安 {yen(Math.min(...shown.map((x) => x.close)))} 円
                    </>
                  )}
                </p>
                {code !== NIKKEI && nikkeiChange !== null && ownChange !== null && (
                  <p className="ref-note small">
                    この期間：{company.short} <strong className={trend(ownChange)}>{pct(ownChange)}</strong> ／ 参考：日経平均{' '}
                    <strong className={trend(nikkeiChange)}>{pct(nikkeiChange)}</strong>
                    <span className="muted">（日経平均と重ねて見るときは「くらべる」へ）</span>
                  </p>
                )}
                {short && <p className="muted small">※ 読み取れたのは、ここまでのデータです。</p>}
                <Chart points={shown} />
              </>
            )}
          </section>
        )}

        {mode === 'single' && history && shown.length > 0 && (
          <section className="card">
            <h2>日々の終値（{label}）</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">日付</th>
                    <th scope="col" className="r">
                      終値（円）
                    </th>
                    <th scope="col" className="r">
                      前日比（円）
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {newestFirst.map((x) => {
                    const pc = prevClose(x.date);
                    const d = pc === undefined ? null : x.close - pc;
                    return (
                      <tr key={x.date}>
                        <td>{fmtDate(x.date)}</td>
                        <td className="r">{yen(x.close)}</td>
                        <td className={`r ${d === null ? '' : d > 0 ? 'up' : d < 0 ? 'down' : ''}`}>{d === null ? '−' : signed(d)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="card">
          <h2>使い方・ご注意</h2>
          <ul className="muted small help">
            <li>「株価を読み込む」を押すと、Yahoo!ファイナンスの時系列データから終値を読み込みます。</li>
            <li>上の「ミダック」「大栄環境」「ダイセキ」「TRE」「日経平均」で、見る会社を切り替えられます。</li>
            <li>
              「くらべる」を押すと、選んだ会社の値動きを、期間の最初の日を 0% として重ねて比べられます。日経平均は参考として常に重ねます。
            </li>
            <li>「1週間」「1か月」「6か月」で、表とグラフの期間を切り替えられます。</li>
            <li>グラフに指を置く（マウスを重ねる）と、その日の値が表示されます。</li>
            <li>取引時間中は、当日の値がまだ確定していないことがあります。</li>
            <li>表示は参考情報です。正確な情報は証券会社・取引所の情報をご確認ください。</li>
          </ul>
        </section>
      </main>
    </div>
  );
}
