# Map Riddle ネイティブKotlin版 v2.7.2-native

WebView版（webkit+browser）でも重いというフィードバックを受けて作り直した、
**WebViewなし・AndroidXなし・Composeなし**のネイティブ版。
画面はAndroid標準Viewをコードで構築し、依存はKotlin標準ライブラリのみ。
APKは約0.79MB（WebView版約34MB、Drive版Expo APK約141MB）。

- package: `com.mapriddle.android` / versionName `2.7.2-native` / versionCode 33
- minSdk 26 / targetSdk 35
- React Native版とバージョン番号を統一して並行開発（v2.7.2）
- prod = 本番API（map-riddle.zyuuuukak1n.dev）、debug = ステージングAPI

## Drive版APK解析結果（v2.6.1で取り込みの根拠）

- Drive版 `map-riddle-drive.apk` は141MB、`com.mapriddle.android` v1.0.0、
  Expo+React Native+Hermes+MapLibre+reanimated、4アーキテクチャ同梱が容量の大半。
  `assets/index.android.bundle` はHermesバイトコード、アバターパーツ画像
  `assets/avatar_parts/*` を同梱。
- 画面ルート: `/avatar` `/mypage` `/quiz` `/stamps`（＋地図・ログイン）。
- APIパス: `/api/admin/check.php`, `app_get_data.php`, `auth/apple/login.php`,
  `auth/google/{exchange_token,login,poll_exchange}.php`, `auth/logout.php`,
  `avatar/{list,select,state}.php`, `delete_account.php`, `gacha/{draw,rates}.php`,
  `get_quizzes.php`, `get_user_badges.php`, `health.php`,
  `items/{exchange,list,use}.php`, `mypage_progress.php`, `profile_summary.php`,
  `quiz_history.php`, `retarn.php`, `save_quiz_result.php`, `spots.php`,
  `update_profile.php`。
- Drive版のコード/画像はコピーせず、機能・API仕様を読み取ってネイティブ実装した。
  API形式はdevelop版 `src/lib/{stamps,avatar,items-gacha,map,quiz}-api.ts`・
  `src/types/*.ts` と www `script/{badge,avatar}/script.js` で裏付けし、
  認証不要分（`gacha/rates.php`、`avatar/{state,list}.php`、`items/list.php`、
  `get_user_badges.php` のguest応答、`app_get_data.php?type=stamps`、
  バッジ/アバター画像URLの200応答）はステージングで実測確認した。

## 実装済み

1. **ログイン**: Googleログインのみ＋「ゲストで地図を見る」。
   契約はWebView版と同一（attempt_id/attempt_secret_hash付きlogin.phpを
   ブラウザで開く → `mapriddle://auth?code=` ディープリンク →
   exchange_token.php、並行してpoll_exchange.phpを2秒×最大150回）。
   セッションはKeystore AES-GCM暗号化で保存、Cookieはネイティブ付与。
2. **地図**: 自前OSMタイル描画View（パン/ピンチズーム/ダブルタップズーム）。
   タイルはUser-Agent `MapRiddleAndroid/2.7.2 (+https://map-riddle.zyuuuukak1n.dev/)`
   ＋Referer付きで取得しディスクキャッシュ。スポットマーカー
   （獲得済み=緑/未獲得=青）、タップで詳細シート、現在地ボタン（位置権限）。
   © OpenStreetMap contributors 表記あり。
3. **スポット一覧**: 検索付き（名前/エリア/タグ）、タップで詳細。
4. **スポット詳細＋クイズ**: 説明・Wikipedia抜粋表示。
   クイズは `get_quizzes.php?spot_id&lat&lng`（現在地判定、403時はサーバーメッセージ表示）、
   回答を集めて `save_quiz_result.php` へ送信し、サーバー採点結果
   （正誤・正解・解説・バッジ獲得）を表示。
   ログイン時は詳細画面から範囲拡大/おためしチケット使用
   （`items/use.php` に `item_code`＋`spot_id`）、クイズ画面から
   ヒントチケット使用（`item_code=hint_ticket`＋`quiz_id`＋現在地、
   `eliminated_choice` の選択肢を除外表示）も可能。
