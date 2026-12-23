package com.maluku.teyfey.data

import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * "Foutenboekje": keeps the last errors, only on this device. Nothing is ever sent.
 * Links are cut out, because they contain the login of the provider.
 */
object ErrorLog {
    private const val MAX = 40
    private class Line(var count: Int, var last: Long, val text: String)
    private val lines = ArrayList<Line>()
    private var file: File? = null

    @Synchronized fun open(f: File) {
        file = f
        lines.clear()
        runCatching {
            if (f.exists()) f.readLines().forEach { l ->
                val p = l.split('\t', limit = 3)
                if (p.size == 3) lines += Line(p[0].toInt(), p[1].toLong(), p[2])
            }
        }
    }

    fun add(where: String, e: Throwable) {
        if (e is kotlinx.coroutines.CancellationException) return // just switched to another screen
        val at = e.stackTrace.firstOrNull { it.className.startsWith("com.maluku") }?.let { " (${it.fileName}:${it.lineNumber})" }.orEmpty()
        add(where, "${e.javaClass.simpleName}: ${e.message.orEmpty()}$at")
    }

    @Synchronized fun add(where: String, what: String) {
        val text = clean("$where: $what")
        val same = lines.firstOrNull { it.text == text }
        if (same != null) { same.count++; same.last = System.currentTimeMillis(); lines.remove(same); lines += same }
        else lines += Line(1, System.currentTimeMillis(), text)
        while (lines.size > MAX) lines.removeAt(0)
        save()
    }

    /** No links, server names, tabs or endless texts. */
    fun clean(s: String): String = s
        .replace(Regex("""[A-Za-z][A-Za-z0-9+.-]*://\S+"""), "[link]")
        .replace(Regex("""(?<![\w.])(?:[\w-]+\.)+[A-Za-z]{2,}(?:/[\w.:-]+)?(?=[\s":,)]|$)""")) { m -> if (m.value.endsWith(".kt") || m.value.startsWith("com.maluku")) m.value else "[server]" }
        .replace(Regex("""\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b"""), "[server]")
        .replace(Regex("""\s+"""), " ").trim().take(240)

    /** Newest first. */
    @Synchronized fun show(): List<String> {
        val f = SimpleDateFormat("d MMM HH:mm", Locale("nl", "NL"))
        return lines.reversed().map { "${f.format(Date(it.last))} · ${it.text}" + if (it.count > 1) "  (${it.count}x)" else "" }
    }

    @Synchronized fun clear() { lines.clear(); save() }

    private fun save() {
        val f = file ?: return
        runCatching { f.writeText(lines.joinToString("\n") { "${it.count}\t${it.last}\t${it.text}" }) }
    }
}
