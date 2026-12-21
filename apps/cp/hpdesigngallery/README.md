# HPデザイン案ギャラリー（cp/hpdesigngallery）

AI等で作成した HP のデザイン案（HTML ファイル）をアップして共有し、案ごとにコメントを残せるアプリ。

- 保存先：基盤のファイル保存 API（`/api/files/cp-hpdesigngallery`。`file-storage` の許可が必要）
  - デザイン案は種類 `designs`、コメントは種類 `comments` の JSON として保存する（上書き・削除はしない）
  - テスト用の画面（プレビュー1）では保存先がないため、このブラウザの中（localStorage）にだけ保存する
- 表示：`<iframe sandbox="" srcdoc>` で表示する（案の中のスクリプトは動かさない。外部の画像・フォントは CSP で読まれない）
