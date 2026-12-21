# HPデザイン案ギャラリー（cp/hpdesigngallery）

AI等で作成した HP のデザイン案（HTML ファイル）をアップして共有し、案ごとにコメントを残せるアプリ。

- 保存先：基盤のファイル保存 API（`/api/files/cp-hpdesigngallery`。`file-storage` の許可が必要）
  - デザイン案は種類 `designs`、コメントは種類 `comments`、いいねは種類 `likes` の JSON として保存する（上書き・削除はしない）
  - いいねは、押す・取り消すたびに `{ type: 'like', designId, on }` を1件ずつ残し、人（保存先が記録する「アップした人」）ごとの最後の記録で数える。
    自分のいいねかどうかは、このブラウザで最後に保存したときの「アップした人」を覚えておいて判断する（ログインの仕組みには触れない）
  - テスト用の画面（プレビュー1）では保存先がないため、このブラウザの中（localStorage）にだけ保存する
- 表示：`public/viewer.html`（`html-preview` の許可が必要）を埋め込み、postMessage で HTML を渡して、その中の
  `<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcdoc>` に表示する。viewer.html は専用の CSP
  （`sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox`・`default-src 'none'`）で
  配られるため、案の中のスクリプトは動くが、サイトとは別の出どころとして隔離され、通信もできない（外部の画像・フォントは読まれない）
- 案の中のリンク：viewer.js が案の `<head>` の直後に小さなスクリプトを足して処理する
  - ページ内リンク（`#business` など）：案の中のその場所までスクロールする
  - `https://` / `http://` のリンク：クリックしたときに新しいタブで開く（表示中の案はそのまま。縮小表示では開かない）
  - 相対パスなど、行き先が案のファイルの外にあるリンク：何もしない（リンクは絶対パス `https://…` で書く）
