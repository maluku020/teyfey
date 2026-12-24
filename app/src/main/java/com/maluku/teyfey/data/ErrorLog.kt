package com.maluku.teyfey.data

import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * "Foutenboekje": keeps the last errors, only on this device. Nothing is ever sent.
 * The login, links and server names are cut out.
 */
object ErrorLog {
    private const val MAX = 40
    private class Line(var count: Int, var last: Long, val text: String)
    private val lines = ArrayList<Line>()
    private var file: File? = null

    @Synchronized fun open(f: File) {
        file = f
        lines.clear()
        runCatching {
            if (f.exists()) f.readLines().forEach { l ->
                val p = l.split('\t', limit = 3)
                if (p.size == 3) lines += Line(p[0].toInt(), p[1].toLong(), p[2])
            }
        }
    }

    fun add(where: String, e: Throwable) {
        if (e is kotlinx.coroutines.CancellationException) return // just switched to another screen
        val at = e.stackTrace.firstOrNull { it.className.startsWith("com.maluku") }?.let { " (${it.fileName}:${it.lineNumber})" }.orEmpty()
        add(where, "${e.javaClass.simpleName}: ${clean(e.message.orEmpty()).take(180)}$at")
    }

    @Synchronized fun add(where: String, what: String) {
        val text = clean("$where: $what")
        val same = lines.firstOrNull { it.text == text }
        if (same != null) { same.count++; same.last = System.currentTimeMillis(); lines.remove(same); lines += same }
        else lines += Line(1, System.currentTimeMillis(), text)
        while (lines.size > MAX) lines.removeAt(0)
        save()
    }

    // ---------- secrets ----------

    /** Login, password and server of the user, in every way they can be written. */
    private val secrets = LinkedHashSet<String>()
    @Volatile private var secret: Regex? = null

    /** From now on this login never appears in a message or in the book (old lines are cleaned as well). */
    @Synchronized fun hide(cfg: PlaylistConfig?, vararg links: String?) {
        val new = LinkedHashSet<String>()
        fun word(s: String?) {
            val w = s?.trim().orEmpty()
            if (w.isEmpty()) return
            val url = runCatching { java.net.URLEncoder.encode(w, "UTF-8") }.getOrDefault(w)
            new += listOf(w, w.replace(Regex("\\s+"), " "), url, url.replace("+", "%20"), w.replace("\\", "\\\\").replace("\"", "\\\"").replace("/", "\\/"),
                w.replace("&", "&amp;"), w.replace("&", "\\u0026"))
        }
        fun link(s: String?) {
            val l = s?.trim().orEmpty().substringAfter("://")
            if (l.isEmpty()) return
            val place = l.substringBefore('/').substringBefore('?')
            if ('@' in place) place.substringBeforeLast('@').split(':').forEach { word(it) }
            word(place.substringAfterLast('@')); word(host(place))
            // An M3U link holds the login too: ?username=…&password=… or /name/password/
            for (part in l.substring(place.length).split('/', '?', '&', '#')) {
                val v = part.substringAfter('=')
                val login = part.substringBefore('=').lowercase() in listOf("username", "password", "user", "pass")
                if (v.isEmpty() || !login && (v.length < 3 || v.lowercase() in PLAIN)) continue
                word(v); word(runCatching { java.net.URLDecoder.decode(v, "UTF-8") }.getOrNull())
            }
        }
        if (cfg != null) { word(cfg.user); word(cfg.pass); link(cfg.server); link(cfg.m3uUrl); link(cfg.epgUrl) }
        links.forEach { link(it) }
        if (!secrets.addAll(new)) return
        // Longest first. Short words only when they stand alone, or "jan" would also hit "januari".
        secret = Regex(secrets.sortedByDescending { it.length }.joinToString("|") {
            if (it.length >= 6) Regex.escape(it) else "(?<![\\p{L}\\p{N}])" + Regex.escape(it) + "(?![\\p{L}\\p{N}])"
        }, RegexOption.IGNORE_CASE)
        val old = lines.map { it.text }
        val now = lines.map { Line(it.count, it.last, clean(it.text)) }
        if (now.map { it.text } != old) { lines.clear(); lines += now; save() }
    }

