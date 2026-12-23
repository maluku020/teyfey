package com.maluku.teyfey.data

/**
 * Notices trouble the player itself doesn't call an error: a picture that keeps stopping,
 * a device that is too slow, and silence. Writes it in the "foutenboekje" ([ErrorLog]).
 * All times in milliseconds.
 */
class PlayWatch(private val note: (String) -> Unit = { ErrorLog.add("Kijken", it) }) {
    /** For the note, e.g. "3840x2160, geluid ac3". Never the channel or a link. */
    @Volatile var detail = ""
    /** Pictures shown since the start (for the test robot). */
    @Volatile var shownTotal = 0L; private set

    private var quietUntil = 0L
    private var waitingSince = 0L
    private val stops = ArrayDeque<Long>()
    private var lost = 0L
    private var shown = 0L
    private var framesSince = 0L
    private var silentMs = 0L
    private var silenceNoted = false

    private fun say(what: String) = note(what + if (detail.isNotEmpty()) " ($detail)" else "")

    /** Another channel or film. */
    @Synchronized fun start(now: Long) {
        detail = ""; stops.clear(); waitingSince = 0; silentMs = 0; silenceNoted = false; shownTotal = 0
        calm(now, 10_000)
    }

    /** Loading is normal now: just started, jumped to another spot, or came back to the app. */
    @Synchronized fun calm(now: Long, ms: Long = 6_000) {
        quietUntil = maxOf(quietUntil, now + ms); waitingSince = 0
        lost = 0; shown = 0; framesSince = now
    }

    /** The picture stands still to load ([on]) or goes on again. */
    @Synchronized fun buffering(on: Boolean, now: Long) {
        if (on) {
            if (waitingSince == 0L && now >= quietUntil) waitingSince = now
            return
        }
        val since = waitingSince
        waitingSince = 0
        if (since == 0L || now - since < 300) return // too short to see
        if (now - since >= 10_000) say("beeld stond meer dan 10 seconden stil")
        stops.addLast(now)
        while (stops.isNotEmpty() && now - stops.first() > 300_000) stops.removeFirst()
        if (stops.size >= 3) { say("beeld hapert, 3 keer stilgevallen binnen 5 minuten"); stops.clear() }
    }

    /** Pictures [lostNow] (skipped) and [shownNow] since the last call. */
    @Synchronized fun frames(lostNow: Long, shownNow: Long, now: Long) {
        if (lostNow < 0 || shownNow < 0) return
        shownTotal += shownNow
        if (now < quietUntil) return
        lost += lostNow; shown += shownNow
        if (now - framesSince < 60_000) return
        if (lost + shown >= 600 && lost * 10 > lost + shown) say("beeld hapert, dit toestel kan het niet bijhouden")
        lost = 0; shown = 0; framesSince = now
    }

    /** Was there any sound in the last [ms]? Call only while the picture plays. */
    @Synchronized fun sound(heard: Boolean, ms: Long) {
        if (heard) { silentMs = 0; silenceNoted = false; return }
        silentMs += ms
        if (silentMs >= 60_000 && !silenceNoted) { silenceNoted = true; say("een minuut lang geen geluid") }
    }

    /** Something about the sound that is known right away. */
    @Synchronized fun noSound(why: String) { if (!silenceNoted) { silenceNoted = true; say(why) } }
}
