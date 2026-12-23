package com.maluku.teyfey.player

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asComposeImageBitmap
import com.maluku.teyfey.data.Channel
import com.maluku.teyfey.data.Net
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import org.jetbrains.skia.Bitmap
import org.jetbrains.skia.ColorAlphaType
import org.jetbrains.skia.ImageInfo
import uk.co.caprica.vlcj.factory.MediaPlayerFactory
import uk.co.caprica.vlcj.factory.discovery.NativeDiscovery
import uk.co.caprica.vlcj.player.base.MediaPlayer
import uk.co.caprica.vlcj.player.base.MediaPlayerEventAdapter
import uk.co.caprica.vlcj.player.embedded.EmbeddedMediaPlayer
import uk.co.caprica.vlcj.player.embedded.videosurface.CallbackVideoSurface
import uk.co.caprica.vlcj.player.embedded.videosurface.VideoSurfaceAdapters
import uk.co.caprica.vlcj.player.embedded.videosurface.callback.BufferFormat
import uk.co.caprica.vlcj.player.embedded.videosurface.callback.BufferFormatCallback
import uk.co.caprica.vlcj.player.embedded.videosurface.callback.RenderCallback
import uk.co.caprica.vlcj.player.embedded.videosurface.callback.format.RV32BufferFormat
import java.nio.ByteBuffer

data class Playable(
    val key: String,
    val url: String,
    val title: String,
    val image: String?,
    val live: Boolean,
)

data class Track(val id: Int, val name: String)

/**
 * One VLC player for the whole app. Video frames are copied into a Compose
 * [ImageBitmap] ([frame]) so menus and info can be drawn on top of the video.
 */
class PlaybackManager {

    private val scope = CoroutineScope(Dispatchers.Default)

    /** False when VLC is not installed on this PC. */
    val vlcAvailable: Boolean = runCatching { NativeDiscovery().discover() }.getOrDefault(false)

    private val factory: MediaPlayerFactory? =
        if (vlcAvailable) runCatching {
            MediaPlayerFactory("--no-video-title-show", "--quiet", "--network-caching=1500")
        }.getOrNull() else null

    private val vlc: EmbeddedMediaPlayer? = factory?.mediaPlayers()?.newEmbeddedMediaPlayer()

    /** True once the app is closing and VLC has been cleaned up. */
    @Volatile private var released = false

    /** Load, stop and clean-up never run at the same time. */
    private val lock = Any()

    /**
     * Null after [release]: when the window closes, the film screen still says "stop" a moment
     * later, and calling VLC after it was cleaned up crashed the whole app.
     */
    private val player: EmbeddedMediaPlayer? get() = if (released) null else vlc

    /** Notices stuttering and silence for the "foutenboekje". */
    val watch = com.maluku.teyfey.data.PlayWatch()
    private fun clock() = System.nanoTime() / 1_000_000

    /** The latest video frame, drawn by VideoView. */
    var frame by mutableStateOf<ImageBitmap?>(null)
        private set

    private var info: ImageInfo? = null
    private var bitmaps: Array<Bitmap?> = arrayOfNulls(2)
    private val composeFrames: Array<ImageBitmap?> = arrayOfNulls(2)
    private var flip = 0
    private var bytes: ByteArray = ByteArray(0)

    private val _current = MutableStateFlow<Channel?>(null)
    val current: StateFlow<Channel?> = _current

    private val _media = MutableStateFlow<Playable?>(null)
    val media: StateFlow<Playable?> = _media

    private val _ended = MutableStateFlow(0)
    val ended: StateFlow<Int> = _ended

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error

    private val _buffering = MutableStateFlow(false)
    val buffering: StateFlow<Boolean> = _buffering

    private val _playing = MutableStateFlow(false)
    val playing: StateFlow<Boolean> = _playing

    /** No Chromecast on Windows: kept so the shared screens compile unchanged. */
    val casting: StateFlow<Boolean> = MutableStateFlow(false)
    val castDevice: StateFlow<String?> = MutableStateFlow(null)

    private var retries = 0
    private var startPosMs = 0L
    /** Last playing position of a film/episode, for picking up again after a hiccup. */
    @Volatile private var lastTimeMs = 0L
    @Volatile private var lengthMs = 0L
    private var earlyEnds = 0
    private var earlyEndPos = -10_000L
    /** Wanted subtitle language for films/series ("nl", "en", …) or null = off. */
    private var subPref: String? = null
    /** Wanted audio language ("en", "nl", …) or "orig". */
    private var audioPref: String = "orig"
    /** Name of the subtitle track the viewer picked by hand (kept after a reconnect). */
    private var manualSub: String? = null
    /** True once the subtitle track has been chosen for the current video. */
    private var subsChosen = false

