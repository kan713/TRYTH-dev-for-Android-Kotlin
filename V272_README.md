# Map Riddle（観コレ）v2.7.2 React Native版

最新 develop（TRYTH-dev/map-riddle、commit
`7d9f91be1ef6d80cbbfefc5533de62590de10a49`、2026-12-23 00:41 JST、
PR #488 マージ）の `app/` を土台に、v2.7.1
（`workspace/map-riddle-v271/`）の移植（設定シート・見切れ防止・
接続先既定本番・lint 0・サイズ設定・バンドル差し替え用スタブ）を
3-way マージした版です。競合は上流優先、ただし app.config.js の
バージョン降格防止と eas.json の production app-bundle 設定は維持。

- アプリ内バージョン `2.7.2` / Android versionCode `33` / iOS buildNumber `"33"`
- 接続先既定は本番（`https://map-riddle.zyuuuukak1n.dev`）

## develop から取り込んだ主な新機能（v2.7.1 土台 c79e38b 以降）

ボーナス表示（クイズ結果・マイページ・スタンプ帳）、お知らせ・
アンケート画面、プッシュ通知登録、AdMob バナー（テストID）、
霧レイヤの継ぎ目対策、足跡トラック処理・再生タイムライン、
デバッグスポット編集、ストアビルドでの OTA 無効化
（`KANKORE_DISABLE_UPDATES=1`）等。67ファイル変更。

## バンドル差し替えAPK（dist/）

Drive版APK土台の Hermes バンドル差し替え（手順は
`scripts/build-bundle-apk.py` 冒頭、制約は V271_README.md と同じ）。

- `dist/map-riddle-v2.7.2-arm64.apk`（50,428,709 bytes、arm64専用、本番接続）
- manifest は Drive版のまま 1 / 1.0.0、アプリ内表示 2.7.2
- 署名は v2.7.1 差し替えAPKと同一 debug キー（上書き可見込み、実機未確認）。
  Drive版・Kotlin版へは署名違いで上書き不可

### スタブ化したネイティブモジュール（差し替えAPKのみ）

v2.7.1 の6件（expo-video / expo-audio / expo-sqlite /
expo-task-manager / expo-sensors / expo-linear-gradient）に加え:

| モジュール | 差し替えAPKでの挙動 |
|---|---|
| expo-notifications | プッシュ登録は denied 扱い、通知リスナーは発火しない。アプリ内お知らせは API 経由で表示可 |
| react-native-google-mobile-ads | 上流のガード（TurboModuleRegistry 探査）で無効化されバナーは出ない。スタブは Metro 解決用のみ |

正式ビルド（Gradle/EAS）では通知・AdMob ともネイティブ込みで動く想定
（AdMob はテストIDのまま。実IDへの差し替えは上流 `src/lib/ads.ts` 参照）。

## 検証結果

- `tsc --noEmit`: 成功
- `eslint .`: 0エラー（上流由来11件は理由コメント付きで個別許可）
- `expo config`: version 2.7.2 / versionCode 33 / 接続先本番
- `expo export` Android Hermes バンドル成功（約5.5MB、スタブ有効）
- APK: apksigner verify 成功（v2.7.1差し替えAPKと同一証明書）、
  zipalign 成功、badging 1 / 1.0.0、lib/ は arm64-v8a のみ、
  app.config の version 2.7.2 / 本番接続先を確認
- Gradle ビルドはこの環境では未実施

## 実機確認項目（未確認）

- 起動、地図、Google/Appleログイン復帰、設定シート
- ボーナス表示（クイズ結果・マイページ・スタンプ帳）
- お知らせ・アンケート画面、通知許可ダイアログが出ないこと
- AdMob バナーが出ずレイアウトが崩れないこと
- v2.7.1 差し替えAPKへの上書きインストール可否
