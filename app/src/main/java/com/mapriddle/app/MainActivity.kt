package com.mapriddle.app

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioManager
import android.media.ToneGenerator
import android.widget.Switch
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.InputType
import android.text.TextUtils
import android.text.TextWatcher
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * ネイティブKotlin版（WebViewなし・AndroidXなし・標準Viewのみ）。
 * ログイン契約（attempt/poll/exchange/mapriddle://auth）はWebView版と同一。
 */
class MainActivity : Activity() {
    private lateinit var sessionStore: SessionStore
    private lateinit var api: ApiClient
    private lateinit var tileStore: TileStore
    private lateinit var images: RemoteImages
    private val executor = Executors.newCachedThreadPool()
    private val handler = Handler(Looper.getMainLooper())
    private val polling = AtomicBoolean(false)

    private lateinit var root: LinearLayout
    private lateinit var content: FrameLayout
    private lateinit var tabBar: LinearLayout
    private var pal: Theme.Palette = Theme.Palette(false, 0, 0, 0, 0, 0, 0, 0, 0)
    private var tab = "map"
    private var spots: List<Spot> = emptyList()
    private var spotsLoaded = false
    private var userLocation: Location? = null
    private var mapView: MapView? = null
    private var pendingLocate: (() -> Unit)? = null
    private var announcementsButton: Button? = null
    private var trackListener: LocationListener? = null
    private val activityPrefs by lazy { getSharedPreferences("activity", Context.MODE_PRIVATE) }

