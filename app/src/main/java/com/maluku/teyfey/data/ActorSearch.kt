package com.maluku.teyfey.data

import org.json.JSONObject
import java.net.URLEncoder

/**
 * Find films and series by actor name.
 *
 * The IPTV list has no actors (only the info page of each single film has them), so we ask
 * Wikidata (free, no key) which works the actor played in or did a voice for, and then look up
 * those titles in the user's own library.
 */
object ActorSearch {

    /** [busy] = Wikidata said "too many requests" for now; try again in a moment. */
    data class Result(val actor: String, val items: List<VodItem>, val busy: Boolean = false)

    private data class Work(val full: Set<String>, val short: Set<String>, val year: Int?)

    /** Answers from Wikidata per search text. A missing actor is stored with an empty name. */
    private val cache = HashMap<String, Pair<String, List<Work>>>()

    // ---- Index of the library: built once per list (128k films), so each search is quick.
    private class Index(val full: Map<String, List<VodItem>>, val short: Map<String, List<VodItem>>)
    private var indexOf: List<VodItem>? = null
    private var index: Index? = null

    private fun indexFor(library: List<VodItem>): Index = synchronized(this) {
        index?.takeIf { indexOf === library } ?: run {
            val full = HashMap<String, MutableList<VodItem>>(library.size * 2)
            val short = HashMap<String, MutableList<VodItem>>()
            for (item in library) {
                val clean = cleanTitle(item.name)
                full.getOrPut(key(clean)) { ArrayList(1) }.add(item)
                shortKey(clean)?.let { short.getOrPut(it) { ArrayList(1) }.add(item) }
            }
            Index(full, short).also { index = it; indexOf = library }
        }
    }

    /** Build the index ahead of time (background thread), so the first actor search is quick too. */
    fun prepare(library: List<VodItem>) { if (library.isNotEmpty()) indexFor(library) }

    /** Null when no actor with this name was found. Network work: call from a background thread. */
    fun search(query: String, library: List<VodItem>): Result? {
        val q = query.trim()
        if (q.length < 3) return null
        val k = q.lowercase()
        val known: Pair<String, List<Work>>? = synchronized(cache) { cache[k] }
        val found: Pair<String, List<Work>> = known ?: run {
            // A network error throws and is NOT remembered, so the next try asks again.
            val fresh: Pair<String, List<Work>> = runCatching { lookup(q) }.getOrElse { e ->
                return if (e.message.orEmpty().contains("429")) Result("", emptyList(), busy = true) else null
            } ?: ("" to emptyList())
            synchronized(cache) { cache[k] = fresh }
            fresh
        }
        if (found.first.isEmpty()) return null
        val (actor, works) = found
        if (works.isEmpty()) return Result(actor, emptyList())

        val idx = indexFor(library)
        val out = LinkedHashMap<String, VodItem>()
        for (w in works) {
            // Same full title: OK when the years are close or one is unknown.
            for (key in w.full) idx.full[key]?.forEach { item ->
                val y = yearOf(item)
                if (y == null || w.year == null || kotlin.math.abs(w.year - y) <= 1) out[item.id] = item
            }
            // Only the main part ("John Wick" of "John Wick: Chapter 4" vs "John Wick 4"):
            // both years must be known and match, so different films with the same start stay out.
            if (w.year != null) for (key in w.short + w.full) idx.short[key]?.forEach { item ->
                val y = yearOf(item)
                if (y != null && kotlin.math.abs(w.year - y) <= 1) out[item.id] = item
            }
        }
        return Result(actor, out.values.toList())
    }

