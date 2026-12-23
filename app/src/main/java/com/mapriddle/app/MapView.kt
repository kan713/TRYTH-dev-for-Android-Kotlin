package com.mapriddle.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.sinh
import kotlin.math.tan

/**
 * 自前OSMタイル描画View（パン/ピンチズーム/マーカータップ）。
 * WebView/Leaflet/MapLibreなし。タイルはTileStore経由でキャッシュする。
 */
class MapView(context: Context, private val tiles: TileStore) : View(context) {
    var centerLat = 34.7025
    var centerLng = 135.1955
    var zoom = 13.0
    var spots: List<Spot> = emptyList()
    var userLat: Double? = null
    var userLng: Double? = null
    var dark = false
    var onSpotTap: ((Spot) -> Unit)? = null
    /** 足跡の軌跡点（緯度,経度）。霧晴れ範囲として円＋線で描く。 */
    var track: List<Pair<Double, Double>> = emptyList()

    private val density = resources.displayMetrics.density
    private val executor = Executors.newFixedThreadPool(4)
    private val bitmaps = object : LinkedHashMap<String, Bitmap>(128, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Bitmap>) = size > 160
    }
    private val loading = HashSet<String>()

    private val tilePaint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val bgPaint = Paint().apply { color = Color.parseColor("#E8EEF2") }
    private val markerPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val markerStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE; strokeWidth = 2f * density; color = Color.WHITE
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = 11f * density; color = Color.parseColor("#374151")
    }
    private val userPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#2563EB") }

    private val scaleDetector = ScaleGestureDetector(context,
        object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(detector: ScaleGestureDetector): Boolean {
                val newZoom = (zoom + ln(detector.scaleFactor.toDouble()) / ln(2.0))
                    .coerceIn(5.0, 18.0)
                // ピンチ中心を固定してズーム
                val before = screenToLatLng(detector.focusX, detector.focusY)
                zoom = newZoom
                val after = latLngToScreen(before.first, before.second)
                panByPixels(detector.focusX - after.first, detector.focusY - after.second)
                invalidate()
                return true
            }
        })

    private val gestureDetector = GestureDetector(context,
        object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent) = true
            override fun onScroll(e1: MotionEvent?, e2: MotionEvent, dx: Float, dy: Float): Boolean {
                if (scaleDetector.isInProgress) return true
                panByPixels(-dx, -dy)
                invalidate()
                return true
            }
            override fun onSingleTapUp(e: MotionEvent): Boolean {
                val hit = spots.minByOrNull { s ->
                    val p = latLngToScreen(s.lat, s.lng)
                    val ddx = p.first - e.x; val ddy = p.second - e.y
                    ddx * ddx + ddy * ddy
                }
                if (hit != null) {
                    val p = latLngToScreen(hit.lat, hit.lng)
                    val ddx = p.first - e.x; val ddy = p.second - e.y
                    val r = 28f * density
                    if (ddx * ddx + ddy * ddy <= r * r) { onSpotTap?.invoke(hit); return true }
                }
                return true
            }
            override fun onDoubleTap(e: MotionEvent): Boolean {
                val before = screenToLatLng(e.x, e.y)
                zoom = (zoom + 1.0).coerceAtMost(18.0)
                val after = latLngToScreen(before.first, before.second)
                panByPixels(e.x - after.first, e.y - after.second)
                invalidate()
                return true
            }
        })

    override fun onTouchEvent(event: MotionEvent): Boolean {
        scaleDetector.onTouchEvent(event)
        gestureDetector.onTouchEvent(event)
        return true
    }

    fun centerOn(lat: Double, lng: Double, z: Double? = null) {
        centerLat = lat; centerLng = lng
        if (z != null) zoom = z.coerceIn(5.0, 18.0)
        invalidate()
    }

    private fun worldSize(z: Double) = 256.0 * 2.0.pow(z)
    private fun latLngToWorld(lat: Double, lng: Double, z: Double): Pair<Double, Double> {
        val size = worldSize(z)
        val x = (lng + 180.0) / 360.0 * size
        val rad = lat.coerceIn(-85.0511, 85.0511) * PI / 180.0
        val y = (1.0 - ln(tan(rad) + 1.0 / cos(rad)) / PI) / 2.0 * size
        return x to y
    }
    private fun worldToLatLng(x: Double, y: Double, z: Double): Pair<Double, Double> {
        val size = worldSize(z)
        val lng = x / size * 360.0 - 180.0
        val n = PI - 2.0 * PI * y / size
        val lat = 180.0 / PI * atan(sinh(n))
        return lat to lng
    }
    private fun latLngToScreen(lat: Double, lng: Double): Pair<Float, Float> {
        val c = latLngToWorld(centerLat, centerLng, zoom)
        val p = latLngToWorld(lat, lng, zoom)
        return (width / 2.0 + (p.first - c.first)).toFloat() to
            (height / 2.0 + (p.second - c.second)).toFloat()
    }
    private fun screenToLatLng(sx: Float, sy: Float): Pair<Double, Double> {
        val c = latLngToWorld(centerLat, centerLng, zoom)
        return worldToLatLng(c.first + (sx - width / 2.0), c.second + (sy - height / 2.0), zoom)
    }
    private fun panByPixels(dx: Float, dy: Float) {
        val c = latLngToWorld(centerLat, centerLng, zoom)
        val ll = worldToLatLng(c.first - dx, c.second - dy, zoom)
        centerLat = ll.first.coerceIn(-85.0, 85.0)
        centerLng = ((ll.second + 540.0) % 360.0) - 180.0
    }

    override fun onDraw(canvas: Canvas) {
        bgPaint.color = if (dark) Color.parseColor("#1F2937") else Color.parseColor("#E8EEF2")
        canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), bgPaint)
        val tz = floor(zoom).toInt().coerceIn(5, 18)
        val scale = 2.0.pow(zoom - tz)
        val tilePx = (256.0 * scale).toFloat()
        val c = latLngToWorld(centerLat, centerLng, tz.toDouble())
        val originX = width / 2.0 - c.first * scale
        val originY = height / 2.0 - c.second * scale
        val maxTile = (1 shl tz) - 1
        val x0 = floor(-originX / tilePx).toInt(); val x1 = floor((width - originX) / tilePx).toInt()
        val y0 = floor(-originY / tilePx).toInt(); val y1 = floor((height - originY) / tilePx).toInt()
        for (tx in x0..x1) for (ty in y0..y1) {
            if (ty < 0 || ty > maxTile) continue
            val wrappedX = ((tx % (maxTile + 1)) + maxTile + 1) % (maxTile + 1)
            val left = (originX + tx * tilePx).toFloat()
            val top = (originY + ty * tilePx).toFloat()
            val bmp = bitmapFor(tz, wrappedX, ty)
            if (bmp != null) {
                canvas.drawBitmap(bmp, null,
                    RectF(left, top, left + tilePx + 1f, top + tilePx + 1f), tilePaint)
            }
        }
        // 足跡: 霧の簡易表現として軌跡周辺を半透明の晴れ範囲＋線で描く
        if (track.isNotEmpty()) {
            val clearPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.argb(70, 37, 99, 235)
            }
            val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#2563EB"); style = Paint.Style.STROKE
                strokeWidth = 4f * density; strokeCap = Paint.Cap.ROUND
            }
            val path = android.graphics.Path()
            track.forEachIndexed { i, pt ->
                val p = latLngToScreen(pt.first, pt.second)
                canvas.drawCircle(p.first, p.second, 60f * density, clearPaint)
                if (i == 0) path.moveTo(p.first, p.second) else path.lineTo(p.first, p.second)
            }
            canvas.drawPath(path, linePaint)
        }
        // マーカー（獲得済み=緑、未獲得=青）
        val r = 9f * density
        for (s in spots) {
            val p = latLngToScreen(s.lat, s.lng)
            if (p.first < -40 || p.first > width + 40 || p.second < -40 || p.second > height + 40) continue
            markerPaint.color = if (s.acquired) Color.parseColor("#059669") else Color.parseColor("#2563EB")
            canvas.drawCircle(p.first, p.second - r, r, markerPaint)
            canvas.drawCircle(p.first, p.second - r, r, markerStroke)
            val path = android.graphics.Path().apply {
                moveTo(p.first - r * 0.6f, p.second - r * 0.6f)
                lineTo(p.first + r * 0.6f, p.second - r * 0.6f)
                lineTo(p.first, p.second + r * 0.5f)
                close()
            }
            canvas.drawPath(path, markerPaint)
        }
        // 現在地
        val uLat = userLat; val uLng = userLng
        if (uLat != null && uLng != null) {
            val p = latLngToScreen(uLat, uLng)
            userPaint.color = Color.parseColor("#93C5FD")
            canvas.drawCircle(p.first, p.second, 14f * density, userPaint)
            userPaint.color = Color.parseColor("#2563EB")
            canvas.drawCircle(p.first, p.second, 7f * density, userPaint)
            canvas.drawCircle(p.first, p.second, 7f * density, markerStroke)
        }
        textPaint.color = if (dark) Color.parseColor("#D1D5DB") else Color.parseColor("#374151")
        canvas.drawText("© OpenStreetMap contributors", 8f * density, height - 8f * density, textPaint)
    }

    private fun bitmapFor(z: Int, x: Int, y: Int): Bitmap? {
        val key = "$z/$x/$y"
        synchronized(bitmaps) { bitmaps[key]?.let { return it } }
        tiles.loadCached(z, x, y)?.let { bmp ->
            synchronized(bitmaps) { bitmaps[key] = bmp }
            return bmp
        }
        synchronized(loading) {
            if (!loading.add(key)) return null
        }
        executor.execute {
            val bmp = tiles.fetch(z, x, y)
            synchronized(loading) { loading.remove(key) }
            if (bmp != null) {
                synchronized(bitmaps) { bitmaps[key] = bmp }
                postInvalidate()
            }
        }
        return null
    }
}