    private val density get() = resources.displayMetrics.density
    private fun dp(v: Int) = (v * density).toInt()
    private val screenWidthDp get() = (resources.displayMetrics.widthPixels / density).toInt()
    /** 固定サイズ画像が画面幅（余白込み）を超えないよう上限を付ける。 */
    private fun capDp(v: Int) = dp(minOf(v, maxOf(48, screenWidthDp - 64)))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        sessionStore = SessionStore(this)
        api = ApiClient(sessionStore)
        tileStore = TileStore(this)
        images = RemoteImages(this)
        buildRoot()
        handleDeepLink(intent)
        if (sessionStore.load() == null) showLogin() else showTab("map")
        loadSpots()
        startStepCounter()
        if (activityPrefs.getBoolean("recording", false)) startTrackRecording()
        checkUnreadAnnouncements(notify = true)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleDeepLink(intent)
    }

    override fun onDestroy() {
        polling.set(false)
        super.onDestroy()
    }

    // ---------- 土台 ----------
    private fun buildRoot() {
        pal = Theme.palette(this)
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(pal.bg)
        }
        content = FrameLayout(this)
        root.addView(content, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        tabBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(pal.surface)
        }
        root.addView(tabBar, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.setOnApplyWindowInsetsListener { v, insets ->
            var l = insets.systemWindowInsetLeft; var t = insets.systemWindowInsetTop
            var r = insets.systemWindowInsetRight; var b = insets.systemWindowInsetBottom
            if (Build.VERSION.SDK_INT >= 28) {
                insets.displayCutout?.let { c ->
                    l = maxOf(l, c.safeInsetLeft); t = maxOf(t, c.safeInsetTop)
                    r = maxOf(r, c.safeInsetRight); b = maxOf(b, c.safeInsetBottom)
                }
            }
            v.setPadding(l, t, r, b)
            insets
        }
        window.statusBarColor = pal.bg
        window.navigationBarColor = pal.surface
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = if (pal.dark) 0
            else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        setContentView(root)
        buildTabBar()
    }

    private fun rebuildAll() {
        val current = tab
        buildRoot()
        showTab(current)
    }

    private fun buildTabBar() {
        tabBar.removeAllViews()
        val items = listOf("map" to "地図", "list" to "スポット", "mypage" to "マイページ", "settings" to "設定")
        for ((key, label) in items) {
            val tv = TextView(this).apply {
                text = label
                gravity = Gravity.CENTER
                textSize = 14f
                minHeight = dp(60)
                setPadding(dp(4), dp(8), dp(4), dp(8))
                maxLines = 2; ellipsize = TextUtils.TruncateAt.END
                setTextColor(if (key == tab) pal.accent else pal.sub)
                if (key == tab) typeface = Typeface.DEFAULT_BOLD
                setOnClickListener { showTab(key) }
            }
            tabBar.addView(tv, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
        }
    }

    private fun setContent(view: View) {
        content.removeAllViews()
        content.addView(view, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun showTab(key: String) {
        tab = key
        buildTabBar()
        when (key) {
            "map" -> showMap()
            "list" -> showList()
            "mypage" -> showMyPage()
            "settings" -> showSettings()
        }
    }

    // ---------- 部品 ----------
    private fun text(s: String, size: Float = 15f, color: Int = pal.text, bold: Boolean = false) =
        TextView(this).apply {
            text = s; textSize = size; setTextColor(color)
            if (bold) typeface = Typeface.DEFAULT_BOLD
        }

    private fun button(label: String, primary: Boolean = true, onClick: () -> Unit) =
        Button(this).apply {
            text = label; textSize = 15f; isAllCaps = false
            minHeight = dp(48); minWidth = 0
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(if (primary) pal.accent else pal.chip)
            }
            setTextColor(if (primary) pal.onAccent else pal.text)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            setOnClickListener { onClick() }
        }

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = GradientDrawable().apply {
            cornerRadius = dp(16).toFloat(); setColor(pal.surface)
            setStroke(dp(1), pal.border)
        }
        setPadding(dp(16), dp(16), dp(16), dp(16))
    }

    private fun scrollOf(inner: LinearLayout): ScrollView = ScrollView(this).apply {
        setBackgroundColor(pal.bg)
        isFillViewport = true; clipToPadding = false
        addView(inner, ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    }

    /** ダイアログ幅を画面幅-32dp（最大560dp）に抑えて表示する。 */
    private fun showCapped(dialog: AlertDialog) {
        dialog.show()
        dialog.window?.setLayout(
            minOf(dp(560), resources.displayMetrics.widthPixels - dp(32)),
            ViewGroup.LayoutParams.WRAP_CONTENT)
    }

    private fun column(padding: Int = 16): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(padding), dp(padding), dp(padding), dp(padding))
    }

    private fun spacer(h: Int) = View(this).apply {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(h))
    }

    private fun toast(msg: String) = handler.post {
        Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
    }

    // ---------- ログイン ----------
    private fun showLogin() {
        tab = "map"; buildTabBar()
        val col = column(24).apply { gravity = Gravity.CENTER_HORIZONTAL }
        col.addView(spacer(64))
        col.addView(text("観光クイズマップ", 26f, pal.text, true).apply { gravity = Gravity.CENTER })
        col.addView(spacer(8))
        col.addView(text("現地でクイズに答えてバッジを集めよう", 14f, pal.sub).apply { gravity = Gravity.CENTER })
        col.addView(spacer(40))
        col.addView(button("Googleでログイン") { startGoogleSignIn() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        col.addView(spacer(12))
        col.addView(button("ゲストで地図を見る", primary = false) { showTab("map") },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        col.addView(spacer(16))
        col.addView(text("バージョン ${BuildConfig.VERSION_NAME}", 12f, pal.sub).apply { gravity = Gravity.CENTER })
        setContent(scrollOf(col))
    }

    private fun startGoogleSignIn() {
        val attemptId = randomUrlSafe(18)
        val attemptSecret = randomUrlSafe(32)
        val loginUrl = BuildConfig.API_BASE_URL.trimEnd('/') +
            "/api/auth/google/login.php?client=android" +
            "&attempt_id=" + Uri.encode(attemptId) +
            "&attempt_secret_hash=" + Uri.encode(sha256Hex(attemptSecret))
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(loginUrl))) }
            .onFailure { toast("ブラウザを開けませんでした") }
        startPolling(attemptId, attemptSecret)
    }

    private fun handleDeepLink(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme != "mapriddle" || data.host != "auth") return
        val code = data.getQueryParameter("code")
        val error = data.getQueryParameter("error")
        when {
            !code.isNullOrBlank() -> executor.execute {
                val body = JSONObject().put("code", code).toString()
                val r = api.request("POST", "/api/auth/google/exchange_token.php", body)
                if (!completeLogin(r.body, r.sessionCookie) &&
                    sessionStore.load() == null && !polling.get()) {
                    toast("Googleログインに失敗しました。もう一度お試しください。")
                }
            }
            !error.isNullOrBlank() -> {
                if (sessionStore.load() == null) toast("Googleログインに失敗しました：$error")
            }
        }
    }

    private fun startPolling(attemptId: String, attemptSecret: String) {
        polling.set(true)
        executor.execute {
            repeat(150) {
                if (!polling.get() || sessionStore.load() != null) return@execute
                val body = JSONObject().put("attempt_id", attemptId)
                    .put("attempt_secret", attemptSecret).toString()
                val r = api.request("POST", "/api/auth/google/poll_exchange.php", body)
                if (r.status == 200 && completeLogin(r.body, r.sessionCookie)) return@execute
                if (r.status == 404) { polling.set(false); return@execute }
                Thread.sleep(2_000)
            }
            polling.set(false)
        }
    }

    private fun completeLogin(body: String, sessionCookie: String?): Boolean {
        val session = parseSession(body, sessionCookie) ?: return false
        polling.set(false)
        sessionStore.save(session)
        handler.post {
            Toast.makeText(this, "ログインしました", Toast.LENGTH_SHORT).show()
            spotsLoaded = false
            loadSpots()
            showTab("map")
        }
        return true
    }

    private fun parseSession(body: String, sessionCookie: String?): Session? = runCatching {
        val root = JSONObject(body)
        if (root.optString("status") !in setOf("ok", "success")) return null
        val user = root.optJSONObject("user") ?: JSONObject()
        val token = root.optString("session_token").ifBlank { sessionCookie.orEmpty() }
            .ifBlank { return null }
        Session(
            accountName = user.optString("email").ifBlank { user.optString("account_name") },
            userName = user.optString("name").ifBlank { user.optString("display_name") }
                .ifBlank { user.optString("user_name") },
            email = user.optString("email").ifBlank { null },
            pictureUrl = user.optString("picture").ifBlank { user.optString("picture_url") }.ifBlank { null },
            userId = user.optLong("id", user.optLong("user_id", 0L)).takeIf { it > 0L },
            sessionToken = token,
        )
    }.getOrNull()

    private fun signOut() {
        polling.set(false)
        executor.execute { api.request("POST", "/api/auth/logout.php") }
        sessionStore.clear()
        spotsLoaded = false
        loadSpots()
        showLogin()
    }

    // ---------- スポット取得 ----------
    private fun loadSpots(after: (() -> Unit)? = null) {
        executor.execute {
            val r = api.request("GET", "/api/spots.php?q=")
            val list = mutableListOf<Spot>()
            if (r.status == 200) {
                runCatching {
                    val arr = JSONObject(r.body).optJSONArray("spots") ?: JSONArray()
                    for (i in 0 until arr.length()) {
                        arr.optJSONObject(i)?.let { Spot.fromJson(it)?.let(list::add) }
                    }
                }
            }
            handler.post {
                if (list.isNotEmpty()) { spots = list; spotsLoaded = true }
                mapView?.spots = spots
                mapView?.invalidate()
                after?.invoke()
                if (tab == "list") showList()
            }
        }
    }

    // ---------- 地図 ----------
    private fun showMap() {
        val frame = FrameLayout(this)
        val mv = MapView(this, tileStore).apply {
            dark = pal.dark
            spots = this@MainActivity.spots
            userLocation?.let { userLat = it.latitude; userLng = it.longitude }
            onSpotTap = { spot -> showSpotSheet(spot) }
        }
        mapView = mv
        frame.addView(mv, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        val locate = button("現在地", primary = false) {
            requestLocation { loc ->
                if (loc != null) {
                    mv.userLat = loc.latitude; mv.userLng = loc.longitude
                    mv.centerOn(loc.latitude, loc.longitude, maxOf(mv.zoom, 15.0))
                } else toast("現在地を取得できませんでした")
            }
        }
        locate.minWidth = dp(88); locate.maxWidth = maxOf(dp(88), resources.displayMetrics.widthPixels - dp(24))
        frame.addView(locate, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            gravity = Gravity.END or Gravity.TOP
            topMargin = dp(12); rightMargin = dp(12)
        })
        if (!spotsLoaded) {
            val loading = text("スポットを読み込み中…", 14f, pal.sub).apply {
                gravity = Gravity.CENTER
                maxWidth = maxOf(dp(120), resources.displayMetrics.widthPixels - dp(32))
                setPadding(dp(12), dp(6), dp(12), dp(6))
            }
            frame.addView(loading, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                gravity = Gravity.CENTER_HORIZONTAL or Gravity.TOP; topMargin = dp(16)
            })
        }
        setContent(frame)
    }

    private fun showSpotSheet(spot: Spot) {
        val col = column()
        col.addView(text(spot.name, 18f, pal.text, true))
        col.addView(spacer(4))
        col.addView(text(listOf(spot.prefecture, spot.city, spot.category)
            .filter { it.isNotBlank() }.joinToString(" / "), 13f, pal.sub))
        if (spot.acquired) {
            col.addView(spacer(6))
            col.addView(text("獲得済み：${spot.badgeName}", 13f, Color.parseColor("#059669"), true))
        }
        userLocation?.let { loc ->
            val d = distanceM(loc.latitude, loc.longitude, spot.lat, spot.lng)
            col.addView(spacer(6))
            col.addView(text("現在地から約${formatDistance(d)}（挑戦可能範囲 ${spot.allowedRadiusM}m）", 13f, pal.sub))
        }
        val dialog = AlertDialog.Builder(this).setView(scrollOf(col)).create()
        col.addView(spacer(16))
        col.addView(button("詳細・クイズへ") { dialog.dismiss(); showSpotDetail(spot) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        showCapped(dialog)
    }

    // ---------- 一覧 ----------
    private fun showList() {
        val col = column()
        col.addView(text("スポット一覧（${spots.size}件）", 20f, pal.text, true))
        col.addView(spacer(12))
        val search = EditText(this).apply {
            hint = "名前・エリア・タグで検索"
            minHeight = dp(48)
            setTextColor(pal.text); setHintTextColor(pal.sub)
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat(); setColor(pal.surface); setStroke(dp(1), pal.border)
            }
            setPadding(dp(14), dp(10), dp(14), dp(10))
        }
        col.addView(search, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        col.addView(spacer(12))
        val listBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        col.addView(listBox)
        fun render(query: String) {
            listBox.removeAllViews()
            val q = query.trim()
            val filtered = if (q.isEmpty()) spots else spots.filter {
                it.name.contains(q) || it.category.contains(q) || it.city.contains(q) ||
                    it.prefecture.contains(q) || it.tags.contains(q)
            }
            if (filtered.isEmpty()) {
                listBox.addView(text(
                    if (spotsLoaded) "該当するスポットがありません" else "読み込み中…", 14f, pal.sub))
            }
            for (spot in filtered) {
                val c = card()
                c.addView(text(spot.name, 16f, pal.text, true))
                c.addView(text(listOf(spot.prefecture, spot.city, spot.category)
                    .filter { it.isNotBlank() }.joinToString(" / ") +
                    if (spot.acquired) "　獲得済み" else "", 13f, pal.sub))
                c.setOnClickListener { showSpotDetail(spot) }
                listBox.addView(c, LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                    .apply { bottomMargin = dp(10) })
            }
        }
        render("")
        search.addTextChangedListener(object : TextWatcher {
            override fun afterTextChanged(s: Editable?) { render(s?.toString().orEmpty()) }
            override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
        })
        setContent(scrollOf(col))
    }

    // ---------- 詳細＋クイズ ----------
    private fun showSpotDetail(spot: Spot) {
        val col = column()
        col.addView(button("← 戻る", primary = false) { showTab(tab) })
        col.addView(spacer(12))
        col.addView(text(spot.name, 22f, pal.text, true))
        col.addView(spacer(4))
        col.addView(text(listOf(spot.prefecture, spot.city, spot.category)
            .filter { it.isNotBlank() }.joinToString(" / "), 13f, pal.sub))
        if (spot.acquired) {
            col.addView(spacer(6))
            col.addView(text("獲得済み：${spot.badgeName}", 14f, Color.parseColor("#059669"), true))
        }
        if (spot.description.isNotBlank()) {
            col.addView(spacer(12)); col.addView(text(spot.description, 15f))
        }
        if (spot.wikiExtract.isNotBlank()) {
            col.addView(spacer(12)); col.addView(text(spot.wikiExtract, 14f, pal.sub))
        }
        col.addView(spacer(20))
        col.addView(button("地図で見る", primary = false) {
            showTab("map")
            mapView?.centerOn(spot.lat, spot.lng, 16.0)
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        col.addView(spacer(10))
        col.addView(button("クイズに挑戦") { startQuiz(spot) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        if (sessionStore.load() != null) {
            col.addView(spacer(10))
            val itemRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            itemRow.addView(button("範囲拡大チケットを使う", primary = false) {
                confirmUseSpotItem(spot, "range_ticket", "範囲拡大チケット")
            }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { rightMargin = dp(8) })
            itemRow.addView(button("おためしチケットを使う", primary = false) {
                confirmUseSpotItem(spot, "peek_ticket", "おためしチケット")
            }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            col.addView(itemRow)
        }
        col.addView(spacer(8))
        col.addView(text("クイズはスポットから${spot.allowedRadiusM}m以内で挑戦できます（現在地判定あり）。",
            12f, pal.sub))
        setContent(scrollOf(col))
    }

    private data class Quiz(val id: Long, val order: Int, val question: String, val choices: List<String>)

    private fun startQuiz(spot: Spot) {
        if (sessionStore.load() == null) {
            toast("クイズにはGoogleログインが必要です")
            showLogin()
            return
        }
        val col = column()
        col.addView(ProgressBar(this))
        col.addView(spacer(8))
        col.addView(text("現在地とクイズを確認中…", 14f, pal.sub))
        setContent(scrollOf(col))
        requestLocation { loc ->
            executor.execute {
                var path = "/api/get_quizzes.php?spot_id=${spot.id}"
                if (loc != null) path += "&lat=${loc.latitude}&lng=${loc.longitude}"
                val r = api.request("GET", path)
                handler.post {
                    when {
                        r.status == 403 -> {
                            val msg = runCatching { JSONObject(r.body).optString("message") }
                                .getOrNull()?.ifBlank { null }
                                ?: "スポットから離れているため挑戦できません"
                            showQuizMessage(spot, msg)
                        }
                        r.status != 200 -> showQuizMessage(spot, "クイズを取得できませんでした（${r.status}）")
                        else -> {
                            val quizzes = runCatching {
                                val arr = JSONObject(r.body).optJSONArray("quizzes") ?: JSONArray()
                                (0 until arr.length()).mapNotNull { i ->
                                    val o = arr.optJSONObject(i) ?: return@mapNotNull null
                                    Quiz(o.optLong("id"), o.optInt("question_order", i + 1),
                                        o.optString("question_text"),
                                        listOf(o.optString("choice_1"), o.optString("choice_2"),
                                            o.optString("choice_3"), o.optString("choice_4")))
                                }.sortedBy { it.order }
                            }.getOrDefault(emptyList())
                            if (quizzes.isEmpty()) showQuizMessage(spot, "このスポットのクイズはまだありません")
                            else showQuizQuestion(spot, quizzes, 0, mutableListOf(), loc)
                        }
                    }
                }
            }
        }
    }

    private fun showQuizMessage(spot: Spot, msg: String) {
        val col = column()
        col.addView(text(spot.name, 20f, pal.text, true))
        col.addView(spacer(12))
        col.addView(text(msg, 15f))
        col.addView(spacer(20))
        col.addView(button("スポット詳細へ戻る", primary = false) { showSpotDetail(spot) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContent(scrollOf(col))
    }

    private fun showQuizQuestion(spot: Spot, quizzes: List<Quiz>, index: Int,
                                 answers: MutableList<JSONObject>, loc: Location?,
                                 eliminated: Set<Int> = emptySet()) {
        val q = quizzes[index]
        val col = column()
        col.addView(text("${spot.name}　第${index + 1}問 / 全${quizzes.size}問", 13f, pal.sub, true))
        col.addView(spacer(12))
        col.addView(text(q.question, 18f, pal.text, true))
        col.addView(spacer(20))
        q.choices.forEachIndexed { i, choice ->
            if (choice.isBlank()) return@forEachIndexed
            if (i + 1 in eliminated) {
                col.addView(text("${i + 1}. $choice（ヒントで除外）", 14f, pal.sub),
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                        .apply { bottomMargin = dp(10) })
                return@forEachIndexed
            }
            col.addView(button("${i + 1}. $choice", primary = false) {
                answers.add(JSONObject().put("quiz_id", q.id)
                    .put("question_order", q.order).put("selected_choice", i + 1))
                if (index + 1 < quizzes.size) showQuizQuestion(spot, quizzes, index + 1, answers, loc)
                else submitQuiz(spot, quizzes, answers, loc)
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { bottomMargin = dp(10) })
        }
        col.addView(spacer(6))
        col.addView(button("ヒントチケットを使う", primary = false) {
            AlertDialog.Builder(this)
                .setMessage("ヒントチケットを1個使って、はずれの選択肢を1つ除外しますか？")
                .setPositiveButton("使う") { _, _ ->
                    executor.execute {
                        val payload = JSONObject().put("item_code", "hint_ticket")
                            .put("quiz_id", q.id)
                        if (loc != null) payload.put("lat", loc.latitude).put("lng", loc.longitude)
                        val r = api.request("POST", "/api/items/use.php", payload.toString())
                        handler.post {
                            val d = runCatching { JSONObject(r.body) }.getOrNull()
                            val elim = d?.optInt("eliminated_choice", 0) ?: 0
                            if (r.status == 200 && d?.optString("status") == "success" && elim in 1..4) {
                                showQuizQuestion(spot, quizzes, index, answers, loc, eliminated + elim)
                            } else {
                                toast(d?.optString("message")?.ifBlank { null }
                                    ?: "ヒントチケットを使えませんでした（${r.status}）")
                            }
                        }
                    }
                }
                .setNegativeButton("キャンセル", null).show()
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContent(scrollOf(col))
    }

    private fun confirmUseSpotItem(spot: Spot, code: String, label: String) {
        AlertDialog.Builder(this)
            .setMessage("$label を1個使いますか？（このスポットが対象です）")
            .setPositiveButton("使う") { _, _ ->
                executor.execute {
                    val payload = JSONObject().put("item_code", code).put("spot_id", spot.id)
                    val r = api.request("POST", "/api/items/use.php", payload.toString())
                    handler.post {
                        val d = runCatching { JSONObject(r.body) }.getOrNull()
                        if (r.status == 200 && d?.optString("status") == "success") {
                            val remain = if (d.has("remaining")) "（残り${d.optInt("remaining")}個）" else ""
                            toast("$label を使いました$remain")
                        } else {
                            toast(d?.optString("message")?.ifBlank { null }
                                ?: "$label を使えませんでした（${r.status}）")
                        }
                    }
                }
            }
            .setNegativeButton("キャンセル", null).show()
    }

    private fun submitQuiz(spot: Spot, quizzes: List<Quiz>,
                           answers: MutableList<JSONObject>, loc: Location?) {
        val col = column()
        col.addView(ProgressBar(this))
        col.addView(spacer(8))
        col.addView(text("採点中…", 14f, pal.sub))
        setContent(scrollOf(col))
        executor.execute {
            val payload = JSONObject()
                .put("spot_id", spot.id)
                .put("total_questions", quizzes.size)
                .put("answers", JSONArray(answers.toList()))
            if (loc != null) payload.put("lat", loc.latitude).put("lng", loc.longitude)
            val r = api.request("POST", "/api/save_quiz_result.php", payload.toString())
            handler.post {
                val out = column()
                out.addView(text(spot.name, 20f, pal.text, true))
                out.addView(spacer(12))
                if (r.status != 200) {
                    out.addView(text(
                        if (r.status == 403) "スポットから離れているため結果を保存できませんでした"
                        else "結果を保存できませんでした（${r.status}）", 15f))
                } else {
                    val data = runCatching { JSONObject(r.body) }.getOrNull()
                    val results = data?.optJSONArray("results") ?: JSONArray()
                    var correct = 0
                    for (i in 0 until results.length()) {
                        if (results.optJSONObject(i)?.optBoolean("is_correct") == true) correct++
                    }
                    out.addView(text("${quizzes.size}問中 $correct 問正解！", 20f, pal.text, true))
                    playTone(if (correct > 0) ToneGenerator.TONE_PROP_ACK else ToneGenerator.TONE_PROP_NACK)
                    out.addView(spacer(10))
                    val cleared = data?.optBoolean("is_cleared") == true
                    out.addView(text(
                        if (cleared) "「${spot.badgeName}」を獲得しました！"
                        else "今回はバッジ未獲得です。もう一度挑戦してみよう！", 15f))
                    for (i in 0 until results.length()) {
                        val res = results.optJSONObject(i) ?: continue
                        val quiz = quizzes.firstOrNull {
                            it.id == res.optLong("quiz_id") || it.order == res.optInt("question_order")
                        } ?: continue
                        out.addView(spacer(14))
                        val ok = res.optBoolean("is_correct")
                        out.addView(text("第${quiz.order}問 ${if (ok) "正解" else "不正解"}",
                            14f, if (ok) Color.parseColor("#059669") else Color.parseColor("#DC2626"), true))
                        out.addView(text(quiz.question, 14f))
                        val correctChoice = res.optInt("correct_choice")
                        if (correctChoice in 1..4) {
                            out.addView(text("正解：$correctChoice. ${quiz.choices[correctChoice - 1]}", 13f, pal.sub))
                        }
                        res.optString("explanation").takeIf { it.isNotBlank() }?.let {
                            out.addView(text(it, 13f, pal.sub))
                        }
                    }
                    spotsLoaded = false
                    loadSpots()
                }
                out.addView(spacer(24))
                out.addView(button("地図へ戻る") { showTab("map") },
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                setContent(scrollOf(out))
            }
        }
    }

    // ---------- マイページ ----------
    private fun showMyPage() {
        val session = sessionStore.load()
        val col = column()
        col.addView(text("マイページ", 20f, pal.text, true))
        col.addView(spacer(16))
        if (session == null) {
            col.addView(text("ゲストユーザー（未ログイン）", 16f, pal.text, true))
            col.addView(spacer(8))
            col.addView(text("ログインすると進捗・バッジが同期されます。", 14f, pal.sub))
            col.addView(spacer(20))
            col.addView(button("Googleでログイン") { startGoogleSignIn() },
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            col.addView(spacer(20))
            col.addView(featureMenu())
            setContent(scrollOf(col))
            return
        }
        val profileCard = card()
        profileCard.addView(text(session.userName.ifBlank { "名前未設定" }, 18f, pal.text, true))
        session.email?.let { profileCard.addView(text(it, 13f, pal.sub)) }
        col.addView(profileCard)
        col.addView(spacer(12))
        val progressBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        progressBox.addView(text("進捗を読み込み中…", 14f, pal.sub))
        col.addView(progressBox)
        col.addView(spacer(12))
        col.addView(featureMenu())
        col.addView(spacer(20))
        col.addView(button("ログアウト", primary = false) {
            AlertDialog.Builder(this)
                .setMessage("ログアウトしますか？")
                .setPositiveButton("ログアウト") { _, _ -> signOut() }
                .setNegativeButton("キャンセル", null)
                .show()
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContent(scrollOf(col))

        executor.execute {
            val profile = api.request("GET", "/api/profile_summary.php")
            var progressPath = "/api/mypage_progress.php?mode=summary&lang=ja"
            session.userId?.let { progressPath += "&user_id=$it" }
            val progress = api.request("GET", progressPath)
            handler.post {
                if (tab != "mypage") return@post
                progressBox.removeAllViews()
                val c = card()
                var shown = false
                runCatching {
                    val d = JSONObject(profile.body)
                    if (d.optString("status") == "success" && d.optBoolean("logged_in")) {
                        c.addView(text("Lv ${maxOf(1, d.optInt("level", 1))}　観コレコイン：${d.optInt("coin_balance")}",
                            16f, pal.text, true))
                        val xp = d.optInt("xp_total")
                        val toNext = if (d.isNull("xp_to_next")) null else d.optInt("xp_to_next")
                        c.addView(text(
                            if (toNext == null) "$xp XP（最大レベル到達）"
                            else "$xp XP（次のレベルまであと $toNext XP）", 13f, pal.sub))
                        shown = true
                    }
                }
                runCatching {
                    val d = JSONObject(progress.body)
                    if (d.optString("status") == "ok") {
                        val n = d.optJSONObject("national")
                        if (n != null) {
                            if (shown) c.addView(spacer(10))
                            c.addView(text("獲得スポット ${n.optInt("earned_spots")} / ${n.optInt("total_spots")}",
                                15f, pal.text, true))
                            c.addView(text("正解クイズ ${n.optInt("correct_quizzes")} / ${n.optInt("total_quizzes")}",
                                14f, pal.sub))
                            shown = true
                        }
                    }
                }
                if (!shown) c.addView(text("進捗を取得できませんでした", 14f, pal.sub))
                progressBox.addView(c)
            }
        }
    }

    // ---------- スタンプ帳 / アバター / ガチャ・アイテム ----------
    // API形式はdevelop版 src/lib/{stamps,avatar,items-gacha,map}-api.ts と
    // www script/{badge,avatar}/script.js、ステージング実測で確認したもの。
    // 画像はサーバーURLを遅延読み込み（RemoteImages）し、APKへ同梱しない。

    private fun featureMenu(): LinearLayout {
        val c = card()
        c.addView(text("コレクション", 15f, pal.text, true))
        c.addView(spacer(10))
        c.addView(button("スタンプ帳（バッジ一覧）", primary = false) { showStamps() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        c.addView(spacer(8))
        c.addView(button("アバター", primary = false) { showAvatar() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        c.addView(spacer(8))
        c.addView(button("ガチャ・アイテム", primary = false) { showGachaItems() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        c.addView(spacer(8))
        c.addView(button("実績", primary = false) { showAchievements() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        c.addView(spacer(8))
        val annBtn = button("お知らせ", primary = false) { showAnnouncements() }
        announcementsButton = annBtn
        c.addView(annBtn,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        c.addView(spacer(8))
        c.addView(button("足跡・歩数", primary = false) { showFootprints() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        c.addView(spacer(8))
        c.addView(button("ランキング", primary = false) { showRanking() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        return c
    }


    // ---------- お知らせ / 足跡・歩数 (v2.7.4) ----------
    // お知らせAPIはReact版 src/lib/notifications-api.ts と同一:
    // GET /api/announcements/list.php, POST /api/announcements/read.php {announcement_id}
    private fun checkUnreadAnnouncements(notify: Boolean) {
        if (sessionStore.load() == null) return
        executor.execute {
            val r = api.request("GET", "/api/announcements/list.php")
            val unread = runCatching { JSONObject(r.body).optInt("unread_count") }.getOrDefault(0)
            handler.post {
                announcementsButton?.text = if (unread > 0) "お知らせ（未読 $unread 件）" else "お知らせ"
                if (notify && unread > 0 && activityPrefs.getBoolean("notify", false)) {
                    postLocalNotification("お知らせ", "未読のお知らせが $unread 件あります")
                }
            }
        }
    }

    private fun postLocalNotification(title: String, body: String) {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val nm = getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(NotificationChannel(
                "announcements", "お知らせ", NotificationManager.IMPORTANCE_DEFAULT))
        }
        val intent = PendingIntent.getActivity(this, 0,
            Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = android.app.Notification.Builder(this, "announcements")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title).setContentText(body)
            .setContentIntent(intent).setAutoCancel(true).build()
        runCatching { nm.notify(2001, n) }
    }

    private fun showAnnouncements() {
        val col = column()
        subHeader(col, "お知らせ")
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        box.addView(text("読み込み中…", 14f, pal.sub))
        col.addView(box)
        setContent(scrollOf(col))
        executor.execute {
            val r = api.request("GET", "/api/announcements/list.php")
            handler.post {
                box.removeAllViews()
                val items = runCatching {
                    JSONObject(r.body).optJSONArray("announcements")
                }.getOrNull()
                if (r.status != 200 || items == null) {
                    box.addView(text(apiUnavailableText(r.status, r.body), 14f, pal.sub))
                    return@post
                }
                if (items.length() == 0) box.addView(text("お知らせはありません", 14f, pal.sub))
                for (i in 0 until items.length()) {
                    val item = items.optJSONObject(i) ?: continue
                    val c = card()
                    val unread = !item.optBoolean("is_read")
                    c.addView(text((if (unread) "● " else "") + item.optString("title"),
                        16f, pal.text, unread))
                    item.optString("created_at").takeIf { it.isNotBlank() }?.let {
                        c.addView(text(it, 12f, pal.sub))
                    }
                    c.addView(spacer(6))
                    c.addView(text(item.optString("body"), 14f))
                    val link = item.optString("link_value")
                    if (item.optString("link_type") == "url" && link.isNotBlank()) {
                        c.addView(spacer(8))
                        c.addView(button("リンクを開く", primary = false) {
                            runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link))) }
                        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT))
                    }
                    c.setOnClickListener {
                        if (unread) executor.execute {
                            api.request("POST", "/api/announcements/read.php",
                                JSONObject().put("announcement_id", item.optLong("id")).toString())
                            handler.post { checkUnreadAnnouncements(notify = false) }
                        }
                        toast("既読にしました")
                    }
                    box.addView(c)
                    box.addView(spacer(10))
                }
            }
        }
    }

    private fun todayKey(): String =
        java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.JAPAN).format(java.util.Date())

    private fun startStepCounter() {
        if (Build.VERSION.SDK_INT >= 29 &&
            checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) !=
            PackageManager.PERMISSION_GRANTED) return
        val sm = getSystemService(SensorManager::class.java) ?: return
        val sensor = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) ?: return
        sm.registerListener(object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent) {
                val total = event.values.firstOrNull()?.toLong() ?: return
                val today = todayKey()
                val e = activityPrefs.edit()
                if (activityPrefs.getString("steps_date", "") != today) {
                    e.putString("steps_date", today).putLong("steps_baseline", total)
                }
                val baseline = activityPrefs.getLong("steps_baseline", total)
                e.putLong("steps_today", maxOf(0L, total - baseline)).apply()
            }
            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        }, sensor, SensorManager.SENSOR_DELAY_NORMAL)
    }

    private fun trackPoints(): MutableList<Pair<Double, Double>> {
        val arr = runCatching {
            JSONArray(activityPrefs.getString("track", "[]"))
        }.getOrDefault(JSONArray())
        val list = mutableListOf<Pair<Double, Double>>()
        for (i in 0 until arr.length()) {
            arr.optJSONArray(i)?.let { list.add(it.optDouble(0) to it.optDouble(1)) }
        }
        return list
    }

    private fun startTrackRecording() {
        val granted = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED ||
            checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        if (!granted || trackListener != null) return
        val lm = getSystemService(LOCATION_SERVICE) as LocationManager
        val listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                userLocation = location
                val points = trackPoints()
                val last = points.lastOrNull()
                val d = if (last == null) 0.0 else
                    distanceM(last.first, last.second, location.latitude, location.longitude)
                if (last == null || d >= 10.0) {
                    points.add(location.latitude to location.longitude)
                    val trimmed = points.takeLast(5000)
                    val arr = JSONArray()
                    trimmed.forEach { arr.put(JSONArray().put(it.first).put(it.second)) }
                    val today = todayKey()
                    val e = activityPrefs.edit().putString("track", arr.toString())
                    if (activityPrefs.getString("dist_date", "") != today) {
                        e.putString("dist_date", today).putFloat("dist_today", 0f)
                    }
                    e.putFloat("dist_today",
                        activityPrefs.getFloat("dist_today", 0f) + d.toFloat()).apply()
                    mapView?.track = trimmed
                    mapView?.invalidate()
                }
            }
            @Deprecated("deprecated") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}
            override fun onProviderEnabled(p: String) {}
            override fun onProviderDisabled(p: String) {}
        }
        trackListener = listener
        listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            .filter { runCatching { lm.isProviderEnabled(it) }.getOrDefault(false) }
            .forEach { p ->
                runCatching { lm.requestLocationUpdates(p, 5_000L, 10f, listener, Looper.getMainLooper()) }
            }
    }

    private fun stopTrackRecording() {
        val lm = getSystemService(LOCATION_SERVICE) as LocationManager
        trackListener?.let { runCatching { lm.removeUpdates(it) } }
        trackListener = null
    }

    private fun showFootprints() {
        val col = column()
        subHeader(col, "足跡・歩数")
        val steps = activityPrefs.getLong("steps_today", 0)
        val dist = activityPrefs.getFloat("dist_today", 0f).toDouble()
        val c = card()
        c.addView(text("今日の歩数: $steps 歩", 18f, pal.text, true))
        c.addView(spacer(6))
        c.addView(text("今日の移動距離: ${formatDistance(dist)}", 16f))
        c.addView(spacer(6))
        c.addView(text("記録はアプリ使用中のみ・端末内保存です。常時位置許可は求めません。", 12f, pal.sub))
        col.addView(c)
        col.addView(spacer(12))
        val recSwitch = Switch(this).apply {
            text = "足跡を記録する"
            textSize = 16f
            isChecked = activityPrefs.getBoolean("recording", false)
            setOnCheckedChangeListener { _, checked ->
                activityPrefs.edit().putBoolean("recording", checked).apply()
                if (checked) {
                    if (Build.VERSION.SDK_INT >= 29) requestPermissions(
                        arrayOf(Manifest.permission.ACTIVITY_RECOGNITION), REQUEST_ACTIVITY)
                    requestLocation { startTrackRecording(); startStepCounter() }
                } else stopTrackRecording()
            }
        }
        col.addView(recSwitch)
        col.addView(spacer(8))
        val notifySwitch = Switch(this).apply {
            text = "お知らせ通知（起動時チェック）"
            textSize = 16f
            isChecked = activityPrefs.getBoolean("notify", false)
            setOnCheckedChangeListener { _, checked ->
                activityPrefs.edit().putBoolean("notify", checked).apply()
                if (checked && Build.VERSION.SDK_INT >= 33) requestPermissions(
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFY)
                if (checked) checkUnreadAnnouncements(notify = true)
            }
        }
        col.addView(notifySwitch)
        col.addView(spacer(12))
        val points = trackPoints()
        if (points.isEmpty()) {
            col.addView(text("足跡はまだありません。記録をONにして歩くと、ここに軌跡と晴れ範囲が表示されます。", 14f, pal.sub))
        } else {
            val mv = MapView(this, tileStore).apply {
                dark = pal.dark
                spots = this@MainActivity.spots
                track = points
                userLocation?.let { userLat = it.latitude; userLng = it.longitude }
                centerOn(points.last().first, points.last().second, 15.0)
            }
            mapView = mv
            col.addView(mv, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(380)))
            col.addView(spacer(12))
            col.addView(button("足跡を消去", primary = false) {
                confirmDialog("保存した足跡と今日の距離を消去しますか？", "消去") {
                    activityPrefs.edit().remove("track").putFloat("dist_today", 0f).apply()
                    showFootprints()
                }
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        setContent(scrollOf(col))
    }

    private fun playTone(tone: Int) {
        runCatching {
            val tg = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 60)
            tg.startTone(tone, 200)
            handler.postDelayed({ tg.release() }, 400)
        }
    }

    // ----- 実績 / ランキング (v2.7.1) -----
    // develop c79e38b の app/src/lib/{mypage,ranking}-api.ts・types から読み取った仕様。
    // 実績: GET /api/achievements.php -> {status:"ok", cleared_spots,
    //   tiers:[{threshold,bonus_xp,achieved,achieved_at}], next_tier:{threshold,bonus_xp,remaining}|null}
    //   本番404時はローカルティア定義＋mypage_progressの獲得数で代替表示。
    // ランキング: GET /api/ranking.php?period=total|weekly|daily&metric=level|stamps|steps&limit=50
    //   -> {status:"ok", period, metric, my_nickname, ranking:[{rank,user_id,nickname,value,is_me}]}
    //   組合せ制約: total=level/stamps/steps, weekly・daily=stamps/steps。
    //   ニックネーム: GET/POST /api/ranking_nickname.php {nickname}（20文字まで）。
    // 2026-12-21実測: 両APIともステージング401 login required／本番404。

    private fun apiUnavailableText(status: Int, body: String): String = when (status) {
        404 -> "この機能は接続先サーバーにまだ反映されていません（404）。" +
            "本番反映後に表示されます。"
        401, 403 -> serverMessage(body, "ログインが必要です（$status）。")
        else -> serverMessage(body, "取得できませんでした（$status）。")
    }

    private fun showAchievements() {
        loadingScreen("実績")
        val session = sessionStore.load()
        executor.execute {
            val server = api.request("GET", "/api/achievements.php")
            var progressPath = "/api/mypage_progress.php?mode=summary&lang=ja"
            session?.userId?.let { progressPath += "&user_id=$it" }
            val progress = if (session != null) api.request("GET", progressPath) else null
            handler.post {
                if (tab != "mypage") return@post
                val col = column()
                subHeader(col, "実績")
                if (session == null) {
                    loginPrompt(col, "実績の表示にはログインが必要です。")
                    setContent(scrollOf(col)); return@post
                }
                val data = runCatching { JSONObject(server.body) }.getOrNull()
                val serverTiers = if (server.status == 200 && data?.optString("status") == "ok")
                    data.optJSONArray("tiers").objects() else emptyList()
                // サーバー応答があればそれを正とし、無ければ既知ティア＋進捗で算出
                val localTiers = listOf(
                    10 to 100, 30 to 200, 50 to 300, 100 to 500,
                    200 to 800, 300 to 1200, 500 to 2000, 1000 to 5000)
                val earnedFromProgress = progress?.let {
                    runCatching {
                        JSONObject(it.body).optJSONObject("national")?.optInt("earned_spots")
                    }.getOrNull()
                }
                val cleared = if (serverTiers.isNotEmpty()) data!!.optInt("cleared_spots")
                    else earnedFromProgress
                val tiers: List<Triple<Int, Int, String?>> = if (serverTiers.isNotEmpty())
                    serverTiers.map {
                        Triple(it.optInt("threshold"), it.optInt("bonus_xp"),
                            if (it.optBoolean("achieved"))
                                it.optString("achieved_at").ifBlank { "達成済み" } else null)
                    }
                else if (cleared != null) localTiers.map {
                    Triple(it.first, it.second, if (cleared >= it.first) "達成済み" else null)
                } else emptyList()
                val c = card()
                c.addView(text("累計クリア実績", 16f, pal.text, true))
                c.addView(spacer(6))
                if (tiers.isEmpty() || cleared == null) {
                    c.addView(text(apiUnavailableText(server.status, server.body), 14f, pal.sub))
                } else {
                    val reached = tiers.count { it.third != null }
                    c.addView(text("獲得スポット $cleared 件　達成 $reached / ${tiers.size}",
                        14f, pal.sub))
                    val nextTier = data?.optJSONObject("next_tier")
                    val nextLocal = tiers.firstOrNull { it.third == null }
                    c.addView(text(when {
                        nextTier != null ->
                            "次は ${nextTier.optInt("threshold")} 件" +
                                "（あと ${nextTier.optInt("remaining")} 件）で" +
                                " +${nextTier.optInt("bonus_xp")} XP"
                        nextLocal != null ->
                            "次は ${nextLocal.first} 件（あと ${nextLocal.first - cleared} 件）で" +
                                " +${nextLocal.second} XP"
                        else -> "全ティア達成済みです。"
                    }, 14f, pal.sub))
                    if (serverTiers.isEmpty()) {
                        c.addView(spacer(6))
                        c.addView(text("※サーバー実績は未反映のため、獲得スポット数から算出しています。",
                            12f, pal.sub))
                    }
                    c.addView(spacer(10))
                    addGrid(c, tiers.size, 2) { i ->
                        val (threshold, bonus, achievedAt) = tiers[i]
                        miniCard().apply {
                            addView(text(if (achievedAt != null) "🏆" else "🔒", 20f, pal.sub)
                                .apply { gravity = Gravity.CENTER })
                            addView(text("$threshold 件クリア", 14f, pal.text, true)
                                .apply { gravity = Gravity.CENTER })
                            addView(text("+$bonus XP", 12f, pal.sub)
                                .apply { gravity = Gravity.CENTER })
                            addView(text(
                                achievedAt ?: "あと ${maxOf(0, threshold - cleared)} 件",
                                12f, pal.sub).apply { gravity = Gravity.CENTER })
                        }
                    }
                }
                col.addView(c)
                setContent(scrollOf(col))
            }
        }
    }

    private fun chipRow(options: List<Pair<String, String>>, selected: String,
                        onPick: (String) -> Unit): LinearLayout {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for ((key, label) in options) {
            val b = button(label, primary = key == selected) { onPick(key) }
            b.textSize = 13f
            row.addView(b, LinearLayout.LayoutParams(
                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                .apply { if (row.childCount > 0) leftMargin = dp(8) })
        }
        return row
    }

    private fun showRanking(period: String = "total", metric: String = "level") {
        // 期間×指標の組合せ制約（develop ranking-api.ts）
        val allowed = when (period) {
            "total" -> listOf("level", "stamps", "steps")
            else -> listOf("stamps", "steps")
        }
        val useMetric = if (metric in allowed) metric else allowed.first()
        loadingScreen("ランキング")
        val session = sessionStore.load()
        executor.execute {
            val server = api.request("GET",
                "/api/ranking.php?period=$period&metric=$useMetric&limit=50")
            handler.post {
                if (tab != "mypage") return@post
                val col = column()
                subHeader(col, "ランキング")
                if (session == null) {
                    loginPrompt(col, "ランキングの表示にはログインが必要です。")
                    setContent(scrollOf(col)); return@post
                }
                col.addView(chipRow(
                    listOf("total" to "総合", "weekly" to "週間", "daily" to "今日"), period
                ) { showRanking(it, useMetric) })
                col.addView(spacer(8))
                val metricLabels = mapOf(
                    "level" to "レベル", "stamps" to "スタンプ", "steps" to "歩数")
                col.addView(chipRow(
                    allowed.map { it to (metricLabels[it] ?: it) }, useMetric
                ) { showRanking(period, it) })
                col.addView(spacer(12))
                val c = card()
                val data = runCatching { JSONObject(server.body) }.getOrNull()
                val items = if (server.status == 200 && data?.optString("status") == "ok")
                    data.optJSONArray("ranking").objects() else emptyList()
                when {
                    server.status != 200 || data?.optString("status") != "ok" ->
                        c.addView(text(apiUnavailableText(server.status, server.body), 14f, pal.sub))
                    items.isEmpty() ->
                        c.addView(text("表示できるランキングがありませんでした。", 14f, pal.sub))
                    else -> {
                        val unit = when (useMetric) {
                            "level" -> "Lv "; "stamps" -> ""; else -> ""
                        }
                        val suffix = when (useMetric) {
                            "stamps" -> " 個"; "steps" -> " 歩"; else -> ""
                        }
                        items.forEach { item ->
                            val isMe = item.optBoolean("is_me")
                            val row = LinearLayout(this).apply {
                                orientation = LinearLayout.HORIZONTAL
                                gravity = Gravity.CENTER_VERTICAL
                                setPadding(dp(4), dp(8), dp(4), dp(8))
                            }
                            row.addView(text("${item.optInt("rank")} 位", 15f,
                                if (isMe) pal.accent else pal.text, true),
                                LinearLayout.LayoutParams(dp(64),
                                    ViewGroup.LayoutParams.WRAP_CONTENT))
                            row.addView(text(
                                item.optString("nickname").ifBlank { "ユーザー" } +
                                    if (isMe) "（あなた）" else "",
                                15f, pal.text, isMe).apply {
                                maxLines = 1; ellipsize = TextUtils.TruncateAt.END
                            }, LinearLayout.LayoutParams(
                                0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                            row.addView(text("$unit${item.optInt("value")}$suffix",
                                14f, pal.sub))
                            c.addView(row)
                        }
                    }
                }
                col.addView(c)
                col.addView(spacer(12))
                val myNickname = data?.optString("my_nickname")?.ifBlank { null }
                col.addView(button(
                    if (myNickname != null) "ランキング用ニックネーム：$myNickname（変更）"
                    else "ランキング用ニックネームを設定", primary = false
                ) { editRankingNickname(myNickname, period, useMetric) },
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT))
                setContent(scrollOf(col))
            }
        }
    }

    private fun editRankingNickname(current: String?, period: String, metric: String) {
        val input = EditText(this).apply {
            setText(current.orEmpty())
            hint = "20文字まで"
            setSingleLine(true)
            setTextColor(pal.text)
        }
        showCapped(AlertDialog.Builder(this)
            .setTitle("ランキング用ニックネーム")
            .setView(input)
            .setPositiveButton("保存") { _, _ ->
                val nickname = input.text.toString().trim(' ', '　', '\t', '\n', '\r')
                when {
                    nickname.isEmpty() -> toast("ニックネームを入力してください")
                    nickname.codePointCount(0, nickname.length) > 20 ->
                        toast("ニックネームは20文字までです")
                    else -> executor.execute {
                        val res = api.request("POST", "/api/ranking_nickname.php",
                            JSONObject().put("nickname", nickname).toString())
                        val ok = res.status == 200 && runCatching {
                            JSONObject(res.body).optString("status") == "ok"
                        }.getOrDefault(false)
                        handler.post {
                            toast(if (ok) "ニックネームを保存しました"
                                else apiUnavailableText(res.status, res.body))
                            if (ok) showRanking(period, metric)
                        }
                    }
                }
            }
            .setNegativeButton("キャンセル", null)
            .create())
    }

    private fun subHeader(col: LinearLayout, title: String) {
        col.addView(button("← マイページへ戻る", primary = false) { showTab("mypage") })
        col.addView(spacer(12))
        col.addView(text(title, 20f, pal.text, true))
        col.addView(spacer(12))
    }

    private fun loadingScreen(title: String) {
        val col = column()
        subHeader(col, title)
        col.addView(ProgressBar(this))
        col.addView(spacer(8))
        col.addView(text("読み込み中…", 14f, pal.sub))
        setContent(scrollOf(col))
    }

    private fun errorScreen(title: String, msg: String, retry: () -> Unit) {
        val col = column()
        subHeader(col, title)
        col.addView(text(msg, 15f))
        col.addView(spacer(16))
        col.addView(button("再読み込み") { retry() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContent(scrollOf(col))
    }

    private fun confirmDialog(message: String, positive: String, action: () -> Unit) {
        showCapped(AlertDialog.Builder(this).setMessage(message)
            .setPositiveButton(positive) { _, _ -> action() }
            .setNegativeButton("キャンセル", null).create())
    }

    private fun serverMessage(body: String, fallback: String): String =
        runCatching { JSONObject(body).optString("message") }.getOrNull()
            ?.ifBlank { null } ?: fallback

    private fun isGuestResponse(d: JSONObject?): Boolean =
        d == null || d.optString("status") == "guest" ||
            (d.has("logged_in") && !d.optBoolean("logged_in", true))

    private fun JSONArray?.objects(): List<JSONObject> {
        if (this == null) return emptyList()
        return (0 until length()).mapNotNull { optJSONObject(it) }
    }

    /** サーバー相対パス（assets/...）をAPIベースURLで絶対化。絶対URLはそのまま。 */
    private fun resolveAsset(path: String?): String? {
        val p = path?.trim().orEmpty()
        if (p.isEmpty() || p == "null") return null
        if (p.startsWith("http://") || p.startsWith("https://")) return p
        return BuildConfig.API_BASE_URL.trimEnd('/') + "/" + p.trimStart('/')
    }

    private fun loadInto(iv: ImageView, url: String) {
        iv.tag = url
        executor.execute {
            val bmp = images.load(url)
            handler.post { if (iv.tag == url && bmp != null) iv.setImageBitmap(bmp) }
        }
    }

    /** プレースホルダ（絵文字/文字）付きの遅延読み込み画像。失敗時はプレースホルダのまま。 */
    private fun remoteImage(url: String?, sizeDp: Int, placeholder: String): FrameLayout {
        val frame = FrameLayout(this).apply {
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat(); setColor(pal.chip)
            }
        }
        val ph = text(placeholder, 24f, pal.sub).apply { gravity = Gravity.CENTER }
        frame.addView(ph, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (url != null) {
            val iv = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
            frame.addView(iv, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            loadInto(iv, url)
        }
        frame.layoutParams = LinearLayout.LayoutParams(capDp(sizeDp), capDp(sizeDp))
        return frame
    }

    /** アバターのレイヤー合成（base→各パーツを重ねる）。 */
    private fun layeredImage(urls: List<String>, sizeDp: Int): FrameLayout {
        val frame = FrameLayout(this).apply {
            background = GradientDrawable().apply {
                cornerRadius = dp(16).toFloat(); setColor(pal.chip)
            }
        }
        if (urls.isEmpty()) {
            val ph = text("🧑", 40f, pal.sub).apply { gravity = Gravity.CENTER }
            frame.addView(ph, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }
        for (url in urls) {
            val iv = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
            frame.addView(iv, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            loadInto(iv, url)
        }
        frame.layoutParams = LinearLayout.LayoutParams(capDp(sizeDp), capDp(sizeDp))
        return frame
    }

    private fun miniCard(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
        background = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat(); setColor(pal.surface)
            setStroke(dp(1), pal.border)
        }
        setPadding(dp(8), dp(10), dp(8), dp(10))
    }

    private fun addGrid(col: LinearLayout, count: Int, colsIn: Int, cell: (Int) -> View) {
        // 狭い画面では列数を減らしてセル内画像・文字の見切れを防ぐ
        val cols = if (screenWidthDp < 340) minOf(colsIn, 2) else colsIn
        var i = 0
        while (i < count) {
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            for (j in 0 until cols) {
                if (i < count) {
                    row.addView(cell(i), LinearLayout.LayoutParams(
                        0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        .apply { if (j > 0) leftMargin = dp(8) })
                    i++
                } else {
                    row.addView(View(this), LinearLayout.LayoutParams(
                        0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        .apply { if (j > 0) leftMargin = dp(8) })
                }
            }
            col.addView(row, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { bottomMargin = dp(8) })
        }
    }

    private fun loginPrompt(col: LinearLayout, msg: String) {
        col.addView(text(msg, 14f, pal.sub))
        col.addView(spacer(16))
        col.addView(button("Googleでログイン") { startGoogleSignIn() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    }

    // ----- スタンプ帳 -----
    private fun showStamps() {
        loadingScreen("スタンプ帳")
        executor.execute {
            val master = api.request("GET", "/api/app_get_data.php?type=stamps")
            val badges = api.request("GET", "/api/get_user_badges.php")
            handler.post {
                if (tab != "mypage") return@post
                val masterData = runCatching { JSONObject(master.body) }.getOrNull()
                if (master.status != 200 || masterData?.optString("status") != "success") {
                    errorScreen("スタンプ帳",
                        serverMessage(master.body, "スタンプを取得できませんでした（${master.status}）")
                    ) { showStamps() }
                    return@post
                }
                val stamps = masterData.optJSONArray("data").objects()
                val badgeData = runCatching { JSONObject(badges.body) }.getOrNull()
                val earned = mutableMapOf<Long, String>()
                for (b in badgeData?.optJSONArray("badges").objects()) {
                    val id = b.optLong("spot_id")
                    if (id > 0) earned[id] = b.optString("earned_date").ifBlank { "獲得済み" }
                }
                val loggedIn = sessionStore.load() != null &&
                    badgeData?.optBoolean("logged_in") == true
                renderStamps(stamps, earned, loggedIn)
            }
        }
    }

    private fun renderStamps(stamps: List<JSONObject>, earned: Map<Long, String>, loggedIn: Boolean) {
        val col = column()
        subHeader(col, "スタンプ帳")
        val collected = stamps.count { earned.containsKey(it.optLong("id")) }
        val summary = card()
        summary.addView(text("獲得 $collected / ${stamps.size}（${
            if (stamps.isEmpty()) 0 else collected * 100 / stamps.size}％）",
            17f, pal.text, true))
        if (!loggedIn) {
            summary.addView(spacer(6))
            summary.addView(text("ゲスト表示中です。ログインすると獲得状況が同期されます。", 13f, pal.sub))
        }
        col.addView(summary)
        col.addView(spacer(12))
        var filter = "all"
        var query = ""
        val gridBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        fun render() {
            gridBox.removeAllViews()
            val q = query.trim()
            val filtered = stamps.filter { s ->
                val got = earned.containsKey(s.optLong("id"))
                (filter == "all" || (filter == "got") == got) &&
                    (q.isEmpty() || s.optString("name").contains(q) ||
                        s.optString("prefecture").contains(q) ||
                        s.optString("city").contains(q) ||
                        s.optString("stamp_category").contains(q) ||
                        s.optString("tags").contains(q))
            }
            if (filtered.isEmpty()) {
                gridBox.addView(text("該当するスタンプがありません", 14f, pal.sub))
                return
            }
            addGrid(gridBox, filtered.size, 3) { idx ->
                val s = filtered[idx]
                val id = s.optLong("id")
                val got = earned.containsKey(id)
                val c = miniCard()
                val imgUrl = if (got) resolveAsset(
                    s.optString("badge_image_path").ifBlank {
                        "assets/badges/spot_${id.toString().padStart(2, '0')}.png"
                    }) else null
                c.addView(remoteImage(imgUrl, 72,
                    s.optString("icon").ifBlank { "🏅" }))
                c.addView(spacer(6))
                c.addView(text(s.optString("name"), 12f,
                    if (got) pal.text else pal.sub, got).apply {
                    gravity = Gravity.CENTER; maxLines = 2
                })
                c.addView(text(
                    if (got) earned[id] ?: "獲得済み" else "未獲得", 11f,
                    if (got) Color.parseColor("#059669") else pal.sub, got).apply {
                    gravity = Gravity.CENTER
                })
                c.setOnClickListener { showStampDetail(s, earned[id]) }
                c
            }
        }
        val filterRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val filters = listOf("all" to "すべて", "got" to "獲得済み", "yet" to "未獲得")
        fun buildFilters() {
            filterRow.removeAllViews()
            for ((key, label) in filters) {
                filterRow.addView(button(label, primary = filter == key) {
                    filter = key; buildFilters(); render()
                }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { rightMargin = dp(8) })
            }
        }
        buildFilters()
        col.addView(filterRow)
        col.addView(spacer(10))
        val search = EditText(this).apply {
            hint = "名前・エリアで検索"
            minHeight = dp(48)
            setTextColor(pal.text); setHintTextColor(pal.sub)
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat(); setColor(pal.surface); setStroke(dp(1), pal.border)
            }
            setPadding(dp(14), dp(10), dp(14), dp(10))
            addTextChangedListener(object : TextWatcher {
                override fun afterTextChanged(s: Editable?) { query = s?.toString().orEmpty(); render() }
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            })
        }
        col.addView(search, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        col.addView(spacer(12))
        col.addView(gridBox)
        render()
        setContent(scrollOf(col))
    }

    private fun showStampDetail(s: JSONObject, earnedDate: String?) {
        val id = s.optLong("id")
        val col = column()
        col.addView(text(s.optString("badge_name").ifBlank { s.optString("name") },
            18f, pal.text, true))
        col.addView(spacer(4))
        col.addView(text(listOf(s.optString("prefecture"), s.optString("city"),
            s.optString("stamp_category")).filter { it.isNotBlank() && it != "null" }
            .joinToString(" / "), 13f, pal.sub))
        col.addView(spacer(12))
        val imgUrl = if (earnedDate != null) resolveAsset(
            s.optString("badge_image_path").ifBlank {
                "assets/badges/spot_${id.toString().padStart(2, '0')}.png"
            }) else null
        col.addView(remoteImage(imgUrl, 120, s.optString("icon").ifBlank { "🏅" }).apply {
            layoutParams = LinearLayout.LayoutParams(capDp(120), capDp(120)).apply {
                gravity = Gravity.CENTER_HORIZONTAL
            }
        })
        col.addView(spacer(10))
        col.addView(text(
            if (earnedDate != null) "獲得済み：$earnedDate" else "未獲得（現地でクイズに正解すると獲得）",
            14f, if (earnedDate != null) Color.parseColor("#059669") else pal.sub,
            earnedDate != null))
        if (s.optString("description").isNotBlank()) {
            col.addView(spacer(10)); col.addView(text(s.optString("description"), 14f))
        }
        val dialog = AlertDialog.Builder(this).setView(scrollOf(col))
            .setNegativeButton("閉じる", null).create()
        val lat = s.optDouble("latitude", Double.NaN)
        val lng = s.optDouble("longitude", Double.NaN)
        if (!lat.isNaN() && !lng.isNaN()) {
            col.addView(spacer(16))
            col.addView(button("地図で見る", primary = false) {
                dialog.dismiss(); showTab("map"); mapView?.centerOn(lat, lng, 16.0)
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        showCapped(dialog)
    }

    // ----- アバター -----
    private val avatarSlots = listOf(
        Triple("tops", "トップス", false), Triple("bottoms", "ボトムス", false),
        Triple("shoes", "靴", false), Triple("hat", "帽子", true),
        Triple("accessory", "アクセサリー", true), Triple("hair", "髪型", false),
    )
    private val avatarLayerOrder = listOf("bottoms", "shoes", "tops", "hair", "hat", "accessory")

    private fun unlockLabel(part: JSONObject): String = when (part.optString("unlock_type")) {
        "level" -> "Lv${part.optInt("unlock_value")}で解放"
        "badge_count" -> "バッジ${part.optInt("unlock_value")}個で解放"
        "gacha" -> "ガチャで入手"
        "season" -> "${part.optInt("unlock_value")}月限定"
        else -> "未解放"
    }

    private fun showAvatar(slot: String = "tops") {
        loadingScreen("アバター")
        executor.execute {
            val list = api.request("GET", "/api/avatar/list.php")
            val state = api.request("GET", "/api/avatar/state.php")
            handler.post {
                if (tab != "mypage") return@post
                val listData = runCatching { JSONObject(list.body) }.getOrNull()
                val stateData = runCatching { JSONObject(state.body) }.getOrNull()
                if (sessionStore.load() == null || isGuestResponse(listData)) {
                    val col = column()
                    subHeader(col, "アバター")
                    val defaults = listOf(
                        "assets/avatar_parts/base_front.png",
                        "assets/avatar_parts/bottoms_tabi_front.png",
                        "assets/avatar_parts/shoes_tabi_front.png",
                        "assets/avatar_parts/tops_tabi_front.png",
                        "assets/avatar_parts/acc_backpack_front.png",
                    ).mapNotNull { resolveAsset(it) }
                    col.addView(layeredImage(defaults, 180).apply {
                        layoutParams = LinearLayout.LayoutParams(capDp(180), capDp(180)).apply {
                            gravity = Gravity.CENTER_HORIZONTAL
                        }
                    })
                    col.addView(spacer(16))
                    loginPrompt(col, "アバターの着せ替えにはGoogleログインが必要です。")
                    setContent(scrollOf(col))
                    return@post
                }
                if (list.status != 200 || listData?.optString("status") != "success") {
                    errorScreen("アバター",
                        serverMessage(list.body, "アバターを取得できませんでした（${list.status}）")
                    ) { showAvatar(slot) }
                    return@post
                }
                renderAvatar(slot, listData, stateData)
            }
        }
    }

    private fun renderAvatar(initialSlot: String, listData: JSONObject, stateData: JSONObject?) {
        val slotsObj = listData.optJSONObject("slots") ?: JSONObject()
        val equippedObj = listData.optJSONObject("equipped") ?: JSONObject()
        fun equippedCode(key: String): String? =
            equippedObj.optString(key).takeIf { it.isNotBlank() && it != "null" }
        fun partsOf(key: String) = slotsObj.optJSONArray(key).objects()
        val col = column()
        subHeader(col, "アバター")
        val previewCard = card().apply { gravity = Gravity.CENTER_HORIZONTAL }
        val previewLayers = mutableListOf<String>()
        val rawLayers = listData.optJSONArray("preview_layers")
        if (rawLayers != null) {
            for (i in 0 until rawLayers.length()) {
                resolveAsset(rawLayers.optString(i))?.let { previewLayers.add(it) }
            }
        }
        if (previewLayers.isEmpty()) {
            resolveAsset("assets/avatar_parts/base_front.png")?.let { previewLayers.add(it) }
            for (key in avatarLayerOrder) {
                val code = equippedCode(key) ?: continue
                val part = partsOf(key).firstOrNull { it.optString("code") == code }
                resolveAsset(part?.optString("image_path"))?.let { previewLayers.add(it) }
            }
        }
        previewCard.addView(layeredImage(previewLayers, 200).apply {
            layoutParams = LinearLayout.LayoutParams(capDp(200), capDp(200)).apply {
                gravity = Gravity.CENTER_HORIZONTAL
            }
        })
        if (stateData != null && stateData.optString("status") == "success") {
            previewCard.addView(spacer(8))
            previewCard.addView(text(
                "${stateData.optString("display_name").ifBlank { "たびびと" }}　Lv${maxOf(1, stateData.optInt("level", 1))}",
                15f, pal.text, true).apply { gravity = Gravity.CENTER })
        }
        col.addView(previewCard)
        col.addView(spacer(12))
        var slot = initialSlot
        val slotRow1 = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val slotRow2 = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val partsBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        fun renderParts() {
            partsBox.removeAllViews()
            val (_, _, nullable) = avatarSlots.first { it.first == slot }
            val parts = partsOf(slot)
            val cellCount = parts.size + if (nullable) 1 else 0
            if (cellCount == 0) {
                partsBox.addView(text("パーツがありません", 14f, pal.sub))
                return
            }
            addGrid(partsBox, cellCount, 3) { idx ->
                val c = miniCard()
                if (nullable && idx == 0) {
                    val isEquipped = equippedCode(slot) == null
                    c.addView(layeredImage(
                        listOfNotNull(resolveAsset("assets/avatar_parts/base_front.png")), 72))
                    c.addView(spacer(6))
                    c.addView(text("なし", 12f, pal.text, isEquipped).apply { gravity = Gravity.CENTER })
                    c.addView(text(if (isEquipped) "装備中" else "タップで装備", 11f,
                        if (isEquipped) Color.parseColor("#059669") else pal.sub, isEquipped)
                        .apply { gravity = Gravity.CENTER })
                    if (!isEquipped) c.setOnClickListener { selectAvatarPart(slot, null, "なし") }
                    return@addGrid c
                }
                val part = parts[idx - if (nullable) 1 else 0]
                val code = part.optString("code")
                val unlocked = part.optBoolean("unlocked")
                val isEquipped = equippedCode(slot) == code || part.optBoolean("equipped")
                val thumb = mutableListOf<String>()
                resolveAsset("assets/avatar_parts/base_front.png")?.let { thumb.add(it) }
                resolveAsset(part.optString("image_path"))?.let { thumb.add(it) }
                c.addView(layeredImage(thumb, 72).apply { if (!unlocked) alpha = 0.45f })
                c.addView(spacer(6))
                c.addView(text(part.optString("name").ifBlank { code }, 12f,
                    if (unlocked) pal.text else pal.sub, isEquipped).apply {
                    gravity = Gravity.CENTER; maxLines = 2
                })
                c.addView(text(when {
                    isEquipped -> "装備中"
                    !unlocked -> unlockLabel(part)
                    else -> "タップで装備"
                }, 11f,
                    if (isEquipped) Color.parseColor("#059669") else pal.sub, isEquipped)
                    .apply { gravity = Gravity.CENTER })
                if (unlocked && !isEquipped) {
                    c.setOnClickListener {
                        selectAvatarPart(slot, code, part.optString("name").ifBlank { code })
                    }
                }
                c
            }
        }
        fun buildSlotRows() {
            slotRow1.removeAllViews(); slotRow2.removeAllViews()
            avatarSlots.forEachIndexed { i, (key, label, _) ->
                val row = if (i < 3) slotRow1 else slotRow2
                row.addView(button(label, primary = slot == key) {
                    slot = key; buildSlotRows(); renderParts()
                }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { rightMargin = dp(8) })
            }
        }
        buildSlotRows()
        col.addView(slotRow1)
        col.addView(spacer(8))
        col.addView(slotRow2)
        col.addView(spacer(12))
        col.addView(partsBox)
        renderParts()
        setContent(scrollOf(col))
    }

    private fun selectAvatarPart(slot: String, code: String?, label: String) {
        executor.execute {
            val payload = JSONObject().put("slot", slot)
            if (code == null) payload.put("code", JSONObject.NULL) else payload.put("code", code)
            val r = api.request("POST", "/api/avatar/select.php", payload.toString())
            handler.post {
                val d = runCatching { JSONObject(r.body) }.getOrNull()
                if (r.status == 200 && d?.optString("status") == "success") {
                    toast("「$label」を装備しました")
                    showAvatar(slot)
                } else {
                    toast(serverMessage(r.body, "装備を変更できませんでした（${r.status}）"))
                }
            }
        }
    }

    // ----- ガチャ・アイテム -----
    private fun showGachaItems() {
        loadingScreen("ガチャ・アイテム")
        executor.execute {
            val rates = api.request("GET", "/api/gacha/rates.php")
            val items = api.request("GET", "/api/items/list.php")
            handler.post {
                if (tab != "mypage") return@post
                renderGachaItems(
                    runCatching { JSONObject(rates.body) }.getOrNull(), rates.status,
                    runCatching { JSONObject(items.body) }.getOrNull(), items.status)
            }
        }
    }

    private fun renderGachaItems(ratesData: JSONObject?, ratesStatus: Int,
                                 itemsData: JSONObject?, itemsStatus: Int) {
        val loggedIn = sessionStore.load() != null && !isGuestResponse(itemsData) &&
            itemsData?.optString("status") == "success"
        val coinBalance = if (loggedIn) itemsData!!.optInt("coin_balance") else null
        val cost = ratesData?.optInt("cost_coin", 100)?.takeIf { it > 0 } ?: 100
        val col = column()
        subHeader(col, "ガチャ・アイテム")

        // ガチャ
        val gachaCard = card()
        gachaCard.addView(text("ガチャ", 17f, pal.text, true))
        gachaCard.addView(spacer(6))
        gachaCard.addView(text(
            if (coinBalance != null) "観コレコイン：${coinBalance}　／　1回 ${cost}コイン"
            else "1回 ${cost}コイン", 14f, pal.sub))
        gachaCard.addView(spacer(12))
        gachaCard.addView(button("ガチャを引く（${cost}コイン）") {
            when {
                !loggedIn -> confirmDialog(
                    "ガチャを引くにはGoogleログインが必要です。ログインしますか？", "ログイン"
                ) { startGoogleSignIn() }
                coinBalance != null && coinBalance < cost ->
                    toast("コインが足りません（所持${coinBalance}／必要${cost}）")
                else -> confirmDialog(
                    "${cost}コインを使ってガチャを1回引きますか？（所持 ${coinBalance}コイン）",
                    "引く") { drawGacha() }
            }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        gachaCard.addView(spacer(14))
        gachaCard.addView(text("排出率", 15f, pal.text, true))
        gachaCard.addView(spacer(6))
        val rates = ratesData?.optJSONArray("rates").objects()
        if (ratesStatus != 200 || ratesData?.optString("status") != "success" || rates.isEmpty()) {
            gachaCard.addView(text("排出率を取得できませんでした（$ratesStatus）", 13f, pal.sub))
        } else {
            for (rate in rates) {
                val typeLabel = if (rate.optString("type") == "item") "アイテム" else "アバターパーツ"
                val qty = rate.optInt("quantity", 1)
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
                }
                row.addView(text(
                    "${rate.optString("name")}${if (qty > 1) " ×$qty" else ""}（$typeLabel）",
                    14f), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                row.addView(text("${rate.optDouble("rate_percent")}%".replace(".0%", "%"),
                    14f, pal.sub, true))
                gachaCard.addView(row)
                gachaCard.addView(spacer(6))
            }
        }
        col.addView(gachaCard)
        col.addView(spacer(12))

        // アイテム
        val itemsCard = card()
        itemsCard.addView(text("アイテム", 17f, pal.text, true))
        itemsCard.addView(spacer(8))
        if (!loggedIn) {
            itemsCard.addView(text(
                if (sessionStore.load() == null) "アイテムの確認・使用にはGoogleログインが必要です。"
                else "アイテムを取得できませんでした（$itemsStatus）。再ログインをお試しください。",
                14f, pal.sub))
            if (sessionStore.load() == null) {
                itemsCard.addView(spacer(12))
                itemsCard.addView(button("Googleでログイン") { startGoogleSignIn() },
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            }
        } else {
            val items = itemsData!!.optJSONArray("items").objects()
            val effects = itemsData.optJSONArray("active_effects").objects()
            if (items.isEmpty()) itemsCard.addView(text("アイテムがありません", 14f, pal.sub))
            for ((index, item) in items.withIndex()) {
                if (index > 0) { itemsCard.addView(spacer(14)) }
                val code = item.optString("code")
                val qty = item.optInt("quantity")
                val maxHold = item.optInt("max_hold")
                val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
                row.addView(remoteImage(resolveAsset(item.optString("icon_path")), 52, "🎫"))
                val info = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(dp(12), 0, 0, 0)
                }
                info.addView(text(
                    "${item.optString("name").ifBlank { code }}　所持 $qty" +
                        if (maxHold > 0) " / 最大 $maxHold" else "",
                    15f, pal.text, true))
                if (item.optString("description").isNotBlank()) {
                    info.addView(text(item.optString("description"), 12f, pal.sub))
                }
                for (ef in effects.filter { it.optString("item_code") == code }) {
                    val remainMin = (ef.optInt("remaining_sec") + 59) / 60
                    if (remainMin > 0) {
                        info.addView(text("効果中（残り約${remainMin}分）", 12f,
                            Color.parseColor("#059669"), true))
                    }
                }
                row.addView(info, LinearLayout.LayoutParams(
                    0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                itemsCard.addView(row)
                itemsCard.addView(spacer(8))
                val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
                var hasAction = false
                if (code == "xp_boost") {
                    hasAction = true
                    actions.addView(button("使う", primary = false) {
                        if (qty <= 0) toast("XPブーストを持っていません")
                        else confirmDialog("XPブーストを1個使いますか？", "使う") {
                            useXpBoost()
                        }
                    }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { rightMargin = dp(8) })
                }
                val price = if (item.has("coin_price") && !item.isNull("coin_price"))
                    item.optInt("coin_price") else null
                if (price != null) {
                    hasAction = true
                    actions.addView(button("${price}コインで交換", primary = false) {
                        when {
                            coinBalance != null && coinBalance < price ->
                                toast("コインが足りません（所持${coinBalance}／必要${price}）")
                            maxHold > 0 && qty >= maxHold ->
                                toast("これ以上持てません（最大${maxHold}個）")
                            else -> confirmDialog(
                                "${price}コインで「${item.optString("name")}」を1個交換しますか？" +
                                    "（所持 ${coinBalance}コイン）", "交換") {
                                exchangeItem(code, item.optString("name"))
                            }
                        }
                    }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                }
                if (hasAction) itemsCard.addView(actions)
                if (code in setOf("range_ticket", "peek_ticket")) {
                    itemsCard.addView(spacer(4))
                    itemsCard.addView(text("スポット詳細画面で使えます。", 12f, pal.sub))
                }
                if (code == "hint_ticket") {
                    itemsCard.addView(spacer(4))
                    itemsCard.addView(text("クイズ画面で使えます。", 12f, pal.sub))
                }
            }
        }
        col.addView(itemsCard)
        setContent(scrollOf(col))
    }

    private fun drawGacha() {
        executor.execute {
            val r = api.request("POST", "/api/gacha/draw.php", "{}")
            handler.post {
                val d = runCatching { JSONObject(r.body) }.getOrNull()
                val result = d?.optJSONObject("result")
                if (r.status != 200 || d?.optString("status") != "success" || result == null) {
                    toast(serverMessage(r.body, "ガチャを引けませんでした（${r.status}）"))
                    showGachaItems()
                    return@post
                }
                val col = column()
                col.addView(text("ガチャ結果", 18f, pal.text, true))
                col.addView(spacer(12))
                col.addView(remoteImage(resolveAsset(result.optString("image_path")), 140, "🎁")
                    .apply {
                        layoutParams = LinearLayout.LayoutParams(capDp(140), capDp(140)).apply {
                            gravity = Gravity.CENTER_HORIZONTAL
                        }
                    })
                col.addView(spacer(12))
                val qty = result.optInt("quantity", 1)
                col.addView(text(
                    "${result.optString("name")}${if (qty > 1) " ×$qty" else ""} を手に入れた！",
                    17f, pal.text, true).apply { gravity = Gravity.CENTER })
                if (result.optBoolean("duplicate") && result.optInt("converted_coin") > 0) {
                    col.addView(spacer(6))
                    col.addView(text(
                        "すでに持っていたため ${result.optInt("converted_coin")}コインに変換されました。",
                        13f, pal.sub).apply { gravity = Gravity.CENTER })
                } else if (result.optInt("converted_coin") > 0) {
                    col.addView(spacer(6))
                    col.addView(text("${result.optInt("converted_coin")}コインに変換されました。",
                        13f, pal.sub).apply { gravity = Gravity.CENTER })
                }
                if (d.has("coin_balance")) {
                    col.addView(spacer(6))
                    col.addView(text("残りコイン：${d.optInt("coin_balance")}", 13f, pal.sub)
                        .apply { gravity = Gravity.CENTER })
                }
                AlertDialog.Builder(this).setView(scrollOf(col))
                    .setPositiveButton("OK") { _, _ -> showGachaItems() }
                    .setOnCancelListener { showGachaItems() }
                    .show()
            }
        }
    }

    private fun useXpBoost() {
        executor.execute {
            val payload = JSONObject().put("item_code", "xp_boost")
            val r = api.request("POST", "/api/items/use.php", payload.toString())
            handler.post {
                val d = runCatching { JSONObject(r.body) }.getOrNull()
                if (r.status == 200 && d?.optString("status") == "success") {
                    val remainMin = ((d.optJSONObject("effect")?.optInt("remaining_sec") ?: 0) + 59) / 60
                    toast("XPブーストを使いました" +
                        if (remainMin > 0) "（残り約${remainMin}分）" else "")
                } else {
                    toast(serverMessage(r.body, "XPブーストを使えませんでした（${r.status}）"))
                }
                showGachaItems()
            }
        }
    }

    private fun exchangeItem(code: String, name: String) {
        executor.execute {
            val payload = JSONObject().put("item_code", code)
            val r = api.request("POST", "/api/items/exchange.php", payload.toString())
            handler.post {
                val d = runCatching { JSONObject(r.body) }.getOrNull()
                if (r.status == 200 && d?.optString("status") == "success") {
                    toast("「$name」を交換しました（所持${d.optInt("quantity")}個／" +
                        "残り${d.optInt("coin_balance")}コイン）")
                } else {
                    toast(serverMessage(r.body, "交換できませんでした（${r.status}）"))
                }
                showGachaItems()
            }
        }
    }

    // ---------- 設定 ----------
    private fun showSettings() {
        val col = column()
        col.addView(text("設定", 20f, pal.text, true))
        col.addView(spacer(16))
        val themeCard = card()
        themeCard.addView(text("テーマ", 16f, pal.text, true))
        themeCard.addView(spacer(10))
        val modes = listOf("light" to "常時ライト", "dark" to "常時ダーク", "schedule" to "時間設定")
        val modeRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for ((key, label) in modes) {
            modeRow.addView(button(label, primary = Theme.mode(this) == key) {
                Theme.save(this, key, Theme.darkStart(this), Theme.darkEnd(this))
                rebuildAll()
            }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { rightMargin = dp(8) })
        }
        themeCard.addView(modeRow)
        if (Theme.mode(this) == "schedule") {
            themeCard.addView(spacer(12))
            val startInput = timeInput(Theme.darkStart(this))
            val endInput = timeInput(Theme.darkEnd(this))
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            }
            row.addView(text("ダーク開始 ", 14f))
            row.addView(startInput, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            row.addView(text("  終了 ", 14f))
            row.addView(endInput, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            themeCard.addView(row)
            themeCard.addView(spacer(10))
            themeCard.addView(button("時間を保存", primary = false) {
                Theme.save(this, "schedule", startInput.text.toString(), endInput.text.toString())
                rebuildAll()
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        col.addView(themeCard)
        col.addView(spacer(12))

        val offlineCard = card()
        offlineCard.addView(text("オフラインマップ", 16f, pal.text, true))
        offlineCard.addView(spacer(6))
        val statusText = text(tileStore.statusText(), 13f, pal.sub)
        offlineCard.addView(statusText)
        offlineCard.addView(spacer(10))
        offlineCard.addView(button("神戸・阪神間＋全国（粗め）をダウンロード", primary = false) {
            executor.execute {
                tileStore.downloadOffline { s -> handler.post { statusText.text = s } }
            }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        offlineCard.addView(spacer(8))
        offlineCard.addView(button("保存した地図を削除", primary = false) {
            tileStore.clear(); statusText.text = tileStore.statusText()
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        col.addView(offlineCard)
        col.addView(spacer(16))
        col.addView(text("バージョン ${BuildConfig.VERSION_NAME}（${BuildConfig.VERSION_CODE}）", 12f, pal.sub))
        col.addView(text(if (BuildConfig.DEBUG) "デバッグ版（ステージング接続）" else "本番API版", 12f, pal.sub))
        setContent(scrollOf(col))
    }

    private fun timeInput(value: String) = EditText(this).apply {
        minHeight = dp(48); minWidth = 0
        setText(value)
        inputType = InputType.TYPE_CLASS_DATETIME or InputType.TYPE_DATETIME_VARIATION_TIME
        setTextColor(pal.text)
        background = GradientDrawable().apply {
            cornerRadius = dp(10).toFloat(); setColor(pal.bg); setStroke(dp(1), pal.border)
        }
        setPadding(dp(10), dp(8), dp(10), dp(8))
    }

    // ---------- 位置情報 ----------
    private fun requestLocation(callback: (Location?) -> Unit) {
        val granted = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED ||
            checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        if (!granted) {
            pendingLocate = { requestLocation(callback) }
            requestPermissions(arrayOf(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION), REQUEST_LOCATION)
            return
        }
        val lm = getSystemService(LOCATION_SERVICE) as LocationManager
        val last = runCatching {
            lm.getLastKnownLocation(LocationManager.GPS_PROVIDER)
                ?: lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
        }.getOrNull()
        if (last != null && System.currentTimeMillis() - last.time < 120_000) {
            userLocation = last; callback(last); return
        }
        var done = false
        val listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                if (done) return; done = true
                runCatching { lm.removeUpdates(this) }
                userLocation = location; callback(location)
            }
            @Deprecated("deprecated") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}
            override fun onProviderEnabled(p: String) {}
            override fun onProviderDisabled(p: String) {}
        }
        val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            .filter { runCatching { lm.isProviderEnabled(it) }.getOrDefault(false) }
        if (providers.isEmpty()) { callback(last); return }
        providers.forEach { p ->
            runCatching { lm.requestLocationUpdates(p, 0L, 0f, listener, Looper.getMainLooper()) }
        }
        handler.postDelayed({
            if (!done) {
                done = true
                runCatching { lm.removeUpdates(listener) }
                callback(last)
            }
        }, 10_000)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>,
                                            grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQUEST_LOCATION) return
        val action = pendingLocate; pendingLocate = null
        if (grantResults.any { it == PackageManager.PERMISSION_GRANTED }) action?.invoke()
        else toast("位置情報の許可がないため現在地を使えません")
    }

    // ---------- util ----------
    private fun distanceM(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val r = 6371000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLng = Math.toRadians(lng2 - lng1)
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLng / 2) * sin(dLng / 2)
        return r * 2 * asin(sqrt(a))
    }

    private fun formatDistance(m: Double): String =
        if (m >= 1000) String.format("%.1fkm", m / 1000) else String.format("%.0fm", m)

    private fun randomUrlSafe(bytes: Int): String {
        val buf = ByteArray(bytes)
        SecureRandom().nextBytes(buf)
        return Base64.encodeToString(buf, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    private fun sha256Hex(value: String): String =
        MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

    private companion object { const val REQUEST_LOCATION = 1001; const val REQUEST_ACTIVITY = 1002; const val REQUEST_NOTIFY = 1003 }
}
