@file:OptIn(androidx.compose.ui.test.ExperimentalTestApi::class)
package com.maluku.teyfey

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toAwtImage
import androidx.compose.ui.test.*
import androidx.compose.ui.unit.dp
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
    private var nr = 0
    private fun ComposeUiTest.shot(name: String) {
        val dir = File(System.getProperty("teyfey.shots") ?: return).apply { mkdirs() }
        runCatching { ImageIO.write(onAllNodes(isRoot()).onFirst().captureToImage().toAwtImage(), "png", File(dir, "%02d-%s.png".format(nr++, name.filter { it.isLetterOrDigit() || it == '-' }))) }
    }

    private fun walk(w: Int, h: Int, tag: String) = runComposeUiTest {
        mainClock.autoAdvance = false
        setContent { TeyfeyTheme { Box(Modifier.requiredSize(w.dp, h.dp)) { AppRoot() } } }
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
        tap("Films", true); await("Fast X"); step(1500); shot("$tag-films")
        icon("Zoeken"); onAllNodes(hasSetTextAction()).onFirst().performTextInput("vin diesel")
        await("Met Vin Diesel: 3"); await("Bloodshot"); await("Riddick"); shot("$tag-acteur")
        onAllNodes(hasSetTextAction()).onFirst().performTextReplacement("zzzzqq"); step(1000); assertFalse(has("Bloodshot"))
        onAllNodes(hasSetTextAction()).onFirst().performTextReplacement("riddick"); await("EN - Riddick"); tap("EN - Riddick")
        await("Een film"); await("★ 10"); assertFalse(has("★ 10.")); shot("$tag-filminfo")
        tap("Afspelen"); step(2000); shot("$tag-filmspeler"); Thread.sleep(3000); step(1000)
        icon("Terug"); await("Een film"); icon("Terug"); await("Films")
        // series: 2 episodes further, position must belong to the right one
        tap("Series", true); await("Testserie"); tap("Testserie"); await("Afspelen · S1 A1"); await("Seizoen 2"); shot("$tag-serie")
        tap("Afspelen · S1 A1"); step(2000); onAllNodes(hasText("Volgende aflevering")).onFirst().performClick(); step(2000)
        assertEquals("502", App.instance.vod.lastEpisode("1"))
        icon("Terug"); await("S1 A2"); icon("Terug")
        tap("Lege serie"); step(1500); shot("$tag-lege-serie"); icon("Terug")
        tap("Live TV", true); await("NPO 1 HD"); step(1000); shot("$tag-einde")
    }

    @Test fun a_wide() = walk(1320, 820, "breed")
    @Test fun b_phone() = walk(400, 860, "telefoon")
}