    init {
        player?.videoSurface()?.set(
            CallbackVideoSurface(
                object : BufferFormatCallback {
                    override fun getBufferFormat(sourceWidth: Int, sourceHeight: Int): BufferFormat {
                        // 4K/UHD channels: let VLC scale to max 1920x1080. Copying 4K frames
                        // into the app 50x per second made the picture stutter.
                        var w = sourceWidth
                        var h = sourceHeight
                        if (w > 1920 || h > 1080) {
                            val f = minOf(1920.0 / w, 1080.0 / h)
                            w = ((w * f).toInt() / 2) * 2
                            h = ((h * f).toInt() / 2) * 2
                        }
                        info = ImageInfo.makeN32(w, h, ColorAlphaType.OPAQUE)
                        bitmaps = arrayOfNulls(2)
                        return RV32BufferFormat(w, h)
                    }

                    override fun allocatedBuffers(buffers: Array<out ByteBuffer>) {
                        bytes = ByteArray(buffers[0].limit())
                    }
                },
                object : RenderCallback {
                    override fun display(mediaPlayer: MediaPlayer, nativeBuffers: Array<out ByteBuffer>, bufferFormat: BufferFormat) {
                        val i = info ?: return
                        val buf = nativeBuffers[0]
                        if (bytes.size != buf.limit()) bytes = ByteArray(buf.limit())
                        buf.get(bytes)
                        buf.rewind()
                        // Re-use two pictures in turn instead of making a new one for every frame.
                        flip = 1 - flip
                        val slot = bitmaps[flip] ?: Bitmap().also { bm ->
                            bm.allocPixels(i)
                            bitmaps[flip] = bm
                            composeFrames[flip] = bm.asComposeImageBitmap()
                        }
                        slot.installPixels(bytes)
                        frame = composeFrames[flip]
                    }
                },
                true,
                VideoSurfaceAdapters.getVideoSurfaceAdapter(),
            )
        )

        player?.events()?.addMediaPlayerEventListener(object : MediaPlayerEventAdapter() {
            override fun playing(mediaPlayer: MediaPlayer) {
                _playing.value = true
                _buffering.value = false
                _error.value = null
                retries = 0
                // Never call back into VLC from inside a VLC event (that can freeze the player):
                // do it a moment later on our own thread.
                scope.launch {
                    for (wait in longArrayOf(50, 400)) {
                        delay(wait)
                        if (!released) runCatching { if (mediaPlayer.audio().isMute != wantMuted) mediaPlayer.audio().isMute = wantMuted }
                    }
                }
                if (!subsChosen && _media.value?.live == false) chooseSubtitles()
            }

            override fun timeChanged(mediaPlayer: MediaPlayer, newTime: Long) {
                if (newTime > 0) lastTimeMs = newTime
            }

            override fun paused(mediaPlayer: MediaPlayer) {
                _playing.value = false
            }

            override fun buffering(mediaPlayer: MediaPlayer, newCache: Float) {
                _buffering.value = newCache < 100f
                watch.buffering(newCache < 100f, clock())
            }

            override fun finished(mediaPlayer: MediaPlayer) {
                _playing.value = false
                val m = _media.value
                when {
                    m?.live == true -> reconnect(500)
                    // A film that "ends" more than 2 minutes before its real end lost its
                    // connection: pick up where it was instead of jumping to the next episode.
                    // Only while it keeps getting further: a file that really is shorter than
                    // VLC thinks would otherwise reconnect for ever.
                    lengthMs > 0 && lastTimeMs in 1 until lengthMs - 120_000 &&
                        earlyEnds < 3 && lastTimeMs > earlyEndPos + 5_000 -> {
                        earlyEnds++
                        earlyEndPos = lastTimeMs
                        _error.value = "Verbinding herstellen…"
                        reconnect(1500L * earlyEnds)
                    }
                    else -> _ended.value++
                }
            }

            override fun lengthChanged(mediaPlayer: MediaPlayer, newLength: Long) {
                if (newLength > 0) lengthMs = newLength
            }

            override fun error(mediaPlayer: MediaPlayer) {
                _playing.value = false
                if (retries < 4) {
                    retries++
                    _error.value = "Verbinding herstellen… ($retries)"
                    reconnect(1500L * retries)
                } else {
                    com.maluku.teyfey.data.ErrorLog.add("Afspelen", "speelt niet af na 4 pogingen")
                    _error.value = if (_media.value?.live == true) "Dit kanaal speelt nu niet af." else "Deze video speelt niet af."
                }
            }
        })

        // Every 5 seconds: how many pictures were lost, and did any sound come out?
        scope.launch {
            var before: LongArray? = null
            var video: Playable? = null
            while (true) {
                delay(5_000)
                val now = runCatching {
                    synchronized(lock) {
                        player?.media()?.info()?.statistics()?.let {
                            longArrayOf(it.picturesDisplayed().toLong(), it.picturesLost().toLong(), it.audioBuffersPlayed().toLong(), it.decodedAudio().toLong())
                        }
                    }
                }.getOrNull()
                val b = before
                if (now != null && b != null && video === _media.value && _playing.value && (0..3).all { now[it] >= b[it] }) {
                    info?.let { watch.detail = "beeld ${it.width}x${it.height}" }
                    watch.frames(now[1] - b[1], now[0] - b[0], clock())
                    watch.sound(now[2] > b[2], 5_000)
                }
                before = now
                video = _media.value
            }
        }
    }

