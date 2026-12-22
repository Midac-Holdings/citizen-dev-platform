import { useState } from 'react';
import Hub from './Hub';
import NewsPanel from './NewsPanel';
import { SOURCES } from './sources';
import { useNews } from './useNews';

type Props = { fetchFn?: typeof fetch; now?: () => Date };

const systemNow = () => new Date();

export default function App({ fetchFn, now = systemNow }: Props) {
  const [active, setActive] = useState(SOURCES[0].key);
  // SOURCES は固定の一覧なので、呼び出しの数と順番は変わらない
  const feeds = SOURCES.map((s) => useNews(s, fetchFn, now));

  return (
    <div className="page">
      <header className="header">
        <a className="back" href="/">← ポータルに戻る</a>
        <h1>MidacHP 新着ウォッチャー</h1>
        <p className="lead">当社・ダイセキ・大栄環境のHPの新着を、ひとつの画面に集めます。</p>
      </header>
      <main className="main">
        <Hub feeds={feeds} active={active} onSelect={setActive} />

        {/* 切り替えても、会社ごとの「未読だけ表示」が残るように、表示だけを切り替える */}
        {feeds.map((f) => (
          <div key={f.source.key} className="panel" hidden={active !== f.source.key}>
            <NewsPanel feed={f} />
          </div>
        ))}

        <section className="card">
          <h2>使い方・ご注意</h2>
          <ul className="muted small help">
            <li>「3社の新着をまとめて集める」を押すと、3社の新着を一度に読み込みます。</li>
            <li>「ミダック」「ダイセキ」「大栄環境」で見る会社を選び、「新着を確認」を押すと、選んだ会社の新着を読み込みます。</li>
            <li>初めて確認したときは、今ある記事をすべて既読にします。次から、増えた記事に「新着」が付きます。</li>
            <li>記事を開くか「すべて既読にする」を押すと、既読になります。既読の記録は会社ごとに分かれています。</li>
            <li>ダイセキと大栄環境の記事は、日付・種類・タイトルだけを表示します。内容はリンク先（各社のページや資料）で見てください。</li>
            <li>大栄環境は「ニュース」のページを読みます。別ページの「IRニュース」（決算・適時開示など）は含みません。</li>
            <li>新着時のメール通知は、まだ利用できません（準備中）。</li>
            <li>別のパソコンやスマートフォンでは、既読の記録は共有されません。</li>
          </ul>
        </section>
        <p className="notice">既読の記録はこのブラウザ内（localStorage）にだけ保存されます。</p>
      </main>
    </div>
  );
}
