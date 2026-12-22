# citizen-dev-platform（市民開発基盤APP）

社員（市民開発者）が Claude Code で作った社内アプリを、
**GitHub でプルリクエスト → 自動チェック → AI担当が承認 → 自動で公開**する流れを試すリポジトリです。

```
市民：ポータルの「＋ アプリを作る」で申請書（①〜⑤）を入力 → 依頼文をコピーして Claude Code に貼る
                                    │
Claude Code：アプリを作る ─▶ 裏で下書き（Draft）PR を出す（申請内容は記入済み。AI担当への申請にはならない）
                                    │
                                    ▼
                     自動チェック（下の「自動チェック」の①〜⑦）→ プレビュー1に公開
                                    │
Claude Code：「部内テスト用の URL ができました」と市民に URL を伝える
                                    │
市民と部内の人：プレビュー1で試す ─▶ 直したい点を Claude Code にチャット ─▶「変更しました。同じ URL で確認できます」（繰り返し）
                                    │
市民：「テスト確定。これでいいです」とチャット
                                    │
Claude Code：ポータルの申請フォームの URL（/submit/?pr=<PR番号>）を伝える
                                    │
市民：申請フォームで部内テストの結果を書き「AI担当に申請する」を押す
      （＝申請。GitHub App が部内テスト欄を記入して Ready for review にする。ここで初めて AI担当にレビュー依頼の通知・メールが届く）
                                    │（記入がないと自動チェックが失敗し、先に進めない）
                                    ▼
AI担当：プレビュー2（検証用 App Service）に公開 ─▶ 申請内容と相違ないか確認 → Approve（承認）→ Merge
                                    │
                                    ▼
                     本番に自動公開 → ポータルにカードが出る → AI担当が本番を確認
```

AI担当へのメール：GitHub の「Settings → Notifications」で、レビュー依頼（Participating）の **Email** を ON にしておく。
下書きの間の PR 作成やコメントで通知が来ないよう、このリポジトリの Watch は「Participating and @mentions」にしておく。

- 公開先：https://lively-moss-0403f1500.6.azurestaticapps.net （Azure Static Web Apps「citizen-app-platform」、Free プラン）
- リポジトリ：https://github.com/Midac-Holdings/citizen-dev-platform

ポータルと全アプリを **1つの Azure Static Web Apps** にまとめて公開します。
ログインは1回で、アプリごとに利用できる人を分けられます。

```
https://<サイト>/                    ポータル
https://<サイト>/bm/equipment/       備品申請（BM部）
https://<サイト>/<部署コード>/<アプリ名>/
```

> ⚠️ **デモ構成です。** Static Web Apps（Free プラン）の標準 Microsoft ログインを使っているため、
> **社外の Microsoft アカウントでもログインできます。** 社外秘・個人情報を扱うアプリは載せないでください。
> 本番化の手順は下の「本番に向けて」を参照してください。

## 構成

```
portal/                        ポータル（React + TypeScript + Vite）
apps/<部署コード>/<アプリ名>/     各アプリ（1フォルダ＝1アプリ）
  └ app.manifest.json          アプリの申告（名前・説明・カテゴリ・利用できる人）
apps/_template/                市民用テンプレート
tools/                         申告の検証、ポータル台帳・アクセス設定の生成、ビルド
.github/workflows/ci-deploy.yml チェックと公開
.github/CODEOWNERS             承認者（AI担当）
.github/pull_request_template.md PR のチェックリスト
CLAUDE.md                      Claude Code が守るルール（認証を書かない・鍵を書かない 等）
```

### app.manifest.json（アプリの申告）

```json
{
  "name": "備品申請",
  "description": "文房具やPC周辺機器などの備品を申請できます。",
  "category": "申請・手続き",
  "icon": "📦",
  "color": "#2bb673",
  "owner": "総務G",
  "status": "available",
  "access": ["authenticated"]
}
```

| 項目 | 内容 |
|---|---|
| `category` | 申請・手続き／施設・設備／お知らせ・情報／サポート／管理 |
| `status` | `available`（公開）／`preparing`（準備中：カードは出るが開けない） |
| `access` | 利用できるロール。`authenticated` は全社員（ログインした人全員）。`general_affairs` などの独自ロールは特定の人だけ（ロール名は半角英小文字・数字・アンダースコアのみ。ハイフンは使えない） |

