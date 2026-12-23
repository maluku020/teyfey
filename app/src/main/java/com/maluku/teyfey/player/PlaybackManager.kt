package com.maluku.teyfey.player

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.cast.CastPlayer
import androidx.media3.cast.DefaultMediaItemConverter
import androidx.media3.cast.SessionAvailabilityListener
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import com.google.android.gms.cast.framework.CastContext
import com.maluku.teyfey.data.Channel
import com.maluku.teyfey.data.Net
import com.maluku.teyfey.data.PlayWatch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Jump back / forward in films and series. */
const val SEEK_STEP_MS = 10_000L

@OptIn(UnstableApi::class)
class PlaybackManager(private val ctx: Context) {

    private val main = Handler(Looper.getMainLooper())

    /** Loudest sound since the last look (0..32767), or -1 when no plain sound came by. */
    @Volatile private var loudest = -1

    /** Notices stuttering and silence for the "foutenboekje". */
    val watch = PlayWatch()
    private fun clock() = android.os.SystemClock.elapsedRealtime()

    val exo: ExoPlayer = buildExo()

    private val castContext: CastContext? = try {
        @Suppress("DEPRECATION")
        CastContext.getSharedInstance(ctx)
    } catch (e: Exception) {
        null // No Google Play services (some TV boxes) -> no casting
    }
    // ⏪ / ⏩ in films and series: both 10 seconds (also while casting).
    val castPlayer: CastPlayer? = castContext?.let { CastPlayer(it, DefaultMediaItemConverter(), SEEK_STEP_MS, SEEK_STEP_MS) }
    val castSupported get() = castPlayer != null

    private val _current = MutableStateFlow<Channel?>(null)
    val current: StateFlow<Channel?> = _current

    private val _media = MutableStateFlow<Playable?>(null)
    val media: StateFlow<Playable?> = _media

    /** Increments when a film/episode plays to the end. */
    private val _ended = MutableStateFlow(0)
    val ended: StateFlow<Int> = _ended

    private val _casting = MutableStateFlow(false)
    val casting: StateFlow<Boolean> = _casting

    private val _castDevice = MutableStateFlow<String?>(null)
    val castDevice: StateFlow<String?> = _castDevice

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error

    private val _buffering = MutableStateFlow(false)
    val buffering: StateFlow<Boolean> = _buffering

    private var retries = 0
    /** App not on screen: then never start playing by ourselves. */
    private var background = false

    init {
        exo.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                _buffering.value = state == Player.STATE_BUFFERING
                watch.buffering(state == Player.STATE_BUFFERING && exo.playWhenReady, clock())
                if (state == Player.STATE_READY) {
                    retries = 0
                    _error.value = null
                }
                if (state == Player.STATE_ENDED) {
                    if (_media.value?.live == true) {
                        // A live stream should never "end": reconnect.
                        reconnectLater(500)
                    } else {
                        _ended.value++
                    }
                }
            }