    // ------------------------------------------------------------------ playback

    fun play(channel: Channel) {
        val p = Playable(channel.id, channel.url, channel.name, channel.logo, live = true)
        _current.value = channel
        if (_media.value?.url == p.url && player?.status()?.isPlaying == true) return
        start(p, 0)
    }

    fun playVod(p: Playable, startMs: Long = 0, audioLang: String = "orig", subLang: String? = "nl") {
        _current.value = null
        langOptions = buildList {
            if (audioLang != "orig") add(":audio-language=$audioLang,en")
        }
        subPref = subLang
        audioPref = audioLang
        manualSub = null
        start(p, startMs)
    }

    private var langOptions: List<String> = emptyList()

    private fun start(p: Playable, startMs: Long) {
        _media.value = p
        _error.value = null
        retries = 0
        startPosMs = startMs
        lengthMs = 0L
        earlyEnds = 0
        earlyEndPos = -10_000L
        watch.start(clock())
        load(p, startMs)
    }

    private fun load(p: Playable, startMs: Long) = synchronized(lock) {
        if (!released) loadNow(p, startMs)
    }

    private fun loadNow(p: Playable, startMs: Long) {
        val mp = player ?: run {
            _error.value = VlcLocations.diagnosis()
            return
        }
        frame = null
        subsChosen = false
        lastTimeMs = startMs
        _buffering.value = true
        val opts = ArrayList<String>()
        opts += ":http-user-agent=${Net.USER_AGENT}"
        opts += ":http-reconnect"
        opts += if (p.live) ":network-caching=4000" else ":network-caching=6000"  // bigger cushion = fewer spinners
        if (!p.live) {
            opts += langOptions
            if (startMs > 0) opts += ":start-time=${startMs / 1000}"
        }
        mp.media().play(p.url, *opts.toTypedArray())
    }

    private fun reconnect(delayMs: Long) {
        val p = _media.value ?: return
        // Use the last position VLC reported: asking VLC now (after an error, inside its
        // event) gives 0 and can freeze it, so films restarted from the beginning.
        val pos = if (p.live) 0L else lastTimeMs
        scope.launch {
            delay(delayMs)
            if (_media.value === p) load(p, pos)
        }
    }

    // ------------------------------------------------------------------ controls (films/series)

    fun togglePause() {
        watch.calm(clock())
        player?.controls()?.pause()
    }

    fun position(): Long = player?.status()?.time() ?: lastTimeMs   // (last known one while closing)
    fun duration(): Long = player?.status()?.length() ?: lengthMs

    fun seekTo(ms: Long) {
        watch.calm(clock())
        player?.controls()?.setTime(ms.coerceAtLeast(0))
    }

    fun skip(deltaMs: Long) = seekTo(position() + deltaMs)

    fun audioTracks(): List<Track> =
        player?.audio()?.trackDescriptions()?.filter { it.id() >= 0 }?.map { Track(it.id(), it.description()) }.orEmpty()

    fun audioTrack(): Int = player?.audio()?.track() ?: -1
    fun setAudioTrack(id: Int) {
        player?.audio()?.setTrack(id)
    }

    /** Subtitle tracks: "Uit" first, normal tracks next, "forced" tracks (only foreign bits) last. */
    fun subtitleTracks(): List<Track> {
        val all = player?.subpictures()?.trackDescriptions().orEmpty()
        val off = Track(-1, "Uit")
        val real = all.filter { it.id() >= 0 }.map { Track(it.id(), niceSubName(it.description())) }
        return listOf(off) + real.filterNot { isForced(it.name) } + real.filter { isForced(it.name) }
    }

