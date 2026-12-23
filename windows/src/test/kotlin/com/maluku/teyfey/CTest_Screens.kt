@file:OptIn(androidx.compose.ui.test.ExperimentalTestApi::class)
package com.maluku.teyfey

import androidx.compose.ui.graphics.toAwtImage
import androidx.compose.ui.test.*
import com.maluku.teyfey.data.*
import com.maluku.teyfey.ui.AppRoot
import com.maluku.teyfey.ui.TeyfeyTheme
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import javax.imageio.ImageIO

/** A robot that logs in and clicks through every screen, on a wide and a narrow (phone) screen. */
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
    private var nr = 0
    private fun ComposeUiTest.shot(name: String) {
        val dir = File(System.getProperty("teyfey.shots") ?: return).apply { mkdirs() }
        runCatching { ImageIO.write(onAllNodes(isRoot()).onFirst().captureToImage().toAwtImage(), "png", File(dir, "%02d-%s.png".format(nr++, name.filter { it.isLetterOrDigit() || it == '-' }))) }
    }

    @org.junit.Before fun fresh() { // each walk starts without anything watched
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
        icon("Instellingen"); await("Abonnement"); shot("$tag-instellingen"); icon("Terug")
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
