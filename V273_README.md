# Map Riddle（観コレ）v2.7.3 React Native版

土台はユーザーが示した EAS 新版APK
（`workspace/user/files/eas/map-riddle-eas-new.apk`、約152MB、
package `com.mapriddle.android`、manifest 2.0.0 / versionCode 25、
4ABI）。ソースは v2.7.2（develop `7d9f91b` 土台、設定シート・
見切れ防止・接続先本番）のまま、アプリ内バージョンのみ 2.7.3
（versionCode 34 / iOS buildNumber "34"）。

EAS APK自体の接続先はステージング
（`extra.apiBaseUrl` が stage）だったため、差し替え時に本番へ変更。

## バンドル差し替えAPK（dist/）

- `dist/map-riddle-v2.7.3-arm64.apk`（57,232,997 bytes、arm64専用、本番接続）
- manifest は EAS版のまま 2.0.0 / versionCode 25、アプリ内表示 2.7.3
- 署名は v2.7.2 差し替えAPKと同一 debug キー。manifest versionCode が
  1→25 に上がるため v2.7.2 差し替えAPKへ上書き可見込み（実機未確認）。
  公式EAS版・Kotlin版へは署名違いで上書き不可
- OTA: EAS版は expo-updates 有効（stagingチャンネル、
  runtimeVersion 2.0.0）で、OTA更新が差し替えバンドルを上書きする
  恐れがあるため、バイナリmanifestの
  `expo.modules.updates.ENABLED` を false に書き換え済み
  （`scripts/build-bundle-apk.py` の `disable_updates`）。
  app.config 側も `updates.enabled: false`

### スタブを外せたモジュール

EAS APKにネイティブモジュールが実在したため、v2.7.2でスタブ化して
いた以下の7件は実モジュールを使う（`MR_STUB_ADMOB=1` で
AdMobのみスタブ化する形に metro.config.js を変更）:

expo-video / expo-audio / expo-sqlite / expo-task-manager /
expo-sensors（Pedometer）/ expo-linear-gradient / expo-notifications

ガチャ動画・効果音・足跡DB・背景位置・歩数・プッシュ通知登録が
実モジュール経由で動く想定（実機未確認）。

### スタブのまま残したもの

| モジュール | 理由・挙動 |
|---|---|
| react-native-google-mobile-ads | EAS APKに無し（dex内に登録なし）。上流ガードで無効化されバナーは出ない |

## 検証結果

- `tsc --noEmit`: 成功 / `eslint .`: 0エラー
- `expo config`: version 2.7.3 / versionCode 34 / 本番接続先 /
  updates.enabled false
- Hermesバンドル生成成功（実モジュール参照を確認）
- APK: apksigner verify 成功（v2.7.2差し替えAPKと同一証明書）、
  zipalign 成功、badging 2.0.0 / 25、lib/ は arm64-v8a のみ、
  manifest の updates.ENABLED=false を aapt2 で確認
- Gradle ビルドはこの環境では未実施

## 実機確認項目（未確認）

- 起動、地図、Google/Appleログイン復帰、設定シート
- ガチャ動画・効果音、足跡記録、歩数、通知許可・プッシュ登録
- AdMob バナーが出ずレイアウトが崩れないこと
- v2.7.2 差し替えAPKへの上書きインストール可否
- OTAで上書きされないこと（起動後に表示が戻らないこと）
