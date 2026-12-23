package com.maluku.teyfey.data

import org.json.JSONObject

data class Channel(
    val id: String,          // stable key (stream url)
    val number: Int,
    val name: String,
    val logo: String?,
    val group: String,
    val url: String,
    val epgId: String?,
    /** Days the provider keeps this channel for catch-up (0 = no catch-up). */
    val archiveDays: Int = 0,
)

data class Program(
    val start: Long,
    val stop: Long,
    val title: String,
    val desc: String?,
) {
    fun isLive(now: Long) = now in start until stop
    fun progress(now: Long): Float =
        if (stop <= start) 0f else ((now - start).toFloat() / (stop - start)).coerceIn(0f, 1f)
}

enum class SourceType { M3U, XTREAM }

data class PlaylistConfig(
    val type: SourceType,
    val m3uUrl: String = "",
    val server: String = "",
    val user: String = "",
    val pass: String = "",
    val epgUrl: String = "",
    val xtreamFormat: String = "ts",
) {
    fun toJson(): String = JSONObject()
        .put("type", type.name)
        .put("m3uUrl", m3uUrl)
        .put("server", server)
        .put("user", user)
        .put("pass", pass)
        .put("epgUrl", epgUrl)
        .put("xtreamFormat", xtreamFormat)
        .toString()

    companion object {
        fun fromJson(s: String?): PlaylistConfig? {
            if (s.isNullOrBlank()) return null
            return try {
                val o = JSONObject(s)
                PlaylistConfig(
                    type = SourceType.valueOf(o.optString("type", "M3U")),
                    m3uUrl = o.optString("m3uUrl"),
                    server = o.optString("server"),
                    user = o.optString("user"),
                    pass = o.optString("pass"),
                    epgUrl = o.optString("epgUrl"),
                    xtreamFormat = o.optString("xtreamFormat", "ts"),
                )
            } catch (e: Exception) {
                null
            }
        }
    }
}

/** Finds the programme airing at [now] in a list sorted by start time. */
fun List<Program>.liveAt(now: Long): Program? {
    var lo = 0
    var hi = size - 1
    while (lo <= hi) {
        val mid = (lo + hi) ushr 1
        val p = this[mid]
        when {
            now < p.start -> hi = mid - 1
            now >= p.stop -> lo = mid + 1
            else -> return p
        }
    }
    return null
}

fun List<Program>.nextAfter(now: Long): Program? = firstOrNull { it.start >= now }

// (Made once: this runs for tens of thousands of names.)
private val NAME_PREFIX = Regex("""^[\p{L}0-9 ]{1,6}\s*[|:]\s*""")
private val NAME_COUNTRY_END = Regex("""\.[a-z]{2,3}(@.*)?$""")
private val NAME_QUALITY = Regex("""\b(hd|fhd|uhd|sd|4k|8k|16k|hevc|h264|h265|raw|50fps|60fps|backup)\b""")
private val NAME_MARKS = Regex("""\p{M}+""")
private val NAME_REST = Regex("""[^\p{Ll}\p{Lo}\p{Nd}]""")

/**
 * Channel name for matching with the TV guide. Empty = nothing left to match on.
 * Letters of every alphabet count: before, all Arabic/Russian/Greek names became empty,
 * so all those channels got one and the same (wrong) guide.
 */
fun normalizeName(s: String): String {
    var t = s.lowercase().trim()
    // Provider prefix like "NL | ", "16K | ", "UK: ", "DE - " (country or quality label in front).
    t = t.replace(NAME_PREFIX, "")
    // XMLTV ids like "NPO1.nl" or "rtl4.nl@HD": drop the country ending.
    t = t.replace(NAME_COUNTRY_END, "")
    t = t.replace(NAME_QUALITY, "")
    // é -> e, ı -> i. (Small raised letters like ᵁᴴᴰ are dropped by NAME_REST.)
    t = java.text.Normalizer.normalize(t, java.text.Normalizer.Form.NFD).replace(NAME_MARKS, "").replace('ı', 'i')
    return t.replace(NAME_REST, "")
}

/** The year in a date in any order: "2020-05-12", "12/05/2020", "2020". */
fun yearIn(s: String?): String? = s?.let { YEAR.find(it)?.value }
private val YEAR = Regex("""(?<!\d)(19|20)\d\d(?!\d)""")

/** "7.345" -> "7.3", "10.0" -> "10". */
fun shortRating(r: String): String = r.trim().take(3).trimEnd('.', ',')
