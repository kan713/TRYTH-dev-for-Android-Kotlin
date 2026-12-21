package com.mapriddle.app

import android.content.Context
import android.content.SharedPreferences
import android.graphics.Color
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.util.Calendar
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class Session(
    val accountName: String,
    val userName: String,
    val email: String?,
    val pictureUrl: String?,
    val userId: Long? = null,
    val sessionToken: String? = null,
)

/** セッション保存。トークンはAndroid KeystoreのAES-GCM鍵で暗号化（WebView版から流用）。 */
class SessionStore(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("map_riddle_session", Context.MODE_PRIVATE)

    fun load(): Session? {
        val account = prefs.getString(KEY_ACCOUNT, null) ?: return null
        val token = prefs.getString(KEY_TOKEN_ENC, null)?.let { decrypt(it) }
        if (token.isNullOrBlank()) { clear(); return null }
        return Session(
            accountName = account,
            userName = prefs.getString(KEY_USER_NAME, null) ?: account,
            email = prefs.getString(KEY_EMAIL, null),
            pictureUrl = prefs.getString(KEY_PICTURE, null),
            userId = prefs.getLong(KEY_USER_ID, 0L).takeIf { it > 0L },
            sessionToken = token,
        )
    }

    fun save(session: Session) {
        prefs.edit()
            .putString(KEY_ACCOUNT, session.accountName)
            .putString(KEY_USER_NAME, session.userName)
            .putString(KEY_EMAIL, session.email)
            .putString(KEY_PICTURE, session.pictureUrl)
            .putLong(KEY_USER_ID, session.userId ?: 0L)
            .putString(KEY_TOKEN_ENC, session.sessionToken?.let { encrypt(it) })
            .apply()
    }

    fun clear() { prefs.edit().clear().apply() }

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build()
        )
        return generator.generateKey()
    }

    private fun encrypt(plain: String): String? = runCatching {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey())
        Base64.encodeToString(cipher.iv + cipher.doFinal(plain.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    }.getOrNull()

    private fun decrypt(encoded: String): String? = runCatching {
        val bytes = Base64.decode(encoded, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
        String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
    }.getOrNull()

    private companion object {
        const val KEY_ALIAS = "map_riddle_session_key"
        const val KEY_ACCOUNT = "accountName"
        const val KEY_USER_NAME = "userName"
        const val KEY_EMAIL = "email"
        const val KEY_PICTURE = "pictureUrl"
        const val KEY_USER_ID = "userId"
        const val KEY_TOKEN_ENC = "sessionTokenEnc"
    }
}

/** サーバーAPI送受信。送信先はBuildConfig.API_BASE_URL固定、Cookieはネイティブ付与。 */
class ApiClient(private val sessionStore: SessionStore) {
    data class Response(val status: Int, val body: String, val sessionCookie: String? = null)

    fun request(method: String, path: String, body: String = ""): Response {
        if (!path.startsWith("/api/") || path.contains("..")) return Response(400, "{}")
        val base = BuildConfig.API_BASE_URL.trim().trimEnd('/')
        return try {
            val conn = (URL(base + path).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 10_000
                readTimeout = 20_000
                instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "MapRiddleAndroid/2.7.0.1 (+https://map-riddle.zyuuuukak1n.dev/)")
                setRequestProperty("X-MapRiddle-Client", "android-native")
                setRequestProperty("Cache-Control", "no-store")
                sessionStore.load()?.sessionToken?.takeIf { it.isNotBlank() }?.let {
                    setRequestProperty("Cookie", "PHPSESSID=$it")
                }
                if (method != "GET" && method != "HEAD") {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=utf-8")
                }
            }
            if (method != "GET" && method != "HEAD") {
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            val stream = if (status >= 400) conn.errorStream else conn.inputStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            val sessionCookie = conn.headerFields.entries
                .firstOrNull { it.key?.equals("Set-Cookie", ignoreCase = true) == true }
                ?.value?.firstNotNullOfOrNull { Regex("PHPSESSID=([^;]+)").find(it)?.groupValues?.get(1) }
            conn.disconnect()
            Response(status, text, sessionCookie)
        } catch (e: Exception) {
            Response(502, JSONObject().put("status", "error")
                .put("message", "APIサーバーに接続できません").toString())
        }
    }
}

data class Spot(
    val id: Long, val name: String, val description: String, val category: String,
    val lat: Double, val lng: Double, val allowedRadiusM: Int, val acquired: Boolean,
    val badgeName: String, val prefecture: String, val city: String, val tags: String,
    val wikiExtract: String,
) {
    companion object {
        fun fromJson(o: JSONObject): Spot? {
            val lat = o.optDouble("latitude", Double.NaN)
            val lng = o.optDouble("longitude", Double.NaN)
            if (lat.isNaN() || lng.isNaN()) return null
            return Spot(
                id = o.optLong("spot_id"), name = o.optString("name"),
                description = o.optString("description"), category = o.optString("category"),
                lat = lat, lng = lng,
                allowedRadiusM = o.optInt("allowed_radius_m", 50).takeIf { it > 0 } ?: 50,
                acquired = o.optBoolean("is_acquired", false),
                badgeName = o.optString("badge_name"), prefecture = o.optString("prefecture"),
                city = o.optString("city"), tags = o.optString("tags"),
                wikiExtract = o.optString("wiki_extract"),
            )
        }
    }
}

/** テーマ（ライト/ダーク/時間設定）。配色切替のみでフィルタ不使用＝白閃光なし。 */
object Theme {
    data class Palette(
        val dark: Boolean, val bg: Int, val surface: Int, val text: Int, val sub: Int,
        val accent: Int, val onAccent: Int, val border: Int, val chip: Int,
    )

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("app_theme_native", Context.MODE_PRIVATE)
    fun mode(ctx: Context): String = prefs(ctx).getString("mode", "light") ?: "light"
    fun darkStart(ctx: Context): String = prefs(ctx).getString("darkStart", "19:00") ?: "19:00"
    fun darkEnd(ctx: Context): String = prefs(ctx).getString("darkEnd", "07:00") ?: "07:00"
    fun save(ctx: Context, mode: String, start: String, end: String) {
        prefs(ctx).edit().putString("mode", mode).putString("darkStart", start)
            .putString("darkEnd", end).apply()
    }

    fun isDark(ctx: Context): Boolean = when (mode(ctx)) {
        "dark" -> true
        "schedule" -> {
            val cal = Calendar.getInstance()
            val cur = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
            val a = parse(darkStart(ctx)); val b = parse(darkEnd(ctx))
            if (a <= b) cur in a until b else cur >= a || cur < b
        }
        else -> false
    }

    private fun parse(v: String): Int {
        val p = v.split(":")
        return ((p.getOrNull(0)?.toIntOrNull() ?: 0) * 60) + (p.getOrNull(1)?.toIntOrNull() ?: 0)
    }

    fun palette(ctx: Context): Palette = if (isDark(ctx)) Palette(
        dark = true, bg = Color.parseColor("#111827"), surface = Color.parseColor("#1F2937"),
        text = Color.parseColor("#F9FAFB"), sub = Color.parseColor("#9CA3AF"),
        accent = Color.parseColor("#38BDF8"), onAccent = Color.parseColor("#082F49"),
        border = Color.parseColor("#374151"), chip = Color.parseColor("#374151"),
    ) else Palette(
        dark = false, bg = Color.parseColor("#F8F9FF"), surface = Color.WHITE,
        text = Color.parseColor("#111827"), sub = Color.parseColor("#6B7280"),
        accent = Color.parseColor("#2563EB"), onAccent = Color.WHITE,
        border = Color.parseColor("#E5E7EB"), chip = Color.parseColor("#EFF6FF"),
    )
}

/**
 * サーバー画像（バッジ・アバターパーツ・アイテムアイコン）の遅延読み込み。
 * メモリ（LruCache 約8MB）＋ディスク（filesDir/imgcache）キャッシュ付き。
 * APKへ画像を同梱せず、表示時にサーバーURLから取得する。
 */
class RemoteImages(context: Context) {
    private val dir = java.io.File(context.applicationContext.filesDir, "imgcache")
        .apply { mkdirs() }
    private val memory = object : android.util.LruCache<String, android.graphics.Bitmap>(8 * 1024 * 1024) {
        override fun sizeOf(key: String, value: android.graphics.Bitmap) = value.byteCount
    }

    /** バックグラウンドスレッドから呼ぶこと。失敗時はnull（呼び出し側でプレースホルダ表示）。 */
    fun load(url: String): android.graphics.Bitmap? {
        memory.get(url)?.let { return it }
        val file = java.io.File(dir, sha256(url))
        if (file.exists() && file.length() > 0) {
            decode(file.readBytes())?.let { memory.put(url, it); return it }
            file.delete()
        }
        return try {
            val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 10_000; readTimeout = 20_000
                setRequestProperty("User-Agent",
                    "MapRiddleAndroid/2.7.0.1 (+https://map-riddle.zyuuuukak1n.dev/)")
            }
            if (conn.responseCode != 200) { conn.disconnect(); return null }
            val bytes = conn.inputStream.use { it.readBytes() }
            conn.disconnect()
            val bmp = decode(bytes) ?: return null
            runCatching { file.writeBytes(bytes) }
            memory.put(url, bmp)
            bmp
        } catch (e: Exception) { null }
    }

    private fun decode(bytes: ByteArray): android.graphics.Bitmap? {
        val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 512) sample *= 2
        val opts = android.graphics.BitmapFactory.Options().apply { inSampleSize = sample }
        return android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
    }

    private fun sha256(v: String): String =
        java.security.MessageDigest.getInstance("SHA-256").digest(v.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
}
