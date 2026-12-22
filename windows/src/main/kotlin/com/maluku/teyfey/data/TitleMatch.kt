package com.maluku.teyfey.data

import java.text.Normalizer

/**
 * Finds films/series of the library by title. Written without regular expressions and without a
 * big index: one pass over 128k titles takes a moment, also on a phone, and costs no extra memory.
 */
object TitleMatch {

    /** One film/series from Wikidata: its titles in a few languages and the year. */
    class Work(titles: List<String>, val year: Int?) {
        val full: Set<String>
        val short: Set<String>
        init {
            val clean = titles.map { clean(plain(it)) }
            full = clean.map { key(it) }.filter { it.length >= 2 }.toSet()
            short = clean.mapNotNull { shortKey(it) }.toSet()
        }
    }

    /** Everything in [library] that is one of [works], newest first. */
    fun find(works: List<Work>, library: List<VodItem>): List<VodItem> {
        val byFull = HashMap<String, MutableList<Work>>()
        val byShort = HashMap<String, MutableList<Work>>()
        for (w in works) {
            for (k in w.full) byFull.getOrPut(k) { ArrayList(1) }.add(w)
            // The main part only counts when both years are known (see below).
            if (w.year != null) for (k in w.full + w.short) byShort.getOrPut(k) { ArrayList(1) }.add(w)
        }
        if (byFull.isEmpty()) return emptyList()
        // Spread over all processor cores: a few times quicker on a phone.
        val found = library.parallelStream().filter { matches(it, byFull, byShort) }.collect(java.util.stream.Collectors.toList())
        return found.distinctBy { it.id }.sortedByDescending { yearOf(it) ?: 0 }
    }

    private fun matches(item: VodItem, byFull: Map<String, List<Work>>, byShort: Map<String, List<Work>>): Boolean {
        val base = withoutBars(plain(item.name))
        if (hit(base, item, byFull, byShort)) return true
        // "EN - The Matrix" / "UK: The Matrix": the first word may be a country, but it may also
        // belong to the title ("Dune: Part Two"), so try it both ways.
        val rest = withoutFirstLabel(base) ?: return false
        return hit(rest, item, byFull, byShort)
    }

    private fun hit(title: String, item: VodItem, byFull: Map<String, List<Work>>, byShort: Map<String, List<Work>>): Boolean {
        val c = clean(title)
        val k = key(c)
        // Same full title: fine when the years are close or one of them is unknown.
        byFull[k]?.let { ws ->
            val y = yearOf(item)
            if (ws.any { y == null || it.year == null || kotlin.math.abs(it.year - y) <= 1 }) return true
        }
        // Only the main part ("John Wick: Chapter 4" vs "John Wick 4"): both years must be known and match.
        val s = shortKey(c) ?: return false
        val ws = byShort[s] ?: return false
        val y = yearOf(item) ?: return false
        return ws.any { it.year != null && kotlin.math.abs(it.year - y) <= 1 }
    }

    // ---------------------------------------------------------------- cleaning up a title

    /** Lowercase, no accents, no (…) or […]. */
    private fun plain(name: String): String {
        var s = name
        if (s.any { it.code > 127 }) {
            val n = Normalizer.normalize(s, Normalizer.Form.NFKD)
            val b = StringBuilder(n.length)
            for (ch in n) when {
                ch in '\u0300'..'\u036f' -> {}
                ch == 'ı' -> b.append('i')
                ch == '–' || ch == '—' -> b.append('-')
                else -> b.append(ch)
            }
            s = b.toString()
        }
        s = s.lowercase()
        if (s.indexOf('(') < 0 && s.indexOf('[') < 0) return s.trim()
        val b = StringBuilder(s.length)
        var i = 0
        while (i < s.length) {
            val ch = s[i]
            val end = if (ch == '(') s.indexOf(')', i) else if (ch == '[') s.indexOf(']', i) else -1
            if (end > 0) { b.append(' '); i = end + 1 } else { b.append(ch); i++ }
        }
        return b.toString().trim()
    }

    /** "|nl| 4k | the matrix" -> "the matrix". */
    private fun withoutBars(s: String): String {
        var t = s
        while (true) {
            val i = t.indexOf('|')
            if (i < 0 || i > 8 || i == t.length - 1) return t
            t = t.substring(i + 1).trim()
        }
    }

    /** "en - the matrix", "4k-nl - the matrix", "uk: the matrix" -> "the matrix", or null. */
    private fun withoutFirstLabel(s: String): String? {
        val colon = s.indexOf(':').takeIf { it in 1..6 }
        val dash = s.indexOf(" - ").takeIf { it in 1..8 }
        val cut = when {
            colon != null && (dash == null || colon < dash) -> colon + 1
            dash != null -> dash + 3
            else -> return null
        }
        return s.substring(cut).trim().takeIf { it.isNotEmpty() }
    }

    private val quality = hashSetOf(
        "4k", "8k", "uhd", "fhd", "hd", "sd", "hdr", "1080p", "720p", "2160p", "multi", "sub", "dub", "subs", "hevc", "imax",
    )
    private val articles = hashSetOf(
        "the", "a", "an", "de", "het", "een", "der", "die", "das", "le", "la", "les", "el", "los", "il",
    )

    /** Drops the year and quality words at the end, and "the" at the start. */
    private fun clean(s: String): String {
        var t = s
        while (true) {
            val sp = t.lastIndexOf(' ')
            if (sp <= 0) break
            val last = t.substring(sp + 1)
            if (last == "-" || last in quality || yearIn(last) != null && last.length == 4) t = t.substring(0, sp).trimEnd() else break
        }
        if (t.indexOf('&') >= 0) t = t.replace("&", " and ")
        return dropArticle(t)
    }

    private fun dropArticle(t: String): String {
        val sp = t.indexOf(' ')
        return if (sp in 1..3 && t.substring(0, sp) in articles) t.substring(sp + 1).trimStart() else t
    }

    /** Letters and digits only. */
    private fun key(s: String): String {
        val b = StringBuilder(s.length)
        for (ch in s) if (ch.isLetterOrDigit()) b.append(ch)
        return b.toString()
    }

    /** The main part before ":" or " - ", or without the sequel number. Null when that is the whole title. */
    private fun shortKey(c: String): String? {
        val a = c.indexOf(':')
        val d = c.indexOf(" - ")
        val cut = if (a > 0 && (d <= 0 || a < d)) a else d
        val main = if (cut > 0) c.substring(0, cut) else {
            val sp = c.lastIndexOf(' ')
            if (sp <= 0 || c.length - sp > 3 || !(sp + 1 until c.length).all { c[it] in '0'..'9' }) return null
            c.substring(0, sp)
        }
        // Short ones only with a digit in it, like "F9: The Fast Saga".
        return key(main).takeIf { k -> k.length >= 4 || k.length >= 2 && k.any { it in '0'..'9' } }
    }

    // ---------------------------------------------------------------- year

    private fun yearOf(item: VodItem): Int? = item.year?.let { yearIn(it) } ?: yearIn(item.name)

    /** The last separate number from 1900 to 2039 ("Blade Runner 2049" is a title, not a year). */
    private fun yearIn(s: String): Int? {
        var i = s.length
        while (i > 0) {
            if (s[i - 1] !in '0'..'9') { i--; continue }
            val end = i
            while (i > 0 && s[i - 1] in '0'..'9') i--
            if (end - i == 4) s.substring(i, end).toInt().let { if (it in 1900..2039) return it }
        }
        return null
    }
}