この申告から次の2つを**自動生成**します（手で書かないので食い違いません）。
- ポータルのカード一覧（誰にどのカードを見せるか）
- `staticwebapp.config.json`（どのパスを誰が開けるか。**サーバー側で制限**されます）

## 管理画面（申請されたアプリの一覧・CSV）

ポータルの `/admin/` で、main にマージ済みのアプリと申請内容（①アプリ名 ②機能概要 ③利用可能ユーザー
④削減される既存業務 ⑤削減が期待される時間）を一覧でき、**CSV（Excel でそのまま開ける形式）でダウンロード**できます。
申請内容は各アプリの `app.manifest.json` の `request` 欄から自動で集めます。

- 開けるのはロール **`portal_admin`** を持つ人だけです（画面のプログラムも管理者だけに配信）。
  デモ構成では、Azure Portal の静的 Web アプリ →「ロール管理」→「招待」で `portal_admin` を付けます。
- ポータルのトップには、管理者にだけ「管理画面」のリンクが表示されます。
- 申請中（PR が未マージ）のアプリは含みません。

## 外部サイトの読み取り（申請不要・宣言制）

公開サイトの情報を**読むだけ**なら、AI担当への申請は不要です。市民が `app.manifest.json` の `readFrom` に
読むサイトのホスト名（例：`["www.midac.jp"]`）を書くと、基盤の読み取り API `GET /api/read/<部署コード>-<アプリ名>?url=...` で、
そのサイトだけを読めるようになります（ブラウザから外部へ直接通信することは、引き続き CSP で禁止）。

| 仕組みでかける守り | 内容 |
|---|---|
| ① 社内・クラウド内部へのアクセスの禁止 | プライベート IP・メタデータ等を名前解決の段階で拒否。https のみ、IP 直書き・ログイン情報付き・別ポートは不可。リダイレクト先も毎回確認し、宣言外のサイトへは行かない |
| ② ログインした人だけ・回数制限 | そのアプリを使える人だけが呼べる。1人1分に60回まで |
| ③ 記録 | どのアプリが、どのサイトを読んだか（アプリ・ホスト・状態・サイズ・利用者）を関数のログに残す。内容は残さない |

ほかに、読むだけ（GET）、文字のページ（HTML・JSON・XML 等）のみ、2MB まで、10秒で打ち切り、同じ URL は5分間使い回し。
どのアプリがどこを読むかは、PR の「申請内容」欄と、管理画面の一覧・CSV（「読むサイト」列）で確認できます。
**外部への送信**（書き込み・メール・他社サービスへの登録など）は、引き続き AI担当の確認が必要です。

## アプリごとの例外（外部との通信・API）

標準の市民アプリは、⑤禁止パターンと⑥CSPにより外部と通信できません。業務上どうしても必要なアプリだけ、
管理者（AI担当）が審査して `tools/app-capabilities.json` に登録し、例外を与えます（市民の PR ではこのファイルを変更できません）。

| ケイパビリティ | 許可される内容 |
|---|---|
| `microsoft-graph-mail` | Microsoft 365 へのサインイン（MSAL）と Microsoft Graph との通信。そのアプリのパスだけ CSP に追加される |
| `platform-api` | 基盤の API（`/api/<部署コード>-<アプリ名>/...`）の利用。API 本体は管理者が `api/` に置く |

基盤の API（`api/`）は Azure Static Web Apps のマネージド関数（Node.js 22）として、サイトと一緒に公開されます。
鍵などの設定値は、Azure Portal の静的 Web アプリ →「環境変数」に登録します（コードには書きません）。

### 基盤の API の一覧
| API | 利用するアプリ | 内容 |
|---|---|---|
| `POST /api/cp-tasukuri/extract` | タスクリ（`apps/cp/tasukuri`） | メールの内容から、Azure OpenAI でタスクを抽出 |
| `GET /api/cp-wnw/news` | What'sNew ウォッチャー（`apps/cp/wnw`） | 会社HP（`https://www.midac.jp/news/`）の新着情報一覧を読み、新しい順に最大50件（`id`・`date`（YYYY-MM-DD）・`category`・`title`・`url`）を返す。読むだけで、読み先はこの URL に固定。10分間は結果を使い回す |

