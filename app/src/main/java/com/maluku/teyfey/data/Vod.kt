package com.maluku.teyfey.data

import org.json.JSONArray
import org.json.JSONObject
import com.maluku.teyfey.data.JsonStream.v
import java.net.URLEncoder

data class Category(val id: String, val name: String)

/** A poster in the Films or Series grid. */
data class VodItem(
    val id: String,
    val name: String,
    val image: String?,
    val categoryId: String,
    val rating: String?,
    val ext: String = "mp4",   // movies only
    val added: Long = 0L,
    val year: String? = null,
)

data class MovieInfo(
    val plot: String?,
    val genre: String?,
    val cast: String?,
    val director: String?,
    val duration: String?,
    val year: String?,
    val backdrop: String?,
    val poster: String?,
    val rating: String?,
)

data class Episode(
    val id: String,
    val season: Int,
    val number: Int,
    val title: String,
    val ext: String,
    val plot: String?,
    val duration: String?,
    val image: String?,
)

data class SeriesInfo(
    val plot: String?,
    val genre: String?,
    val cast: String?,
    val year: String?,
    val backdrop: String?,
    val poster: String?,
    val rating: String?,
    val seasons: Map<Int, List<Episode>>,
)

/** Xtream Codes API for films (VOD) and series. */
object XtreamVod {
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    private fun api(cfg: PlaylistConfig, action: String, extra: String = ""): String =
        "${Xtream.base(cfg.server)}/player_api.php?username=${enc(cfg.user)}&password=${enc(cfg.pass)}&action=$action$extra"

    fun movieUrl(cfg: PlaylistConfig, item: VodItem) =
        "${Xtream.base(cfg.server)}/movie/${Xtream.cred(cfg)}/${item.id}.${item.ext.ifBlank { "mp4" }}"

    fun episodeUrl(cfg: PlaylistConfig, ep: Episode) =
        "${Xtream.base(cfg.server)}/series/${Xtream.cred(cfg)}/${ep.id}.${ep.ext.ifBlank { "mp4" }}"

    fun movieCategories(cfg: PlaylistConfig) = categories(Net.getText(api(cfg, "get_vod_categories")))
    fun seriesCategories(cfg: PlaylistConfig) = categories(Net.getText(api(cfg, "get_series_categories")))

    private fun categories(json: String): List<Category> {
        val t = json.trimStart()
        if (!t.startsWith("[")) {
            throw java.io.IOException(
                if (t.isEmpty()) "De server gaf een leeg antwoord op de categorieën."
                // Never show the answer itself: some servers send the login back.
                else "De server gaf geen categorieën terug, maar " + (if (t.startsWith("<")) "een webpagina." else "iets anders.")
            )
        }
        val arr = array(json)
        return List(arr.length()) { i ->
            val o = arr.optJSONObject(i) ?: JSONObject()
            Category(o.str("category_id") ?: "", o.str("category_name") ?: "Overig")
        }.filter { it.id.isNotEmpty() }.distinctBy { it.id }
    }

    /** Re-uses identical strings (category ids, extensions) to save memory on 100k+ lists. */
    private class Pool {
        private val m = HashMap<String, String>()
        operator fun invoke(s: String?): String? = s?.let { m.getOrPut(it) { it } }
    }

    fun movies(cfg: PlaylistConfig): List<VodItem> {
        val seen = HashSet<String>()
        val pool = Pool()
        return Net.open(api(cfg, "get_vod_streams")) { input ->
            JsonStream.readObjects(input) { o ->
                val id = o.v("stream_id") ?: return@readObjects null
                if (!seen.add(id)) return@readObjects null // same film listed twice
                VodItem(
                    id = id,
                    name = o.v("name") ?: "Film",
                    image = o.v("stream_icon") ?: o.v("cover"),
                    categoryId = pool(o.v("category_id")) ?: "",
                    rating = pool(o.v("rating")?.takeIf { it != "0" && it != "0.0" }),
                    ext = pool(o.v("container_extension")) ?: "mp4",
                    added = o.v("added")?.toLongOrNull() ?: 0L,
                    year = o.v("year"),
                )
            }
        }
    }

