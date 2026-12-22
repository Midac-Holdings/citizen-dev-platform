# 市民開発リポジトリのルール（Claude Code 向け）

このリポジトリでは、社員（市民開発者）が Claude Code で社内向けの小さな Web アプリを作る。
作ったアプリはプルリクエスト（PR）で申請し、AI担当が承認すると自動で公開される。

## 新しいアプリを作るとき
1. `npm run new-app -- <部署コード> <アプリ名>` でテンプレートから作る（例: `npm run new-app -- bm meeting-room`）。
   部署コード・アプリ名は半角英小文字・数字・ハイフンのみ。
2. `npm install` を1回実行する（新しいアプリをワークスペースに登録するため。`package-lock.json` も一緒にコミットする）。
3. `apps/<部署コード>/<アプリ名>/app.manifest.json` を書く：
   - `name` / `description` / `category` / `owner`（部署名。個人名は書かない）
   - `access`：利用できるロール。全社員なら `["authenticated"]`。利用者を限る場合は、依頼文に書かれたロール
     （部署全員は `<部署コード>_members`、特定メンバーは `<部署コード>_<アプリ名>`。ハイフンは _ に。例：`hr_members`）。
     利用者の登録は AI担当が行う。**利用者のメールアドレスは、リポジトリ・PR・コードに書かない**（公開されるため）。
   - `request`：申請内容（管理画面の一覧・CSV に使われる）。`name` を ①アプリ名にし、
     `summary`（②機能概要）、`access`（③利用可能ユーザーの文章）、`currentWork`（④削減される既存業務）、
     `hoursPerMonth`（⑤削減が期待される時間・数値）を、依頼者から聞いた内容のまま書く。PR の「申請内容」欄と一致させる。
   - `readFrom`（任意）：外部サイトを**読む**場合だけ、読むサイトのホスト名を書く（例：`["www.midac.jp"]`）。
     **AI担当への申請は不要**（宣言制）。下の「外部サイトを読む」を参照。
4. 画面は日本語。スマートフォンでも使えるようにする。
5. テストを書き、`npm test` と `npm run build` が通ることを確認してから PR を出す。
6. PR は**下書き（Draft）**で作る。本文は PR テンプレート（`.github/pull_request_template.md`）
   の欄をすべて残して書く。ブランチを push してから、REST API で作る（下の「GitHub の操作」を参照）：
   `gh api repos/{owner}/{repo}/pulls -f title='<①アプリ名>' -f head='<ブランチ名>' -f base=main -F draft=true -F body=@<本文のファイル> --jq '.number, .html_url'`
   下書きの PR は、部内テスト用の URL（**プレビュー1**）を作るためのもので、AI担当への申請にはならない。
   「申請内容（必須）」欄の ①アプリ名 ②機能概要 ③利用可能ユーザー ④削減される既存業務 ⑤削減が期待される時間（時間/月）は、
   依頼者から聞いた内容をそのまま書く（ポータルの「＋ アプリを作る」で作った依頼文に含まれている）。
   ④⑤ が分からないときは、推測で書かずに依頼者に聞く。
7. そのあとは、下の「市民開発者とのやりとり」のとおりに、部内テスト → 修正 → 申請（ポータルの申請フォーム）まで進める。
8. 申請後、AI担当が **プレビュー2**（本番と同じ仕組みの検証用。AI担当が公開する）で、申請内容と相違ないかを確認してマージする。
   プレビュー2の URL は、公開されると PR に自動でコメントされる。マージ後、AI担当が本番を確認する。

## 市民開発者とのやりとり（部内テスト〜申請）
依頼者（市民開発者）はプログラミングや GitHub に詳しくない。専門用語（push、ブランチ、マージ、ワークフロー 等）を使わず、
やさしい日本語で、短く伝える。依頼者にコマンドを打たせない。

