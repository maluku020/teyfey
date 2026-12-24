package com.maluku.teyfey

import com.maluku.teyfey.data.*
import com.maluku.teyfey.ui.countryCode
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** The part without screens: login, lists, guide, saving. */
class ATest_Data {
    private val cfg = PlaylistConfig(SourceType.XTREAM, server = FakeProvider.url + "/", user = "jan", pass = "p&ss#1")
    @After fun reset() { FakeProvider.trouble.clear(); FakeProvider.films = 400 }
    private fun fails(block: suspend () -> Unit): String {
        try { runBlocking { block() } } catch (e: Exception) { return e.message ?: e.toString() }
        fail("had moeten mislukken"); return ""
    }

    @Test fun login() {
        assertEquals(5L, Xtream.account(cfg).daysLeft())
        assertTrue(fails { Xtream.account(cfg.copy(pass = "fout")) }.contains("Inloggen mislukt"))
        FakeProvider.trouble["/player_api.php"] = "html"
        assertTrue(fails { Xtream.account(cfg) }.contains("Inloggen mislukt"))
        FakeProvider.trouble["/player_api.php"] = "empty"
        assertTrue(fails { Xtream.account(cfg) }.contains("Inloggen mislukt"))
    }

    @Test fun daysLeft() {
        fun d(ms: Long) = AccountInfo("Active", System.currentTimeMillis() + ms, 1, 0, false, null).daysLeft()!!
        assertTrue(d(-60_000) < 0); assertTrue(d(-3_600_000L * 30) < 0); assertEquals(7L, d(7 * 86_400_000L))
    }

    @Test fun channelsAndGuide() = runBlocking {
        val r = Repository()
        r.refreshPlaylist(cfg); r.saveConfig(cfg); r.refreshEpg()
        val c = r.channels.value
        assertEquals(7, c.size)
        assertTrue(c[0].url, c[0].url.endsWith("/live/jan/p%26ss%231/1.ts"))
        val now = System.currentTimeMillis()
        fun on(i: Int) = r.epg.value[c[i].id]?.liveAt(now)?.title
        assertTrue(on(0)!!.startsWith("NPO 1")); assertTrue(on(1)!!.startsWith("RTL 4"))
        // Every alphabet gets its own guide, not each other's.
        assertTrue(on(2)!!.startsWith("الجزيرة")); assertTrue(on(3)!!.startsWith("العربية")); assertTrue(on(4)!!.startsWith("Первый"))
        assertNull(on(5))
        // Saved and read back the same
        val again = Repository(); again.start()
        assertEquals(c, again.channels.value); assertEquals(r.epg.value[c[0].id]!!.size, again.epg.value[c[0].id]!!.size)
        assertEquals("p&ss#1", again.config.value!!.pass)
        val past = r.catchup(c[0]); assertEquals(60, past.size); assertEquals("Gemist 1", past[0].title)
        assertTrue(r.catchupUrl(c[0], past[0]).contains("/timeshift/jan/p%26ss%231/52/"))
        // Provider down: the old channels stay
        FakeProvider.trouble["get_live_streams"] = "500"
        assertTrue(fails { r.refreshPlaylist(cfg) }.contains("500")); assertEquals(7, r.channels.value.size)
        FakeProvider.trouble["get_live_streams"] = "object"
        fails { r.refreshPlaylist(cfg) }; assertEquals(7, r.channels.value.size)
        FakeProvider.trouble["/xmltv.php"] = "html"
        val before = r.epg.value.size
        runCatching { r.refreshEpg() }; assertEquals("gids blijft staan bij onzin", before, r.epg.value.size)
    }

    @Test fun films() = runBlocking {
        val r = Repository(); r.refreshPlaylist(cfg); r.saveConfig(cfg)
        val v = VodRepository(r)
        v.load(VodKind.MOVIES, true)
        assertEquals(400, v.movies.value.items.size)
        for (t in listOf("500", "empty", "html", "object", "half")) {
            FakeProvider.trouble["get_vod_streams"] = t
            Prefs.get("teyfey_vod").edit().putLong("time_MOVIES_${cfg.server}_${cfg.user}", 1).apply() // = old
            v.load(VodKind.MOVIES)
            assertEquals("bij $t", 400, v.movies.value.items.size)
            assertTrue(v.loading.value.isEmpty())
        }
        FakeProvider.trouble.clear()
        // New start: the saved list
        val v2 = VodRepository(r); FakeProvider.trouble["get_vod_streams"] = "500"
        v2.load(VodKind.MOVIES); assertEquals(v.movies.value.items, v2.movies.value.items)
        FakeProvider.trouble.clear()
        assertEquals("2020", v.movieInfo("1000").year)
        v.load(VodKind.SERIES, true)
        assertEquals("2020", v.series.value.items[0].year)
        val s = v.seriesInfo("1"); assertEquals(listOf(2, 1), s.seasons.values.map { it.size })
        assertTrue(v.seriesInfo("2").seasons.isEmpty())
        // Other login: never the films of the old one
        val other = cfg.copy(user = "piet"); r.saveConfig(other)
        FakeProvider.trouble["get_vod_streams"] = "500"
        fails { v.load(VodKind.MOVIES) }; assertEquals(0, v.movies.value.items.size)
        r.saveConfig(cfg)
    }

