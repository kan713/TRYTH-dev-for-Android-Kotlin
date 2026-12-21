# RN 追随フロー設計（Web 更新 → RN 移植の自動化）

承認：2026-12-18 矢野さん（TRYTH チャット）
目的：メンバーは Web だけを開発する。Web の更新が develop にマージされたら、クロ側が即時に検知・分類し、必要な分だけ RN 版へ移植する。メンバーの開発フロー（feature ブランチ → PR → develop）は Web・RN とも従来どおりで変えない。

## 1. 全体像

| 段階 | 担い手 | 自動化 |
|---|---|---|
| Web PR が develop にマージ | メンバー／矢野さん（マージ判断） | 従来どおり（人間） |
| 検知・分類 | クロ（定期ジョブ `tryth-rn-followup`、15 分間隔） | 自動 |
| 分類結果の通知 | Discord「🤖｜ステージングレビュー」＋移植時は TRYTH チャット | 自動 |
| RN 移植の実装 | agy（メイン PC、確立済みの委任手順） | 委任開始まで自動 |
| RN PR のマージ判断 | 矢野さん | 人間（ここだけ） |
| テスト端末への配信 | GitHub Actions（EAS Update staging チャンネル） | 自動（本書 §5） |
| 本番への配信 | GitHub Actions（EAS Update production チャンネル、main push 時） | 自動 |

## 2. なぜ検知・分類は cron ジョブで、配信は GitHub Actions か

- 分類は「PR の diff と本文を読んで、RN に影響するか・実装意図が何か」を判断する作業で、LLM の判断が要る。GitHub Actions 単体では担えない。
- 既存のステージングレビュー基盤（9:00／12:00／15:00 レビュー＋自動修正＋フォローアップ、15 分間隔の精査ジョブ群）が、同じ「定期ジョブ＋状態ファイル＋Discord 通知」の形で安定稼働している。同じ基盤に乗せると、状態管理・通知・失敗時の扱いを既存の作法で統一できる。
- 一方、EAS Update の publish は定型処理なので GitHub Actions が適している（develop／main への push がそのままトリガーになり、検知遅延もない）。
- 検知の遅延は最大でジョブ間隔（15 分）。矢野さんの「即座に寄せて」という希望に対し、検知＝数分〜15 分、移植＝規模により数十分〜数時間、マージ後の配信＝数分、という内訳を提示済み。

## 3. 分類ルール（変更パスによる一次分類＋内容確認）

対象は「develop にマージされ、`html/` 配下の変更を含む PR」。RN 側だけの PR（`app/` のみ）は対象外。リリース PR・バックマージ PR は対象外（中身の個別 PR が別途対象になるため二重に扱わない）。

| 変更の内容 | 分類 | 根拠 |
|---|---|---|
| データ系のみ（`html/assets/badges/**`、`*.sql`、`db/**`、スポット追加バッチ等） | RN 対応不要 | データは API 経由で両環境に自動反映される |
| RN 対象外画面のみ（`html/spot_admin.php`、`html/api/admin/**`、`html/dashboard.html`、`html/share.html`、`html/api/share_state.php`） | RN 対応不要 | 移行仕様書で管理 GUI・ダッシュボード等はアプリ対象外と決定済み |
| API のみ（`html/api/**` のみ、画面ファイルなし） | 原則 RN 対応不要 | ただし diff・PR 本文からレスポンス形式（キー追加・削除・型変更）の変更が疑われる場合は「要判断」に格上げし、Discord スレッドで報告する |
| 画面・見た目・文言（`html/*.html`、`html/script/**`、`html/style.css`、`html/data/lp-updates.json` 等） | RN 移植が必要 | UI パリティの対象 |
| 上記の混在 | RN 移植が必要 | 移植 PR の中で不要部分は扱わない |

補足：
- 分類に迷うもの、意図的設計の可能性が残るものは「要判断」として Discord のスレッドで報告し、勝手に移植しない（ステージングレビューの誤指摘防止ルールと同
...[truncated 3905 chars]様）。
- API のみの変更でも、RN が使っているエンドポイントの仕様変更は移植側の追随が要ることがある。一次分類で「対応不要」に倒しすぎないよう、内容確認で拾う。

## 4. 定期ジョブ `tryth-rn-followup`（ジョブ本文）

有効化は §6 の手順で別途承認を得てから行う。このPRには含めない。