| 環境変数 | 用途 |
|---|---|
| `AZURE_OPENAI_ENDPOINT` | タスクリ：Azure OpenAI のエンドポイント（`https://<リソース名>.openai.azure.com`。ターゲットURIを貼っても可） |
| `AZURE_OPENAI_API_KEY` | タスクリ：Azure OpenAI のキー |
| `AZURE_OPENAI_DEPLOYMENT` | タスクリ：モデルのデプロイ名 |
| `AZURE_OPENAI_API_VERSION` | （任意）Responses API のバージョン。省略時は `2025-04-01-preview` |
| `AZURE_OPENAI_REASONING_EFFORT` | （任意）推論モデルの考える深さ。省略時は `low`（関数の時間制限に収めるため） |

## コマンド

```bash
npm install
npm run new-app -- bm meeting-room   # テンプレートから新しいアプリを作る
npm run dev:portal                   # ポータルを開発モードで表示（デモ利用者の切り替えあり）
npm run dev -w apps/bm/equipment     # アプリを開発モードで表示
npm test                             # すべてのテスト
npm run build                        # dist/ に1つのサイトとしてまとめる
```

## デモの準備

### Azure（Static Web Apps）
1. Azure ポータルで **Static Web Apps を新規作成**（プラン：Free、デプロイの詳細：**その他**）
2. 作成したリソースの「概要」→「**デプロイ トークンの管理**」でトークンをコピー
3. GitHub のこのリポジトリ →「Settings → Secrets and variables → Actions → New repository secret」
   - 名前：`AZURE_STATIC_WEB_APPS_API_TOKEN`、値：コピーしたトークン
4. （総務管理カードの確認用）Static Web Apps の「**ロール管理**」→「招待」で、
   確認用のユーザーにロール `general_affairs` を付ける

トークン未登録の間は、チェックだけ実行して公開はスキップされます。

### GitHub
1. 「Settings → General」で**リポジトリを Public** にする（組織が GitHub Free のため。Team プラン以上なら Private のままでブランチ保護を使える）
2. 「Settings → Branches → Add branch protection rule」（対象：`main`）
   - ✅ Require a pull request before merging
     - ✅ Require approvals（1）
     - ✅ Require review from Code Owners
   - ✅ Require status checks to pass → 「チェックと公開」と「部内テストの申告」を選ぶ
   - ✅ Do not allow bypassing the above settings
3. 市民役の GitHub アカウントを「Settings → Collaborators」で招待する
   （自分の PR は自分で承認できないため、市民役と AI担当役は別アカウントが必要）

### 申請フォーム（GitHub App）
市民開発者がポータルの申請フォーム（`/submit/?pr=<PR番号>`）から申請すると、API（`/api/pr-submit/<PR番号>`）が
GitHub App の権限で PR 本文の「部内テスト」「申請者の確認」欄を記入し、下書きを解除（Ready for review）します。
App が操作するので、AI担当（CODEOWNERS）には通常どおりレビュー依頼の通知・メールが届きます。
ただし GitHub の制限で、GitHub App からは下書きを解除できない（Resource not accessible by integration）ため、その場合は
App が CODEOWNERS に**レビュー依頼**を出し、PR にその旨のコメントを残します（PR は下書きのまま）。
AI担当は、内容を確認したら PR の下の「**Ready for review**」を押してから承認・マージします（押すと「部内テストの申告」などの自動チェックが動く）。
1. GitHub の組織「Midac-Holdings」→「Settings → Developer settings → GitHub Apps → New GitHub App」
   - 名前：例 `midac-citizen-submit`／Homepage URL：ポータルの URL／Webhook：**Active のチェックを外す**
   - Repository permissions：**Pull requests：Read and write**、**Contents：Read-only**（CODEOWNERS を読むため）。Metadata：Read-only は自動。ほかは No access
   - Where can this GitHub App be installed?：Only on this account
2. 作成後、「Generate a private key」で秘密鍵（.pem）をダウンロードし、App ID を控える
3. 「Install App」→ Midac-Holdings →「Only select repositories」で `citizen-dev-platform` だけを選ぶ
4. Static Web Apps（と App Service）の「環境変数」に設定する（コードやリポジトリには書かない）：
   - `GITHUB_APP_ID`：App ID
   - `GITHUB_APP_PRIVATE_KEY`：.pem ファイルの中身（`-----BEGIN` から `-----END …-----` まで全体。貼ったときに改行が空白に変わっても読める）
   - うまくいかないときは、申請フォームに「管理者向け：…」として原因（鍵を読めない／App の取り違え／未インストール／権限不足）が出る
5. ダウンロードした .pem は、設定後に PC から削除する

