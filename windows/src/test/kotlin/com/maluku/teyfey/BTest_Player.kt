package com.maluku.teyfey

import com.maluku.teyfey.data.Channel
import com.maluku.teyfey.player.Playable
import com.maluku.teyfey.player.PlaybackManager
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

/** Real playing with VLC. */
class BTest_Player {
    private val u = FakeProvider.url
    private fun ch(i: Int) = Channel("x:$i", i, "K$i", null, "g", "$u/live/jan/x/$i.ts", null)
    private fun waitFor(what: String, sec: Int = 25, ok: () -> Boolean) {
        val end = System.currentTimeMillis() + sec * 1000
        while (!ok()) { if (System.currentTimeMillis() > end) fail("wachtte te lang op: $what"); Thread.sleep(50) }
    }

    @Test fun playZapFilmAndClose() {
        val p = PlaybackManager()
        assumeTrue("VLC niet gevonden", p.vlcAvailable)
        p.play(ch(1)); waitFor("live beeld") { p.frame != null && p.playing.value }
        waitFor("telt de beelden", 25) { p.watch.shownTotal > 0 }
        // Zap away from a dead channel: the old retry must not disturb the new one.
        p.play(ch(7)); waitFor("fout bij dode zender") { p.error.value != null }
        p.play(ch(2)); waitFor("beeld na zappen") { p.frame != null && p.playing.value }
        val before = FakeProvider.hits["/live/jan/x/2.ts"] ?: 0
        Thread.sleep(4000)
        assertEquals("zender 2 niet opnieuw gestart", before, FakeProvider.hits["/live/jan/x/2.ts"] ?: 0)
        repeat(12) { p.play(ch(1 + it % 6)); Thread.sleep(150) }
        waitFor("beeld na snel zappen") { p.frame != null && p.playing.value }
        // Film: starts where you were, seeks, pauses.
        val film = Playable("m:1", "$u/movie/jan/x/1.mkv", "Film", null, live = false)
        p.playVod(film, startMs = 20_000, audioLang = "en", subLang = "en")
        waitFor("film speelt") { p.playing.value && p.position() > 0 && p.duration() > 0 }
        assertTrue("begint op 20 s, was ${p.position()}", p.position() in 15_000..27_000)
        p.seekTo(40_000); waitFor("spoelen") { p.position() in 36_000..48_000 }
        p.togglePause(); waitFor("pauze") { !p.playing.value }
        p.togglePause(); waitFor("verder") { p.playing.value }
        val e = p.ended.value; p.seekTo(p.duration() - 2_000); waitFor("einde") { p.ended.value == e + 1 }
        p.playVod(film.copy(key = "m:2")); waitFor("tweede film") { p.playing.value && p.position() > 0 }
        // Closing the app while a film plays: this order crashed the Mac version.
        p.release()
        assertTrue(p.position() > 0)
        p.stop(); p.release(); p.togglePause(); p.setMuted(true); p.play(ch(1)); p.volume(); p.subtitleTracks()
        Thread.sleep(1500)
    }

    @Test fun closeAtAnyMoment() {
        repeat(8) { i ->
            val p = PlaybackManager()
            assumeTrue(p.vlcAvailable)
            if (i % 2 == 0) p.play(ch(1)) else p.playVod(Playable("m:$i", "$u/movie/jan/x/1.mkv", "F", null, false), 5_000, "en", "en")
            Thread.sleep(i * 120L)
            p.release(); p.stop()
        }
        Thread.sleep(1000)
    }
}
