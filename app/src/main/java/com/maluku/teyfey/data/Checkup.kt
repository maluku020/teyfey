package com.maluku.teyfey.data

/** "Test alles" in Instellingen: checks everything from this device, with the real provider. */
object Checkup {
    enum class Light { OK, WARN, BAD }
    class Line(val light: Light, val text: String)

    /** [playing]: null = nothing is on, "" = plays fine, else the message on screen. Call from a background thread. */
    fun run(repo: Repository, vod: VodRepository, playing: String?, report: (Line) -> Unit) {
        val cfg = repo.config.value
        if (cfg == null) { report(Line(Light.BAD, "Je bent niet ingelogd")); return }

        fun check(name: String, bad: Light = Light.BAD, block: () -> Line) {
            val t = System.nanoTime()
            val line = try {
                block()
            } catch (e: Throwable) {
                ErrorLog.add("Test $name", e)
                Line(bad, "$name: " + ErrorLog.clean(e.message ?: e.javaClass.simpleName))
            }
            val sec = (System.nanoTime() - t) / 1_000_000_000.0
            report(if (sec >= 0.5) Line(line.light, line.text + " (%.1f sec)".format(java.util.Locale("nl", "NL"), sec)) else line)
        }

        if (cfg.type == SourceType.XTREAM) check("Inloggen") {
            val a = Xtream.account(cfg)
            val d = a.daysLeft()
            when {
                d != null && d < 0 -> Line(Light.BAD, "Je abonnement is verlopen")
                d != null && d <= 7 -> Line(Light.WARN, "Inloggen lukt. Abonnement stopt over $d ${if (d == 1L) "dag" else "dagen"}")
                else -> Line(Light.OK, "Inloggen lukt")
            }
        }
        check("Kanalen") {
            val n = repo.channels.value.size
            if (n == 0) Line(Light.BAD, "Geen kanalen. Druk op Kanalen vernieuwen") else Line(Light.OK, "$n kanalen")
        }
        check("TV-gids") {
            val now = System.currentTimeMillis()
            val n = repo.epg.value.values.count { it.liveAt(now) != null }
            if (n == 0) Line(Light.WARN, "TV-gids: nu geen programma's. Druk op TV-gids vernieuwen") else Line(Light.OK, "TV-gids: $n kanalen weten wat er nu is")
        }
        check("Beeld") {
            when {
                playing == null -> Line(Light.WARN, "Beeld: er staat nu niets aan")
                playing.isEmpty() -> Line(Light.OK, "Beeld speelt")
                else -> Line(Light.WARN, "Beeld: " + ErrorLog.clean(playing))
            }
        }
        if (cfg.type == SourceType.XTREAM) {
            check("Films") { Line(Light.OK, "Films: ${XtreamVod.movieCategories(cfg).size} groepen bij je aanbieder" + saved(vod.movies.value.items.size)) }
            check("Series") { Line(Light.OK, "Series: ${XtreamVod.seriesCategories(cfg).size} groepen bij je aanbieder" + saved(vod.series.value.items.size)) }
        }
        check("Acteurs") {
            val n = ActorData.find("vin diesel")?.works?.size ?: 0
            if (n < 20) Line(Light.BAD, "De acteurslijst in de app is stuk") else Line(Light.OK, "Acteurslijst in de app werkt")
        }
        check("Acteurs via internet", Light.WARN) { ActorSearch.ping(); Line(Light.OK, "Acteurs via internet werkt") }
        check("Geheugen") {
            val rt = Runtime.getRuntime()
            val free = (rt.maxMemory() - (rt.totalMemory() - rt.freeMemory())) / (1024 * 1024)
            if (free < 60) Line(Light.WARN, "Weinig geheugen vrij: $free MB. Sluit de app en open hem opnieuw") else Line(Light.OK, "Geheugen: $free MB vrij")
        }
    }

    private fun saved(n: Int) = if (n > 0) ", $n in de app" else ""
}
