package com.maluku.teyfey.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maluku.teyfey.App
import com.maluku.teyfey.data.Checkup
import com.maluku.teyfey.data.ErrorLog
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Instellingen: "Test alles" + foutenboekje. */
@Composable
fun CheckupSection() {
    val app = App.instance
    val scope = rememberCoroutineScope()
    val clip = LocalClipboardManager.current
    var lines by remember { mutableStateOf(emptyList<Checkup.Line>()) }
    var busy by remember { mutableStateOf(false) }
    var done by remember { mutableStateOf(false) }
    var errors by remember { mutableStateOf<List<String>?>(null) }

    fun mark(l: Checkup.Light) = when (l) { Checkup.Light.OK -> "🟢"; Checkup.Light.WARN -> "🟠"; Checkup.Light.BAD -> "🔴" }

    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row2(if (busy) "Bezig met testen…" else "Test alles", "Kijkt of alles werkt. Groen = goed, oranje = let op, rood = fout.") {
            if (busy) return@Row2
            busy = true; done = false; lines = emptyList()
            val pb = app.playback
            val playing = if (pb.media.value == null) null else pb.error.value.orEmpty()
            scope.launch {
                withContext(Dispatchers.IO) {
                    Checkup.run(app.repo, app.vod, playing) { line -> scope.launch { lines = lines + line } }
                }
                busy = false; done = true
            }
        }
        lines.forEach { Text(mark(it.light) + "  " + it.text, color = Z.text, fontSize = 14.sp, modifier = Modifier.padding(horizontal = 12.dp, vertical = 3.dp)) }
        if (done) {
            val bad = lines.count { it.light == Checkup.Light.BAD }
            val warn = lines.count { it.light == Checkup.Light.WARN }
            Text(
                when { bad > 0 -> "$bad fout, $warn let op"; warn > 0 -> "Geen fouten, $warn let op"; else -> "Alles werkt" },
                color = Z.text, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
            )
            Row2("Uitslag kopiëren", "Plak hem in je gesprek met Claude. Er staat geen wachtwoord in.") {
                clip.setText(AnnotatedString((lines.map { mark(it.light) + " " + it.text } + "" + "Foutenboekje:" + ErrorLog.show()).joinToString("\n")))
                Toaster.show("Gekopieerd")
            }
        }
        Row2("Foutenboekje", "De laatste fouten, alleen op dit apparaat.") { errors = if (errors == null) ErrorLog.show() else null }
        errors?.let { list ->
            if (list.isEmpty()) Text("Geen fouten opgeschreven.", color = Z.textDim, fontSize = 14.sp, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp))
            list.forEach { Text(it, color = Z.textDim, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 12.dp, vertical = 3.dp)) }
            if (list.isNotEmpty()) Row2("Foutenboekje leegmaken", null) { ErrorLog.clear(); errors = emptyList() }
        }
    }
}

@Composable
private fun Row2(title: String, sub: String?, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().tvClickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 12.dp)) {
        Text(title, color = Z.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        sub?.let { Text(it, color = Z.textDim, fontSize = 13.sp) }
    }
}
