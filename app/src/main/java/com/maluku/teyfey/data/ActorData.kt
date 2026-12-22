package com.maluku.teyfey.data

import java.io.BufferedReader
import java.text.Normalizer
import java.util.zip.GZIPInputStream

/**
 * Well-known actors and their films/series, packed inside the app (from Wikidata, CC0), so
 * searching for them needs no internet at all. Made with tools/actors/.
 *
 * actors.bin (gzip, best known first):  search name \t shown name \t numbers of works (base 36, each minus the one before)
 * works.bin  (gzip, line number = work): year \t title | title | …
 * The files are read line by line and never kept in memory.
 */
object ActorData {

    class Found(val name: String, val works: List<TitleMatch.Work>)

    fun find(query: String): Found? {
        val q = searchName(query)
        if (q.length < 3) return null
        // "vin die" already gives Vin Diesel; one word ("will") must be the whole name.
        val startOk = ' ' in q
        var hit: String? = null
        open("/actors.bin")?.useLines { lines ->
            for (l in lines) {
                if (!l.startsWith(q)) continue
                if (l[q.length] == '\t') { hit = l; break }
                if (startOk && hit == null) hit = l
            }
        }
        val parts = hit?.split('\t') ?: return null
        if (parts.size < 3) return null
        var n = 0
        val wanted = parts[2].split(',').map { n += it.toInt(36); n }
        val works = ArrayList<TitleMatch.Work>(wanted.size)
        open("/works.bin")?.useLines { lines ->
            var next = 0
            var i = 0
            for (l in lines) {
                if (i++ != wanted[next]) continue
                works += TitleMatch.Work(l.substringAfter('\t').split('|'), l.substringBefore('\t').toIntOrNull())
                if (++next == wanted.size) break
            }
        }
        return Found(parts[1], works)
    }

    private fun open(name: String): BufferedReader? =
        ActorData::class.java.getResourceAsStream(name)?.let { GZIPInputStream(it, 64 * 1024).bufferedReader() }

    /** Lowercase, no accents, only letters and digits with single spaces (same as in tools/actors/build.py). */
    private fun searchName(s: String): String {
        val b = StringBuilder(s.length)
        for (ch in Normalizer.normalize(s, Normalizer.Form.NFKD).lowercase()) when {
            ch in '\u0300'..'\u036f' || ch == '\'' || ch == '’' || ch == '.' -> {}
            ch == 'ı' -> b.append('i')
            ch.isLetterOrDigit() -> b.append(ch)
            b.isNotEmpty() && b.last() != ' ' -> b.append(' ')
        }
        return b.toString().trim()
    }
}
