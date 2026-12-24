package com.maluku.teyfey

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/** A pretend IPTV provider on this computer, that can also misbehave on purpose. */
object FakeProvider {
    /** action (or path) -> what goes wrong: "500", "empty", "half", "html", "object" */
    val trouble = ConcurrentHashMap<String, String>()
    val hits = ConcurrentHashMap<String, Int>()
    var films = 400

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        executor = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        createContext("/") { e -> runCatching { handle(e) }; runCatching { e.close() } }
        start()
    }
    val url = "http://127.0.0.1:${server.address.port}"

    private val names = listOf("NL | NPO 1 HD", "NL | RTL 4ᵁᴴᴰ", "AR | الجزيرة", "AR | العربية", "RU | Первый канал", "UK | BBC One", "US | Dead channel")

    private fun handle(e: HttpExchange) {
        val q = (e.requestURI.rawQuery ?: "").split('&').filter { '=' in it }.associate { it.substringBefore('=') to java.net.URLDecoder.decode(it.substringAfter('='), "UTF-8") }
        val path = e.requestURI.path
        val what = q["action"] ?: path
        hits.merge(what, 1, Int::plus)
        when (trouble[what]) {
            "500" -> return send(e, 500, "stuk".toByteArray())
            "empty" -> return send(e, 200, ByteArray(0))
            "html" -> return send(e, 200, "<html><a href=\"https://x.nl\">Onderhoud</a></html>".toByteArray())
            "titles" -> return send(e, 200, """{"epg_listings":[{"title":[],"description":{},"start_timestamp":"1000","stop_timestamp":"2000"},{"title":null,"description":null,"start_timestamp":"3000","stop_timestamp":"4000"},{"title":"","start_timestamp":"5000","stop_timestamp":"6000"}]}""".toByteArray())
            // Sends the login back instead of the list
            "login" -> return send(e, 200, """{"user_info":{"username":"${q["username"]}","password":"${q["password"]}","auth":1},"server_info":{"url":"mijnserver"}}""".toByteArray())
            "object" -> return send(e, 200, """{"user_info":{"auth":0}}""".toByteArray())
        }
        when {
            path == "/player_api.php" -> {
                val txt = if (q["password"] != "p&ss#1") """{"user_info":{"auth":0}}""" else api(q).let { if (trouble[what] == "holes") holes(it) else it }
                val b = txt.toByteArray()
                if (trouble[what] == "half") send(e, 200, b.copyOf(b.size / 5)) else send(e, 200, b)
            }
            path == "/sparql" -> send(e, 200, """{"head":{},"boolean":true,"results":{"bindings":[]}}""".toByteArray())
            path == "/xmltv.php" -> {
                val o = java.io.ByteArrayOutputStream()
                java.util.zip.GZIPOutputStream(o).use { it.write(guide().toByteArray()) }
                send(e, 200, o.toByteArray())
            }
            path == "/list.m3u" -> send(e, 200, "\uFEFF#EXTM3U x-tvg-url=\"$url/xmltv.php\"\n#EXTINF:-1 tvg-id=\"npo1.nl\" group-title=\"NL\",NPO 1\n$url/live/a/b/1.ts\n#EXTINF:-1,NPO 2\n$url/live/a/b/2.ts\n#EXTINF:-1,NPO 2\n$url/live/a/b/2.ts\n".toByteArray())
            path.endsWith("/7.ts") -> send(e, 404, "weg".toByteArray())
            path.startsWith("/live/") || path.startsWith("/movie/") || path.startsWith("/series/") || path.startsWith("/timeshift/") -> video(e)
            path.endsWith(".png") -> send(e, 200, javaClass.getResourceAsStream("/icon.png")!!.readBytes())
            else -> send(e, 404, "?".toByteArray())
        }
    }

    /** Leaves out a third of all fields, or makes them null / empty / a wrong type. */
    var seed = 1
    private fun holes(s: String): String {
        val r = java.util.Random(seed * 31L + s.length)
        fun walk(x: Any?): Any? = when (x) {
            is org.json.JSONObject -> org.json.JSONObject().also { o ->
                for (k in x.keys()) when (r.nextInt(12)) {
                    0, 1 -> {}
                    2 -> o.put(k, org.json.JSONObject.NULL)
                    3 -> o.put(k, "")
                    4 -> o.put(k, org.json.JSONArray())
                    else -> o.put(k, walk(x.get(k)))
                }
            }
            is org.json.JSONArray -> org.json.JSONArray().also { a -> for (i in 0 until x.length()) a.put(walk(x.get(i))) }
            else -> x
        }
        return if (s.startsWith("[")) walk(org.json.JSONArray(s)).toString() else walk(org.json.JSONObject(s)).toString()
    }

    private fun video(e: HttpExchange) {
        val f = File(System.getProperty("teyfey.testvideo") ?: "none")
        if (!f.exists()) return send(e, 404, ByteArray(0))
        val r = e.requestHeaders.getFirst("Range")?.let { Regex("bytes=(\\d+)-(\\d*)").find(it) }
        val from = r?.groupValues?.get(1)?.toLong() ?: 0L
        if (from >= f.length()) return send(e, 416, ByteArray(0))
        e.responseHeaders.add("Accept-Ranges", "bytes")
        if (r != null) e.responseHeaders.add("Content-Range", "bytes $from-${f.length() - 1}/${f.length()}")
        e.sendResponseHeaders(if (r != null) 206 else 200, f.length() - from)
        f.inputStream().use { it.skip(from); it.copyTo(e.responseBody) }
    }

    private fun send(e: HttpExchange, code: Int, b: ByteArray) {
        e.sendResponseHeaders(code, if (b.isEmpty()) -1 else b.size.toLong())
        if (b.isNotEmpty()) e.responseBody.write(b)
    }

    private fun b64(s: String) = Base64.getEncoder().encodeToString(s.toByteArray())
    private val nowS get() = System.currentTimeMillis() / 1000

    private fun api(q: Map<String, String>): String = when (q["action"]) {
        null -> """{"user_info":{"auth":1,"status":"Active","exp_date":"${nowS + 5 * 86400}","max_connections":"2","active_cons":0,"is_trial":"0"},"server_info":{"timezone":"Europe/Amsterdam"}}"""
        "get_live_categories" -> """[{"category_id":"1","category_name":"NL | Algemeen"},{"category_id":"2","category_name":"NL | Sport"},{"category_id":"3","category_name":"AR | Nieuws"}]"""
        "get_live_streams" -> names.mapIndexed { i, n ->
            """{"num":${28700 + i},"name":"$n","stream_id":${i + 1},"stream_icon":${if (i == 1) "\"$url/kapot.jpg\"" else "\"$url/l.png\""},"category_id":"${i % 3 + 1}","epg_channel_id":null,"tv_archive":${if (i < 2) 1 else 0},"tv_archive_duration":"7"}"""
        }.let { (it + it.first()).joinToString(",", "[", "]") } // first channel listed twice
        "get_vod_categories" -> """[{"category_id":"10","category_name":"NL | Actie"},{"category_id":"11","category_name":"NL | Bioscoop"},{"category_id":"12","category_name":"4K"}]"""
        "get_vod_streams" -> (0 until films).joinToString(",", "[", "]") { i ->
            val n = when (i) { 0 -> "NL | Fast X (2023)"; 1 -> "EN - Riddick (2013)"; 2 -> "NL | Bloodshot (2020)"; else -> "Film nummer $i" }
            """{"num":$i,"name":"$n","stream_id":${1000 + i},"stream_icon":"$url/p.png","rating":${if (i % 2 == 0) "\"10.0\"" else "7.345"},"added":"${nowS - i}","category_id":"${10 + i % 3}","container_extension":"mkv"}"""
        }
        "get_series_categories" -> """[{"category_id":"20","category_name":"NL | Series"}]"""
        "get_series" -> """[{"series_id":1,"name":"Testserie","cover":"$url/p.png","category_id":"20","releaseDate":"12/05/2020","last_modified":"1"},{"series_id":2,"name":"Lege serie","cover":null,"category_id":"20"}]"""
        "get_vod_info" -> """{"info":{"plot":"Een film","cast":"Vin Diesel","releasedate":"12-05-2020","rating":"10.0","backdrop_path":["$url/p.png"]}}"""
        "get_series_info" -> if (q["series_id"] == "2") """{"info":[],"episodes":[]}""" else
            """{"info":{"plot":"Serie"},"episodes":{"1":[{"id":"501","episode_num":1,"title":"Een","container_extension":"mkv","info":{}},{"id":"501","episode_num":1,"title":"Een dubbel","info":[]},{"id":"502","episode_num":"2","title":"Twee","container_extension":"mkv"}],"2":[{"id":"503","episode_num":1,"title":"Drie","container_extension":"mkv"}]}}"""
        "get_simple_data_table" -> (1..60).joinToString(",", """{"epg_listings":[""", "]}") { i ->
            """{"title":"${b64("Gemist $i")}","description":"${b64("tekst")}","start_timestamp":"${nowS - i * 3600}","stop_timestamp":"${nowS - i * 3600 + 3000}"}"""
        }
        else -> "[]"
    }

    private fun guide(): String {
        val f = DateTimeFormatter.ofPattern("yyyyMMddHHmmss").withZone(ZoneOffset.UTC)
        val start = nowS / 3600 * 3600 - 3600
        val ch = listOf("NPO1.nl" to "NPO 1", "RTL4.nl" to "RTL 4", "alj" to "الجزيرة", "arb" to "العربية", "perv" to "Первый канал")
        return buildString {
            append("<?xml version=\"1.0\" encoding=\"UTF-8\"?><!DOCTYPE tv SYSTEM \"xmltv.dtd\"><tv>")
            for ((id, n) in ch) append("<channel id=\"$id\"><display-name>$n</display-name></channel>")
            for ((id, n) in ch) for (h in 0 until 40)
                append("<programme start=\"${f.format(Instant.ofEpochSecond(start + h * 3600L))} +0000\" stop=\"${f.format(Instant.ofEpochSecond(start + h * 3600L + 3600))} +0000\" channel=\"$id\"><title>$n show $h &amp; meer</title><desc>x</desc></programme>")
            append("</tv>")
        }
    }
}
