package com.mapriddle.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.tan

/**
 * OSMタイルのディスクキャッシュ＋オフライン事前ダウンロード。
 * 既存TileCacheの考え方を流用。User-Agent/Refererを付けて取得する。
 * 注意: OSMFタイルサーバーの大量事前取得はポリシー上制限があるため、
 * 本格運用では許可のあるタイル提供元/自前タイルへの切替を推奨（README参照）。
 */
class TileStore(context: Context) {
    private val dir = File(context.applicationContext.filesDir, "tile_cache")

    @Volatile var status: String = "未ダウンロード"
        private set

    fun tileFile(z: Int, x: Int, y: Int): File = File(dir, "$z/$x/$y.png")

    fun loadCached(z: Int, x: Int, y: Int): Bitmap? {
        val f = tileFile(z, x, y)
        if (!f.exists() || f.length() == 0L) return null
        return runCatching { BitmapFactory.decodeFile(f.absolutePath) }.getOrNull()
    }

    /** バックグラウンドスレッドから呼ぶ。取得してキャッシュしBitmapを返す。 */
    fun fetch(z: Int, x: Int, y: Int): Bitmap? {
        loadCached(z, x, y)?.let { return it }
        return try {
            val conn = openTile(z, x, y)
            if (conn.responseCode != 200) { conn.disconnect(); return null }
            val bytes = conn.inputStream.use { it.readBytes() }
            conn.disconnect()
            if (bytes.isEmpty()) return null
            val f = tileFile(z, x, y)
            f.parentFile?.mkdirs()
            runCatching { f.writeBytes(bytes) }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        } catch (e: Exception) { null }
    }

    private fun openTile(z: Int, x: Int, y: Int): HttpURLConnection =
        (URL("https://tile.openstreetmap.org/$z/$x/$y.png").openConnection() as HttpURLConnection).apply {
            connectTimeout = 10_000
            readTimeout = 15_000
            setRequestProperty("User-Agent", "MapRiddleAndroid/2.7.0.1 (+https://map-riddle.zyuuuukak1n.dev/)")
            setRequestProperty("Referer", "https://map-riddle.zyuuuukak1n.dev/")
        }

    fun statusText(): String {
        val count = if (dir.exists()) dir.walkTopDown().count { it.isFile } else 0
        val sizeMb = if (dir.exists())
            dir.walkTopDown().filter { it.isFile }.sumOf { it.length() } / 1024 / 1024 else 0
        return if (count == 0) status else "保存済み: ${count}タイル（約${sizeMb}MB） / $status"
    }

    fun clear() { dir.deleteRecursively(); status = "未ダウンロード" }

    /** バックグラウンドスレッドから呼ぶ（神戸・阪神間z10-16＋全国z5-9）。 */
    fun downloadOffline(onProgress: (String) -> Unit) {
        status = "ダウンロード中…"; onProgress(statusText())
        var done = 0; var failed = 0
        val tiles = planTiles()
        for ((z, x, y) in tiles) {
            val file = tileFile(z, x, y)
            if (file.exists() && file.length() > 0) { done++; continue }
            try {
                val conn = openTile(z, x, y)
                if (conn.responseCode == 200) {
                    file.parentFile?.mkdirs()
                    conn.inputStream.use { input -> file.outputStream().use { input.copyTo(it) } }
                    done++
                } else failed++
                conn.disconnect()
            } catch (e: Exception) { failed++ }
            Thread.sleep(30)
            if ((done + failed) % 100 == 0) {
                status = "ダウンロード中… $done/${tiles.size}"; onProgress(statusText())
            }
        }
        status = if (failed == 0) "完了（${done}タイル）" else "完了（成功${done} / 失敗${failed}）"
        onProgress(statusText())
    }

    private fun planTiles(): List<Triple<Int, Int, Int>> {
        val areas = listOf(
            Area(34.55, 135.00, 34.90, 135.45, 10..16),
            Area(31.0, 129.0, 45.5, 146.0, 5..9),
        )
        val result = LinkedHashSet<Triple<Int, Int, Int>>()
        for (area in areas) for (z in area.zooms) {
            val x1 = lonToTileX(area.west, z); val x2 = lonToTileX(area.east, z)
            val y1 = latToTileY(area.north, z); val y2 = latToTileY(area.south, z)
            for (x in x1..x2) for (y in y1..y2) result.add(Triple(z, x, y))
        }
        return result.toList()
    }

    private data class Area(val south: Double, val west: Double, val north: Double,
                            val east: Double, val zooms: IntRange)
    private fun lonToTileX(lon: Double, z: Int) = floor((lon + 180.0) / 360.0 * (1 shl z)).toInt()
    private fun latToTileY(lat: Double, z: Int): Int {
        val rad = lat * PI / 180.0
        return floor((1.0 - ln(tan(rad) + 1.0 / cos(rad)) / PI) / 2.0 * (1 shl z)).toInt()
    }
}