### GitHub の操作（クラウド版 Claude Code でも動く書き方）
クラウド版の Claude Code では GitHub の GraphQL API が使えないため、`gh pr create` / `gh pr view` / `gh pr edit` /
`gh pr checks` / `gh pr ready` は**使わない**。代わりに次を使う（`{owner}/{repo}` はそのまま書けば gh が埋める）：
- PR を作る：`gh api repos/{owner}/{repo}/pulls -f title='…' -f head='<ブランチ名>' -f base=main -F draft=true -F body=@<本文のファイル> --jq '.number, .html_url'`
- 自動チェックとプレビュー1の公開を待つ：
  `gh run list --commit $(git rev-parse HEAD) --workflow ci-deploy.yml --json databaseId --jq '.[0].databaseId'` で番号を調べ、
  `gh run watch <番号> --exit-status > /dev/null` で終わるまで待つ（push 直後は番号が出ないことがある。数十秒おいてやり直す）。
  失敗したら `gh run view <番号> --log-failed` で原因を見る
- PR 本文を取り出す：`gh api repos/{owner}/{repo}/pulls/<PR番号> --jq .body > <ファイル>`
- PR 本文を書き換える：`gh api -X PATCH repos/{owner}/{repo}/pulls/<PR番号> -F body=@<ファイル> --jq .html_url`

### A. 部内テスト用の URL を伝える（下書き PR を出したあと）
1. 自動チェックとプレビュー1への公開が終わるのを待つ（上の「GitHub の操作」の `gh run list` → `gh run watch`）。
2. PR にコメントされたプレビュー1の URL を取り出す：
   `gh api repos/{owner}/{repo}/issues/<PR番号>/comments --jq '.[] | select(.body | startswith("<!-- preview1-url -->")) | .body'`
   コメントの「コミット：」が `git rev-parse --short=7 HEAD` と同じであることを確かめる（違えば、まだ更新中。少し待つ）。
3. 依頼者に次のように伝える（URL はアプリのページのもの）：
   > 部内テスト用の URL ができました：<URL>
   > 部内の方に試してもらい、変更したいところがあれば、このチャットで教えてください。
   > ※ 試す方は、事前に AI担当へ「テスト担当としての招待」を依頼してください（招待された人だけが開けます）。
   > ※ この時点では、まだ AI担当への申請にはなっていません。
- 自動チェックが失敗したら、依頼者に伝える前に自分で直す。直せないとき（ルール上できないこと等）は、わかりやすく理由を伝える。
- プレビュー1では、Microsoft 365 へのサインインを使う機能（例：メールの読み取り）は動かない。そういう機能があるときは
  「この部分は、申請後に AI担当が確認します」と一言添える。
- プレビュー1（静的 Web アプリ）の API は東アジア（香港）リージョンで動く。AI で文書を読み取る機能（`ai-document`・タスクリ等）が
  あるアプリでは、URL を伝えるときに「部内テストでは、本物の文書（契約書など）は使わず、名前や金額を架空にした見本の文書で
  試してください」と一言添える（README の「運用メモ」を参照）。

### B. 変更の依頼を受けたとき（何度でも）
1. 変更して、テストとビルドを確かめ、コミットして push する（同じ PR のまま。PR を作り直さない）。
2. A の 1〜2 と同じ手順で、プレビュー1が新しいコミットに更新されたことを確かめる。
3. 依頼者に「変更しました。前と同じ URL で確認できます（画面が変わらないときは、再読み込みしてください）。
   ほかにも変更があれば教えてください。」と伝え、何を変えたかを1〜3行で添える。

