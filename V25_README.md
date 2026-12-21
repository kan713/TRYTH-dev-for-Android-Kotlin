# Map Riddle（観コレ）v2.5 React+Expo版（develop取り込み）

GitHub `TRYTH-dev/map-riddle` の **develop** ブランチ
commit `b3bec9ec359899afc461f11c90bca27e05cb537b`
（2026-12-18 13:12 JST、Merge PR #337 feature/rn-slice4i）の `app/` を取り込み、
v2.5.0 として仕上げたものです。WebViewシェル方式だった先行v2.5
（`workspace/map-riddle-react-v25/`）とは別物で、こちらが正本です。

## バージョン・識別子

- version `2.5.0` / Android versionCode `26` / iOS buildNumber `"26"`
- Android package `com.mapriddle.android`、iOS bundleIdentifier
  `com.mapriddle.ios`、scheme `mapriddle`（いずれも develop 側の設定を維持。
  ネイティブ版v2.4.6と同じpackageなので、署名が同じであれば上書きインストール可能）
- `app.config.js` は `../html/version.json`（Web版、現在2.0.0）を参照しますが、
  app.json のバージョンより古い場合は巻き戻さないよう修正済みです

## 実行・ビルド

```bash
npm install
npx expo run:android   # Android実機/エミュレータ（開発ビルド）
npx expo run:ios       # iOS（Mac + Xcode必須）
```

- Android Studio: 同梱の `android/` フォルダを開いてビルドできます
  （初回はGradle 9.4.1・SDK・NDKのダウンロードが走ります）
- EAS: `eas.json` に development / preview / production プロファイルあり
- MapLibre等のネイティブモジュールを含むため Expo Go では動きません。
  開発ビルド（上記 run コマンドか EAS development）が必要です

## API接続先

優先順位: 環境変数 `EXPO_PUBLIC_API_BASE_URL` → `app.json` の
`expo.extra.apiBaseUrl`（現在はステージング
`https://stage-map-riddle.zyuuuukak1n.dev`）。

- ローカル/Android Studioビルドの既定はステージング接続です
- 本番接続にする場合: `EXPO_PUBLIC_API_BASE_URL=https://map-riddle.zyuuuukak1n.dev`
  を設定するか、EAS production プロファイル（本番URL設定済み）でビルド

## 画面・機能の現状（develop時点）

- 画面: ログイン(LP) / 地図(2D OSMラスタ＋3D OpenFreeMap、MapLibre) /
  スタンプ・バッジ / アバター・ガチャ / マイページ / クイズ、4言語対応
- ログイン: Google＋Apple（認証セッション＋`mapriddle://auth`＋
  poll_exchangeフォールバック、SecureStore保存）
- テーマ: OSのライト/ダークに自動追随（手動切替・スケジュールなし。
  スプラッシュ背景はライト色固定のため、ダーク時の起動直後の見え方は実機確認が必要）
- 設定シートは無し（言語切替はログイン/マイページ、ログアウト・アカウント削除はマイページ）
- オフラインタイルのダウンロード/キャッシュは未実装（オンライン前提。
  スポット等の初期データ同梱も無く、API取得が前提）

## 検証済み / 未検証

- 検証済み: `npm install`、`tsc --noEmit` 成功、`expo config`（2.5.0/26確認）、
  `expo export` Android/iOS両バンドル成功、`expo prebuild -p android` で
  `android/` 生成（applicationId/versionCode/versionName確認）
- lint: 既存の23エラー（react-hooks系中心）が残っています。今回の取り込みでは未修正
- APK: この環境ではGradle 9.4.1のダウンロードがプロキシのCONNECTで失敗し
  （`java.util.NoSuchElementException` at HttpURLConnection.doTunneling）、
  ローカルGradle 8.13はAGP 9と非互換、NDKも未導入のため未ビルド。
  Android StudioかEASでビルドしてください
- 実機未検証: Google/Appleログイン復帰、地図・現在地・3D表示、
  ダークテーマ起動時の白閃光、クイズ/バッジ/アバター/ガチャの表示