    fun series(cfg: PlaylistConfig): List<VodItem> {
        val seen = HashSet<String>()
        val pool = Pool()
        return Net.open(api(cfg, "get_series")) { input ->
            JsonStream.readObjects(input) { o ->
                val id = o.v("series_id") ?: return@readObjects null
                if (!seen.add(id)) return@readObjects null
                VodItem(
                    id = id,
                    name = o.v("name") ?: "Serie",
                    image = o.v("cover"),
                    categoryId = pool(o.v("category_id")) ?: "",
                    rating = pool(o.v("rating")?.takeIf { it != "0" && it != "0.0" }),
                    added = o.v("last_modified")?.toLongOrNull() ?: 0L,
                    year = yearIn(o.v("releaseDate") ?: o.v("release_date") ?: o.v("year")),
                )
            }
        }
    }

    fun movieInfo(cfg: PlaylistConfig, id: String): MovieInfo {
        val root = JSONObject(Net.getText(api(cfg, "get_vod_info", "&vod_id=$id")))
        val o = root.optJSONObject("info") ?: JSONObject()
        return MovieInfo(
            plot = o.str("plot") ?: o.str("description"),
            genre = o.str("genre"),
            cast = o.str("cast") ?: o.str("actors"),
            director = o.str("director"),
            duration = o.str("duration"),
            year = yearIn(o.str("releasedate") ?: o.str("release_date") ?: o.str("year")),
            backdrop = o.firstString("backdrop_path"),
            poster = o.str("movie_image") ?: o.str("cover_big"),
            rating = o.str("rating")?.takeIf { it != "0" && it != "0.0" },
        )
    }

    fun seriesInfo(cfg: PlaylistConfig, id: String): SeriesInfo {
        val root = JSONObject(Net.getText(api(cfg, "get_series_info", "&series_id=$id")))
        val o = root.optJSONObject("info") ?: JSONObject()
        val seasons = sortedMapOf<Int, MutableList<Episode>>()

        val seenEp = HashSet<String>()
        fun addEpisodes(seasonKey: Int?, arr: JSONArray) {
            for (i in 0 until arr.length()) {
                val e = arr.optJSONObject(i) ?: continue
                val epId = e.str("id") ?: continue
                if (!seenEp.add(epId)) continue // same episode listed twice: would crash the list
                val season = e.str("season")?.toIntOrNull() ?: seasonKey ?: 1
                val info = e.optJSONObject("info")
                seasons.getOrPut(season) { ArrayList() }.add(
                    Episode(
                        id = epId,
                        season = season,
                        number = e.str("episode_num")?.toIntOrNull() ?: (i + 1),
                        title = e.str("title") ?: "Aflevering ${i + 1}",
                        ext = e.str("container_extension") ?: "mp4",
                        plot = info?.str("plot"),
                        duration = info?.str("duration"),
                        image = info?.str("movie_image"),
                    )
                )
            }
        }

        when (val eps = root.opt("episodes")) {
            is JSONObject -> eps.keys().forEach { k -> eps.optJSONArray(k)?.let { addEpisodes(k.toIntOrNull(), it) } }
            is JSONArray -> for (i in 0 until eps.length()) eps.optJSONArray(i)?.let { addEpisodes(null, it) }
        }
        seasons.values.forEach { list -> list.sortBy { it.number } }

        return SeriesInfo(
            plot = o.str("plot"),
            genre = o.str("genre"),
            cast = o.str("cast"),
            year = yearIn(o.str("releaseDate") ?: o.str("release_date")),
            backdrop = o.firstString("backdrop_path"),
            poster = o.str("cover"),
            rating = o.str("rating")?.takeIf { it != "0" && it != "0.0" },
            seasons = seasons,
        )
    }