5. **マイページ**: ユーザー名・メール、Lv/XP/コイン（profile_summary.php）、
   獲得スポット/正解クイズ数（mypage_progress.php）、ログアウト。
   「準備中」表示は廃止し、下記3画面への導線（コレクション）を置いた
   （下部タブは地図/スポット/マイページ/設定の4つのまま）。
6. **スタンプ帳（バッジ一覧）**（v2.6.1追加）:
   `app_get_data.php?type=stamps` のマスタと `get_user_badges.php` の
   獲得日（`badges[].spot_id` / `earned_date`）を突き合わせ、獲得数/総数・％、
   すべて/獲得済み/未獲得フィルタ、検索、3列グリッド表示。
   獲得済みはバッジ画像（`badge_image_path`、無ければ
   `assets/badges/spot_<02d>.png`）を遅延読み込み（メモリ＋ディスクキャッシュ、
   失敗時はアイコン絵文字のプレースホルダ）、未獲得はアイコン＋「未獲得」表示。
   タップで詳細（バッジ名・エリア・獲得日・説明・地図で見る）。
   ゲストでも一覧は見られ、獲得同期にはログインが必要と明示。
7. **アバター**（v2.6.1追加）: `avatar/list.php`（6スロット
   tops/bottoms/shoes/hat/accessory/hair、パーツの
   `code/name/image_path/unlock_type/unlock_value/unlocked/equipped`、
   `equipped`、`preview_layers`）と `avatar/state.php`
   （`display_name`/`level`）を表示。プレビューは `preview_layers`
   （無ければ base_front＋bottoms→shoes→tops→hair→hat→accessory の順で合成）を
   サーバー画像の重ね描画で表示し、APKへパーツ画像は同梱しない。
   スロット切替＋パーツ一覧（サムネイルはbase＋パーツ合成、未解放は
   Lv/バッジ数/ガチャ/月限定の条件表示）、タップで
   `avatar/select.php` に `{slot, code}`（帽子/アクセサリーは「なし」= `code:null`）
   を送って装備変更。未ログイン時はデフォルト姿のプレビュー＋ログイン誘導。
8. **ガチャ・アイテム**（v2.6.1追加）:
   `gacha/rates.php`（`cost_coin` と `rates[]` の
   `type/code/name/rate_percent/quantity`）の排出率表示（ゲスト可）、
   `gacha/draw.php` 実行（コイン消費・所持残高の確認ダイアログ付き、
   結果は画像・名前・個数・重複時のコイン変換・残りコインを表示）。
   `items/list.php`（`coin_balance`、`items[]` の
   `code/name/description/icon_path/max_hold/coin_price/quantity`、
   `active_effects[]` の残り時間）表示、XPブースト使用
   （`items/use.php` に `{item_code:"xp_boost"}`、確認ダイアログ付き）、
   コイン交換（`items/exchange.php` に `{item_code}`、価格・残高・所持上限の
   確認ダイアログ付き）。範囲拡大/おためし/ヒントはスポット・クイズ画面で使用。
   未ログイン時は排出率のみ表示し、ガチャ/アイテムはログイン誘導。
9. **実績**（v2.7.1追加）: マイページ「コレクション」から表示。
   develop `c79e38b` の `app/src/lib/mypage-api.ts`・`types/mypage.ts` 仕様どおり
   `achievements.php` の `{cleared_spots, tiers:[{threshold,bonus_xp,achieved,
   achieved_at}], next_tier}` を表示。本番404時は既知ティア8段階
   （10/30/50/100/200/300/500/1000件 → +100/+200/+300/+500/+800/+1200/+2000/
   +5000 XP）と `mypage_progress.php` の獲得スポット数から算出して代替表示する。
10. **ランキング**（v2.7.1追加）: マイページ「コレクション」から表示。
    develop `c79e38b` の `app/src/lib/ranking-api.ts` 仕様どおり
    `ranking.php?period=total|weekly|daily&metric=level|stamps|steps&limit=50`
    （組合せ制約: 総合=レベル/スタンプ/歩数、週間・今日=スタンプ/歩数）の
    `{my_nickname, ranking:[{rank,user_id,nickname,value,is_me}]}` を表示し、
    自分の行を強調。ランキング用ニックネームの設定/変更
    （`ranking_nickname.php` POST `{nickname}`、20文字まで）も可能。