    @Test fun positions() {
        val v = VodRepository(Repository())
        v.savePosition("t1", 50_000, 100_000); assertEquals(50_000, v.position("t1")); assertFalse(v.watched("t1"))
        v.savePosition("t1", 98_000, 100_000); assertEquals(0, v.position("t1")); assertTrue(v.watched("t1"))
        v.savePosition("t1", 0, 1); assertFalse(v.watched("t1"))
    }

    @Test fun m3u() = runBlocking {
        val m = PlaylistConfig(SourceType.M3U, m3uUrl = FakeProvider.url + "/list.m3u")
        val r = Repository(); r.refreshPlaylist(m)
        assertEquals(listOf("NPO 1", "NPO 2", "NPO 2"), r.channels.value.map { it.name })
        assertEquals(3, r.channels.value.map { it.id }.toSet().size)
        FakeProvider.trouble["/list.m3u"] = "html"
        assertTrue(fails { r.refreshPlaylist(m) }.contains("Geen kanalen"))
    }

    @Test fun names() {
        for (n in listOf("NL | NPO 1 HD", "16K | NPO 1ᵁᴴᴰ", "NPO1.nl", "NPO 1", "UK: NPO 1")) assertEquals(n, "npo1", normalizeName(n))
        assertEquals("show", normalizeName("Show")); assertEquals("trtcocuk", normalizeName("TR | TRT Çocuk")); assertEquals("kanald", normalizeName("KANAL D"))
        assertEquals("", normalizeName("|||"))
        assertEquals("10", shortRating("10.0")); assertEquals("7.3", shortRating("7.345")); assertEquals("8", shortRating("8"))
        assertEquals("2020", yearIn("12/05/2020")); assertNull(yearIn("onbekend")); assertNull(yearIn(null))
        assertEquals("NL", countryCode("NL | Sport")); assertNull(countryCode("Nederland HD")); assertNull(countryCode(""))
    }

    @Test fun actors() {
        val lib = listOf("NL | Fast X (2023)", "EN - Riddick (2013)", "The Matrix (1999)").mapIndexed { i, n -> VodItem("$i", n, null, "", null) }
        assertEquals(setOf("0", "1"), ActorSearch.quick("vin die", lib)!!.items.map { it.id }.toSet())
        assertNull(ActorSearch.quick("asdf qwer", lib))
    }

