# 会社HPデザイン案確認

AI などで作った会社ホームページのデザイン案（HTML）をアップし、みんなで見比べて、案ごとにコメントを付けるアプリ。

- 保存先：基盤のファイル保存 API（`/api/files/cp-hpdesignkakunin`、`file-storage`）
  - デザイン案：種類 `designs` に HTML として保存
  - コメント：種類 `c-<案の番号>` に、1件ずつ JSON として保存
- テスト用の画面（プレビュー1）では保存先がないため、このブラウザ内（localStorage）に保存する
- 案は、基盤の HTML 表示 API（`/api/html-view/cp-hpdesignkakunin`、`html-preview`）にフォームで送り、iframe に表示する。
  返すページは CSP の `sandbox allow-scripts` で隔離されるので、案の中の動き（スクリプト・WebGL など）は動くが、
  サイトのログイン情報・データには触れられず、外への通信（fetch 等）・フォーム送信もできない。HTML は API 側で保存しない
