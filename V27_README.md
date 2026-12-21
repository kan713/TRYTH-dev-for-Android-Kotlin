# Map Riddle（観コレ）v2.7.0 Drive版ベース改良版

Driveで共有されていたAPK（141MB、Expo / React Native / MapLibre、v1.0.0）を
ベースに、対応する develop ソース（`app/`、Expo 58 / RN 0.88）を改良した版です。
APKのコードはコピーせず、ソース側を改良しています。

- version `2.7.0` / Android versionCode `30`（ABI分割APKは 301〜304 に
  オフセット。arm64-v8a は 302）/ iOS buildNumber `"30"`
- Android package `com.mapriddle.android`、iOS bundleIdentifier
  `com.mapriddle.ios`、scheme `mapriddle`

## Drive版APKとの対応確認

Drive版APKを解析（実行はせず、構成と文字列のみ）した結果:

- 画面/APIは develop ソースと一致（地図・スタンプ・クイズ・アバター/ガチャ・
  マイページ、Google+Appleログイン、4言語、3D。APIパス一覧も同一）
- 141MBの内訳: ネイティブライブラリ4ABI分が約133MB
  （x86_64 37.0MB / x86 36.5MB / arm64-v8a 35.1MB / armeabi-v7a 24.7MB。
  最大は libmaplibre.so 約11MB×4）、classes.dex 約5.0MB（圧縮後）、
  Hermesバンドル 3.9MB、リソース約4.0MB
- 差分（Drive版が古い設定）: version 1.0.0 / versionCode 1、スプラッシュ
  背景 `#208AEF`・幅76、adaptive icon背景 `#E6F4FE`、expo-videoプラグイン
  なし、updates設定なし、接続先ステージング固定

## v2.7.0の改良内容

### サイズ
- ABI分割を有効化（`android/app/build.gradle` の `splits.abi`）。
  arm64-v8a / armeabi-v7a / x86 / x86_64 の個別APK＋universal APKを生成。
  `reactNativeArchitectures` の既定は `arm64-v8a` のみに変更（ローカル
  ビルド高速化）。全ABI入りuniversalが要る場合は
  `./gradlew assembleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64`
- release の minify（既存有効）に加え `shrinkResources` を有効化、
  Hermesバンドル圧縮（`android.enableBundleCompression`）を有効化
- 未使用の直接依存を削除: `@expo/ui` / `expo-device` / `expo-glass-effect`
  （ただし `@expo/ui` と `expo-glass-effect` は expo-router の依存として
  残るため、サイズ効果は限定的）。GIF対応（fresco animated-gif）を無効化
  （アプリ内でGIF不使用）
- 未使用コンポーネント（animated-icon / web-badge / hint-row /
  external-link）と未使用画像（react-logo / tabIcons / tutorial-web /
  logo-glow / expo-logo / expo-badge）を削除。スプラッシュ画像を
  1024px→512pxに縮小（1.06MB→0.34MB）

**サイズ見込み**: Drive版141MBのうちarm64-v8a分だけなら
35.1MB（lib）＋約13MB（dex/バンドル/リソース）で**約48MB**。
さらに shrinkResources・バンドル圧縮・GIF無効化で数MB減る見込みです
（実測は未ビルドのため見込み）。Play配布はAAB（EAS production設定済み）
にすると端末ごとにarm64分だけ配信されます。

### 起動・動作
- Hermes有効を確認（`hermesEnabled=true` 維持）
- expo-router の asyncRoutes を Android/iOS でも有効化（画面の遅延読み込み）
- 画像は expo-image の `memory-disk` キャッシュを全リモート画像に統一
  （SpotCard / プロフィール写真に追加）。リストは FlatList 仮想化済みを確認
- render中のref書き込み・effect内setState・手動メモ化の依存不一致など、
  再レンダリングの無駄や不整合の元を修正（下記lint）

### 機能の補完
- **設定シート**を追加（各タブのヘッダー右の歯車ボタン。地図タブは2D/3D
  ボタンの隣、マイページは言語切替の隣）:
  テーマ（端末に合わせる / ライト / ダーク / 時間設定＋ダーク開始・終了時刻）、
  言語（4言語）、バージョン表示。一般ユーザー向け項目のみで、API接続先や
  キーのような開発者向け項目は入れていません。テーマは
  `Appearance.setColorScheme` で適用し、全画面・地図スタイルに即時反映。
  設定は端末に保存されます
- **接続先の既定を本番に変更**: `app.json` の `extra.apiBaseUrl` を
  `https://map-riddle.zyuuuukak1n.dev` に。ステージングで試す場合は
  `EXPO_PUBLIC_API_BASE_URL=https://stage-map-riddle.zyuuuukak1n.dev` を
  設定するか EAS preview プロファイル（ステージング設定済み）でビルド
- lint既存23エラーを修正し **0件**（フックでない `use*Ticket` 等の改名、
  画像エラー状態のキー化、カテゴリ/セクションの派生化、ref書き込みの
  effect移動、メモ化依存の適正化。サーバー同期など正当なeffect内setState
  4箇所は理由コメント付きで個別に許可）