    @Test fun timeZones() {
        val old = java.util.TimeZone.getDefault(); val lang = java.util.Locale.getDefault()
        try {
            for (z in listOf("Europe/Amsterdam", "America/Los_Angeles", "Pacific/Auckland", "Asia/Kolkata", "UTC")) for (l in listOf("nl", "tr", "ar")) {
                java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone(z)); java.util.Locale.setDefault(java.util.Locale(l))
                // The provider's clock counts for Gemist, not the clock of this device. (Also around the change to summer time.)
                for ((iso, want) in listOf("2026-03-29T00:30:00Z" to "2026-03-29:01-30", "2026-03-29T01:30:00Z" to "2026-03-29:03-30", "2026-07-01T22:15:00Z" to "2026-07-02:00-15")) {
                    val s = java.time.Instant.parse(iso).toEpochMilli()
                    assertTrue("$z $l $iso", Xtream.catchupUrl(cfg, "1", Program(s, s + 3_600_000, "x", null), "Europe/Amsterdam").endsWith("/62/$want/1.ts"))
                }
                assertEquals(1_798_045_200_000L, EpgParser.parseTime("20261223160000 +0100").let { it - it % 1000 } + (1_798_045_200_000L - java.time.Instant.parse("2026-12-23T15:00:00Z").toEpochMilli()))
                assertEquals("npo1", normalizeName("NL | NPO 1 HD")); assertEquals("trtcocuk", normalizeName("TRT ÇOCUK"))
                val now = System.currentTimeMillis()
                assertEquals(3L, AccountInfo("A", now + 3 * 86_400_000L, 1, 0, false, null).daysLeft(now))
            }
        } finally { java.util.TimeZone.setDefault(old); java.util.Locale.setDefault(lang) }
    }

    @Test fun errorBookHasNoSecrets() {
        val f = File(AppDirs.data, "proefboekje.txt"); f.delete(); ErrorLog.open(f)
        ErrorLog.add("Laden", java.io.IOException("Unable to resolve host \"line.geheim.tv\": http://line.geheim.tv:80/live/pietje7/w8woord/1.ts"))
        ErrorLog.add("Laden", java.net.ConnectException("Failed to connect to line.geheim.tv/12.34.56.78:80"))
        repeat(3) { ErrorLog.add("Afspelen", "code 404") }
        repeat(100) { ErrorLog.add("Vol", "nummer $it") }; ErrorLog.add("Afspelen", "code 500")
        val all = f.readText() + ErrorLog.show()
        for (x in listOf("geheim", "pietje7", "w8woord", "12.34")) assertFalse("$x in $all", x in all)
        assertEquals(40, ErrorLog.show().size); assertTrue(ErrorLog.show()[0].contains("code 500"))
        ErrorLog.open(f); assertEquals(40, ErrorLog.show().size); ErrorLog.clear(); assertTrue(ErrorLog.show().isEmpty())
    }

    @Test fun loginNeverLeaks() {
        val f = File(AppDirs.data, "proefboekje2.txt"); ErrorLog.open(f); ErrorLog.clear()
        // Written down by an older version, before the login was known
        ErrorLog.add("Oud", "fout bij Pieter77 met Sterk&Geheim/9"); assertTrue("Pieter77" in f.readText())
        val c = PlaylistConfig(SourceType.XTREAM, server = "http://kastje:8080", user = "Pieter77", pass = "Sterk&Geheim/9")
        ErrorLog.hide(c)
        val bad = listOf("Pieter77", "pieter77", "Sterk", "Geheim/9", "Geheim%2F9", "kastje", "geheimtv", "2a02", "10.0.0.1", "ander1")
        fun safe(s: String) { for (b in bad) assertFalse("$b in $s", b in s) }
        safe(f.readText())
        val json = """{"user_info":{"username":"Pieter77","password":"Sterk&Geheim\/9"}}"""
        for (m in listOf(
            json, "De server gaf geen lijst: $json", "Value $json of type org.json.JSONObject cannot be converted", "[$json]", "username=ander1&password=ander1", "Sterk%26Geheim%2F9", "Sterk&Geheim\\/9",
            "Unable to resolve host \"kastje\": No address", "kastje: nodename nor servname provided", "Failed to connect to kastje/10.0.0.1:8080", "Failed to connect to iptv.geheimtv.nl/[2a02:a45::1]:8080",
            "Hostname iptv.geheimtv.nl not verified: DN: CN=*.geheimtv.nl subjectAltNames: [*.geheimtv.nl, geheimtv.nl]", "fout...iptv.geheimtv.nl",
            "Sterk&amp;Geheim/9", "Sterk\\u0026Geheim/9", "no scheme was found for kastje...",
            "iptv.geheimtv.nl;x", "https:\\/\\/iptv.geheimtv.nl\\/live", "<html>Pieter77</html>",
        )) { safe(ErrorLog.clean(m)); ErrorLog.add("Test", java.io.IOException(m)); safe(ErrorLog.say(java.io.IOException(m), "x")) }
        safe(f.readText()); safe(ErrorLog.show().joinToString())
        // Useful texts stay as they are
        for (m in listOf("Server gaf fout 500", "No route to host (Repository.kt:12)", "Use JsonReader.setLenient", "begin with '{' at 1", "java.lang.String cannot be cast (Repository.kt:12)", "Laden mislukt. Controleer je gegevens en internet.", "Kijken: beeld hapert (3840x2160 hevc, 4.5 Mbps) 3x")) assertEquals(m, ErrorLog.clean(m))
        // Login inside an M3U link
        ErrorLog.hide(PlaylistConfig(SourceType.M3U, m3uUrl = "http://lijst:80/get.php?username=Kees123&password=q%26w45678&type=m3u_plus"))
        for (m in listOf("Kees123", "q&w45678", "q%26w45678", "lijst:80")) assertFalse(m in ErrorLog.clean("a $m b"))
        ErrorLog.hide(PlaylistConfig(SourceType.M3U, m3uUrl = "http://lijst2.nl/playlist/Truus88/mijn pas woord/m3u_plus", epgUrl = "http://ab:zz@gids2/x"))
        for (m in listOf("Truus88", "mijn pas woord", "http://lijst2.nl/playlist/Truus88/mijn pas woord/m3u_plus", "ab en zz")) for (b in listOf("Truus88", "pas woord", "ab ", "zz")) assertFalse(b in ErrorLog.clean("1 $m 2"))
        assertEquals("lijst2.nl:80", ErrorLog.serverOf("http://Truus88:pas@lijst2.nl:80/playlist/Truus88/pas")); assertEquals("los", ErrorLog.serverOf("los/a/b"))
        val once = ErrorLog.clean("password=ander1 en Truus88 op x.gids2.nl"); assertEquals(once, ErrorLog.clean(once))
        // The whole way: provider answers with the login
        val real = PlaylistConfig(SourceType.XTREAM, server = FakeProvider.url, user = "jan", pass = "p&ss#1"); ErrorLog.hide(real)
        FakeProvider.trouble["get_vod_categories"] = "login"; FakeProvider.trouble["get_series_categories"] = "login"
        try {
            for (k in listOf({ XtreamVod.movieCategories(real) }, { XtreamVod.seriesCategories(real) })) {
                val e = runCatching { k() }.exceptionOrNull()!!
                ErrorLog.add("Films laden", e)
                for (s in listOf(e.message!!, ErrorLog.say(e, ""), f.readText())) for (b in listOf("p&ss#1", "p&", "\"jan", "mijnserver")) assertFalse("$b in $s", b in s)
            }
        } finally { FakeProvider.trouble.clear(); ErrorLog.clear() }
    }

    @Test fun programWithoutProperTitle() {
        FakeProvider.trouble["get_simple_data_table"] = "titles"
        try {
            val l = Xtream.catchupPrograms(PlaylistConfig(SourceType.XTREAM, server = FakeProvider.url, user = "jan", pass = "p&ss#1"), "1")
            assertEquals(3, l.size); for (p in l) { assertEquals("Geen titel", p.title); assertNull(p.desc) }
        } finally { FakeProvider.trouble.clear() }
    }

    @Test fun qrCodeCanBeRead() {
        val lines = listOf(Checkup.Line(Checkup.Light.OK, "Kanalen"), Checkup.Line(Checkup.Light.BAD, "Geen geluid é"))
        for (n in listOf(0, 1, 40)) {
            val t = QrText.text(lines, List(n) { "23 dec 04:${10 + it} · Kijken: beeld hapert, dit toestel kan het niet bijhouden (3840x2160 hevc) ${it}x" })
            assertTrue(t.toByteArray().size <= 700); assertTrue(t.contains("FOUT Geen geluid é")); assertTrue(t.contains("BOEKJE ($n)"))
            val b = QrText.blocks(t); val k = 4; val w = b.size * k
            val px = IntArray(w * w) { if (b[it / w / k][it % w / k]) 0xFF000000.toInt() else -1 }
            val bmp = com.google.zxing.BinaryBitmap(com.google.zxing.common.HybridBinarizer(com.google.zxing.RGBLuminanceSource(w, w, px)))
            assertEquals(t, com.google.zxing.qrcode.QRCodeReader().decode(bmp).text)
        }
    }

    @Test fun noticesStutterAndSilence() {
        val n = ArrayList<String>(); val w = PlayWatch { n += it }
        fun stop(at: Long, ms: Long) { w.buffering(true, at); w.buffering(false, at + ms) }
        w.start(0); stop(1_000, 5_000); repeat(3) { stop(20_000L + it, 100) }; assertTrue("gewoon laden is geen fout: $n", n.isEmpty())
        stop(30_000, 900); stop(60_000, 900); assertTrue(n.isEmpty()); stop(90_000, 900); assertEquals(1, n.size); assertTrue(n[0].contains("hapert"))
        n.clear(); stop(100_000, 900); stop(500_000, 900); stop(900_000, 900); assertTrue("ver uit elkaar telt niet", n.isEmpty())
        stop(1_000_000, 11_000); assertTrue(n.single().contains("10 seconden"))
        // Jumping in a film is not stuttering
        n.clear(); w.start(0); for (i in 1..5) { w.calm(i * 20_000L); stop(i * 20_000L + 100, 2_000) }; assertTrue(n.isEmpty())
        // Too slow
        w.start(0); for (t in 1..30) w.frames(2, 123, t * 5_000L); assertTrue(n.isEmpty())
        w.detail = "3840x2160"; for (t in 31..60) w.frames(60, 65, t * 5_000L); assertTrue(n[0], n[0].contains("bijhouden (3840x2160)"))
        // Silence: once, and only after a minute in a row
        n.clear(); w.start(0); repeat(11) { w.sound(false, 5_000) }; w.sound(true, 5_000); repeat(11) { w.sound(false, 5_000) }; assertTrue(n.isEmpty())
        repeat(100) { w.sound(false, 5_000) }; assertEquals(1, n.size); assertTrue(n[0].contains("geen geluid"))
    }

    @Test fun settingsSurvive() {
        val p = Prefs.get("proef"); p.edit().putString("a", "é=:#\\ x\n").putStringSet("s", setOf("x:1")).apply()
        val f = File(AppDirs.data, "proef.properties"); assertTrue(f.exists()); assertFalse(File(f.path + ".tmp").exists())
        val q = java.util.Properties().apply { f.inputStream().use { load(it) } }
        assertEquals("é=:#\\ x\n", q.getProperty("a"))
    }
}