11. **設定**: テーマ（常時ライト/常時ダーク/時間設定）をネイティブ配色で切替
   （フィルタ不使用＝白閃光なし）、オフラインマップのダウンロード/削除
   （神戸・阪神間z10-16＋全国z5-9、既存TileCache方式）。
- 下部ナビはネイティブのタブバー1つ（地図/スポット/マイページ/設定）。
  ステータスバー/ナビバーへの被りはinsetsで回避。

## 取り込まなかったものと理由

- **多言語（4言語）**: 今回の対象外。日本語のみ（Drive版/develop版は4言語）。
- **3D表示**: 今回の対象外。地図はOSM 2Dタイルのまま。
- **Appleログイン**（`auth/apple/login.php`）: 今回の対象外。ログインはGoogleのみ。
- **develop新機能のうち未取込（v2.7.1時点、develop `c79e38b` 仕様確認済み）**:
  効果音（`lib/sound.ts` の音源アセット同梱が前提のため未取込）、
  歩数表示（`lib/steps.ts`: Android歩数センサー＋活動量権限＋日次集計保存が要る）、
  バックグラウンド位置記録・足跡マップ（`lib/footprints.ts`: 常時位置権限・
  SQLite保存・`footprint_aggregates.php` 同期が要る）、
  霧レイヤ（`components/map/MainMapFog.tsx` の地図オーバーレイ描画が要る）、
  バッジ作り直しの見た目反映（サーバー画像は既存どおり遅延読み込みで追随）。
  いずれも権限・常駐・描画の追加が大きいため、次版以降に分けて取り込む。
- その他未移植: Googleマップ表示、プロフィール名編集（`update_profile.php`）、
  アカウント削除（`delete_account.php`）、管理者チェック（`admin/check.php`）、
  クイズ履歴詳細（`quiz_history.php`。スタンプ詳細には未表示）、
  ガチャ演出動画（サーバー配信mp4。結果ダイアログのみ）、
  アバター4方向レイヤーの地図マーカー表示（`avatar/state.php` の
  layersは取得するが正面プレビューのみ使用）。

## API（裏付け済みの実仕様）

- `GET /api/spots.php?q=` … ゲスト取得可。`{status,count,spots:[{spot_id,name,
  description,category,latitude,longitude,allowed_radius_m,is_acquired,badge_name,
  prefecture,city,tags,wiki_extract,...}]}`
- `GET /api/get_quizzes.php?spot_id=&lat=&lng=` … `{quizzes:[{id,question_text,
  choice_1..4,question_order}],mode,effective_radius_m}`、範囲外は403+message
- `POST /api/save_quiz_result.php` … `{spot_id,total_questions,answers:[{quiz_id,
  question_order,selected_choice}],lat,lng}` → `{results:[{quiz_id,question_order,
  is_correct,correct_choice,explanation}],is_cleared}`
- `GET /api/profile_summary.php` … `{status:"success",logged_in,level,xp_total,
  xp_to_next,coin_balance}`
- `GET /api/mypage_progress.php?mode=summary&lang=ja&user_id=` …
  `{status:"ok",national:{earned_spots,total_spots,correct_quizzes,total_quizzes}}`
- `GET /api/app_get_data.php?type=stamps` … `{status:"success",data:[{id,name,
  description,category,latitude,longitude,badge_name,badge_image_path,
  stamp_category,short_area,icon,tags,prefecture,city,...}]}`（ゲスト可、実測済み）
- `GET /api/get_user_badges.php` … `{status:"ok",logged_in,badges:[{spot_id,
  earned_date}]}`（ゲストは `logged_in:false,badges:[]`、実測済み）
- `GET /api/avatar/list.php` … `{status:"success",logged_in,slots:{tops:[{code,
  name,image_path,unlock_type,unlock_value,unlocked,equipped}],...},equipped,
  preview_layers:[...]}`／ゲストは `{status:"guest",logged_in:false}`（実測済み）
