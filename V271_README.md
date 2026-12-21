# Map Riddle（観コレ）v2.7.1 React Native版

最新 develop（TRYTH-dev/map-riddle、commit
`c79e38b1bab23ca3bc00779ee9df6d524cd98aa3`、2026-12-21 18:01 JST、
PR #417 マージ）の `app/` を土台に、v2.7.0.1
（`workspace/map-riddle-drive-improved/`）の改良を移植した版です。
競合箇所は上流（develop）優先とし、移植内容は下記の通りです。

- アプリ内バージョン `2.7.1` / Android versionCode `32`
  （ABI分割APKは 321〜324、arm64-v8a は 322）/ iOS buildNumber `"32"`
- Android package `com.mapriddle.android`、iOS bundleIdentifier
  `com.mapriddle.ios`、scheme `mapriddle`

## develop から取り込んだ主な新機能（上流のまま）

歩数表示、バックグラウンド位置記録・足跡マップ、霧レイヤ、
時間連動の明るさ（OM-1d）、ランキング、ニックネーム登録、
効果音、デバッグモード等。正式ビルド（Gradle/EAS）では
ネイティブモジュール込みでそのまま動く想定です（実機未確認）。

## v2.7.0.1 から移植した改良

- **設定シート**（各タブのヘッダー右の歯車ボタン。地図タブは
  足跡/2D・3Dボタンの隣、マイページは言語切替の隣）:
  テーマ（端末に合わせる / ライト / ダーク / 時間設定＋ダーク開始・終了時刻）、
  言語（4言語）、バージョン表示。一般ユーザー向け項目のみ。
  テーマは `Appearance.setColorScheme` で全画面・地図に即時反映し、
  設定は端末に保存。ルートに SafeAreaProvider を追加
- **接続先の既定を本番に変更**: `app.json` の `extra.apiBaseUrl` は
  `https://map-riddle.zyuuuukak1n.dev`。ステージングは
  `EXPO_PUBLIC_API_BASE_URL=https://stage-map-riddle.zyuuuukak1n.dev`
  または EAS preview プロファイル（ステージング設定済み）。
  expo-router の asyncRoutes を Android/iOS でも有効化
- **見切れ防止レイアウト補正**: 設定シート/ガチャ結果/言語選択/
  ニックネーム/足跡モーダルの高さ上限＋本文スクロール化、
  スポットカード幅上限560、ルートパネル/ウェルカムバナー/
  位置エラー/検索パネル/足跡パネルの高さ上限、地図HUDと
  テキストボタン40箇所の固定高さ→最小高さ＋上下余白、
  行レイアウトの flexShrink / minWidth:0 / flexWrap
- **lint 0件**: eslint 設定を追加し、既存37エラーを修正
  （フックでない `use*Ticket` 等を `consume*` に改名、画像エラー状態の
  キー化、カテゴリ/セクション/初期ローディング等の派生化、
  ref書き込みの effect 移動、メモ化依存の適正化。サーバー同期・
  外部ジャンプ・クイズ初期化など正当な effect 内 setState 8箇所は
  理由コメント付きで個別に許可）
- **サイズ設定**: `android/` の ABI分割（arm64-v8a 等＋universal）、
  `reactNativeArchitectures=arm64-v8a` 既定、shrinkResources、
  Hermesバンドル圧縮、GIF無効化を移植。未使用コンポーネント
  （animated-icon / web-badge / hint-row / external-link）と
  未使用画像を削除、スプラッシュ画像を縮小。
  `android/` の manifest には新機能分の権限
  （バックグラウンド位置・活動認識・前景サービス・通知）を追加済みだが、
  正式ビルド前に `expo prebuild` との差分確認を推奨

## バンドル差し替えAPK（dist/）

Gradleビルドができない環境向けに、Drive版APKを土台として
v2.7.1のJSバンドル（Hermesバイトコード）と埋め込み app.config を
差し替え、lib/ を arm64-v8a のみに削減して zipalign＋debugキー署名
したAPKです。生成手順は `scripts/build-bundle-apk.py` の冒頭参照。

