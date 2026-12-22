import { useState } from 'react';
import NewsPanel from './NewsPanel';
import { SOURCES } from './sources';

type Props = { fetchFn?: typeof fetch; now?: () => Date };

const systemNow = () => new Date();

export default function App({ fetchFn, now = systemNow }: Props) {
  const [active, setActive] = useState(SOURCES[0].key);

  return (
    <div className="page">
      <p className="notice">既読の記録はこのブラウザ内（localStorage）にだけ保存されます。</p>
      <header className="header">
        <a className="back" href="/">← ポータルに戻る</a>
        <h1>📰 MidacHP 新着ウォッチャー</h1>
        <p className="lead">当社・ダイセキ・大栄環境のHPの新着を一覧にし、まだ見ていない記事に「新着」を付けます。</p>
      </header>
      <main className="main">
        <div className="switch" role="group" aria-label="見る会社">
          {SOURCES.map((s) => (
            <button key={s.key} type="button" aria-pressed={active === s.key} onClick={() => setActive(s.key)}>
              {s.label}
            </button>
          ))}
        </div>

        {/* 切り替えても読み込んだ一覧が残るように、表示だけを切り替える */}
        {SOURCES.map((s) => (
          <div key={s.key} className="panel" hidden={active !== s.key}>
            <NewsPanel source={s} fetchFn={fetchFn} now={now} />
          </div>
        ))}

        <section className="card">
          <h2>使い方・ご注意</h2>
          <ul className="muted small help">
            <li>「ミダック」「ダイセキ」「大栄環境」で見る会社を選び、「新着を確認」を押すと、選んだ会社の新着を読み込みます。</li>
            <li>初めて確認したときは、今ある記事をすべて既読にします。次から、増えた記事に「新着」が付きます。</li>
            <li>記事を開くか「すべて既読にする」を押すと、既読になります。既読の記録は会社ごとに分かれています。</li>
            <li>ダイセキと大栄環境の記事は、日付・種類・タイトルだけを表示します。内容はリンク先（各社のページや資料）で見てください。</li>
            <li>大栄環境は「ニュース」のページを読みます。別ページの「IRニュース」（決算・適時開示など）は含みません。</li>
            <li>新着時のメール通知は、まだ利用できません（準備中）。</li>
            <li>別のパソコンやスマートフォンでは、既読の記録は共有されません。</li>
          </ul>
        </section>
      </main>
    </div>
  );
}