    // ---------- JSON helpers (Xtream panels are inconsistent with types) ----------

    private fun array(s: String): JSONArray = try {
        JSONArray(s)
    } catch (e: Exception) {
        JSONArray()
    }

    private fun JSONObject.str(key: String): String? {
        if (!has(key) || isNull(key)) return null
        val v = opt(key)
        if (v is JSONArray || v is JSONObject) return null
        return v.toString().trim().takeIf { it.isNotEmpty() && it != "null" }
    }

    private fun JSONObject.firstString(key: String): String? = when (val v = opt(key)) {
        is JSONArray -> (0 until v.length()).map { v.optString(it) }.firstOrNull { it.isNotBlank() }
        is String -> v.takeIf { it.isNotBlank() }
        else -> null
    }

    // ---------- cache (de)serialisation ----------

    // Saved film/series list: a compact binary file ("TVB1"), several times faster to read
    // than the old JSON text. Old JSON files are still read (first start after the update).
    private const val MAGIC = 0x54564231

    fun writeItems(file: java.io.File, items: List<VodItem>) {
        val tmp = java.io.File(file.path + ".tmp")
        java.io.DataOutputStream(java.io.BufferedOutputStream(java.io.FileOutputStream(tmp), 1 shl 16)).use { o ->
            fun str(s: String?) = o.writeUTF((s ?: "").let { if (it.length > 15_000) it.take(15_000) else it })
            o.writeInt(MAGIC)
            o.writeInt(items.size)
            for (v in items) {
                str(v.id); str(v.name); str(v.image); str(v.categoryId)
                str(v.rating); str(v.ext); o.writeLong(v.added); str(v.year)
            }
        }
        // Replace in one step, so a crash halfway never leaves a broken list behind.
        if (!tmp.renameTo(file)) { file.delete(); tmp.renameTo(file) }
    }

    fun readItems(file: java.io.File): List<VodItem> {
        val isBinary = file.inputStream().use { i ->
            val b = ByteArray(4)
            i.read(b) == 4 && java.nio.ByteBuffer.wrap(b).int == MAGIC
        }
        if (isBinary) {
            java.io.DataInputStream(java.io.BufferedInputStream(file.inputStream(), 1 shl 16)).use { d ->
                d.readInt()
                val n = d.readInt()
                val pool = Pool()
                val out = ArrayList<VodItem>(n)
                repeat(n) {
                    val id = d.readUTF(); val name = d.readUTF(); val image = d.readUTF(); val cat = d.readUTF()
                    val rating = d.readUTF(); val ext = d.readUTF(); val added = d.readLong(); val year = d.readUTF()
                    out += VodItem(
                        id = id, name = name, image = image.ifEmpty { null }, categoryId = pool(cat).orEmpty(),
                        rating = pool(rating.ifEmpty { null }), ext = pool(ext.ifEmpty { null }) ?: "mp4",
                        added = added, year = year.ifEmpty { null },
                    )
                }
                return out
            }
        }
        return file.inputStream().buffered().use { input ->
        val pool = Pool()
        JsonStream.readObjects(input) { o ->
            val id = o.v("i") ?: return@readObjects null
            VodItem(
                id = id, name = o["n"].orEmpty(), image = o.v("p"), categoryId = pool(o["c"]).orEmpty(),
                rating = pool(o.v("r")), ext = pool(o.v("e")) ?: "mp4", added = o.v("a")?.toLongOrNull() ?: 0L, year = o.v("y"),
            )
        }
        }
    }

    fun catsToJson(c: List<Category>): String =
        JSONArray().also { a -> c.forEach { a.put(JSONObject().put("i", it.id).put("n", it.name)) } }.toString()

    fun catsFromJson(s: String): List<Category> {
        val a = JSONArray(s)
        return List(a.length()) { Category(a.getJSONObject(it).getString("i"), a.getJSONObject(it).optString("n")) }
    }
}
