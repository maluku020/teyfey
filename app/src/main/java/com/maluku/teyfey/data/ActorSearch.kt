package com.maluku.teyfey.data

import org.json.JSONObject
import java.net.URLEncoder

/**
 * Find films and series by actor name.
 *
 * The IPTV list has no actors (only the info page of each single film has them), so we ask
 * Wikidata (free, no key) which works the actor played in, and then look up those titles
 * in the user's own library.
 */
object ActorSearch {

    data class Result(val actor: String, val items: List<VodItem>)

    /** Answers from Wikidata per search text. A missing actor is stored as "no works" with an empty name. */
    private val cache = HashMap<String, Pair<String, List<Work>>>()

    private data class Work(val keys: Set<String>, val year: Int?)

    /** Null when no actor with this name was found. Network work: call from a background thread. */
    fun search(query: String, library: List<VodItem>): Result? {
        val q = query.trim()
        if (q.length < 3) return null
        val k = q.lowercase()
        val known: Pair<String, List<Work>>? = synchronized(cache) { cache[k] }
        val found: Pair<String, List<Work>> = known ?: run {
            // A network error throws and is NOT remembered, so the next try asks again.
            val fresh: Pair<String, List<Work>> = runCatching { lookup(q) }.getOrElse { return null } ?: ("" to emptyList())
            synchronized(cache) { cache[k] = fresh }
            fresh
        }
        if (found.first.isEmpty()) return null
        val (actor, works) = found
        if (works.isEmpty()) return Result(actor, emptyList())

        val byKey = HashMap<String, MutableList<Work>>()
        for (w in works) for (key in w.keys) byKey.getOrPut(key) { ArrayList() }.add(w)

        val items = library.filter { item ->
            val key = titleKey(item.name)
            val hits = byKey[key] ?: return@filter false
            val y = item.year?.take(4)?.toIntOrNull() ?: yearIn(item.name)
            hits.any { w -> y == null || w.year == null || kotlin.math.abs(w.year - y) <= 1 }
        }.distinctBy { it.id }
        return Result(actor, items)
    }

    private fun lookup(q: String): Pair<String, List<Work>>? {
        // 1. Find the person.
        val s = Net.getText(
            "https://www.wikidata.org/w/api.php?action=wbsearchentities&type=item&limit=7&format=json" +
                "&language=en&uselang=en&search=" + enc(q),
            Net.INFO_AGENT,
        )
        val hits = JSONObject(s).optJSONArray("search") ?: return null
        if (hits.length() == 0) return null
        val job = Regex("actor|actress|comedian|performer|singer|rapper|musician|presenter|director|filmmaker|wrestler|model|voice|youtuber|personality|player|host")
        var id: String? = null
        var label = q
        for (i in 0 until hits.length()) {
            val h = hits.getJSONObject(i)
            val d = h.optString("description").lowercase()
            if (job.containsMatchIn(d)) { id = h.optString("id"); label = h.optString("label", q); break }
        }
        if (id == null) return null

        // 2. Everything this person played in, with titles in a few languages and the year.
        val sparql = """
            SELECT ?w (SAMPLE(?y) AS ?year) (GROUP_CONCAT(DISTINCT ?t; separator="|") AS ?titles) WHERE {
              ?w wdt:P161 wd:$id .
              OPTIONAL { ?w wdt:P577 ?d . BIND(YEAR(?d) AS ?y) }
              { ?w rdfs:label ?t . FILTER(LANG(?t) IN ("en","nl","de","fr","es","tr","it")) }
              UNION { ?w wdt:P1476 ?t }
            } GROUP BY ?w
        """.trimIndent()
        val r = Net.getText("https://query.wikidata.org/sparql?format=json&query=" + enc(sparql), Net.INFO_AGENT)
        val rows = JSONObject(r).getJSONObject("results").getJSONArray("bindings")
        val works = ArrayList<Work>()
        for (i in 0 until rows.length()) {
            val o = rows.getJSONObject(i)
            val titles = o.optJSONObject("titles")?.optString("value").orEmpty().split('|')
            val keys = titles.map { titleKey(it) }.filter { it.length >= 2 }.toSet()
            if (keys.isEmpty()) continue
            val year = o.optJSONObject("year")?.optString("value")?.toIntOrNull()
            works += Work(keys, year)
        }
        return label to works
    }

    /** "NL | The Matrix (1999) [4K]" -> "thematrix". */
    fun titleKey(name: String): String {
        var t = name.lowercase()
        t = t.replace(Regex("""\[[^\]]*]|\([^)]*\)"""), " ")
        t = t.replace(Regex("""^\s*[\p{L}0-9+]{1,6}\s*[|:]\s*"""), "")
        t = t.replace(Regex("""^\s*[a-z]{2,3}\s+-\s+"""), "")
        t = t.replace(Regex("""\s(19|20)\d\d\s*$"""), " ")
        t = t.replace(Regex("""\b(4k|uhd|fhd|hd|1080p|720p|2160p|multi|sub|dub)\b"""), " ")
        t = t.replace("&", "and")
        return t.replace(Regex("""[^\p{L}\p{N}]"""), "")
    }

    private fun yearIn(name: String): Int? =
        Regex("""\b(19|20)\d\d\b""").findAll(name).lastOrNull()?.value?.toIntOrNull()

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
}
