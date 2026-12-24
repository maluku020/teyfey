package com.maluku.teyfey

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.clickable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.PointerIcon
import androidx.compose.ui.input.pointer.pointerHoverIcon
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.foundation.Image
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.FrameWindowScope
import androidx.compose.ui.window.Window
import androidx.compose.ui.window.WindowPosition
import androidx.compose.ui.window.application
import androidx.compose.ui.window.rememberWindowState
import com.maluku.teyfey.ui.AppRoot
import com.maluku.teyfey.ui.KeyRouter
import com.maluku.teyfey.ui.TeyfeyTheme
import com.maluku.teyfey.ui.WindowCtl
import com.maluku.teyfey.ui.Z
import java.awt.Cursor

/**
 * Logbook in the home folder (~/Teyfey-logs/teyfey.log on the Mac, C:\Users\<naam>\Teyfey-logs on Windows):
 * everything the app prints, and the full error when it crashes. Kept below ~2 MB.
 */
private fun startLog() {
    runCatching {
        val dir = java.io.File(System.getProperty("user.home"), "Teyfey-logs").apply { mkdirs() }
        val f = java.io.File(dir, "teyfey.log")
        if (f.length() > 2_000_000) {
            val old = java.io.File(dir, "teyfey-oud.log")
            old.delete()
            f.renameTo(old)
        }
        // Older versions wrote whole links (with the login) in here: take those lines out.
        for (x in listOf(f, java.io.File(dir, "teyfey-oud.log"))) if (x.exists()) runCatching {
            val l = x.readLines(); val ok = l.filterNot { "://" in it }
            if (ok.size < l.size) x.writeText(ok.joinToString("\n", postfix = "\n"))
        }
        val out = java.io.PrintStream(java.io.FileOutputStream(f, true), true, "UTF-8")
        out.println()
        out.println("==== Teyfey start ${java.time.LocalDateTime.now()} · ${System.getProperty("os.name")} ${System.getProperty("os.version")} ${System.getProperty("os.arch")} · Java ${System.getProperty("java.version")}")
        System.setOut(out)
        System.setErr(out)
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            out.println("!!!! CRASH ${java.time.LocalDateTime.now()} in thread ${t.name}")
            runCatching { com.maluku.teyfey.data.ErrorLog.add("CRASH", e) }
            // Not printStackTrace: the message can hold a link with the login.
            var x: Throwable? = e; var n = 0
            while (x != null && n++ < 6) { out.println(x.javaClass.name + ": " + com.maluku.teyfey.data.ErrorLog.say(x, "")); x.stackTrace.forEach { out.println("\tat $it") }; x = x.cause }
            out.flush()
        }
        Runtime.getRuntime().addShutdownHook(Thread { out.println("==== Teyfey stop ${java.time.LocalDateTime.now()}"); out.flush() })
    }
}

fun main() {
    startLog()
    runApp()
}

/** After a crash: a message without login or links (the standard one shows everything). */
@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
private val crashMessage = androidx.compose.ui.window.WindowExceptionHandlerFactory { window ->
    androidx.compose.ui.window.WindowExceptionHandler { e ->
        java.awt.EventQueue.invokeLater {
            javax.swing.JOptionPane.showMessageDialog(window, com.maluku.teyfey.data.ErrorLog.say(e, "Onbekende fout"), "Teyfey is vastgelopen", javax.swing.JOptionPane.ERROR_MESSAGE)
            window.dispatchEvent(java.awt.event.WindowEvent(window, java.awt.event.WindowEvent.WINDOW_CLOSING))
        }
        throw e
    }
}

@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
private fun runApp() = application {
    androidx.compose.runtime.CompositionLocalProvider(androidx.compose.ui.window.LocalWindowExceptionHandlerFactory provides crashMessage) { MainWindow() }
}