### C. 「テスト確定」「これでいいです」「申請します」などと言われたとき
申請は、依頼者がポータルの**申請フォーム**で行う。フォームで部内テストの結果（テストした部署・役割、確認した内容）を書いて
「AI担当に申請する」を押すと、PR 本文の「部内テスト（必須）」「申請者の確認」欄が記入され、下書きが解除されて AI担当に届く。
1. 最後の変更がプレビュー1に反映され、自動チェックが成功していることを確かめる（A の 1〜2）。
2. 依頼者に次のように伝える（`<PR番号>` は数字だけ）：
   > テストの確定、ありがとうございます。申請の準備ができました。
   > 次の申請フォームを開き、部内テストの結果（テストした部署・役割、確認した内容）を書いて「AI担当に申請する」を押してください：
   > https://lively-moss-0403f1500.6.azurestaticapps.net/submit/?pr=<PR番号>
   > 押すと AI担当に申請が届きます。AI担当が確認して承認すると、ポータルに公開されます。
- 申請は依頼者が自分で行う（申請の意思表示のため）。Claude Code が部内テスト欄を記入したり、下書きを解除したりしない。
- 申請後に変更したくなったときは、B と同じように直してよい（AI担当にも変更が伝わる）。

## 外部サイトを読む（申請不要・宣言制）
- 公開されているサイトの情報を**読むだけ**なら、AI担当への申請は不要。
- `app.manifest.json` の `readFrom` に、読むサイトのホスト名を書く（URL ではなくホスト名。例：`www.midac.jp`）。
- ブラウザから直接そのサイトを読むことはできない（CSP・CORS）。必ず基盤の読み取り API を使う：
  ```ts
  const res = await fetch(`/api/read/<部署コード>-<アプリ名>?url=${encodeURIComponent('https://www.midac.jp/news/')}`);
  const data = await res.json(); // 成功：{ url, finalUrl, status, contentType, body, fetchedAt, cached } ／ 失敗：{ error }
  const doc = new DOMParser().parseFromString(data.body, 'text/html'); // HTML は DOMParser で読み、innerHTML には入れない
  ```
- 読めるのは https の文字のページ（HTML・JSON・XML など、2MB まで）。同じ URL は5分間使い回される。
  1人1分に60回までなので、繰り返し読みに行く処理（短い間隔の自動更新など）は作らない。
- 読み取った内容を画面に出すときは、`textContent` や React の通常の表示を使う（HTML として埋め込まない）。
- どのアプリが、どのサイトを読んだかは記録される。