```
あなたは TRYTH-dev/map-riddle の「RN 追随フロー」の検知・分類ジョブです。15 分ごとに実行されます。

状態ファイル: ~/workspace/goals/tryth-staging-environment-reviews/hidden_files/rn-followup-state.json
  { "last_merged_at": "<ISO8601>", "last_pr_number": 0, "delegation_enabled": false }
  ファイルが無ければ last_merged_at = 実行時刻 で初期化し、過去分は処理せず終了する。

手順:
1. PAT ヘルパー（~/workspace/custom-connectors/custom.github-pat/bin/github_api.py）で、
   base=develop・state=closed の PR を新しい順に取得し、merged_at が last_merged_at より後のものを
   古い順に処理する。マージされていないものは無視する。
2. 各 PR の変更ファイル一覧を取得する。html/ を含まない PR は対象外として記録だけする。
   リリース PR・バックマージ PR（タイトルまたは本文から判別）も対象外。
3. html/ を含む PR を app/docs/rn-followup-flow.md §3 のルールで分類する。
   一次分類はパスで行い、「API のみ」は diff の要約を読んでレスポンス形式の変更がないか確認する。
   分類は「RN 対応不要」「RN 移植が必要」「要判断」のいずれか。
4. 分類結果を Discord「🤖｜ステージングレビュー」(1577513990257508515) へ PR ごとに1件投稿する
   （PR 番号・タイトル・分類・理由・変更ファイルの要約）。「要判断」と「RN 移植が必要」はスレッドを作る。
5. 「RN 移植が必要」の場合:
   - TRYTH チャットへも通知する。
   - state の delegation_enabled が true の場合のみ、agy 委任を開始する
     （プロンプトファイル作成 → PC の C:\Users\YanoY\ へ配置 → WMI 切り離し起動 → 完了監視 cron 設置、
      という既存スライスの確立手順どおり）。開始前に agy usage で Gemini グループ週次残量を確認し、
      15% 未満なら委任せず TRYTH チャットで相談する。
   - delegation_enabled が false の間は、委任はせず「委任待ち」として TRYTH チャットに上げる。
6. 処理した最後の PR の merged_at と番号で状態ファイルを更新する。
7. 対象 PR が無い回は何も投稿せず終了する（イベント時のみ通知）。
秘密情報（トークン等）を投稿・記録に含めない。
```

## 5. 前提条件（このフローが実際に回るために必要なこと）

| # | 項目 | 状態（2026-12-18 確認） | 担当 |
|---|---|---|---|
| 1 | expo-updates の導入（`app/package.json` への追加） | **未導入**。現行パッケージに含まれていないことを確認済み | agy（PC で `npx expo install expo-updates` → 別 PR） |
| 2 | EXPO_TOKEN の GitHub Secrets 登録 | **未登録**（Secrets 一覧に無いことを確認済み） | 矢野さん（下記手順） |
| 3 | OTA 対応ビルド | Build 2 は OTA を受けられない（expo-updates と updates 設定が入っていないため）。前提 1・2 と本 PR の設定を含んだ **Build 3 から** OTA が届く | クロ（EAS ビルド） |
| 4 | staging／production チャンネルの作成 | ワークフロー側で `eas channel:create` を試行する作りにしてある。初回ビルド時にも自動作成される | 自動 |

EXPO_TOKEN の登録手順（矢野さん作業）：
1. https://expo.dev にログイン → アカウント設定 → Access tokens → 「Create token」でトークンを作成（名前は任意、例：`github-actions-eas-update`）
2. GitHub の TRYTH-dev/map-riddle → Settings → Secrets and variables → Actions → 「New repository secret」で、名前 `EXPO_TOKEN`、値に作成したトークンを登録
3. トークンの値はチャットや通常ファイルに書かない（Secrets 登録のみ）

## 6. 有効化の手順（ジョブ側）

1. このPRと、前提条件 1（expo-updates 導入 PR）をマージする
2. EXPO_TOKEN の登録を確認する
3. 状態ファイルを初期化する（`last_merged_at` ＝ 有効化時刻、`delegation_enabled: false`）
4. cron に `tryth-rn-followup`（15 分間隔、本文は §4）を登録する
5. 最初の 24 時間は報告のみ（delegation_enabled: false）で運用し、分類の精度を見てから agy 委任の自動開始（delegation_enabled: true）に切り替える
