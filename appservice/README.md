# App Service（F1）試作：準備の手順（AI担当）

今の Static Web Apps（SWA）はそのまま残し、同じ内容を App Service（F1・無料）にも公開する試作です。
F1 では、**ミダックのテナント限定ログイン**と **IP 制限**が無料でかけられます。

| | SWA（今） | App Service F1（試作） |
|---|---|---|
| ログイン | どの Microsoft アカウントでも通る | ミダックのテナントだけ |
| IP 制限 | なし | あり |
| ロール | SWA の「ロール管理」（招待・25人まで） | Entra の「アプリ ロール」（人数の上限なし・グループも可） |
| PR ごとのプレビュー | あり | なし（プレビューは引き続き SWA を使う） |

## 1. App Service を作る
Azure Portal →「App Service」→「作成」→「Web アプリ」
- 公開：コード／ランタイム スタック：**Node 26**／OS：**Linux**
- 価格プラン：**Free F1**
- 名前：例 `midac-citizen-f1`（URL は `https://<名前>.azurewebsites.net`）

作成後：
- 「設定」→「構成」→「全般設定」→ スタートアップ コマンド：`npm start`
- 同じ画面の「SCM 基本認証の発行資格情報」：**オン**（GitHub からの公開に使う）

## 2. ログイン（ミダックのテナント限定）
「設定」→「認証」→「ID プロバイダーを追加」→ **Microsoft**
- アプリの登録：**新しいアプリの登録を作成**（名前：例 `citizen-portal-f1`）
- サポートされているアカウントの種類：**現在のテナント - シングル テナント**
- 認証されていない要求：**HTTP 302 リダイレクト（推奨）**

## 3. ロール（アプリ ロール）
Entra ID →「アプリの登録」→ 2 で作ったアプリ →「アプリ ロール」→ 次の3つを作成
（許可されたメンバーの種類：ユーザー/グループ、値＝下の名前）
- `portal_admin`（管理画面）／`cp_contract`（契約情報抽出）／`general_affairs`（総務管理）

Entra ID →「エンタープライズ アプリケーション」→ 同じアプリ →「ユーザーとグループ」→「割り当ての追加」
で、人（またはグループ）とロールを割り当てる。割り当てがない社員も、全社員向けのアプリは使える。

### 部署限定のアプリ（メールアドレスでロールを付ける・P1 不要）
Entra のグループをロールに割り当てるには Entra ID P1 が必要なため、部署ごとのロールは **環境変数 `ROLE_MEMBERS`** で付けられる。
- 「設定」→「環境変数」→ 名前 `ROLE_MEMBERS`、値は「ロール=メールアドレス,メールアドレス」を「;」で区切って並べる
  - 例：`hr_members=yamada@midac.jp,sato@midac.jp; ga_members=suzuki@midac.jp`
  - メールアドレスは **サインインに使うアドレス**（UPN。例：yamada@midac.jp）。大文字・小文字は区別しない
  - ロール名は半角英小文字・数字・_（`authenticated` などの予約語は不可）
- 人事部だけのアプリは、`app.manifest.json` を `"access": ["hr_members"]` にする（人事部のアプリはすべて同じロール）
- 人の追加・削除は、この値を書き換えて「適用」するだけ（再公開は不要。App Service が自動で再起動する）
- 市民開発者は、ポータルの「＋ アプリを作る」で ③ を「部署全員」「特定メンバー」にすると、利用者のメールアドレスを入力し、
  **AI担当への連絡文**（最後の行が `ロール=メールアドレス,…` の形）をメール・Teams で送ってくる。その行を `; ` でつないで足す
  - ロール名は、部署全員が `<部署コード>_members`（部署のアプリで共通。すでにある人は足さなくてよい）、特定メンバーが `<部署コード>_<アプリ名>`
- 連絡文の**宛先**（システムの転送用アドレスなど）は、ポータルの管理画面（`/admin/`）→「設定」で変えられる（`portal_admin` ロールの人だけ）。
  市民開発者の画面に「Outlook で開く」「メールアプリで開く」が出て、宛先・件名・本文が入った新しいメールが開く
  - 値は `/home/data/citizen-portal/settings.json` に保存（App Service の永続ディスク。再起動・再公開でも残る）
  - 一度も保存していないときは、環境変数 `MEMBERS_NOTICE_TO`（任意）の値を使う
  - 静的 Web アプリ（テスト用ポータル）では画面から変えられないので、環境変数 `MEMBERS_NOTICE_TO` に入れる
