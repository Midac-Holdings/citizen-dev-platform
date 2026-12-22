# MidacHP 新着ウォッチャー（apps/cp/hpwatcher）

当社HP（https://www.midac.jp/news/）・ダイセキHP（https://www.daiseki.co.jp/news/）・大栄環境HP（https://www.dinsgr.co.jp/news/）の新着情報を一覧表示し、まだ見ていない記事に「新着」を付けます。

- HPは基盤の読み取り API（`/api/read/cp-hpwatcher`）経由で読みます（`app.manifest.json` の `readFrom` に `www.midac.jp` を宣言）。
- ダイセキHPのニュース欄は配信サービス（`www.xj-storage.jp`）の一覧データを表示しているため、同じデータを読みます。`www.daiseki.co.jp` は元のページへのリンクのために宣言しています（読み取りはしません）。
- 大栄環境HPは、ニュース一覧のページ（`www.dinsgr.co.jp`）を読みます。別ページの「IRニュース」（決算・適時開示など）は対象外です。
- 会社は `src/sources.ts` に並べています。
- 既読の記録は会社ごとに分け、ブラウザ内（localStorage）にだけ保存します。
- トップの図（`src/Hub.tsx`）は3社の情報が中央に集まる様子を表し、会社の切り替え・合計の新着件数・「3社の新着をまとめて集める」を兼ねます。見た目の演出で、AI は使っていません。
- 「新着を確認」で読み込みます。初めて確認したときは今ある記事をすべて既読にし、次回から増えた記事に「新着」を付けます。
- 新着時のメール通知は未対応です（外部への送信は AI担当の確認が必要なため）。
