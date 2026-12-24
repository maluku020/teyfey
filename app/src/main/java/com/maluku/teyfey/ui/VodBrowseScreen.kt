package com.maluku.teyfey.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import com.maluku.teyfey.App
import com.maluku.teyfey.data.Category
import com.maluku.teyfey.data.ActorSearch
import com.maluku.teyfey.data.VodItem
import com.maluku.teyfey.data.VodKind
import kotlinx.coroutines.launch

private const val CAT_RECENT = "__recent"
private const val CAT_NEW = "__new"
private const val CAT_ALL = "__all"

@Composable
fun VodBrowseScreen(
    kind: VodKind,
    onSection: (Section) -> Unit,
    onOpen: (VodItem) -> Unit,
    onSettings: () -> Unit,
) {
    val vod = App.instance.vod
    val scope = rememberCoroutineScope()
    val lib by vod.library(kind).collectAsStateWithLifecycle()
    val loading by vod.loading.collectAsStateWithLifecycle()
    val tick by vod.progressTick.collectAsStateWithLifecycle()
    val section = if (kind == VodKind.MOVIES) Section.MOVIES else Section.SERIES

    var error by remember(kind) { mutableStateOf<String?>(null) }
    var cat by rememberSaveable(kind) { mutableStateOf<String?>(null) }
    var searching by rememberSaveable(kind) { mutableStateOf(false) }
    var query by rememberSaveable(kind) { mutableStateOf("") }

    fun reload(force: Boolean) {
        scope.launch {
            error = null
            try {
                vod.load(kind, force)
            } catch (e: Throwable) {
                error = if (e is OutOfMemoryError) "Deze lijst is te groot voor dit apparaat." else com.maluku.teyfey.data.ErrorLog.say(e, "Laden mislukt")
            }
        }
    }
    LaunchedEffect(kind) { if (vod.supported()) reload(false) }

    val recent = remember(lib, tick) {
        val byId = lib.items.associateBy { it.id }
        vod.recentIds(kind).mapNotNull { byId[it] }
    }
    val cats: List<Category> = remember(lib, recent.isNotEmpty()) {
        buildList {
            if (recent.isNotEmpty()) add(Category(CAT_RECENT, "▶ Verder kijken"))
            add(Category(CAT_NEW, "Nieuw toegevoegd"))
            add(Category(CAT_ALL, if (kind == VodKind.MOVIES) "Alle films" else "Alle series"))
            addAll(lib.categories)
        }
    }
    val selected = cat ?: if (recent.isNotEmpty()) CAT_RECENT else CAT_NEW
    val fixed = remember(cats) { cats.take(cats.size - lib.categories.size).map { TreeNode.Group(it.id, it.name) } }
    val tree = remember(lib) { buildTree(lib.categories.map { TreeNode.Group(it.id, it.name) }) }
    var expanded by rememberSaveable(kind) { mutableStateOf(listOfNotNull(folderOf(tree, selected))) }
    var picker by remember { mutableStateOf(false) }
    val toggle: (String) -> Unit = { code -> expanded = if (code in expanded) expanded - code else expanded + code }
    val allLabel: (TreeNode.Folder) -> String = { f ->
        (if (kind == VodKind.MOVIES) "Alle films · " else "Alle series · ") + f.label.substringAfter("  ")
    }
    val catCounts = remember(lib) { lib.items.groupingBy { it.categoryId }.eachCount() }
    // Search the 128k titles in the background, so typing never stutters.
    val titleSearch = searching && query.isNotBlank()
    var titleHits by remember(kind) { mutableStateOf<Pair<String, List<VodItem>>?>(null) }
    LaunchedEffect(query, searching, lib) {
        val q = query.trim()
        titleHits = if (!searching || q.isEmpty()) null
        else q to kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) {
            lib.items.filter { it.name.contains(q, ignoreCase = true) }
        }
    }
    val titlesReady = !titleSearch || titleHits?.first == query.trim()
    val items = remember(lib, selected, titleSearch, titleHits, recent) {
        when {
            titleSearch -> titleHits?.second.orEmpty()
            selected == CAT_RECENT -> recent
            selected == CAT_NEW -> lib.items.sortedByDescending { it.added }.take(300)
            selected == CAT_ALL -> lib.items
            selected.startsWith(FOLDER_KEY) -> {
                val code = selected.removePrefix(FOLDER_KEY)
                val ids = lib.categories.filter { countryCode(it.name) == code }.map { it.id }.toHashSet()
                lib.items.filter { it.categoryId in ids }
            }
            else -> lib.items.filter { it.categoryId == selected }
        }
    }
    // Also search by actor, a moment after typing stops: first the actors inside the app
    // (no internet needed), then Wikidata for the rest.
    var actorRes by remember(kind) { mutableStateOf<ActorSearch.Result?>(null) }
    var actorFor by remember(kind) { mutableStateOf("") }          // the text actorRes belongs to
    var actorSecs by remember(kind) { mutableStateOf(0f) }
    var actorBusy by remember(kind) { mutableStateOf(false) }
    var actorTry by remember(kind) { mutableStateOf(0) }
    LaunchedEffect(query, searching, lib, actorTry) {
        val q = query.trim()
        // (When only the list was refreshed, keep the answer on screen.)
        if (!searching || q != actorFor || actorRes?.failed == true || actorRes?.busy == true) actorRes = null
        actorFor = q
        if (!searching || q.length < 3 || lib.items.isEmpty()) {
            actorBusy = false
            return@LaunchedEffect
        }
        actorBusy = true
        kotlinx.coroutines.delay(250)
        val t0 = System.nanoTime()
        fun secs() = (System.nanoTime() - t0) / 1_000_000_000f
        val quick = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { ActorSearch.quick(q, lib.items) }
        if (quick != null) {
            actorRes = quick
            actorSecs = secs()
            if (quick.items.isNotEmpty()) actorBusy = false
        }
        // Not on every letter: only ask the internet when typing really stopped.
        kotlinx.coroutines.delay(if (quick != null) 1_000 else 300)
        val online = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { ActorSearch.search(q, lib.items) }
        if (quick == null) {
            actorRes = online
            actorSecs = secs()
        } else if (online != null && online.actor == quick.actor) {
            // Extra (often brand-new) titles go at the end, so nothing jumps under your finger.
            actorRes = quick.copy(items = (quick.items + online.items).distinctBy { it.id })
        }
        actorBusy = false
    }
    val shown = remember(items, actorRes, searching) {
        val a = actorRes
        if (searching && a != null) (items + a.items).distinctBy { it.id } else items
    }
    val title = when {
        searching && actorRes?.busy == true -> "Zoeken · Wikidata is even druk, probeer het zo opnieuw"
        searching && actorRes?.failed == true -> "Zoeken · acteurs zoeken lukte nu niet"
        searching && (actorRes?.items?.isNotEmpty() == true) -> "Zoeken · ook met ${actorRes!!.actor} (${actorRes!!.items.size})"
        searching && actorBusy -> "Zoeken… (ook op acteur)"
        searching -> "Zoeken"
        selected.startsWith(FOLDER_KEY) -> folderLabel(selected.removePrefix(FOLDER_KEY))
        else -> cats.firstOrNull { it.id == selected }?.name ?: ""
    }

    val gridState = rememberLazyGridState()
    var shownFor by rememberSaveable(kind) { mutableStateOf("") }
    LaunchedEffect(selected, query) {
        val k = "$selected|$query"
        if (shownFor != k) { if (shownFor.isNotEmpty()) gridState.scrollToItem(0); shownFor = k }
    }

    val grid: @Composable (Modifier) -> Unit = { mod ->
        when {
            !vod.supported() -> Message(mod, "Films en series werken met een Xtream-login.\nZet die bij Instellingen → Andere login.")
            error != null -> Message(mod, "Laden mislukt:\n" + error!!) { reload(true) }
            lib.items.isEmpty() && kind in loading -> Box(mod, contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    CircularProgressIndicator(color = Z.accent)
                    Spacer(Modifier.height(12.dp))
                    Text(if (kind == VodKind.MOVIES) "Films laden…" else "Series laden…", color = Z.textDim)
                }
            }
            shown.isEmpty() && lib.items.isEmpty() -> Message(mod, "Nog geen lijst geladen.") { reload(true) }
            shown.isEmpty() && (actorBusy || !titlesReady) -> Message(mod, "Zoeken, ook op acteur…")
            shown.isEmpty() && actorRes?.busy == true -> Message(mod, "Het zoeken op acteur is even druk.\nProbeer het zo opnieuw.") { actorTry++ }
            shown.isEmpty() && actorRes?.failed == true -> Message(mod, "Zoeken op acteur lukte niet.\nKijk of je internet werkt.") { actorTry++ }
            shown.isEmpty() -> Message(mod, "Niets gevonden.")
            else -> LazyVerticalGrid(
                columns = GridCells.Adaptive(124.dp),
                state = gridState,
                modifier = mod,
                contentPadding = PaddingValues(12.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                items(shown, key = { it.id }) { item ->
                    val progress = if (kind == VodKind.MOVIES) vod.progress("m:${item.id}") else null
                    PosterCard(item, progress) {
                        // Come back to this same list, not suddenly to "Verder kijken".
                        if (cat == null) cat = selected
                        onOpen(item)
                    }
                }
            }
        }
    }

    val actions: @Composable () -> Unit = {
        if (App.instance.playback.castSupported) CastButton()
        IconButton(onClick = { searching = !searching; if (!searching) query = "" }, modifier = Modifier.tvIconFocus()) {
            Icon(if (searching) Icons.Filled.Close else Icons.Filled.Search, "Zoeken", tint = Z.text)
        }
        IconButton(onClick = { reload(true) }, modifier = Modifier.tvIconFocus()) { Icon(Icons.Filled.Refresh, "Vernieuwen", tint = Z.text) }
        IconButton(onClick = onSettings, modifier = Modifier.tvIconFocus()) { Icon(Icons.Filled.Settings, "Instellingen", tint = Z.text) }
    }
    val searchFocus = remember { FocusRequester() }
    LaunchedEffect(searching) { if (searching && query.isEmpty()) runCatching { searchFocus.requestFocus() } }
    val searchField: @Composable () -> Unit = {
        if (searching) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text(if (kind == VodKind.MOVIES) "Zoek film of acteur…" else "Zoek serie of acteur…") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).focusRequester(searchFocus),
            )
            val a = actorRes
            if (a != null && a.actor.isNotEmpty() && query.trim().length >= 3) Text(
                "Met ${a.actor}: ${a.items.size} gevonden (${"%.1f".format(actorSecs)} sec)",
                color = Z.textDim, fontSize = 13.sp,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp),
            )
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize().systemBarsPadding()) {
        if (maxWidth >= 720.dp) {
            Row(Modifier.fillMaxSize()) {
                Column(Modifier.width(240.dp).fillMaxHeight().background(Z.panel)) {
                    Brand(24.dp, Modifier.padding(start = 18.dp, top = 14.dp, bottom = 4.dp))
                    SectionNavColumn(section, onSection)
                    ToolRow(Icons.Filled.Search, if (kind == VodKind.MOVIES) "Zoek film" else "Zoek serie") { searching = true }
                    ToolRow(Icons.Filled.Refresh, "Lijst vernieuwen") { reload(true) }
                    SidebarDivider()
                    LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(bottom = 12.dp)) {
                        val pick: (String) -> Unit = { id -> searching = false; query = ""; cat = id }
                        val sel = selected.takeIf { !searching }
                        groupTree(fixed, emptySet(), sel, allLabel, { catCounts[it] }, toggle, pick)
                        groupTree(tree, expanded.toSet(), sel, allLabel, { catCounts[it] }, toggle, pick)
                    }
                }
                Column(Modifier.weight(1f).fillMaxHeight()) {
                    Row(
                        Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            title, color = Z.text, fontSize = 18.sp, fontWeight = FontWeight.Bold,
                            modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis,
                        )
                        if (kind in loading) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                        actions()
                    }
                    searchField()
                    grid(Modifier.weight(1f).fillMaxWidth())
                }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                Row(
                    Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Brand(22.dp, Modifier.weight(1f))
                    actions()
                }
                SectionTabs(section, onSection)
                searchField()
                if (!searching) GroupChip(title) { picker = true }
                grid(Modifier.weight(1f).fillMaxWidth())
            }
        }
    }
    if (picker) {
        GroupPickerDialog(
            title = if (kind == VodKind.MOVIES) "Film-categorieën" else "Serie-categorieën",
            fixed = fixed,
            tree = tree,
            expanded = expanded.toSet(),
            selected = selected,
            allLabel = allLabel,
            count = { catCounts[it] },
            onToggle = toggle,
            onSelect = { searching = false; query = ""; cat = it },
            onDismiss = { picker = false },
        )
    }
}