    fun subtitleTrack(): Int = player?.subpictures()?.track() ?: -1
    fun setSubtitleTrack(id: Int) {
        val mp = player ?: return
        manualSub = if (id < 0) "" else mp.subpictures().trackDescriptions().firstOrNull { it.id() == id }?.description()
        subsChosen = true
        mp.subpictures().setTrack(id)
    }

    /**
     * Picks the subtitle track ourselves, like the Android app does. VLC on its own
     * often picks a "forced" track, which only shows text for short foreign bits,
     * so it looks like subtitles don't work.
     */
    private fun chooseSubtitles() {
        val mp = player ?: return
        val video = _media.value
        // Tracks of an .mkv are sometimes only known a moment after "playing".
        scope.launch {
            var tracks = emptyList<uk.co.caprica.vlcj.player.base.TrackDescription>()
            for (i in 0 until 10) {
                // Zapped or closed in the meantime: don't touch the next video.
                if (released || _media.value !== video) return@launch
                tracks = mp.subpictures().trackDescriptions().filter { it.id() >= 0 }
                if (tracks.isNotEmpty()) break
                delay(300)
            }
            if (subsChosen || released || _media.value !== video) return@launch
            subsChosen = true
            // Audio: VLC's own language match misses tracks without a language tag.
            if (audioPref != "orig") {
                val aw = langWords(audioPref)
                val cur = mp.audio().track()
                val audios = mp.audio().trackDescriptions().filter { it.id() >= 0 }
                val curName = audios.firstOrNull { it.id() == cur }?.description()?.lowercase().orEmpty()
                if (aw.none { it in curName }) {
                    audios.firstOrNull { t -> aw.any { it in t.description().lowercase() } }?.let { mp.audio().setTrack(it.id()) }
                }
            }
            val manual = manualSub
            val pick: Int = when {
                manual == "" -> -1
                manual != null -> tracks.firstOrNull { it.description() == manual }?.id() ?: -1
                subPref == null -> -1
                else -> {
                    val words = langWords(subPref!!)
                    val matches = tracks.filter { t -> words.any { w -> t.description().lowercase().contains(w) } }
                    (matches.firstOrNull { !isForced(it.description()) } ?: matches.firstOrNull())?.id() ?: -1
                }
            }
            mp.subpictures().setTrack(pick)
        }
    }

    private fun isForced(name: String): Boolean {
        val n = name.lowercase()
        return "forced" in n || "geforceerd" in n
    }

    private fun niceSubName(name: String): String =
        if (isForced(name)) "$name  (alleen bij vreemde taal)" else name

    /** Words that appear in VLC's track name for a language, e.g. "Nederlands - [Dutch]". */
    private fun langWords(code: String): List<String> = when (code) {
        "nl" -> listOf("dutch", "nederlands", "[nl]", "[nld]", "[dut]", "flemish", "vlaams")
        "en" -> listOf("english", "engels", "[en]", "[eng]")
        "tr" -> listOf("turkish", "türkçe", "turkce", "turks", "[tr]", "[tur]")
        "de" -> listOf("german", "deutsch", "duits", "[de]", "[ger]", "[deu]")
        "fr" -> listOf("french", "français", "francais", "frans", "[fr]", "[fre]", "[fra]")
        "ar" -> listOf("arabic", "arabisch", "العربية", "[ar]", "[ara]")
        else -> listOf("[$code]", code)
    }

    fun volume(): Int = player?.audio()?.volume() ?: 100
    fun setVolume(v: Int) {
        player?.audio()?.setVolume(v.coerceIn(0, 150))
    }

    /** Remembered so it can be set again after zapping (VLC forgets it with a new stream). */
    private var wantMuted = false

    fun setMuted(muted: Boolean) {
        wantMuted = muted
        player?.audio()?.isMute = muted
    }

    fun stop() {
        synchronized(lock) { player?.controls()?.stop() }
        _current.value = null
        _media.value = null
        _playing.value = false
        frame = null
    }

    /** Clean up VLC when the app closes. Nothing may talk to VLC after this. */
    fun release() = synchronized(lock) {
        if (released) return@synchronized
        released = true
        _media.value = null // no reconnecting any more
        scope.cancel()
        runCatching { vlc?.controls()?.stop() }
        runCatching { vlc?.release() }
        runCatching { factory?.release() }
    }
}