## AI で文書から項目を読み取る（AI担当の許可が必要）
- PDF・画像（契約書の写しなど）から項目を読み取る（OCR を含む）には、基盤の AI 読み取り API を使う。
  社内の Azure OpenAI を使い、費用がかかるため、**AI担当が `tools/app-capabilities.json` に `ai-document` を登録したアプリだけ**が使える。
  登録がないと、自動チェック（禁止パターン）と API が失敗する。作る前に AI担当に依頼する（依頼文に「AI読み取りを使う」と書く）。
  ```ts
  const res = await fetch(`/api/ai/<部署コード>-<アプリ名>/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: [{ key: 'haishutsu', label: '排出事業者', hint: '委託する側の会社名' }], // key は英小文字・数字・_。20項目まで
      file: { name: file.name, type: file.type, data: base64 }, // PDF・PNG・JPEG、8MB まで。data は Base64
    }),
  });
  const data = await res.json(); // 成功：{ values: { haishutsu: '…' }, note } ／ 失敗：{ error }
  ```
- 1回の読み取りに 10〜40 秒かかる。1人1分に10回まで。ページ数の多い PDF は時間切れになることがある（10ページ程度まで）。
- AI の読み取りは間違えることがある。結果は画面で確認・修正できるようにする。
- AI 読み取り API は、ファイルや読み取り結果を保存しない。ファイルを残したいときは、下の「ファイルを保存する」を使う。

## ファイルを保存する（AI担当の許可が必要）
- アップしたファイル（CSV・PDF・Excel など）を社内の保存先（Azure Blob Storage）に残し、あとから一覧・ダウンロードできる。
  **AI担当が `tools/app-capabilities.json` に `file-storage` を登録したアプリだけ**が使える（作る前に AI担当に依頼する）。
- 保存先はアプリごとに分かれ、`<種類>/<年>/<月>/<日>/` のフォルダに、アップした人・日時つきで自動で整理される。
  上書き・削除はできない（消すのは AI担当）。
  ```ts
  // 保存（kind は英小文字・数字・ハイフン。例：'receivables'。形式は csv/txt/tsv/json/pdf/png/jpg/xlsx/xls/docx、8MB まで）
  const res = await fetch(`/api/files/<部署コード>-<アプリ名>`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'receivables', file: { name: file.name, data: base64 } }),
  });
  // 成功：{ file: { id, kind, name, size, uploadedAt, uploadedBy } } ／ 失敗：{ error }（テスト用の画面では code: 'not-configured'）
  // 一覧（その月・新しい順）：GET /api/files/<部署コード>-<アプリ名>?month=2026-12（&kind=… で種類を絞れる）→ { month, files }
  // ダウンロード：<a href={`/api/files/<部署コード>-<アプリ名>/download?id=${encodeURIComponent(file.id)}`}>
  ```
- 一覧・ダウンロードは、そのアプリを使える人（`access`）なら誰でもできる。部署限定のデータを残すときは `access` を部署のロールにする。
- テスト用の画面（プレビュー1）では保存されない（`code: 'not-configured'`）。その旨を画面に表示し、保存できなくてもアプリは使えるようにする。
- 実装例：`apps/ac/ca/src/files.ts`（入金消込アプリ）

## 守ること
- 変更するのは、自分のアプリのフォルダ（`apps/<部署コード>/<アプリ名>/`）の中だけ。
  `portal/`、`tools/`、`.github/`、ほかの人のアプリ、ルートの設定ファイルは変更しない（必要なら AI担当に相談）。
- **ログイン・認証・アクセス制限の処理は書かない。** サイト全体で Microsoft 365 のログインと
  パスごとのアクセス制限が自動で設定される。
- **パスワード・APIキー・トークンをコードやファイルに書かない。** `.env` も作らない。
  外部サービスとの連携が必要なら AI担当に相談する。
- 社外のサービスに**データを送らない**（送信・書き込み・メール・他社サービスへの登録など）。必要なら AI担当に相談する。
  外部サイトを**読むだけ**なら、上の「外部サイトを読む」の方法で、申請なしにできる。
- 外部のスクリプトや CDN を読み込まない。
- 個人情報（氏名・連絡先・勤怠・給与など）を扱うアプリは、作る前に AI担当に相談する。
- データの保存先は、ブラウザ内（localStorage）のみ。その旨を画面に表示する。
  ファイルを残す必要があるときだけ、AI担当の許可を受けて「ファイルを保存する」を使う。
- ページ内のリンクは相対パスで書く（アプリは `/<部署コード>/<アプリ名>/` の下で公開される）。
  ポータルへ戻るリンクは `/`。
- 画面の切り替えが必要なら、URL を変えない方式（state やハッシュ `#`）にする。

## PR で自動的に確認されること（失敗すると公開できない）
秘密情報スキャン、申告の確認、変更範囲（自分のフォルダのみ）、禁止パターン（readFrom に宣言していない外部URL・通信・eval・
HTMLの直接書き込み・Cookie・認証処理・環境変数）、テスト、ビルド、ブラウザでの起動確認
（エラー・外部通信がないこと）。サイト全体に CSP が設定されており、外部への通信はブラウザが止める。
これらに引っかかる書き方はしない。必要な場合は、実装する前に AI担当に相談する。

## 確認コマンド
- `npm run dev -w apps/<部署コード>/<アプリ名>`：開発用の画面を開く
- `npm test`：すべてのテスト
- `npm run build`：公開用にまとめる（`dist/`）
- `npm run check:manifests`：app.manifest.json の確認
- `npm run check:safety`：禁止パターンの確認
- `npm run build && npm run smoke`：ブラウザでの起動確認