@androidx.compose.runtime.Composable
private fun androidx.compose.ui.window.ApplicationScope.MainWindow() {
    val state = rememberWindowState(width = 1320.dp, height = 820.dp, position = WindowPosition(Alignment.Center))
    WindowCtl.state = state
    val close = {
        App.instance.playback.release()
        exitApplication()
    }
    Window(
        onCloseRequest = close,
        state = state,
        title = "Teyfey",
        icon = painterResource("icon.png"),
        // Windows: own title bar, so full screen works like a normal window (2nd monitor stays usable).
        // Mac: the normal macOS window with its own buttons and full screen.
        undecorated = !WindowCtl.isMac,
        resizable = true,
        onKeyEvent = { KeyRouter.onWindowKey(it) },
    ) {
        WindowCtl.window = window
        window.minimumSize = java.awt.Dimension(800, 500)
        TeyfeyTheme {
            Column(Modifier.fillMaxSize().background(Z.bg)) {
                if (!WindowCtl.isMac && !WindowCtl.isFullscreen) TitleBar(close)
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    AppRoot()
                    if (!WindowCtl.isMac && !WindowCtl.isFullscreen && !WindowCtl.isMaximized) ResizeGrip(Modifier.align(Alignment.BottomEnd))
                }
            }
        }
    }
}

@Composable
private fun FrameWindowScope.TitleBar(onClose: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().height(34.dp).background(Z.panel),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // Drag area: moves the window with the real mouse position, so it also works across monitors
        Row(
            Modifier.weight(1f).height(34.dp).pointerInput(Unit) {
                var startMouse = java.awt.Point()
                var startWin = java.awt.Point()
                detectDragGestures(
                    onDragStart = {
                        val w = WindowCtl.window
                        if (w != null && WindowCtl.isMaximized) {
                            // Dragging a maximized window: restore it under the mouse first
                            WindowCtl.toggleMaximize()
                            val m = java.awt.MouseInfo.getPointerInfo().location
                            w.setLocation(m.x - w.width / 2, m.y - 17)
                        }
                        startMouse = java.awt.MouseInfo.getPointerInfo().location
                        startWin = WindowCtl.window?.location ?: java.awt.Point()
                    },
                ) { change, _ ->
                    change.consume()
                    val m = java.awt.MouseInfo.getPointerInfo().location
                    WindowCtl.window?.setLocation(startWin.x + (m.x - startMouse.x), startWin.y + (m.y - startMouse.y))
                }
            }.pointerInput(Unit) { detectTapGestures(onDoubleTap = { WindowCtl.toggleMaximize() }) },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Spacer(Modifier.width(10.dp))
            Image(painterResource("icon.png"), null, Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text("Teyfey", color = Z.textDim, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
        BarButton("—", "Minimaliseren") { WindowCtl.minimize() }
        BarButton(if (WindowCtl.isMaximized) "❐" else "☐", "Maximaliseren") { WindowCtl.toggleMaximize() }
        BarButton("✕", "Sluiten", danger = true, onClick = onClose)
    }
}

@Composable
private fun BarButton(label: String, @Suppress("UNUSED_PARAMETER") hint: String, danger: Boolean = false, onClick: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val hovered by src.collectIsHoveredAsState()
    Box(
        Modifier.width(46.dp).height(34.dp)
            .background(if (hovered) (if (danger) Color(0xFFE81123) else Z.surfaceHi) else Color.Transparent)
            .hoverable(src)
            .clickable(interactionSource = src, indication = null, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = Z.text, fontSize = 14.sp)
    }
}

/** Drag the bottom-right corner to resize (the window has no Windows border). */
@Composable
private fun ResizeGrip(modifier: Modifier) {
    val density = LocalDensity.current.density
    Box(
        modifier.size(18.dp)
            .pointerHoverIcon(PointerIcon(Cursor(Cursor.SE_RESIZE_CURSOR)))
            .pointerInput(Unit) {
                detectDragGestures { change, drag ->
                    change.consume()
                    val w = WindowCtl.window ?: return@detectDragGestures
                    val nw = (w.width + drag.x / density).toInt().coerceAtLeast(w.minimumSize.width)
                    val nh = (w.height + drag.y / density).toInt().coerceAtLeast(w.minimumSize.height)
                    w.setSize(nw, nh)
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Text("◢", color = Z.textDim, fontSize = 11.sp)
    }
}
