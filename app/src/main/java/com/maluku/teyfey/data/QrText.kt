package com.maluku.teyfey.data

import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel

/** The test result as a QR code, to get it from the TV to a phone. Made on the device itself; nothing is sent. */
object QrText {
    /** More than this makes the blocks too small to scan from the couch. */
    private const val MAX_BYTES = 700

    /** Problems first, then as many errors as fit. */
    fun text(lines: List<Checkup.Line>, errors: List<String>): String {
        val out = StringBuilder("TEYFEY TEST")
        fun add(s: String): Boolean {
            if ((out.toString() + "\n" + s).toByteArray().size > MAX_BYTES) return false
            out.append('\n').append(s); return true
        }
        lines.filter { it.light == Checkup.Light.BAD }.forEach { add("FOUT " + it.text) }
        lines.filter { it.light == Checkup.Light.WARN }.forEach { add("LET OP " + it.text) }
        if (lines.isNotEmpty()) add("GOED: ${lines.count { it.light == Checkup.Light.OK }} van ${lines.size}")
        add("BOEKJE (${errors.size}):")
        for (e in errors) if (!add(e)) { add("..."); break }
        return out.toString()
    }

    /** true = black. */
    fun blocks(text: String): Array<BooleanArray> {
        val m = QRCodeWriter().encode(
            text, BarcodeFormat.QR_CODE, 0, 0,
            mapOf(EncodeHintType.CHARACTER_SET to "UTF-8", EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.L, EncodeHintType.MARGIN to 4),
        )
        return Array(m.height) { y -> BooleanArray(m.width) { x -> m[x, y] } }
    }
}