- Entra のアプリ ロール（上）と合わせて使える。書き方の誤りは App Service のログに「ROLE_MEMBERS：…」と出る
- **メールアドレスをリポジトリ（公開）に書かない**ため、一覧はこの環境変数にだけ置く
- 検証用（stg）の App Service にも、確認に必要な人の分を同じ形で入れる
- 部内テスト用の静的 Web アプリ（プレビュー1）は別の仕組み（`ROLE_MEMBERS` は効かない）。
  プレビュー1では、部署限定アプリも **`preview_tester` で招待した人なら URL から開ける**（アプリのロールを招待し直さなくてよい）。
  プレビュー1には実データが入らないため。画面のつくり自体を見せたくないアプリ（人事など）は、テスト担当をその部署の人に限る。
  「限られた人しか開けないこと」は、プレビュー2（検証用）と本番で、`ROLE_MEMBERS` に登録した人・していない人で開いて確かめる

### 管理画面：開発の状況・アーカイブ・削除
- **開発の状況**：① 開発中（下書き PR）② PR 申請中（申請フォームから申請済み。承認済み・修正依頼中も表示）③ 本番リリース済み（公開中のアプリ数と最近のリリース）。
  GitHub の PR から集計する（申請フォームと同じ GitHub App を使う。追加の設定は不要。1分ごとに更新）。対象は1つのアプリのフォルダだけを変える PR
- **アーカイブ**：ボタンですぐ非公開（ポータルのカード・人気ランキングから消え、ページと API は「公開を終了しました」＝ 410）。「公開に戻す」で元に戻せる。
  記録は `/home/data/citizen-portal/settings.json`（App Service の永続ディスク）。静的 Web アプリ（プレビュー）では使えない
- **削除**：アーカイブしたアプリだけ「削除の依頼文」が出る。Claude Code に貼ると、フォルダを消す PR ができる（マージで削除）。
  利用者を限るアプリは、ほかに使うアプリがなければ ROLE_MEMBERS からロールを消す

## 4. 環境変数
「設定」→「環境変数」に、SWA と同じ AI の設定を入れる
`AZURE_OPENAI_ENDPOINT` / `AZURE_OPENAI_API_KEY` / `AZURE_OPENAI_DEPLOYMENT`（あれば `AZURE_OPENAI_REASONING_EFFORT`）

## 5. IP 制限
「設定」→「ネットワーク」→「公衆ネットワーク アクセス」→「選択した仮想ネットワークと IP アドレスから有効」
- メイン サイト：会社の出口 IP を「許可」で追加。一致しない場合の動作：**拒否**
- 高度なツール サイト（SCM）：**制限しない**（GitHub からの公開に使うため。発行資格情報がないと使えない）

## 6. GitHub から公開する
- GitHub → Settings → Environments →「New environment」：名前 `production`
  - Deployment branches and tags：**Selected branches and tags** → `main` だけを追加
- App Service の「概要」→「**発行プロファイルのダウンロード**」
- `production` の Environment secrets：`AZURE_WEBAPP_PUBLISH_PROFILE` ＝ ダウンロードしたファイルの中身
  - ⚠ リポジトリのシークレット（Settings → Secrets and variables → Actions）には置かない。
    市民のブランチで書き換えたワークフローからも使えてしまうため
- GitHub → Settings → Secrets and variables → Actions → Variables：`AZURE_WEBAPP_NAME` ＝ App Service の名前
- Actions →「App Service（F1 試作）に公開」→「Run workflow」（以後は main へのマージで自動）

## 7. そのほか
- タスクリ：Entra の Taskuri-Trial に、リダイレクト URI（SPA）`https://<名前>.azurewebsites.net/cp/tasukuri/` を追加
- 会社のアップロード制限：`<名前>.azurewebsites.net` の許可を情報システム部門に依頼

## 8. ファイルの保存先（Blob Storage）
アプリでアップしたファイルを残す（`/api/files/<アプリID>`。`tools/app-capabilities.json` で `file-storage` を許可したアプリだけ）。
- 保存先：ストレージ アカウント `midaccitizenprod`（Japan East・ZRS・Hot）。**アプリごとにコンテナ**（名前＝アプリ ID。例：`ac-ca`）
  - コンテナの中は `<種類>/<年>/<月>/<日>/<時分秒>_<乱数>_<元のファイル名>`（日本時間。フォルダは自動）
  - 誰が・いつアップしたか、元の名前、SHA-256 を Blob のメタデータ（`uploadedby` `uploadedat` `originalname` `sha256` `kind` `app`）に残す
  - 同じ名前での上書きはしない。消すのは AI担当が Portal で行う（論理的な削除 30 日・バージョン管理で戻せる）
