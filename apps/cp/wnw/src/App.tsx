import { useRef, useState } from 'react';
import Chart from './Chart';
import { CODE, filterPeriod, HISTORY_URL, loadHistory, periodStart, PERIODS, todayJst, type History, type PeriodKey } from './stock';

type Props = { fetchFn?: typeof fetch; now?: () => Date };

const systemNow = () => new Date();

const fmtDate = (d: string) => {
  const w = '日月火水木金土'[new Date(`${d}T00:00:00`).getDay()];
  return `${d.replace(/-/g, '/')}（${w}）`;
};
const yen = (n: number) => n.toLocaleString('ja-JP', { maximumFractionDigits: 1 });
const signed = (n: number) => (n > 0 ? `+${yen(n)}` : n < 0 ? `−${yen(-n)}` : '±0');
const fmtTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export default function App({ fetchFn, now = systemNow }: Props) {
  const [period, setPeriod] = useState<PeriodKey>('1m');
  const [history, setHistory] = useState<History | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);

  const load = async (p: PeriodKey, prev: History | null) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError('');
    try {
      const today = todayJst(now());
      const h = await loadHistory({ since: periodStart(p, today), today, prev, fetchFn: fetchFn ?? fetch });
      setHistory(h);
    } catch (e) {
      setError(e instanceof Error ? e.message : '読み取りに失敗しました。');
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  const choose = (p: PeriodKey) => {
    setPeriod(p);
    // すでに読み込んでいて、長い期間に切り替えたときは、足りない分だけ続きを読む
    if (history) void load(p, history);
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

  return (
    <div className="page">
      <p className="notice">このアプリはデータを保存しません（開くたびに Yahoo!ファイナンスから読み込みます）。</p>
      <header className="header">
        <a className="back" href="/">← ポータルに戻る</a>
        <h1>📈 当社株価ウォッチャー</h1>
        <p className="lead">㈱ミダックホールディングス（証券コード {CODE}）の、日々の終値を表とグラフで確認できます。</p>
      </header>
      <main className="main">
        <section className="card summary" aria-live="polite">
          {latest ? (
            <div className="latest">
              <span className="muted small">直近の終値（{fmtDate(latest.date)}）</span>
              <div className="price">
                <span className="num">{yen(latest.close)}</span>
                <span>円</span>
                {latestPrev !== undefined && (
                  <span className={`diff ${latest.close > latestPrev ? 'up' : latest.close < latestPrev ? 'down' : ''}`}>
                    前日比 {signed(latest.close - latestPrev)} 円（{signed(Math.round(((latest.close - latestPrev) / latestPrev) * 10000) / 100)}%）
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="muted">{loading ? '読み込み中…' : '「株価を読み込む」を押すと、Yahoo!ファイナンスから当社の株価を読み込みます。'}</p>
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
          <button type="button" onClick={() => void load(period, null)} disabled={loading}>
            {loading ? '読み込み中…' : history ? '最新の株価を読み込む' : '株価を読み込む'}
          </button>
          {history && (
            <p className="muted small">
              取得：{fmtTime(history.fetchedAt)}（出典：
              <a href={HISTORY_URL} target="_blank" rel="noopener noreferrer">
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

        {history && (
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
                      ／ 期間中の変化 {signed(lastShown.close - first.close)} 円・最高 {yen(Math.max(...shown.map((x) => x.close)))} 円・最安{' '}
                      {yen(Math.min(...shown.map((x) => x.close)))} 円
                    </>
                  )}
                </p>
                {short && <p className="muted small">※ 読み取れたのは、ここまでのデータです。</p>}
                <Chart points={shown} />
              </>
            )}
          </section>
        )}

        {history && shown.length > 0 && (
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
            <li>「1週間」「1か月」「6か月」で、表とグラフの期間を切り替えられます。</li>
            <li>グラフに指を置く（マウスを重ねる）と、その日の終値が表示されます。</li>
            <li>取引時間中は、当日の値がまだ確定していないことがあります。</li>
            <li>表示は参考情報です。正確な情報は証券会社・取引所の情報をご確認ください。</li>
          </ul>
        </section>
      </main>
    </div>
  );
}
