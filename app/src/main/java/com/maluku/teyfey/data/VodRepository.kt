package com.maluku.teyfey.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.io.File

enum class VodKind { MOVIES, SERIES }

/** Films + series for Xtream sources, with a disk cache and "continue watching". */
class VodRepository(ctx: Context, private val repo: Repository) {

    private val prefs = ctx.getSharedPreferences("teyfey_vod", Context.MODE_PRIVATE)
    private val dir = ctx.filesDir
    // One lock per kind: a background refresh of films must not make Series wait (and back).
    private val locks = VodKind.entries.associateWith { Mutex() }
    /** Login ("server|user") whose list is now in memory, per kind. */
    private val loadedFor = java.util.concurrent.ConcurrentHashMap<VodKind, String>()

    class Library(val categories: List<Category> = emptyList(), val items: List<VodItem> = emptyList())

    private val _movies = MutableStateFlow(Library())
    val movies: StateFlow<Library> = _movies
    private val _series = MutableStateFlow(Library())
    val series: StateFlow<Library> = _series

    /** Which lists are busy loading (films and series can load at the same time). */
    private val _loading = MutableStateFlow<Set<VodKind>>(emptySet())
    val loading: StateFlow<Set<VodKind>> = _loading
    private fun busy(kind: VodKind, on: Boolean) = _loading.update { if (on) it + kind else it - kind }

    /** Bumps whenever a resume position changes so lists can refresh. */
    private val _progressTick = MutableStateFlow(0)
    val progressTick: StateFlow<Int> = _progressTick

    private val movieInfoCache = HashMap<String, MovieInfo>()
    private val seriesInfoCache = HashMap<String, SeriesInfo>()

    fun supported(): Boolean = repo.config.value?.type == SourceType.XTREAM

    fun library(kind: VodKind) = if (kind == VodKind.MOVIES) movies else series

    private fun file(kind: VodKind, what: String) = File(dir, "vod_${kind.name.lowercase()}_$what.json")

    /** Load from memory/disk, or from the server when missing, stale (24h) or forced. */
    suspend fun load(kind: VodKind, force: Boolean = false) = locks.getValue(kind).withLock {
        val cfg = repo.config.value ?: return@withLock
        if (cfg.type != SourceType.XTREAM) return@withLock
        val flow = if (kind == VodKind.MOVIES) _movies else _series
        val timeKey = "time_${kind.name}_${cfg.server}_${cfg.user}"
        // Which login a list belongs to: after logging in with another account, never show
        // (or keep) the old account's films.
        val owner = "${cfg.server.trim()}|${cfg.user.trim()}"
        val ownerKey = "owner_${kind.name}"
        if (loadedFor[kind] != null && loadedFor[kind] != owner) flow.value = Library()
        // (Lists saved before this check have no owner: trust them only if this login loaded films before.)
        val cacheIsMine = prefs.getString(ownerKey, null).let { if (it == null) prefs.getLong(timeKey, 0L) != 0L else it == owner }
        val fresh = System.currentTimeMillis() - prefs.getLong(timeKey, 0) < 24 * 3_600_000L

        withContext(Dispatchers.IO) {
            if (!force && flow.value.items.isNotEmpty() && fresh) return@withContext
            if (!force && flow.value.items.isEmpty() && cacheIsMine) {
                // Show the saved list right away, even when it is older than a day.
                // Reading 128k films from disk takes a few seconds: show "loading", not "no list".
                busy(kind, true)
                runCatching {
                    flow.value = Library(
                        XtreamVod.catsFromJson(file(kind, "cats").readText()),
                        XtreamVod.readItems(file(kind, "items")),
                    )
                    loadedFor[kind] = owner
                }
                if (flow.value.items.isNotEmpty() && fresh) {
                    busy(kind, false)
                    return@withContext
                }
                // Older than a day: the list is already on screen; now get the new one
                // below (only the small spinner in the menu shows that it is busy).
            }
            // While a new list comes in, the old one is in memory too. On a device with little
            // memory (Chromecast) skip the automatic refresh this time instead of risking a crash.
            // ("Lijst vernieuwen" = force still refreshes.)
            if (!force && flow.value.items.isNotEmpty() && freeMemoryMb() < 250) {
                busy(kind, false)
                return@withContext
            }
            // "Lijst vernieuwen" with little memory: let go of the old list first (the saved one
            // comes back below if getting the new list fails).
            if (force && flow.value.items.isNotEmpty() && freeMemoryMb() < 250) flow.value = Library()
            busy(kind, true)
            try {
                val cats = if (kind == VodKind.MOVIES) XtreamVod.movieCategories(cfg) else XtreamVod.seriesCategories(cfg)
                val items = if (kind == VodKind.MOVIES) XtreamVod.movies(cfg) else XtreamVod.series(cfg)
                if (items.isEmpty()) {
                    throw java.io.IOException(
                        "De server gaf 0 " + (if (kind == VodKind.MOVIES) "films" else "series") + " terug (" +
                            cats.size + " categorieën)."
                    )
                }
                // Connection broke halfway: keep the full list we have, instead of half a list for a day.
                // ("Lijst vernieuwen" = force always takes the new one.)
                if (!force && items.size < flow.value.items.size / 2) throw java.io.IOException("De lijst kwam niet helemaal binnen.")
                flow.value = Library(cats, items)
                loadedFor[kind] = owner
                file(kind, "cats").writeText(XtreamVod.catsToJson(cats))
                XtreamVod.writeItems(file(kind, "items"), items)
                prefs.edit().putLong(timeKey, System.currentTimeMillis()).putString(ownerKey, owner).apply()
            } catch (e: OutOfMemoryError) {
                // Memory full while reading the new list: keep the old one instead of crashing,
                // or put the saved list back (after "Lijst vernieuwen" let go of it).
                System.gc()
                if (flow.value.items.isEmpty() && cacheIsMine) {
                    runCatching {
                        flow.value = Library(
                            XtreamVod.catsFromJson(file(kind, "cats").readText()),
                            XtreamVod.readItems(file(kind, "items")),
                        )
                    }
                }
                if (flow.value.items.isEmpty()) throw e
            } catch (e: Exception) {
                ErrorLog.add(if (kind == VodKind.MOVIES) "Films laden" else "Series laden", e)
                // Server or internet down: keep showing the list we already have (even if it
                // is older than a day) instead of an empty screen.
                if (flow.value.items.isEmpty() && cacheIsMine) {
                    runCatching {
                        flow.value = Library(
                            XtreamVod.catsFromJson(file(kind, "cats").readText()),
                            XtreamVod.readItems(file(kind, "items")),
                        )
                    }
                }
                if (flow.value.items.isEmpty()) throw e
            } finally {
                busy(kind, false)
            }
        }
    }

