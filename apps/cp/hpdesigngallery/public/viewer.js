// デザイン案の表示用ページ（viewer.html）。
// 本番・検証用では、このページは専用の CSP（sandbox）で配られ、サイトとは別の出どころとして隔離される。
// そのため、案の中の動き（スクリプト）を動かしても、ログイン情報・保存データ・アプリの画面には触れられず、通信もできない。
// アプリの画面（親）から postMessage で HTML を受け取り、sandbox の iframe（srcdoc）に表示する。
//
// リンクの扱い（案の中に小さなスクリプトを足して処理する）：
// - ページ内リンク（#business など）：案の中の、その場所までスクロールする
// - https:// / http:// で始まるリンク：新しいタブで開く（案の表示はそのまま）
// - それ以外（相対パス・javascript: など）：何もしない（案のファイルは1つなので、行き先がない）
// 案の側のスクリプトがすでに処理したクリック（preventDefault 済み）には手を出さない。
var LINK_HELPER =
  '<script>(function(){' +
  'addEventListener("click",function(e){' +
  'if(e.defaultPrevented||e.button!==0)return;' +
  'var t=e.target,a=t&&t.closest?t.closest("a[href]"):null;if(!a)return;' +
  'var h=a.getAttribute("href")||"";' +
  'if(h.charAt(0)==="#"){e.preventDefault();var id=decodeURIComponent(h.slice(1));' +
  'var el=id?(document.getElementById(id)||document.getElementsByName(id)[0]):null;' +
  'if(el)el.scrollIntoView({behavior:"smooth",block:"start"});else if(!id||id==="top")scrollTo({top:0,behavior:"smooth"});return;}' +
  'e.preventDefault();' +
  'if(/^https?:\\/\\//i.test(h))open(h,"_blank","noopener");' +
  '});' +
  '})();<\/script>';

/** 案の HTML に、リンク用の小さなスクリプトを足す（<head> の直後。なければ先頭近く） */
function withLinkHelper(html) {
  var m = /<head(\s[^>]*)?>/i.exec(html) || /<html(\s[^>]*)?>/i.exec(html) || /<!doctype[^>]*>/i.exec(html);
  if (!m) return LINK_HELPER + html;
  var at = m.index + m[0].length;
  return html.slice(0, at) + LINK_HELPER + html.slice(at);
}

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
    // allow-popups / allow-popups-to-escape-sandbox：リンクを新しいタブで、ふつうのページとして開くため
    frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
    frame.setAttribute('title', 'デザイン案');
    frame.srcdoc = withLinkHelper(data.html);
    document.body.appendChild(frame);
  });
  // 準備ができたことを親に知らせる（親はこれを受けて HTML を送る）
  parent.postMessage({ type: 'viewer-ready' }, selfOrigin);
})();