申請フォームを開けるのはログインした人（静的 Web アプリではテスト担当）だけです。誰が申請したかは PR（公開）には書かず、
API の記録（Functions / App Service のログ）にだけ残します。申請できるのは、1つのアプリのフォルダだけを変更した下書きの PR だけです。

### GitHub のセキュリティ機能（公開リポジトリなら無料）
「Settings → Code security」で次を有効にする。
- Dependabot alerts / security updates（使っているライブラリの脆弱性）
- Code scanning → CodeQL「Default setup」（コードの脆弱性）
- Secret Protection → Push protection（鍵を含む push をその場で止める）

## 自動チェック

PR のたびに次を実行し、1つでも失敗すると承認・マージできません（ブランチ保護を設定した場合）。

| # | チェック | 内容 |
|---|---|---|
| ① | 秘密情報 | パスワード・APIキー・トークンがコードにないか（gitleaks） |
| ② | 申告 | app.manifest.json の項目・利用できるロールが正しいか |
| ③ | テスト・ビルド | テストが通り、公開用にまとめられるか |
| ④ | 変更範囲 | 市民の PR が自分のアプリのフォルダ（`apps/<部署>/<アプリ>/`）以外を変更していないか。1つの PR で変更できるアプリは1つ。ポータル・仕組み・テンプレートの変更は CODEOWNERS（管理者）の PR のみ |
| ⑤ | 禁止パターン | 外部URL・通信処理・`eval`・HTMLの直接書き込み・Cookie・ログイン処理・環境変数を検出 |
| ⑥ | ブラウザでの送信制限（CSP） | サイト全体に「自社サイト以外からの読み込み・自社サイト以外への送信は禁止」のヘッダーを付ける。⑤をすり抜けても、ブラウザが通信を止める |
| ⑦ | 起動確認 | ビルドしたサイトを⑥と同じ条件で配信し、ポータルと各アプリを実際のブラウザで開いて、表示・エラー・外部通信・CSP違反がないかを確認 |

あわせて、**申請内容と部内テストの申告**を確認します（`.github/workflows/dept-test.yml`、チェック名「部内テストの申告」）。
市民の PR は、本文の「申請内容（必須）」欄（①アプリ名 ②機能概要 ③利用可能ユーザー ④削減される既存業務
⑤削減が期待される時間（時間/月））と、「部内テスト（必須）」欄（テストした部署・役割、確認した内容、実施済みのチェック）が
記入されていないと失敗します。下書き（Draft）の間と、管理者（CODEOWNERS）の PR は対象外です。
PR 本文を編集すると自動で再確認されます。申告は自己申告のため、内容の妥当性は AI担当が確認します。

ローカルでは `npm run check:safety`、`npm run build && npm run smoke` で同じ確認ができます。

**AI担当がすること**：①〜⑦がすべて成功していることを確認し、プレビュー2に公開して申請内容と相違ないかを触って確かめ、PR のチェックリストを確認してから承認する。

### プレビュー1とプレビュー2
| | プレビュー1 | プレビュー2 |
|---|---|---|
| 使う人・時期 | 市民（CD）と部内の人。開発中・部内テスト | AI担当。提出（Ready for review）後の確認 |
| 仕組み | 静的 Web アプリ（PR ごとに自動で作られ、push のたびに更新） | 検証用 App Service `midac-citizen-f1-stg`（本番と同じ仕組み。1つだけ） |
| 公開のしかた | 自動 | AI担当が Actions →「検証用 App Service（stg）に公開」で PR の番号を指定 |
| 開ける人 | AI担当が `preview_tester` で招待した人（部署限定のアプリも、URL を知っていれば開ける） | 社内（IP 制限）でミダックのテナントにログインできる人 |
| できないこと | Microsoft 365 へのサインインを使う機能（メールの読み取りなど） | 別の PR を公開すると上書きされる／アプリ ロール限定のページ |

手順は `appservice/README.md` の「検証用（stg）」を参照。

## デモの流れ（例）

1. **市民役**：Claude Code に「BM部の会議室予約アプリを作って」と依頼
   → `npm run new-app -- bm meeting-room` から作成、テスト、PR を作成
2. **自動チェック**：PR に結果が表示される。止まる場面も見せられる：
   - APIキーらしき文字列を書く → ① で失敗
   - `fetch('https://example.com/collect', …)` で外部にデータを送る → ⑤ で失敗（⑤を外しても ⑦ で CSP 違反として失敗）
   - ポータルや他人のアプリを書き換える → ④ で失敗