    /** Memory the app can still use, in MB. */
    private fun freeMemoryMb(): Long {
        val rt = Runtime.getRuntime()
        rt.gc() // count memory that is only waiting to be cleaned up as free
        return (rt.maxMemory() - (rt.totalMemory() - rt.freeMemory())) / (1024 * 1024)
    }

    /** Called when the login changes. */
    fun clear() {
        _movies.value = Library()
        _series.value = Library()
        movieInfoCache.clear()
        seriesInfoCache.clear()
        VodKind.entries.forEach { k -> file(k, "cats").delete(); file(k, "items").delete() }
    }

    /** Another provider uses the same numbers for other films, so the login is part of the key. */
    private fun infoKey(cfg: PlaylistConfig, id: String) = "${cfg.server}|${cfg.user}|$id"

    suspend fun movieInfo(id: String): MovieInfo {
        val cfg = repo.config.value ?: error("Geen login")
        val k = infoKey(cfg, id)
        movieInfoCache[k]?.let { return it }
        return withContext(Dispatchers.IO) { XtreamVod.movieInfo(cfg, id) }.also { movieInfoCache[k] = it }
    }

    suspend fun seriesInfo(id: String): SeriesInfo {
        val cfg = repo.config.value ?: error("Geen login")
        val k = infoKey(cfg, id)
        seriesInfoCache[k]?.let { return it }
        return withContext(Dispatchers.IO) { XtreamVod.seriesInfo(cfg, id) }.also { seriesInfoCache[k] = it }
    }

    fun movieUrl(item: VodItem) = XtreamVod.movieUrl(repo.config.value!!, item)
    fun episodeUrl(ep: Episode) = XtreamVod.episodeUrl(repo.config.value!!, ep)

    // ---------- resume positions ----------

    fun savePosition(key: String, posMs: Long, durMs: Long) {
        if (durMs <= 0) return
        val done = posMs > durMs * 0.95
        prefs.edit()
            .putLong("pos_$key", if (done) 0 else posMs)
            .putLong("dur_$key", durMs)
            .apply()
        _progressTick.value++
    }

    fun position(key: String): Long = prefs.getLong("pos_$key", 0)

    /** 0..1 watched fraction, or null when never started / finished. */
    fun progress(key: String): Float? {
        val p = prefs.getLong("pos_$key", 0)
        val d = prefs.getLong("dur_$key", 0)
        return if (p > 0 && d > 0) (p.toFloat() / d).coerceIn(0f, 1f) else null
    }

    fun watched(key: String): Boolean =
        // dur 1 = "Vanaf begin" was pressed (not watched yet); a real length is in milliseconds.
        prefs.getLong("dur_$key", 0) > 60_000L && prefs.getLong("pos_$key", 0) == 0L

    // ---------- recently watched (for the "Verder kijken" row) ----------

    fun markRecent(kind: VodKind, id: String) {
        val k = "recent_${kind.name}"
        val list = recentIds(kind).toMutableList()
        list.remove(id)
        list.add(0, id)
        prefs.edit().putString(k, JSONArray(list.take(40)).toString()).apply()
        _progressTick.value++
    }

    fun recentIds(kind: VodKind): List<String> = runCatching {
        val a = JSONArray(prefs.getString("recent_${kind.name}", "[]"))
        List(a.length()) { a.getString(it) }
    }.getOrDefault(emptyList())

    fun setLastEpisode(seriesId: String, episodeId: String) {
        prefs.edit().putString("lastep_$seriesId", episodeId).apply()
    }

    fun lastEpisode(seriesId: String): String? = prefs.getString("lastep_$seriesId", null)
}
