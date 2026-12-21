// デザイン案の表示用ページ（viewer.html）。
// 本番・検証用では、このページは専用の CSP（sandbox）で配られ、サイトとは別の出どころとして隔離される。
// そのため、案の中の動き（スクリプト）を動かしても、ログイン情報・保存データ・アプリの画面には触れられず、通信もできない。
// アプリの画面（親）から postMessage で HTML を受け取り、sandbox の iframe（srcdoc）に表示する。
(function () {
  var selfOrigin = new URL(location.href).origin;
  var frame = null;
  addEventListener('message', function (e) {
    // 受け取るのは、このページを埋め込んだアプリの画面（同じサイト）からだけ
    if (e.source !== parent || e.origin !== selfOrigin) return;
    var data = e.data;
    if (!data || data.type !== 'design' || typeof data.html !== 'string') return;
    if (frame) frame.remove();
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('title', 'デザイン案');
    frame.srcdoc = data.html;
    document.body.appendChild(frame);
  });
  // 準備ができたことを親に知らせる（親はこれを受けて HTML を送る）
  parent.postMessage({ type: 'viewer-ready' }, selfOrigin);
})();
