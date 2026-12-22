# MidacHP 新着ウォッチャー（apps/cp/hpwatcher）

当社HP（https://www.midac.jp/news/）とダイセキHP（https://www.daiseki.co.jp/news/）の新着情報を一覧表示し、まだ見ていない記事に「新着」を付けます。

- HPは基盤の読み取り API（`/api/read/cp-hpwatcher`）経由で読みます（`app.manifest.json` の `readFrom` に `www.midac.jp` を宣言）。
- ダイセキHPのニュース欄は配信サービス（`www.xj-storage.jp`）の一覧データを表示しているため、同じデータを読みます。`www.daiseki.co.jp` は元のページへのリンクのために宣言しています（読み取りはしません）。
- 会社は `src/sources.ts` に並べています。
- 既読の記録は会社ごとに分け、ブラウザ内（localStorage）にだけ保存します。
- 「新着を確認」で読み込みます。初めて確認したときは今ある記事をすべて既読にし、次回から増えた記事に「新着」を付けます。
- 新着時のメール通知は未対応です（外部への送信は AI担当の確認が必要なため）。