    /** Only the server of a link, without login: for on the screen. */
    fun serverOf(link: String): String = link.trim().substringAfter("://").substringBefore('/').substringBefore('?').substringAfterLast('@')

    private fun host(place: String): String {
        val p = place.substringAfterLast('@')
        return if (p.startsWith("[")) p.substringBefore(']').drop(1) else p.substringBefore(':')
    }

    /** Ordinary words in links; these are no secret. */
    private val PLAIN = setOf(
        "get.php", "xmltv.php", "player_api.php", "m3u", "m3u8", "m3u_plus", "mpegts", "hls", "live", "playlist", "list", "epg", "xmltv", "guide", "index", "output", "type",
        "username", "password", "playlist.m3u", "playlist.m3u8", "list.m3u", "index.m3u", "index.m3u8", "epg.xml", "epg.xml.gz", "guide.xml", "guide.xml.gz",
    )

    private const val HIDDEN = "•••" // no word: the login itself could be that word

    // A piece of the answer of the server ({"user_info":… or a web page): always cut off, the login can be in it.
    private val ANSWER = Regex("""(?:(?<!')\{\s*["'\\]|\[\s*["'{\[\\]|<\s*[A-Za-z!?/]).*""", RegexOption.DOT_MATCHES_ALL)
    private val LINK = Regex("""[A-Za-z][A-Za-z0-9+.-]*:\\?/\\?/\S+""")
    private val FIELD = Regex("""\b(user_?name|user|pass_?word|passwd|pass|pwd|token)\b(["']?\s*[=:]\s*)["']?[^\s"'&,;}]+""", RegexOption.IGNORE_CASE)
    private val QUOTED_HOST = Regex("""\b(host|connect to|connection to) +"?[^\s"(]+"?""", RegexOption.IGNORE_CASE)
    private val NO_SCHEME = Regex("""(scheme was found for )\S+""")
    private val HOST = Regex("""(?<![\p{L}\p{N}_])(?:\*?\.)?(?:[\p{L}\p{N}_-]+\.)+\p{L}[\p{L}\p{N}-]+(?::\d+)?""")
    private val IP4 = Regex("""\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b""")
    private val IP6 = Regex("""(?<![\p{L}\p{N}])\[?(?:[0-9a-fA-F]{0,4}:){2,}[0-9a-fA-F.]*(?:%\w+)?(?:\](?::\d+)?)?""")
    private val CODE = listOf("com.maluku.", "java.lang.", "java.io.", "java.net.", "java.util.", "javax.net.", "kotlin.", "kotlinx.", "android.", "androidx.", "org.json.", "okhttp3.", "JsonReader.", "channels.json")

    /** No login, links, server names, answers of the server, tabs or endless texts. */
    fun clean(s: String): String {
        var t = s.replace(ANSWER, "[antwoord]")
        secret?.let { t = it.replace(t, HIDDEN) } // before the links: a password can have a space in it
        return t.replace(LINK, "[link]").replace(NO_SCHEME) { it.groupValues[1] + "[link]" }
            .replace(FIELD) { it.groupValues[1] + it.groupValues[2] + HIDDEN }
            .replace(QUOTED_HOST) { it.groupValues[1] + " [server]" }
            .replace(HOST) { m -> if (m.value.substringBefore(':').endsWith(".kt") || CODE.any { m.value.startsWith(it) }) m.value else "[server]" }
            .replace(IP4, "[server]").replace(IP6, "[server]")
            .replace(Regex("""\s+"""), " ").trim().take(240)
    }

    /** The message of [e] for on the screen: without login or server. */
    fun say(e: Throwable, orElse: String): String = e.message?.let { clean(it) }?.takeIf { it.isNotEmpty() } ?: orElse

    /** Newest first. */
    @Synchronized fun show(): List<String> {
        val f = SimpleDateFormat("d MMM HH:mm", Locale("nl", "NL"))
        return lines.reversed().map { "${f.format(Date(it.last))} · ${it.text}" + if (it.count > 1) "  (${it.count}x)" else "" }
    }

    @Synchronized fun clear() { lines.clear(); save() }

    private fun save() {
        val f = file ?: return
        runCatching { f.writeText(lines.joinToString("\n") { "${it.count}\t${it.last}\t${it.text}" }) }
    }
}