- コンテナは **App Service の起動時に自動で作る**（`api/src/generated/file-apps.json` にあるアプリ。あれば何もしない）
- 接続は**マネージド ID**（鍵なし。外部ライブラリも使わず、Blob の REST API を直接呼ぶ）
- 設定（済み・2026-12-11）：
  - ストレージ：キーへのアクセス 無効／匿名アクセス 無効／TLS 1.2／論理的な削除 30 日（BLOB・コンテナー）／バージョン管理 オン
  - IAM：App Service のマネージド ID と AI担当に「ストレージ BLOB データ共同作成者」（アカウント単位）
  - App Service の環境変数：`DATA_BLOB_URL` = `https://midaccitizenprod.blob.core.windows.net`
  - ネットワーク：App Service は VNet `gijiro1` のサブネット `snet-citizen-app`（10.1.200.0/27・NAT `gijironat-new`・
    サービス エンドポイント Microsoft.Storage）。議事郎の `default` サブネットとは分ける（議事郎のストレージ通信に影響させないため）。
    ストレージ側は「選択した仮想ネットワークと IP アドレス」で、`snet-citizen-app` と会社の出口 IP だけを許可
  - `gijiro-plan` で使えるサブネットは 2 つまで（`default` と `snet-citizen-app` で上限）。stg も `snet-citizen-app` を使う
- 保存先がつながらないとき：App Service のログ（「ログ ストリーム」）に `files:` で始まる行が出る
  （例：`AuthorizationPermissionMismatch` は IAM、`AuthorizationFailure` はストレージのネットワーク設定を確認）
- 静的 Web アプリ（プレビュー1）では保存しない（マネージド ID が使えず、鍵を置くことになるため）。画面に「保存しません」と出る

## F1 の制約
1日あたりの CPU 時間・転送量に上限があり、超えるとその日は止まる。しばらく使わないとスリープし、次の表示が遅い。稼働保証（SLA）なし。

---

# 検証用（stg）＝プレビュー2：マージ前に本番と同じ仕組みで確認する

市民の PR が提出（Ready for review）されたら、AI担当がこの検証用（**プレビュー2**）に公開し、申請内容と相違ないかを確認する。
（PR ごとに自動で作られる静的 Web アプリのプレビューは **プレビュー1**。市民の開発中と部内テストに使う）

PR ごとのプレビュー（静的 Web アプリ）は URL が PR ごとに変わり、サインインの戻りにアプリのログインが割り込むため、
タスクリのメール読み取りなど **Microsoft 365 へのサインインを使う機能は確認できない**。
そこで、本番と同じ仕組み（App Service・テナント限定ログイン・IP 制限）の検証用を1つ置き、PR の内容を手動で公開して確認する。

| | 本番 | 検証用（stg） |
|---|---|---|
| 名前 | `midac-citizen-f1` | `midac-citizen-f1-stg` |
| App Service プラン | F1 | `gijiro-plan` |
| ログイン（Easy Auth）のアプリ登録 | `citizen-portal-f1` | `Taskuri-Trial`（`b43a7140-b3f7-474c-882e-c483b8f17e5e`） |
| 公開 | main へのマージで自動 | Actions から手動（PR の番号を指定） |
| GitHub の環境 | `production` | `staging` |

## 1. App Service を作る
Azure Portal →「App Service」→「作成」→「Web アプリ」
- 名前：`midac-citizen-f1-stg`／公開：コード／ランタイム スタック：**Node 26**
- App Service プラン：**`gijiro-plan`**（OS・リージョンはプランに合わせて決まる。**Linux のプランであること**を確認する。
  Windows のプランだと `npm start` で起動しないため、この手順では動かない）

作成後：
- 「設定」→「構成」→「全般設定」→ スタートアップ コマンド：`npm start`
- 同じ画面の「SCM 基本認証の発行資格情報」：**オン**（GitHub からの公開に使う）
- 「概要」の「既定のドメイン」を控える（以下 `<stgのURL>`。例：`midac-citizen-f1-stg-xxxx.japaneast-01.azurewebsites.net`）