## Windowsでのビルド手順（パス長対策）

ZIPは短いフォルダ名 `mr27/` で展開されます。**必ずドライブ直下など
短いパスに置いてください**（例: `D:\mr27`）。深いフォルダに置くと
node_modules 内のCMake/Ninja生成パスが260文字を超えてビルドが失敗します。

```bat
cd /d D:\mr27
npm.cmd ci
npx.cmd expo run:android
```

- Android Studioで開く場合: `D:\mr27\android` フォルダを開く
  （プロジェクトルートではありません）。初回はGradle・SDK・NDKの
  ダウンロードが走ります
- release APK（ABI分割）:
  `cd android && gradlew.bat assembleRelease`
  生成物は `android\app\build\outputs\apk\release\` に
  `app-arm64-v8a-release.apk` 等＋`app-universal-release.apk`
- PowerShellで `npm` が実行ポリシーで止まる場合は `npm.cmd` を使う
- release署名は現状debugキーです。配布時は自分のkeystoreに差し替えてください

## 検証結果

- `tsc --noEmit`: 成功
- `expo lint` / `eslint .`: **0エラー**（従来23件）
- `expo config`: version 2.7.0 / versionCode 30 / buildNumber 30 /
  接続先本番を確認
- `expo export` Android / iOS 両バンドル成功
  （Android Hermesバンドル約4.9MB、iOS約4.7MB）
- APKビルド: この環境ではGradle 9.4.1のダウンロードがプロキシで
  止まる既知問題（Java TLS接続リセット）のため未ビルド。
  Android Studio / EAS / Windows上記手順でビルドしてください

## 実機確認項目

- 起動の軽さ、地図（2D/3D・現在地）、Google/Appleログイン復帰
- 設定シート: テーマ切替（ライト/ダーク/時間設定の時刻境界）、言語切替、
  バージョン表示。ダーク時の起動直後の見え方（スプラッシュ背景はライト色）
- スタンプ/アバター/ガチャ/クイズの表示と操作
- arm64 APKの実サイズと上書きインストール（署名が従来と違う場合は
  アンインストールが必要なことがあります）

## バンドル差し替えAPK（dist/map-riddle-v2.7.0-arm64.apk）

Gradleビルドができない環境向けに、Drive版APKを土台として
改良版v2.7.0のJSバンドル（Hermesバイトコード）と埋め込み
app.configを差し替え、lib/をarm64-v8aのみに削減して
zipalign＋debugキー署名したAPK（約49.9MB、141MBから削減）。

制約:
- manifestのversionCode/versionNameはDrive版のまま（1 / 1.0.0）。
  アプリ内表示（設定シート等）はapp.config由来で2.7.0
- 署名がDrive版・ネイティブ版と異なるため上書きインストール不可。
  既存アプリをアンインストールしてから入れる（ログイン状態は消える）
- arm64-v8a専用。32bit端末・エミュレータ(x86_64)では動かない
- ネイティブ側の改良（ABI分割設定・shrinkResources等）は未反映。
  スプラッシュ背景色などネイティブリソースはDrive版のまま
- Drive版にexpo-videoネイティブモジュールが無いため、バンドル生成時に
  expo-videoをスタブ化した。ガチャ演出動画は再生されず結果表示に直行する
- 接続先は本番（extra.apiBaseUrl）。expo-updatesはDrive版manifestで
  無効化されているためOTA更新は来ない

正式版はAndroid Studio / EASでGradleビルドしたものを使うこと。

## v2.7.0.1 レイアウト補正（2026-12-21）

どのデバイスでも見切れないよう、見た目は現状維持のまま補正:

- 設定シート: 高さ上限92%＋スクロール化、SafeArea（下・左右）余白、幅上限640
- ルートに SafeAreaProvider を追加（モーダル内でもinsetが効く）
- ガチャ結果・言語選択モーダル: 高さ上限＋本文スクロール化
- 地図上のスポットカード: 高さ上限72%＋内部スクロール化、幅上限560。
  ルートパネル/ウェルカムバナー/位置エラー/検索パネルにも高さ上限
- 地図HUD: 固定高さ→最小高さ（大きいフォントでも切れない）
- テキストボタン33箇所: 固定高さ→最小高さ＋上下余白
- 行レイアウトの flexShrink / minWidth:0 / flexWrap / 中央寄せを各画面に追加
- アプリ内バージョン 2.7.0.1（versionCode/buildNumber 31）

APKは前回同様バンドル差し替え方式で
`dist/map-riddle-v2.7.0.1-arm64.apk`（約49.9MB、arm64専用、本番接続）。
制約はv2.7.0バンドル差し替えAPKと同じ（manifest 1/1.0.0、
Drive版・ネイティブ版へは上書き不可、ガチャ演出動画なし）。
v2.7.0バンドル差し替えAPKとは同じdebugキー署名・同じmanifest
versionCodeのため、上書き可否は実機確認が必要。
