package com.maluku.chartman

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * CHARTMAN: the whole app is a web page (assets/index.html) in a WebView.
 * Kotlin only does what a web page may not: fetch Yahoo/Binance without CORS
 * limits, show notifications for price alerts, and vibrate.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private val pool = Executors.newFixedThreadPool(6)
    private var notifId = 1

    /* ---------- Yahoo live-stream (zelfde stream als finance.yahoo.com) ---------- */
    private val http = OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).build()
    @Volatile private var ySymbols: List<String> = emptyList()
    @Volatile private var yWs: WebSocket? = null
    @Volatile private var yAlive = true
    private val handler = android.os.Handler(android.os.Looper.getMainLooper())
    private var yRetry = 0

    private fun ySubscribeMsg() = JSONObject().put("subscribe", JSONArray(ySymbols)).toString()

    private fun yConnect() {
        if (!yAlive || ySymbols.isEmpty() || yWs != null) return
        val req = Request.Builder()
            .url("wss://streamer.finance.yahoo.com/?version=2")
            .header("Origin", "https://finance.yahoo.com")
            .header("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")
            .build()
        yWs = http.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                yRetry = 0
                ws.send(ySubscribeMsg())
                js("window.__ystate && window.__ystate(true)")
            }
            override fun onMessage(ws: WebSocket, text: String) {
                val msg = try { JSONObject(text).optString("message", "") } catch (e: Exception) { "" }
                if (msg.isNotEmpty()) js("window.__yq && window.__yq(${JSONObject.quote(msg)})")
            }
            // Yahoo sluit de verbinding: netjes terug sluiten, dan komt onClosed meteen (en verbinden we opnieuw)
            override fun onClosing(ws: WebSocket, code: Int, reason: String) { ws.close(1000, null) }
            override fun onClosed(ws: WebSocket, code: Int, reason: String) = lost(ws)
            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) = lost(ws)
            private fun lost(ws: WebSocket) {
                if (yWs === ws) yWs = null
                js("window.__ystate && window.__ystate(false)")
                val wait = minOf(30000L, 1000L shl minOf(yRetry++, 5))
                handler.postDelayed({ yConnect() }, wait)
            }
        })
    }

    // Yahoo wil elke ~15 s opnieuw de lijst horen, anders stopt de stroom
    private val yHeartbeat = object : Runnable {
        override fun run() {
            yWs?.send(ySubscribeMsg())
            if (yAlive) handler.postDelayed(this, 15000)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Yahoo-bedrijfsdata vraagt een cookie + "crumb": cookies onthouden voor HttpURLConnection
        if (java.net.CookieHandler.getDefault() == null)
            java.net.CookieHandler.setDefault(java.net.CookieManager(null, java.net.CookiePolicy.ACCEPT_ALL))

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#000000")) // zelfde zwart als de app: geen blauwe flits bij opstarten
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = true
            setSupportZoom(false)
            builtInZoomControls = false
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            // Links to other sites (e.g. from the TradingView widget) open in the browser
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == "appassets.androidplatform.net") return false
                if (!request.isForMainFrame) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, url)) } catch (e: Exception) {} // geen browser: niet crashen
                return true
            }

            // Android ruimt de pagina soms op bij weinig geheugen: dan de app netjes opnieuw starten i.p.v. crashen
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                if (view === web) { try { (web.parent as? android.view.ViewGroup)?.removeView(web); web.destroy() } catch (e: Exception) {}; recreate() }
                return true
            }
        }
        web.addJavascriptInterface(Bridge(), "Native")
        setContentView(web)

        createChannel()
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }

        handler.postDelayed(yHeartbeat, 15000)

        // terugzetten lukt niet altijd (dan bleef het scherm leeg): dan gewoon de app laden
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null || web.url == null)
            web.loadUrl("https://appassets.androidplatform.net/assets/index.html")
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    @Deprecated("Back button goes to the web page first")
    override fun onBackPressed() {
        web.evaluateJavascript("window.onBack ? window.onBack() : false") { r ->
            if (r != "true") finish()
        }
    }

    override fun onDestroy() {
        yAlive = false
        handler.removeCallbacksAndMessages(null)
        yWs?.close(1000, null)
        pool.shutdownNow()
        try { web.destroy() } catch (e: Exception) {}
        super.onDestroy()
    }

    private fun createChannel() {
        val nm = getSystemService(NotificationManager::class.java)
        val ch = NotificationChannel("alerts", "Prijsalarmen", NotificationManager.IMPORTANCE_HIGH)
        ch.description = "Meldingen als een koers je alarm raakt"
        nm.createNotificationChannel(ch)
    }

    private fun js(code: String) = runOnUiThread { web.evaluateJavascript(code, null) }

    inner class Bridge {
        /** GET a url on a background thread; answer arrives in window.__native(id, ok, status, body). */
        @JavascriptInterface
        fun fetch(id: Int, url: String) {
            pool.execute {
                var ok = false
                var status = 0
                var body: String
                try {
                    val c = URL(url).openConnection() as HttpURLConnection
                    c.connectTimeout = 12000
                    c.readTimeout = 15000
                    c.setRequestProperty(
                        "User-Agent",
                        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
                    )
                    c.setRequestProperty("Accept", "application/json,text/plain,*/*")
                    status = c.responseCode
                    val stream = if (status in 200..299) c.inputStream else c.errorStream
                    body = stream?.bufferedReader()?.use { it.readText() } ?: ""
                    ok = status in 200..299
                    c.disconnect()
                } catch (e: Exception) {
                    body = e.message ?: e.javaClass.simpleName
                }
                js("window.__native($id,$ok,$status,${JSONObject.quote(body)})")
            }
        }

        /** Lijst met Yahoo-symbolen (JSON-array) die live moeten binnenkomen. */
        @JavascriptInterface
        fun yahooStream(symbolsJson: String) {
            val arr = try { JSONArray(symbolsJson) } catch (e: Exception) { JSONArray() }
            val list = (0 until arr.length()).map { arr.getString(it) }.sorted()
            handler.post {
                val old = ySymbols
                ySymbols = list
                if (list.isEmpty()) { yWs?.close(1000, null); yWs = null; return@post }
                val ws = yWs
                if (ws == null) yConnect()
                else if (old != list) {
                    val gone = old - list.toSet()
                    if (gone.isNotEmpty()) ws.send(JSONObject().put("unsubscribe", JSONArray(gone)).toString())
                    ws.send(ySubscribeMsg())
                }
            }
        }

        @JavascriptInterface
        fun notify(title: String, text: String) {
            if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) return
            val open = PendingIntent.getActivity(
                this@MainActivity, 0,
                Intent(this@MainActivity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE
            )
            val n = android.app.Notification.Builder(this@MainActivity, "alerts")
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title)
                .setContentText(text)
                .setAutoCancel(true)
                .setContentIntent(open)
                .build()
            getSystemService(NotificationManager::class.java).notify(notifId++, n)
        }

        @JavascriptInterface
        fun openUrl(url: String) {
            runOnUiThread { try { startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url))) } catch (e: Exception) {} }
        }

        @JavascriptInterface
        fun vibrate(ms: Int) {
            val v = getSystemService(Vibrator::class.java) ?: return
            v.vibrate(VibrationEffect.createOneShot(ms.toLong(), VibrationEffect.DEFAULT_AMPLITUDE))
        }

        @JavascriptInterface
        fun version(): String = try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: ""
        } catch (e: Exception) { "" }
    }
}