## 2. ログイン（Easy Auth）：Taskuri-Trial を使う
「設定」→「認証」→「ID プロバイダーを追加」→ **Microsoft**
- アプリの登録の種類：**このディレクトリ内の既存のアプリの登録を選択する** → `Taskuri-Trial`
- クライアント シークレットの有効期限：既定のまま（Taskuri-Trial にシークレットが1つ作られる）
- 認証されていない要求：**HTTP 302 リダイレクト（推奨）**

追加後、Entra ID →「アプリの登録」→ Taskuri-Trial →「認証」で確認する：
- 「**Web**」に `https://<stgのURL>/.auth/login/aad/callback` があること（ポータルが自動で追加する。なければ追加）
- 「暗黙的な許可およびハイブリッド フロー」の「**ID トークン**」にチェックがあること（Easy Auth が使う）
- 「**シングルページ アプリケーション**」に `https://<stgのURL>/cp/tasukuri/` を追加する（タスクリのメール読み取り用）

> 注意：アプリ ロール（`portal_admin` など）は本番のアプリ登録（`citizen-portal-f1`）に作ってあるため、
> 検証用では**ロール限定のページ（管理画面・契約情報抽出など）は開けない**。全社員向けのページ（タスクリなど）は確認できる。
> ロール限定のページも検証用で確認したい場合は、Taskuri-Trial に同じアプリ ロールを作り、確認する人に割り当てる。

## 3. 環境変数
本番と同じ AI の設定を入れる：`AZURE_OPENAI_ENDPOINT` / `AZURE_OPENAI_API_KEY` / `AZURE_OPENAI_DEPLOYMENT`（あれば `AZURE_OPENAI_REASONING_EFFORT`）

## 4. IP 制限（本番と同じ）
「設定」→「ネットワーク」→「公衆ネットワーク アクセス」→「選択した仮想ネットワークと IP アドレスから有効」
- メイン サイト：会社の出口 IP を「許可」で追加。一致しない場合の動作：**拒否**
- 高度なツール サイト（SCM）：**制限しない**（GitHub からの公開に使うため）

## 5. GitHub の準備
- GitHub → Settings → Environments →「New environment」：名前 `staging`
  - Deployment branches and tags：**Selected branches and tags** → `main` だけを追加
    （ワークフローは main のものが動き、PR の内容は取り出してビルドするだけなので、main だけで足りる）
  - 任意：Required reviewers に AI担当を入れると、公開の前に承認が必要になる
  - Environment secrets：`AZURE_WEBAPP_PUBLISH_PROFILE` ＝ 検証用 App Service の「発行プロファイル」の中身
    （⚠ リポジトリのシークレットには置かない）
  - Environment variables：`AZURE_WEBAPP_NAME_STG` ＝ `midac-citizen-f1-stg`

## 6. 使い方
1. GitHub → Actions →「検証用 App Service（stg）に公開」→「Run workflow」
2. 「公開する PR の番号」に PR の番号（例：`23`）を入れて実行（空なら main）
3. 終わると、その PR に「プレビュー2に公開しました」と URL がコメントされる。`https://<stgのURL>/` を開いて確認する

- 検証用は1つだけなので、別の PR を公開すると上書きされる。
- PR のコードは、鍵を持たないジョブでビルドする。公開するジョブは、そのビルド結果（ファイル）を受け取るだけで PR のコードは実行しない。
- 他人のフォーク（外部）からの PR も指定できてしまうので、中身を確認してから公開する。

---

# 人気ランキング（アプリの利用回数）

ポータルの「人気ランキング」は、App Service のサーバー（`appservice/usage.mjs`）が数えた利用回数を表示する。
- 利用＝ログインした人がアプリのページ（`/<部署コード>/<アプリ名>/`）を開いたこと。同じ人・同じ日（日本時間）・同じアプリは1回
- 保存するのは「日付・アプリ・回数」だけ（誰が開いたかは保存しない）。過去120日分を残し、ポータルには過去30日を出す
- 保存先：`/home/data/citizen-portal/usage.json`（App Service の永続ディスク。公開しても消えない）。環境変数 `USAGE_FILE` で変更できる
- ランキングの API（`/api/usage/ranking`）は、その人が使えるアプリだけを返す
- 静的 Web アプリ（プレビュー1）では数えないため、ランキングは表示しない
- F1 は1台で動く前提（複数台にスケールアウトすると、台ごとに数え方がずれる）