- `GET /api/avatar/state.php` … `{status:"success",logged_in,level,display_name,
  layers:{front,right,back,left}}`／ゲストは上記guest応答（実測済み）
- `POST /api/avatar/select.php` … `{slot,code}`（codeはnull可）→
  `{status:"success",equipped:{...}}`
- `GET /api/gacha/rates.php` … `{status:"success",cost_coin:100,rates:[{type,
  code,name,rate_percent,quantity}]}`（ゲスト可、実測済み）
- `POST /api/gacha/draw.php` … `{}` → `{status:"success",result:{type,code,name,
  image_path,quantity,duplicate,converted_coin},coin_balance}`
- `GET /api/items/list.php` … `{status:"success",logged_in,coin_balance,
  items:[{code,name,description,icon_path,effect_type,max_hold,coin_price,
  quantity}],active_effects:[{item_code,spot_id,remaining_sec,...}]}`／
  ゲストはguest応答（実測済み）
- `POST /api/items/use.php` … XPブースト `{item_code:"xp_boost"}`、
  範囲拡大/おためし `{item_code,spot_id}`、ヒント
  `{item_code:"hint_ticket",quiz_id,lat,lng}` → `{status:"success",remaining,
  effect:{remaining_sec,...}}`／ヒントは `eliminated_choice`
- `POST /api/items/exchange.php` … `{item_code}` →
  `{status:"success",item_code,quantity,coin_balance}`
- 画像URLはAPIベース＋相対パス（`assets/badges/...`、`assets/avatar_parts/...`）
  で解決し、遅延読み込み＋キャッシュ。APKへは同梱しない。
- `GET /api/achievements.php` … `{status:"ok",cleared_spots,tiers:[{threshold,
  bonus_xp,achieved,achieved_at}],next_tier:{threshold,bonus_xp,remaining}|null}`
  （develop `c79e38b` 仕様）。2026-12-21実測: ステージング401
  `{status:"error",message:"login required"}`、本番404。
- `GET /api/ranking.php?period=&metric=&limit=50` … `{status:"ok",period,metric,
  my_nickname,ranking:[{rank,user_id,nickname,value,is_me}]}`（同上仕様・実測）。
- `GET/POST /api/ranking_nickname.php` … POST `{nickname}`（20文字まで）→
  `{status:"ok",nickname}`。実測はステージング401／本番404。
- ログイン/ログアウトは従来契約どおり。

## ビルド

- 手動ビルド（この環境用）: `python3 apk-build/build_apk.py debug|prod`
  （aapt2→kotlinc→d8→zipalign→apksigner、署名は既存debugキー＝上書きインストール可）
- Android Studio: このフォルダを開いてそのままビルド可（Gradleプロジェクト同梱、
  debug=ステージング/release=本番）。パスは短い場所（例 `D:\mr-native`）推奨。
- 成果物: `dist/map-riddle-native-prod-v2.7.2.apk`（本番API、約0.79MB）と
  ソースZIP `dist/map-riddle-native-v2.7.2.zip`（`mr-native/` 展開、
  生成物・keystore除外）。debugビルドはステージングAPI接続で、
  実績/ランキングAPIの確認はこちら（ログイン必須）。

## 注意・実機確認項目

- オフライン事前ダウンロードはOSMFタイルサーバーへの大量取得になるため、
  本格運用では許可のあるタイル提供元/自前タイルへの切替を推奨。
- 実機未確認: 起動・ログイン復帰・地図操作・クイズ判定・テーマ切替に加え、
  v2.6.1追加分はログイン状態でのスタンプ帳の獲得表示・バッジ画像、
  アバターのプレビュー合成と装備変更の反映、ガチャ実行とコイン残高、
  アイテム使用/交換（XPブースト・範囲拡大・おためし・ヒント）、
  ゲスト時のスタンプ帳/排出率表示とログイン誘導。
  認証必須APIの成功応答はソース裏付けのみで、実アカウントでは未検証。
  v2.7.1追加分は実績ティア表示（獲得スポット数との一致）と、本番での
  実績/ランキングの404案内表示、ステージング（debugビルド）ログイン時の
  サーバー実績/ランキング表示（形式はdevelop仕様どおり実装、実アカウント未検証）。
</parameter>