    private fun lookup(q: String): Pair<String, List<Work>>? {
        // 1. Find the person. Done through the query service (its own search), because the
        //    normal Wikidata API now limits anonymous apps hard ("too many requests").
        val who = """
            SELECT ?p ?num ?name ?desc WHERE {
              SERVICE wikibase:mwapi {
                bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "EntitySearch";
                                mwapi:search "${q.replace("\\", " ").replace("\"", " ")}"; mwapi:language "en"; mwapi:limit "7" .
                ?p wikibase:apiOutputItem mwapi:item .
                ?num wikibase:apiOrdinal true .
              }
              ?p wdt:P31 wd:Q5 .
              OPTIONAL { ?p rdfs:label ?name . FILTER(LANG(?name) IN ("en","mul")) }
              OPTIONAL { ?p schema:description ?desc . FILTER(LANG(?desc) = "en") }
            } ORDER BY ?num
        """.trimIndent()
        val people = JSONObject(sparql(who)).getJSONObject("results").getJSONArray("bindings")
        if (people.length() == 0) return null
        val job = Regex("actor|actress|comedian|performer|singer|rapper|musician|presenter|director|filmmaker|wrestler|model|voice|youtuber|personality|host|artist")
        var pick: JSONObject? = null
        for (i in 0 until people.length()) {
            val o = people.getJSONObject(i)
            if (job.containsMatchIn(o.optJSONObject("desc")?.optString("value").orEmpty().lowercase())) { pick = o; break }
        }
        val chosen = pick ?: people.getJSONObject(0)
        val id = chosen.getJSONObject("p").getString("value").substringAfterLast('/')
        if (!Regex("Q\\d+").matches(id)) return null
        val label = chosen.optJSONObject("name")?.optString("value")?.takeIf { it.isNotBlank() } ?: q

        // 2. Everything this person played in (P161) or did a voice for (P725), with titles
        //    in a few languages and the year.
        val worksQuery = """
            SELECT ?w (MIN(?y) AS ?year) (GROUP_CONCAT(DISTINCT ?t; separator="|") AS ?titles) WHERE {
              { ?w wdt:P161 wd:$id } UNION { ?w wdt:P725 wd:$id }
              OPTIONAL { ?w wdt:P577 ?d . BIND(YEAR(?d) AS ?y) }
              { ?w rdfs:label ?t . FILTER(LANG(?t) IN ("en","mul","nl","de","fr","es","tr","it")) }
              UNION { ?w wdt:P1476 ?t }
            } GROUP BY ?w
        """.trimIndent()
        val rows = JSONObject(sparql(worksQuery)).getJSONObject("results").getJSONArray("bindings")
        val works = ArrayList<Work>()
        for (i in 0 until rows.length()) {
            val o = rows.getJSONObject(i)
            val titles = o.optJSONObject("titles")?.optString("value").orEmpty().split('|').map { cleanTitle(it) }
            val full = titles.map { key(it) }.filter { it.length >= 2 }.toSet()
            if (full.isEmpty()) continue
            val short = titles.mapNotNull { shortKey(it) }.toSet()
            val year = o.optJSONObject("year")?.optString("value")?.toIntOrNull()
            works += Work(full, short, year)
        }
        return label to works
    }

    // ---------------------------------------------------------------- titles

    private val bracket = Regex("""\[[^\]]*]|\([^)]*\)""")
    private val prefixBar = Regex("""^\s*[\p{L}0-9+]{1,6}\s*[|:]\s*""")
    private val prefixDash = Regex("""^\s*[a-z]{2,3}\s+-\s+""")
    private val endYear = Regex("""\s(19|20)\d\d\s*$""")
    private val quality = Regex("""\s(4k|uhd|fhd|hd|1080p|720p|2160p|multi|sub|dub|subs)\s*$""")
    private val article = Regex("""^(the|a|an|de|het|een|der|die|das|le|la|les|el|los|il)\s+""")
    private val nonAlnum = Regex("""[^\p{L}\p{N}]""")
    private val anyYear = Regex("""\b(19|20)\d\d\b""")
    private val endNumber = Regex("""\s+\d{1,2}$""")

    /** "NL | The Matrix (1999) [4K]" -> "matrix" (lowercase, without prefix, year, quality and "the"). */
    private fun cleanTitle(name: String): String {
        var t = name.lowercase().replace('–', '-').replace('—', '-')
        t = t.replace(bracket, " ")
        t = t.replace(prefixBar, "")
        t = t.replace(prefixDash, "")
        t = t.replace(endYear, " ")
        t = t.replace(quality, " ")
        t = t.replace("&", " and ").trim()
        t = t.replace(article, "")
        return t
    }

    private fun key(clean: String) = clean.replace(nonAlnum, "")

    /** The main part before ":" or " - ", or without the sequel number: "john wick: chapter 4" / "john wick 4" -> "johnwick". */
    private fun shortKey(clean: String): String? {
        val cut = listOf(clean.indexOf(':'), clean.indexOf(" - ")).filter { it > 0 }.minOrNull()
        val main = if (cut != null) clean.substring(0, cut) else clean.replace(endNumber, "")
        val k = key(main.trim().replace(article, ""))
        return k.takeIf { it.length >= 4 && it != key(clean) }
    }

    /** Kept for other callers. */
    fun titleKey(name: String): String = key(cleanTitle(name))

    private fun yearOf(item: VodItem): Int? =
        item.year?.take(4)?.toIntOrNull() ?: anyYear.findAll(item.name).lastOrNull()?.value?.toIntOrNull()

    private fun sparql(query: String): String =
        Net.getText("https://query.wikidata.org/sparql?format=json&query=" + enc(query), Net.INFO_AGENT)

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
}