- 本番: `dist/map-riddle-v2.7.1-arm64.apk`（約50.3MB、本番接続）
- ステージング: `dist/map-riddle-v2.7.1-staging-arm64.apk`
  （約50.3MB、ステージング接続。ランキング/実績等の確認用）

制約:
- manifest の versionCode/versionName は Drive版のまま（1 / 1.0.0）。
  アプリ内表示（設定シート等）は app.config 由来で 2.7.1
- 署名は v2.7.0/v2.7.0.1 バンドル差し替えAPKと同じ debug キー。
  Drive版・ネイティブKotlin版とは署名が異なるため上書き不可
  （アンインストールが必要でログイン状態は消える）。
  v2.7.0.1 差し替えAPKへの上書き可否は実機確認が必要
  （同じ署名・同じ manifest versionCode）
- arm64-v8a 専用。32bit端末・エミュレータ(x86_64)では動かない
- ネイティブ側の改良（ABI分割設定・shrinkResources等）と
  新機能のネイティブモジュールは未反映。スプラッシュ背景色など
  ネイティブリソースは Drive版のまま
- expo-updates は Drive版 manifest で無効化されているため OTA 更新は来ない

### スタブ化したネイティブモジュール（差し替えAPKのみ）

Drive版APKに無いモジュールは、バンドル生成時に
`MR_STUB_NATIVE=1` で `stubs/` のスタブへ差し替えています
（`metro.config.js`。通常ビルドには影響しません）。

| モジュール | 差し替えAPKでの挙動 |
|---|---|
| expo-video | ガチャ演出動画は再生されず結果表示に直行 |
| expo-audio | 効果音は無音（音源リソースも Drive版APKに無い） |
| expo-sqlite | 足跡DBはメモリ内のみ（有効化フラグと訪問セルをセッション内保持、ポイント履歴は空・再起動で消える） |
| expo-task-manager | バックグラウンド位置タスクは動かない（足跡のバックグラウンド記録不可） |
| expo-sensors | 歩数計は利用不可表示、歩数は0 |
| expo-linear-gradient | 単色（グラデーション先頭色）の View で代替 |

その他:
- expo-notifications は JS から未使用（プラグイン設定のみ）のため
  スタブ不要。通知機能は差し替えAPKでは動かない
- バックグラウンド位置記録は、Drive版 manifest に権限・前景サービスが
  無いため差し替えAPKでは有効化できない見込み（実機未確認）
- 参照リソース確認: `assets_images_icon` /
  `assets_images_badgefallback` / `assets_images_pindefault` は
  Drive版APK内に存在。`assets_sounds_*` は存在しないが、
  expo-audio スタブが音源を参照しないため問題なし

正式版は Android Studio / EAS で Gradle ビルドしたものを使うこと。

## 検証結果

- `tsc --noEmit`: 成功
- `eslint .`: **0エラー**（移植前37件）
- `expo config`: version 2.7.1 / versionCode 32 / buildNumber 32 /
  接続先本番を確認。ステージング版はバンドル内
  `EXPO_PUBLIC_API_BASE_URL` と app.config の両方をステージングに設定
- `expo export` Android バンドル成功（本番・ステージング、
  Hermesバイトコード約5.3MB、スタブ有効）
- APK: apksigner verify 成功（v2/v3、debugキー、
  v2.7.0.1差し替えAPKと同一証明書）、zipalign チェック成功、
  aapt2 badging は Drive版由来の 1 / 1.0.0、
  lib/ は arm64-v8a のみ、app.config の version/接続先を確認
- APKビルド（Gradle）: この環境では未実施。
  Android Studio / EAS でビルドしてください

## 実機確認項目（未確認）

- 起動、地図（2D/3D・現在地・霧・時間連動の明るさ）、
  Google/Appleログイン復帰、ニックネーム登録
- 設定シート: テーマ切替（ライト/ダーク/時間設定の時刻境界）、
  言語切替、バージョン表示 2.7.1
- スタンプ/アバター/ガチャ（動画なしで結果直行）/クイズ/ランキング
- ステージング版でのランキング・実績表示
- 足跡・歩数が「利用不可/0」表示で崩れないこと（差し替えAPK）
- v2.7.0.1 差し替えAPKへの上書きインストール可否