            override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
                if (reason == Player.DISCONTINUITY_REASON_SEEK) watch.calm(clock())
            }

            override fun onTracksChanged(tracks: androidx.media3.common.Tracks) {
                val sound = tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
                if (tracks.groups.none { it.type == C.TRACK_TYPE_VIDEO }) return
                fun name(g: androidx.media3.common.Tracks.Group) = g.getTrackFormat(0).sampleMimeType?.substringAfter('/') ?: "?"
                when {
                    sound.isEmpty() -> watch.noSound("deze zender of film heeft geen geluidsspoor")
                    sound.none { it.isSupported } -> watch.noSound("dit toestel kan het geluid niet afspelen: ${name(sound[0])}")
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                    exo.seekToDefaultPosition()
                    exo.prepare()
                    return
                }
                // What the provider answered (HTTP code), if it answered at all.
                var cause: Throwable? = error
                while (cause != null && cause !is androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException) cause = cause.cause
                val http = (cause as? androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException)?.responseCode
                if (http == 404 || retries >= 4)
                    com.maluku.teyfey.data.ErrorLog.add("Afspelen", http?.let { "code $it" } ?: error.errorCodeName)
                val what = if (_media.value?.live == false) "Deze film of aflevering" else "Dit kanaal"
                when {
                    // Not there: retrying doesn't help.
                    http == 404 ->
                        _error.value = "$what bestaat niet (meer) bij je aanbieder (code 404)."
                    // Try again first: right after zapping the provider often still counts the
                    // previous channel for a few seconds and refuses (403/509) until then.
                    retries < 4 -> {
                        retries++
                        _error.value = "Verbinding herstellen… ($retries)"
                        reconnectLater(1500L * retries)
                    }
                    // Still refused: often "too many screens at the same time".
                    http == 401 || http == 403 || http == 429 || http == 458 || http == 509 ->
                        _error.value = "Je aanbieder weigert (code $http). Misschien kijk je al op een ander scherm " +
                            "(te veel schermen tegelijk). Stop dat scherm en probeer opnieuw."
                    else -> _error.value = "$what speelt nu niet af (${http?.let { "code $it" } ?: error.errorCodeName})."
                }
            }
        })

        main.postDelayed(object : Runnable {
            private var lastShown = 0
            private var lastLost = 0
            override fun run() {
                main.postDelayed(this, 5_000)
                val c = exo.videoDecoderCounters
                c?.ensureUpdated()
                val shown = c?.renderedOutputBufferCount ?: 0
                val lost = c?.droppedBufferCount ?: 0
                val loud = loudest
                loudest = -1
                if (exo.isPlaying && !_casting.value) {
                    val v = exo.videoFormat
                    val a = exo.audioFormat
                    watch.detail = listOfNotNull(
                        v?.let { "${it.width}x${it.height} ${it.sampleMimeType?.substringAfter('/').orEmpty()}".trim() },
                        a?.let { "geluid ${it.sampleMimeType?.substringAfter('/')} ${it.channelCount} kanalen" },
                    ).joinToString(", ")
                    // (The counters start again at 0 with every new picture stream.)
                    if (shown >= lastShown && lost >= lastLost) watch.frames((lost - lastLost).toLong(), (shown - lastShown).toLong(), clock())
                    // -1 = the TV decodes the sound itself: then we can't hear it.
                    if (loud >= 0) watch.sound(loud > 30, 5_000)
                }
                lastShown = shown
                lastLost = lost
            }
        }, 5_000)

        castPlayer?.setSessionAvailabilityListener(object : SessionAvailabilityListener {
            override fun onCastSessionAvailable() {
                _casting.value = true
                _castDevice.value = castContext?.sessionManager?.currentCastSession?.castDevice?.friendlyName
                val pos = exo.currentPosition
                exo.stop()
                _media.value?.let { load(castPlayer, it, if (it.live) 0 else pos) }
            }

            override fun onCastSessionUnavailable() {
                _casting.value = false
                _castDevice.value = null
                val pos = runCatching { castPlayer.currentPosition }.getOrDefault(0L)
                _media.value?.let { load(exo, it, if (it.live) 0 else pos, play = !background) }
            }
        })
        if (castPlayer?.isCastSessionAvailable == true) {
            _casting.value = true
            _castDevice.value = castContext?.sessionManager?.currentCastSession?.castDevice?.friendlyName
        }
    }

    private fun buildExo(): ExoPlayer {
        val http = DefaultHttpDataSource.Factory()
            .setUserAgent(Net.USER_AGENT)
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(12_000)
            .setReadTimeoutMs(20_000)
            .setKeepPostFor302Redirects(true)

        // IPTV-friendly TS settings: start on the first keyframe that arrives -> faster zapping.
        val extractors = DefaultExtractorsFactory()
            .setTsExtractorFlags(
                DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or
                    DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS
            )

        // Start fast (1s), but keep a healthy buffer while watching to avoid stutter.
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                // Live IPTV arrives in real time, so the only real cushion is a bit of delay at the start.
                // Wait ~2.5 s before playing (and 6 s after a hiccup) so short server stalls don't show the spinner.
                /* minBufferMs = */ 30_000,
                /* maxBufferMs = */ 60_000,
                /* bufferForPlaybackMs = */ 3_000,
                /* bufferForPlaybackAfterRebufferMs = */ 10_000,
            )
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()

        // Prefer the FFmpeg audio decoder: it turns Dolby (AC3/E-AC3) and DTS into normal PCM sound,
        // instead of passing it to a TV that may stay silent.
        val renderers = object : DefaultRenderersFactory(ctx) {
            // Listens along (without changing anything) to know whether there really is sound.
            override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioTrackPlaybackParams: Boolean): AudioSink =
                DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .setAudioProcessors(arrayOf(TeeAudioProcessor(Ear())))
                    .build()
        }
            .setEnableDecoderFallback(true)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)

        return ExoPlayer.Builder(ctx, renderers)
            .setMediaSourceFactory(DefaultMediaSourceFactory(http, extractors))
            .setLoadControl(loadControl)
            .setSeekBackIncrementMs(SEEK_STEP_MS)
            .setSeekForwardIncrementMs(SEEK_STEP_MS)
            .build()
            .apply {
                setWakeMode(C.WAKE_MODE_NETWORK)
                playWhenReady = true
            }
    }

    private inner class Ear : TeeAudioProcessor.AudioBufferSink {
        private var pcm16 = true
        override fun flush(sampleRateHz: Int, channelCount: Int, encoding: Int) { pcm16 = encoding == C.ENCODING_PCM_16BIT }
        override fun handleBuffer(buffer: java.nio.ByteBuffer) {
            if (!pcm16) return
            val b = buffer.duplicate().order(java.nio.ByteOrder.nativeOrder())
            var max = maxOf(loudest, 0)
            var i = b.position()
            while (i + 1 < b.limit()) { max = maxOf(max, kotlin.math.abs(b.getShort(i).toInt())); i += 14 } // a part is enough
            loudest = max
        }
    }

    /**
     * Preferred languages for films/series. [subs] = null means subtitles off.
     * Audio "orig" keeps the film's own default track.
     */
    fun applyLanguages(audio: String, subs: String?) {
        val b = exo.trackSelectionParameters.buildUpon()
            .setPreferredAudioMimeTypes()
            .setMaxAudioChannelCount(Int.MAX_VALUE)
        if (audio == "orig") b.setPreferredAudioLanguages() else b.setPreferredAudioLanguages(audio, "en")
        if (subs == null) {
            b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        } else {
            b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                .setPreferredTextLanguages(subs)
                .setSelectUndeterminedTextLanguage(true)
        }
        exo.trackSelectionParameters = b.build()
    }

    /**
     * Live TV: forget the film language choice and pick the normal stereo sound.
     * TV channels often carry an extra Dolby 5.1 track (or an English track) that is
     * silent outside special programmes; choosing that one gave channels without sound.
     */
    fun useLiveTracks() = liveTrackSettings()

    private fun liveTrackSettings() {
        exo.trackSelectionParameters = exo.trackSelectionParameters.buildUpon()
            .setPreferredAudioLanguages()
            .setPreferredAudioMimeTypes(
                MimeTypes.AUDIO_MPEG_L2, MimeTypes.AUDIO_MPEG, MimeTypes.AUDIO_AAC,
                MimeTypes.AUDIO_AC3, MimeTypes.AUDIO_E_AC3,
            )
            .setMaxAudioChannelCount(2)
            .setPreferredTextLanguages()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            .build()
    }

    /** The player that should currently be shown / controlled. */
    val activePlayer: Player get() = if (_casting.value && castPlayer != null) castPlayer else exo

    fun play(channel: Channel) {
        val p = Playable(channel.id, channel.url, channel.name, channel.logo, live = true)
        if (_media.value?.url == p.url && activePlayer.playbackState != Player.STATE_IDLE) {
            _current.value = channel
            activePlayer.play()
            return
        }
        _current.value = channel
        liveTrackSettings()
        start(p, 0)
    }

    /** Films / episodes: starts at [startMs]. */
    fun playVod(p: Playable, startMs: Long = 0) {
        _current.value = null
        start(p, startMs)
    }

    private fun start(p: Playable, startMs: Long) {
        _media.value = p
        _error.value = null
        retries = 0
        watch.start(clock())
        load(activePlayer, p, startMs)
    }

    /** Only when the same video is still wanted: after zapping, the old retry must not restart the new channel. */
    private fun reconnectLater(delayMs: Long) {
        val p = _media.value ?: return
        main.postDelayed({ if (_media.value === p) reconnect() }, delayMs)
    }

    private fun reconnect() {
        val p = _media.value ?: return
        if (_casting.value) return
        // Not on screen: [resumeLocal] starts it again later. (Before, the sound could suddenly
        // start while the app was closed or the screen was off.)
        if (background) return
        // A paused film stays paused after the connection is restored.
        load(exo, p, if (p.live) 0 else exo.currentPosition, play = p.live || exo.playWhenReady)
    }

    private fun load(player: Player, p: Playable, startMs: Long, play: Boolean = true) {
        val isCast = player === castPlayer
        // The Chromecast receiver can't play a raw live .ts stream, but Xtream servers
        // give every live channel as HLS (.m3u8) too: send that one when casting.
        val url = if (isCast && p.live && p.url.contains("/live/") && p.url.substringBefore('?').endsWith(".ts", ignoreCase = true))
            p.url.substringBefore('?').dropLast(3) + ".m3u8" + p.url.substringAfter('?', "").let { if (it.isEmpty()) "" else "?$it" }
        else p.url
        val ext = url.substringAfterLast('.', "").substringBefore('?').lowercase()
        val mime = when {
            url.contains(".m3u8", ignoreCase = true) -> MimeTypes.APPLICATION_M3U8
            !isCast -> null // let ExoPlayer detect it
            p.live -> MimeTypes.VIDEO_MP2T
            ext == "mkv" -> MimeTypes.VIDEO_MATROSKA
            ext == "ts" -> MimeTypes.VIDEO_MP2T
            ext == "webm" -> MimeTypes.VIDEO_WEBM
            else -> MimeTypes.VIDEO_MP4
        }
        val meta = MediaMetadata.Builder()
            .setTitle(p.title)
            .setArtworkUri(p.image?.let { runCatching { Uri.parse(it) }.getOrNull() })
            .build()
        val builder = MediaItem.Builder()
            .setUri(url)
            .setMimeType(mime)
            .setMediaMetadata(meta)
        if (p.live) {
            builder.setLiveConfiguration(MediaItem.LiveConfiguration.Builder().setTargetOffsetMs(4_000).build())
        }
        val item = builder.build()
        if (p.live || startMs <= 0) player.setMediaItem(item) else player.setMediaItem(item, startMs)
        player.prepare()
        player.playWhenReady = play
    }

    fun setMuted(muted: Boolean) {
        exo.volume = if (muted) 0f else 1f
    }

    fun pauseLocal() {
        background = true
        if (!_casting.value) exo.pause()
    }

    fun resumeLocal() {
        background = false
        watch.calm(clock())
        val p = _media.value ?: return
        if (_casting.value) return
        val lost = exo.playbackState == Player.STATE_IDLE // connection broke in the meantime
        if (!p.live) {
            // Films stay paused when you come back.
            if (lost) load(exo, p, exo.currentPosition, play = false)
            return
        }
        if (lost || exo.playbackState == Player.STATE_ENDED) load(exo, p, 0) else exo.play()
    }

    fun stop() {
        exo.stop()
        _current.value = null
        _media.value = null
    }
}

data class Playable(
    val key: String,
    val url: String,
    val title: String,
    val image: String?,
    val live: Boolean,
)
