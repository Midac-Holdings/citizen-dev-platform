# HPデザイン案ギャラリー（cp/hpdesigngallery）

AI等で作成した HP のデザイン案（HTML ファイル）をアップして共有し、案ごとにコメントを残せるアプリ。

- 保存先：基盤のファイル保存 API（`/api/files/cp-hpdesigngallery`。`file-storage` の許可が必要）
  - デザイン案は種類 `designs`、コメントは種類 `comments` の JSON として保存する（上書き・削除はしない）
  - テスト用の画面（プレビュー1）では保存先がないため、このブラウザの中（localStorage）にだけ保存する
- 表示：`public/viewer.html`（`html-preview` の許可が必要）を埋め込み、postMessage で HTML を渡して、その中の
  `<iframe sandbox="allow-scripts" srcdoc>` に表示する。viewer.html は専用の CSP（`sandbox allow-scripts`・`default-src 'none'`）で
  配られるため、案の中のスクリプトは動くが、サイトとは別の出どころとして隔離され、通信もできない（外部の画像・フォントは読まれない）
