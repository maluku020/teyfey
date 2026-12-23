package com.maluku.teyfey.data

import org.json.JSONObject
import java.net.URLEncoder

/**
 * Find films and series by actor name.
 *
 * The IPTV list has no actors (only the info page of each single film has them). Well-known
 * actors are packed inside the app ([quick]); for all others, and for the newest films, we ask
 * Wikidata (free, no key) which works the actor played in or did a voice for, and then look up
 * those titles in the user's own library.
 */
object ActorSearch {

    /** [busy] = Wikidata said "too many requests" for now; [failed] = no (good) answer, e.g. no internet. */
    data class Result(val actor: String, val items: List<VodItem>, val busy: Boolean = false, val failed: Boolean = false)

    /** (The test robot uses its own pretend Wikidata.) */
    @Volatile var endpoint = "https://query.wikidata.org/sparql"

    /** For "Test alles": throws when Wikidata can't be reached. */
    fun ping() { sparql("ASK { wd:Q42 wdt:P31 wd:Q5 }") }

    /** Answers from Wikidata per search text. A missing actor is stored with an empty name. */
    private val cache = HashMap<String, Pair<String, List<TitleMatch.Work>>>()

    /** Actors packed inside the app: no internet needed. Null when this one isn't in there. */
    fun quick(query: String, library: List<VodItem>): Result? {
        val hit = runCatching { ActorData.find(query) }.getOrNull() ?: return null
        return Result(hit.name, TitleMatch.find(hit.works, library))
    }

    /** Null when no actor with this name was found. Network work: call from a background thread. */
    fun search(query: String, library: List<VodItem>): Result? {
        val q = query.trim()
        if (q.length < 3) return null
        val k = q.lowercase()
        val known: Pair<String, List<TitleMatch.Work>>? = synchronized(cache) { cache[k] }
        val found: Pair<String, List<TitleMatch.Work>> = known ?: run {
            // A network error throws and is NOT remembered, so the next try asks again.
            val fresh: Pair<String, List<TitleMatch.Work>> = runCatching { lookup(q) }.getOrElse { e ->
                val busy = e.message.orEmpty().contains("429")
                return Result("", emptyList(), busy = busy, failed = !busy)
            } ?: ("" to emptyList())
            synchronized(cache) { cache[k] = fresh }
            fresh
        }
        if (found.first.isEmpty()) return null
        val (actor, works) = found
        return Result(actor, TitleMatch.find(works, library))
    }

    private fun lookup(q: String): Pair<String, List<TitleMatch.Work>>? {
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
        val works = ArrayList<TitleMatch.Work>()
        for (i in 0 until rows.length()) {
            val o = rows.getJSONObject(i)
            val titles = o.optJSONObject("titles")?.optString("value").orEmpty().split('|')
            val year = o.optJSONObject("year")?.optString("value")?.toIntOrNull()
            val work = TitleMatch.Work(titles, year)
            if (work.full.isNotEmpty()) works += work
        }
        return label to works
    }

    private fun sparql(query: String): String {
        val url = "$endpoint?format=json&query=" + enc(query)
        return try {
            Net.getInfo(url)
        } catch (e: java.io.IOException) {
            // Slow or broken connection: one more try. An answer with an error code won't get better.
            if (e.message.orEmpty().startsWith("Server gaf fout")) throw e
            Net.getInfo(url)
        }
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
}
