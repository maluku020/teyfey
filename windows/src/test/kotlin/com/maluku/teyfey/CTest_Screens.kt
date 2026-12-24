@file:OptIn(androidx.compose.ui.test.ExperimentalTestApi::class)
package com.maluku.teyfey

import androidx.compose.ui.graphics.toAwtImage
import androidx.compose.ui.test.*
import org.junit.FixMethodOrder
import org.junit.runners.MethodSorters
import com.maluku.teyfey.data.*
import com.maluku.teyfey.ui.AppRoot
import com.maluku.teyfey.ui.TeyfeyTheme
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import javax.imageio.ImageIO

/** A robot that logs in and clicks through every screen, on a wide and a narrow (phone) screen. */
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class CTest_Screens {
    private fun ComposeUiTest.step(ms: Long = 300) { mainClock.advanceTimeBy(ms); Thread.sleep(40) }
    private fun ComposeUiTest.has(t: String) = onAllNodes(hasText(t, substring = true)).fetchSemanticsNodes().isNotEmpty()
    private fun ComposeUiTest.await(t: String, sec: Int = 20) {
        val end = System.currentTimeMillis() + sec * 1000
        while (!has(t)) { if (System.currentTimeMillis() > end) { shot("FOUT-$t"); fail("niet gezien: $t") }; step() }
    }
    private fun ComposeUiTest.tap(t: String, exact: Boolean = false) {
        await(t); onAllNodes(if (exact) hasText(t) else hasText(t, substring = true)).onFirst().performClick(); step()
    }
    private fun ComposeUiTest.icon(d: String) { onAllNodes(hasContentDescription(d)).onFirst().performClick(); step() }
    /** Choose another category when the wanted item isn't in the one shown first. */
    private fun ComposeUiTest.list(first: String, all: String, wanted: String) {
        val end = System.currentTimeMillis() + 5_000
        while (!has(wanted) && System.currentTimeMillis() < end) step()
        if (!has(wanted)) { onAllNodes(hasText(first, substring = true)).onFirst().performClick(); step(800); tap(all, true); await(wanted) }
    }
    /** Presses something that may be below the edge of the screen. (performScrollTo hangs while the test clock stands still.) */
    private fun ComposeUiTest.press(t: String) {
        await(t); onAllNodes(hasText(t, substring = true) and hasClickAction()).onFirst().performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick); step()
    }
    private var nr = 0
    private fun ComposeUiTest.shot(name: String) {
        val dir = File(System.getProperty("teyfey.shots") ?: return).apply { mkdirs() }
        runCatching { ImageIO.write(onAllNodes(isRoot()).onFirst().captureToImage().toAwtImage(), "png", File(dir, "%02d-%s.png".format(nr++, name.filter { it.isLetterOrDigit() || it == '-' }))) }
    }

    private val WRONG = Regex("""\b(null|NaN|undefined|Infinity)\b|Invalid Date|Exception|\[\]""")
    private fun ComposeUiTest.lookForNonsense(where: String) {
        val texts = onAllNodes(SemanticsMatcher("tekst") { androidx.compose.ui.semantics.SemanticsProperties.Text in it.config }).fetchSemanticsNodes()
            .flatMap { it.config[androidx.compose.ui.semantics.SemanticsProperties.Text] }.map { it.text }
        texts.firstOrNull { WRONG.containsMatchIn(it) }?.let { shot("ONZIN"); fail("onzin in beeld bij $where: $it") }
    }
    @Test fun a0_detectorWorks() { assertTrue(WRONG.containsMatchIn("Jaar null")); assertTrue(WRONG.containsMatchIn("NaN%")); assertFalse(WRONG.containsMatchIn("Nullify (2020)")) }

    /** Everything the provider sends is broken in random ways; nothing may crash or show nonsense. */
    @Test fun c_chaos() {
        val actions = listOf("/player_api.php", "get_live_categories", "get_live_streams", "get_vod_categories", "get_vod_streams", "get_series_categories", "get_series", "get_vod_info", "get_series_info", "get_simple_data_table", "/xmltv.php")
        val kinds = listOf("holes", "holes", "holes", "holes", "500", "empty", "html", "object", "half", "")
        val repo = App.instance.repo; val vod = App.instance.vod
        for (seed in 1..14) {
            println("chaos ronde $seed"); val r = java.util.Random(seed.toLong()); FakeProvider.seed = seed
            // First a login that works, with all the rest broken.
            FakeProvider.trouble.clear(); actions.drop(1).forEach { a -> kinds[r.nextInt(kinds.size)].let { if (it.isNotEmpty()) FakeProvider.trouble[a] = it } }
            val cfg = PlaylistConfig(SourceType.XTREAM, server = FakeProvider.url, user = "chaos$seed", pass = "p&ss#1")
            kotlinx.coroutines.runBlocking {
                runCatching { repo.refreshPlaylist(cfg) }; repo.saveConfig(cfg); runCatching { repo.refreshEpg() }
                for (k in VodKind.entries) runCatching { vod.load(k, true) }
            }
            val w = if (seed % 2 == 0) 400 else 1320
            runSkikoComposeUiTest(androidx.compose.ui.geometry.Size(w.toFloat(), 860f)) {
                mainClock.autoAdvance = false
                setContent { TeyfeyTheme { AppRoot() } }
                fun look(x: String) { println("  $seed: $x"); repeat(4) { step(400) }; lookForNonsense("ronde $seed, $x") }
                fun open(x: String) { onAllNodes(hasText(x)).fetchSemanticsNodes().firstOrNull() ?: return; onAllNodes(hasText(x)).onFirst().performClick(); look(x) }
                look("live"); icon("TV-gids"); look("gids"); icon("Terug"); icon("Instellingen"); look("instellingen"); icon("Terug")
                open("Gemist"); repo.channels.value.firstOrNull { it.archiveDays > 0 }?.let { open(it.name); if (has("Terugkijken ·")) icon("Terug") }
                open("Films"); vod.movies.value.items.maxByOrNull { it.added }?.let { open(it.name) }; if (!has("Films")) icon("Terug")
                step(); open("Series"); vod.series.value.items.firstOrNull()?.let { open(it.name) }; if (!has("Films")) icon("Terug")
                step(); open("Live TV")
            }
        }
        FakeProvider.trouble.clear()
    }

    @Test fun d_otherSideOfTheWorld() {
        val z = java.util.TimeZone.getDefault(); val l = java.util.Locale.getDefault()
        try {
            java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("Pacific/Auckland")); java.util.Locale.setDefault(java.util.Locale("tr", "TR"))
            kotlinx.coroutines.runBlocking { val c = PlaylistConfig(SourceType.XTREAM, server = FakeProvider.url, user = "jan", pass = "p&ss#1"); App.instance.repo.refreshPlaylist(c); App.instance.repo.saveConfig(c); App.instance.repo.refreshEpg() }
            walk(1320, 820, "nieuwzeeland")
        } finally { java.util.TimeZone.setDefault(z); java.util.Locale.setDefault(l) }
    }

    @org.junit.Before fun fresh() {
        FakeProvider.trouble.clear()
        ActorSearch.endpoint = FakeProvider.url + "/sparql" // each walk starts without anything watched
        File(AppDirs.data, "teyfey_vod.properties").delete()
        if (App.instance.repo.config.value != null) App.instance.vod.run { for (k in listOf("e:501", "e:502", "m:1001")) savePosition(k, 0, 1) }
    }

    private fun walk(w: Int, h: Int, tag: String) = runSkikoComposeUiTest(androidx.compose.ui.geometry.Size(w.toFloat(), h.toFloat())) {
        mainClock.autoAdvance = false
        setContent { TeyfeyTheme { AppRoot() } }
        val repo = App.instance.repo
        step(1000)
        if (repo.config.value == null) {
            await("Log in bij"); shot("$tag-login")
            tap("Inloggen"); await("Vul alle velden in")
            val f = onAllNodes(hasSetTextAction())
            f[0].performTextInput(FakeProvider.url); f[1].performTextInput("jan"); f[2].performTextInput("fout"); step()
            tap("Inloggen"); await("Inloggen mislukt"); shot("$tag-login-fout")
            f[2].performTextReplacement("p&ss#1"); step(); tap("Inloggen")
        }
        await("NPO 1 HD"); await("show"); shot("$tag-live")
        // full screen and back
        icon("Volledig scherm"); step(1000); shot("$tag-groot"); icon("Terug"); await("Live TV")
        // channel search
        icon("Zoeken"); onAllNodes(hasSetTextAction()).onFirst().performTextInput("bbc"); step(); await("BBC One"); assertFalse(has("RTL 4")); icon("Zoeken")
        // guide
        icon("TV-gids"); await("TV-gids"); await("NPO 1 show"); shot("$tag-gids"); icon("Terug")
        // settings
        icon("Instellingen"); await("Abonnement"); shot("$tag-instellingen")
        press("Test alles"); await("Geen fouten"); assertTrue(has("Inloggen lukt")); assertTrue(has("7 kanalen")); assertFalse(has("🔴"))
        press("Toon als QR-code"); await("Scan met de camera"); press("Sluiten"); assertFalse(has("Scan met de camera")); press("Foutenboekje"); step(); assertTrue(has("Uitslag kopiëren"))
        // The provider sends the login back: not on screen, not in the book
        FakeProvider.trouble["get_vod_categories"] = "login"; press("Test alles"); await("geen categorieën terug"); await("1 fout")
        for (s in listOf("p&ss", "\"jan\"", "mijnserver")) assertFalse(s, has(s))
        FakeProvider.trouble.clear(); press("Foutenboekje"); step(); press("Foutenboekje"); await("Foutenboekje kopiëren")
        for (s in listOf("p&ss", "\"jan\"", "mijnserver")) assertFalse(s, has(s))
        icon("Terug")
        // catch-up
        tap("Gemist", true); await("NPO 1 HD"); assertFalse(has("BBC One")); shot("$tag-gemist")
        tap("NPO 1 HD"); await("Gemist 1"); await("Gisteren"); shot("$tag-terugkijken"); icon("Terug")
        // films
        tap("Films", true); list("Verder kijken", "Alle films", "Fast X"); step(1500); shot("$tag-films")
        icon("Zoeken"); onAllNodes(hasSetTextAction()).onFirst().performTextInput("vin diesel")
        await("Met Vin Diesel: 3"); await("Bloodshot"); await("Riddick"); shot("$tag-acteur")
        onAllNodes(hasSetTextAction()).onFirst().performTextReplacement("zzzzqq"); step(1000); assertFalse(has("Bloodshot"))
        onAllNodes(hasSetTextAction()).onFirst().performTextReplacement("riddick"); await("EN - Riddick"); tap("EN - Riddick")
        await("Een film"); await("★ 10"); assertFalse(has("★ 10.")); shot("$tag-filminfo")
        tap("Afspelen"); step(2000); shot("$tag-filmspeler"); Thread.sleep(3000); step(1000)
        icon("Terug"); await("Een film"); icon("Terug")
        // Back in the list: the search is still there.
        await("EN - Riddick"); assertEquals(1, onAllNodes(hasSetTextAction() and hasText("riddick")).fetchSemanticsNodes().size)
        icon("Zoeken"); await("Fast X"); shot("$tag-films-terug")
        // series: 2 episodes further, position must belong to the right one
        tap("Series", true); list("Verder kijken", "Alle series", "Lege serie"); shot("$tag-series"); await("Testserie"); tap("Testserie"); await("Seizoen 2"); App.instance.vod.setLastEpisode("1", "501"); App.instance.vod.savePosition("e:501", 0, 1); await("S1 A1"); shot("$tag-serie")
        tap("S1 A1"); step(2000); onAllNodes(hasText("Volgende aflevering")).onFirst().performClick(); step(2000)
        assertEquals("502", App.instance.vod.lastEpisode("1"))
        icon("Terug"); await("S1 A2"); step(500); shot("$tag-serie-verder"); icon("Terug")
        tap("Lege serie"); await("nog geen afleveringen"); shot("$tag-lege-serie"); icon("Terug")
        tap("Live TV", true); await("NPO 1 HD"); step(1000); shot("$tag-einde")
    }

    @Test fun a_wide() = walk(1320, 820, "breed")
    @Test fun b_phone() = walk(400, 860, "telefoon")
}