@Composable
private fun Message(modifier: Modifier, text: String, onRetry: (() -> Unit)? = null) {
    Box(modifier.padding(24.dp), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(text, color = Z.textDim, fontSize = 15.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            if (onRetry != null) {
                Spacer(Modifier.height(16.dp))
                androidx.compose.material3.Button(
                    onClick = onRetry,
                    modifier = Modifier.focusRing(),
                    colors = androidx.compose.material3.ButtonDefaults.buttonColors(containerColor = Z.accent),
                ) { Text("Opnieuw proberen") }
            }
        }
    }
}

@Composable
private fun CategoryItem(name: String, selected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 8.dp, vertical = 1.dp)
            .tvClickable(selected = selected, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (selected) {
            Box(Modifier.size(width = 3.dp, height = 16.dp).background(Z.accent, RoundedCornerShape(2.dp)))
            Spacer(Modifier.width(9.dp))
        }
        Text(
            name,
            color = if (selected) Z.text else Z.textDim,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun PosterCard(item: VodItem, progress: Float?, onClick: () -> Unit) {
    Column(Modifier.tvClickable(onClick = onClick).padding(4.dp)) {
        Box(
            Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(RoundedCornerShape(8.dp)).background(Z.surface),
            contentAlignment = Alignment.Center,
        ) {
            Text(item.name.take(2).uppercase(), color = Z.textDim, fontWeight = FontWeight.Bold)
            if (item.image != null) {
                AsyncImage(
                    model = item.image,
                    contentDescription = item.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            }
            item.rating?.let { r ->
                Text(
                    "★ ${com.maluku.teyfey.data.shortRating(r)}",
                    color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.align(Alignment.TopEnd).padding(5.dp)
                        .background(Color(0xB3000000), RoundedCornerShape(4.dp)).padding(horizontal = 5.dp, vertical = 1.dp),
                )
            }
            if (progress != null) {
                ProgressLine(progress, Modifier.align(Alignment.BottomStart).fillMaxWidth(), 4.dp)
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            item.name, color = Z.text, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
            lineHeight = 16.sp,
        )
        item.year?.let { Text(it, color = Z.textDim, fontSize = 11.sp) }
    }
}