3. **プレビュー1**：PR にプレビュー1の URL がコメントされる。ログインして動作を確認（部内テスト）
4. **AI担当役**：プレビュー2に公開して確認 → PR のチェックリストを確認 → Approve → Merge
5. **本番公開**：数分でポータルに「会議室予約」カードが追加され、`/bm/meeting-room/` で開ける

## 運用メモ（決めたこと）

### プレビュー1（部内テスト用）で AI を試すとき（2026-12-22 決定）
**背景**
- プレビュー1の静的 Web アプリ（Free）では、API とテスト用の画面の地域に日本を選べない。いまは東アジア（香港）。
  画面のファイルは世界中に配信される（「Global」）。
- そのため、部内テストで AI 読み取り（`ai-document`）やタスクリの AI 抽出を使うと、文書の中身が香港の API を通る（保存はしない）。
- デザイン案・コメント・いいね、などのアプリのデータは、プレビュー1ではブラウザ内（localStorage）だけに保存する。香港には置かない。
- 本番・検証用（App Service）と保存先 `midaccitizenprod` は Japan East。
- 地域の選択と、そこに置く・通すデータの責任は使う側にある（クラウドの責任分担）。マイクロソフトが代わりに負うわけではない。

**決めたこと**
1. **当面**：静的 Web アプリの AI の鍵（`AZURE_OPENAI_*`）は残し、部内テストで AI を試すのは**見本の文書だけ**にする
   （名前・金額などを架空にしたもの。本物の契約書・社外秘の文書は使わない）。
   Claude Code は、AI を使うアプリの部内テスト用 URL を伝えるときに、このことを一言添える（CLAUDE.md）。
2. **AI を使うアプリが増えてきたら**：プレビュー1を、議事郎の App Service プラン（B2・Japan East）上の App Service に移す。
   - まずは「1つだけ置いて上書きする」形（検証用と同じしくみ。同時に部内テストできるのは1つの変更）
   - 移すと、地域が Japan East になり、IP 制限・テナント限定ログイン・Microsoft 365 サインインの機能も使える。追加費用なし
   - 気をつける点：議事郎とプランの力を分け合う。テスト担当の招待のしくみ（`preview_tester`）を、Entra のアプリ ロールか
     `ROLE_MEMBERS` に置き換える。SKYSEA の許可を新しい住所で申請し直す

**あわせて確認すること（AI担当）**
- Azure OpenAI のデプロイの種類：「グローバル（Global）」だと、日本以外で処理されることがある。日本の中だけにするなら
  「リージョン（Standard）」か「データゾーン」にする（本番の AI 読み取りにも関わる）
- `midaccitizenprod` の「データ保護」：論理的な削除（30 日）とバージョン管理がオンになっていること
- 検証用 `midac-citizen-f1-stg` の IP 制限が設定されていること（「設定」→「ネットワーク」）

### SKYSEA のアップロード許可（前方一致）
1. 本番：`https://midac-citizen-f1-f6cth9eab4hkdbah.japaneast-01.azurewebsites.net/`（許可済み）
2. 検証用：`https://midac-citizen-f1-stg-dtc4cxcubvgpb2c5.japaneast-01.azurewebsites.net/`
3. 部内テスト用：`https://lively-moss-0403f1500-*.eastasia.6.azurestaticapps.net/`（`*` は PR の番号）

ポータル（申請フォーム）にはファイルをアップする場所がないので、許可は不要。

## 制限事項（デモ）
- ログインは Static Web Apps 標準の Microsoft ログイン。**社外アカウントでもログイン可能**。
- 独自ロール（`general_affairs` 等）は Static Web Apps の招待で個別に付ける。
- 備品申請のデータはブラウザ内（localStorage）にのみ保存され、総務には届きません。
- Free プランのプレビュー環境は同時に3つまで。

## 本番に向けて
1. Static Web Apps を **Standard プラン**にし、**自社テナント限定の Entra ID 登録**（カスタム認証）に切り替える
2. Entra の**セキュリティグループ → ロール**の変換（`rolesSource`）を追加し、招待制をやめる
3. リポジトリを **Private**（GitHub Pro 以上、または組織のリポジトリ）に戻し、ブランチ保護を維持する
4. 個人情報を扱うアプリは別の Static Web Apps に分離する
