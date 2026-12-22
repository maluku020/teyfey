/* CHARTMAN: Opties-scherm (taal + Matrix-achtergrond).
 * Taal: de app is in het Nederlands geschreven. Bij Engels of Spaans vertaalt deze laag de vaste
 * teksten (knoppen, kopjes, labels) via een woordenlijst. Lange uitlegteksten blijven Nederlands.
 * Matrix: een canvas achter de app met vallende tekens; aan/uit, kleur en sterkte instelbaar.
 */
'use strict';

const OPTS = Object.assign({ lang: 'nl', matrix: false, mcolor: '#00ff41', mstrength: 'normaal' }, store.get('opts', {}));
const saveOpts = () => store.set('opts', OPTS);

/* ================================================================ talen */
// [Nederlands, Engels, Spaans]
const I18N = [
  ['Watchlist', 'Watchlist', 'Favoritos'], ['Grafiek', 'Chart', 'Gráfico'], ['Kalender', 'Calendar', 'Calendario'], ['Alarmen', 'Alerts', 'Alertas'], ['Opties', 'Options', 'Opciones'],
  ['Overzicht', 'Overview', 'Resumen'], ['Nieuws', 'News', 'Noticias'], ['Kerncijfers', 'Key stats', 'Datos clave'],
  ['Angstmeter aandelen', 'Fear meter stocks', 'Medidor de miedo acciones'], ['Angstmeter crypto', 'Fear meter crypto', 'Medidor de miedo cripto'],
  ['Angst', 'Fear', 'Miedo'], ['Veel angst', 'Extreme fear', 'Miedo extremo'], ['Extreme angst', 'Extreme fear', 'Miedo extremo'], ['Neutraal', 'Neutral', 'Neutral'],
  ['Hebzucht', 'Greed', 'Codicia'], ['Veel hebzucht', 'Extreme greed', 'Codicia extrema'], ['Extreme hebzucht', 'Extreme greed', 'Codicia extrema'], ['week eerder', 'week ago', 'hace una semana'],
  ['Hoogste prijs ooit', 'All-time high', 'Máximo histórico'], ['Hoogste ooit', 'All-time high', 'Máximo histórico'], ['＋ Mijn aankoop', '＋ My purchase', '＋ Mi compra'], ['Mijn aankoop', 'My purchase', 'Mi compra'],
  ['Seizoenspatroon', 'Seasonals', 'Estacionalidad'], ['Technische analyse', 'Technical analysis', 'Análisis técnico'], ['Analistenoordeel', 'Analyst rating', 'Calificación de analistas'],
  ['Medewerkers', 'Employees', 'Empleados'], ['Over', 'About', 'Acerca de'], ['Dividend', 'Dividend', 'Dividendo'], ['Winst-en-verlies', 'Income statement', 'Cuenta de resultados'],
  ['Winst per aandeel (EPS)', 'Earnings per share (EPS)', 'Beneficio por acción (EPS)'], ['Waardering', 'Valuation', 'Valoración'], ['Schattingen omzet', 'Revenue estimates', 'Estimaciones de ingresos'],
  ['Balans', 'Balance sheet', 'Balance'], ['Kasstroom', 'Cash flow', 'Flujo de caja'], ['Dividendgeschiedenis', 'Dividend history', 'Historial de dividendos'],
  ['Kopen', 'Buy', 'Comprar'], ['Sterk kopen', 'Strong buy', 'Compra fuerte'], ['Verkopen', 'Sell', 'Vender'], ['Sterk verkopen', 'Strong sell', 'Venta fuerte'],
  ['Volume', 'Volume', 'Volumen'], ['Beurswaarde', 'Market cap', 'Capitalización'], ['Openingskoers', 'Open', 'Apertura'], ['Vorige slotkoers', 'Previous close', 'Cierre anterior'],
  ['Dagbereik', 'Day range', 'Rango diario'], ['52-weeks bereik', '52-week range', 'Rango 52 semanas'], ['vertraagd', 'delayed', 'diferido'],
  // kalender
  ['Belangrijk', 'Important', 'Importante'], ['Komend', 'Upcoming', 'Próximos'], ['Gisteren', 'Yesterday', 'Ayer'], ['Vandaag', 'Today', 'Hoy'], ['Morgen', 'Tomorrow', 'Mañana'],
  ['Deze week', 'This week', 'Esta semana'], ['Volgende week', 'Next week', 'Próxima semana'], ['Verder vooruit (TradingView)', 'Further ahead (TradingView)', 'Más adelante (TradingView)'], ['Verder vooruit', 'Further ahead', 'Más adelante'],
  ['Alle soorten', 'All categories', 'Todas las categorías'], ['🌍 Alle landen', '🌍 All countries', '🌍 Todos los países'], ['Periode', 'Period', 'Periodo'], ['Soort nieuws', 'Category', 'Categoría'], ['Landen / munten', 'Countries / currencies', 'Países / monedas'],
  ['Echt', 'Actual', 'Actual'], ['Verwacht', 'Forecast', 'Previsión'], ['Vorige', 'Prior', 'Anterior'], ['Wanneer', 'When', 'Cuándo'], ['Hele dag', 'All day', 'Todo el día'], ['geweest', 'past', 'pasado'],
  ['Kwartaalcijfers (jouw aandelen)', 'Earnings (your stocks)', 'Resultados (tus acciones)'], ['Rente & centrale bank', 'Rates & central bank', 'Tipos y banco central'], ['Prijzen & inflatie', 'Prices & inflation', 'Precios e inflación'],
  ['Banen', 'Labor', 'Empleo'], ['BBP (economie)', 'GDP', 'PIB'], ['Consumenten', 'Consumer', 'Consumo'], ['Bedrijven & industrie', 'Business', 'Empresas e industria'], ['Huizen', 'Housing', 'Vivienda'],
  ['Obligaties', 'Bonds', 'Bonos'], ['Handel', 'Trade', 'Comercio'], ['Overheid', 'Government', 'Gobierno'], ['Belastingen', 'Taxes', 'Impuestos'], ['Feestdagen', 'Holidays', 'Festivos'], ['Overig', 'Other', 'Otros'],
  ['Kalender laden…', 'Loading calendar…', 'Cargando calendario…'], ['Kon de kalender niet laden.', 'Could not load the calendar.', 'No se pudo cargar el calendario.'], ['Opnieuw proberen', 'Try again', 'Reintentar'],
  ['Wat is dit?', 'What is this?', '¿Qué es esto?'], ['Meldingen voor nieuws', 'News notifications', 'Avisos de noticias'], ['Melding vóór nieuws', 'Notify before news', 'Aviso antes de noticias'],
  ['Hoog', 'High', 'Alta'], ['Middel', 'Medium', 'Media'], ['Laag', 'Low', 'Baja'], ['Feestdag', 'Holiday', 'Festivo'],
  // grafiek / alarmen
  ['Indicatoren', 'Indicators', 'Indicadores'], ['Lijn', 'Line', 'Línea'], ['Alarm', 'Alert', 'Alerta'], ['Kaarsjes', 'Candles', 'Velas'], ['Interval', 'Interval', 'Intervalo'],
  ['Alarm maken', 'Create alert', 'Crear alerta'], ['Actieve alarmen', 'Active alerts', 'Alertas activas'], ['Notitie (optioneel)', 'Note (optional)', 'Nota (opcional)'],
  ['Nog geen alarmen.', 'No alerts yet.', 'Aún no hay alertas.'], ['Uit', 'Off', 'Apagado'], ['Aan', 'On', 'Encendido'],
  ['Sleep naar je prijs, tik dan op het vakje', 'Drag to your price, then tap the box', 'Arrastra a tu precio y toca la casilla'],
  // watchlist / algemeen
  ['＋ Sectie toevoegen', '＋ Add section', '＋ Añadir sección'], ['📋 STAX-lijst plakken', '📋 Paste STAX list', '📋 Pegar lista STAX'], ['Zoeken', 'Search', 'Buscar'],
  ['Opslaan', 'Save', 'Guardar'], ['Annuleren', 'Cancel', 'Cancelar'], ['Sluiten', 'Close', 'Cerrar'], ['Verwijderen', 'Delete', 'Eliminar'],
  ['geen advies', 'no advice', 'sin consejo'], ['Koers onbekend', 'Price unknown', 'Precio desconocido'], ['Boven zone 1', 'Above zone 1', 'Por encima de zona 1'], ['Dichtbij zone 1', 'Near zone 1', 'Cerca de zona 1'],
  ['Intrinsieke waarde', 'Intrinsic value', 'Valor intrínseco'], ['Betrouwbaarheid', 'Reliability', 'Fiabilidad'], ['Waarschuwingen', 'Warnings', 'Advertencias'], ['Cijfers aanpassen', 'Edit numbers', 'Editar cifras'],
  ['WACHTEN', 'WAIT', 'ESPERAR'], ['KOPEN', 'BUY', 'COMPRAR'], ['CONTROLEREN', 'CHECK', 'REVISAR'], ['EERST CONTROLEREN', 'CHECK FIRST', 'REVISAR PRIMERO'],
  ['Geen internet? Controleer je verbinding.', 'No internet? Check your connection.', '¿Sin internet? Revisa tu conexión.'],
  // opties-scherm zelf
  ['Taal', 'Language', 'Idioma'], ['Matrix-achtergrond', 'Matrix background', 'Fondo Matrix'], ['Kleur', 'Color', 'Color'], ['Sterkte', 'Strength', 'Intensidad'],
  ['Zacht', 'Soft', 'Suave'], ['Normaal', 'Normal', 'Normal'], ['Fel', 'Bright', 'Intenso'], ['Eigen kleur', 'Custom color', 'Color propio'],
];
const I18N_IDX = { nl: 0, en: 1, es: 2 };
const I18N_MAP = new Map(I18N.map(r => [r[0], r]));
// woorden die in zinnen voorkomen (bijv. "over 19 uur", datums)
const I18N_WORDS = {
  en: [[/\bover (\d+) uur\b/g, 'in $1 h'], [/\bover (\d+) dagen\b/g, 'in $1 days'], [/\bover (\d+:\d\d)\b/g, 'in $1'], [/\bnog ([+−-]?[\d,]+%)/g, '$1 to go'], [/\bNu\b/g, 'Now'], [/\bgemaakt\b/g, 'created'],
    [/\bmaandag\b/gi, 'Monday'], [/\bdinsdag\b/gi, 'Tuesday'], [/\bwoensdag\b/gi, 'Wednesday'], [/\bdonderdag\b/gi, 'Thursday'], [/\bvrijdag\b/gi, 'Friday'], [/\bzaterdag\b/gi, 'Saturday'], [/\bzondag\b/gi, 'Sunday'],
    [/\bjanuari\b/g, 'January'], [/\bfebruari\b/g, 'February'], [/\bmaart\b/g, 'March'], [/\bmei\b/g, 'May'], [/\bjuni\b/g, 'June'], [/\bjuli\b/g, 'July'], [/\boktober\b/g, 'October'],
    [/\bVandaag · /g, 'Today · '], [/\bAngstmeter\b/g, 'Fear meter'], [/\bgeen advies\b/g, 'no advice'], [/\bboven\b/g, 'above'], [/\bonder\b/g, 'below'], [/\bkwartaalcijfers\b/g, 'earnings']],
  es: [[/\bover (\d+) uur\b/g, 'en $1 h'], [/\bover (\d+) dagen\b/g, 'en $1 días'], [/\bover (\d+:\d\d)\b/g, 'en $1'], [/\bnog ([+−-]?[\d,]+%)/g, 'faltan $1'], [/\bNu\b/g, 'Ahora'], [/\bgemaakt\b/g, 'creada'],
    [/\bmaandag\b/gi, 'lunes'], [/\bdinsdag\b/gi, 'martes'], [/\bwoensdag\b/gi, 'miércoles'], [/\bdonderdag\b/gi, 'jueves'], [/\bvrijdag\b/gi, 'viernes'], [/\bzaterdag\b/gi, 'sábado'], [/\bzondag\b/gi, 'domingo'],
    [/\bjanuari\b/g, 'enero'], [/\bfebruari\b/g, 'febrero'], [/\bmaart\b/g, 'marzo'], [/\bapril\b/g, 'abril'], [/\bmei\b/g, 'mayo'], [/\bjuni\b/g, 'junio'], [/\bjuli\b/g, 'julio'], [/\baugustus\b/g, 'agosto'],
    [/\bseptember\b/g, 'septiembre'], [/\boktober\b/g, 'octubre'], [/\bnovember\b/g, 'noviembre'], [/\bdecember\b/g, 'diciembre'],
    [/\bVandaag · /g, 'Hoy · '], [/\bAngstmeter\b/g, 'Medidor de miedo'], [/\bgeen advies\b/g, 'sin consejo'], [/\bboven\b/g, 'por encima de'], [/\bonder\b/g, 'por debajo de'], [/\bkwartaalcijfers\b/g, 'resultados']],
};
const origText = new WeakMap(); // tekstknoop → originele Nederlandse tekst (zo kan je terug naar NL)
function trText(nl) {
  if (OPTS.lang === 'nl' || !nl) return nl;
  const i = I18N_IDX[OPTS.lang], t = nl.trim();
  const hit = I18N_MAP.get(t);
  if (hit) return nl.replace(t, hit[i]);
  const m = /^(.*?)(\s*[▾›:])$/.exec(t); // knop met pijltje of label met dubbele punt: "Komend ▾"
  if (m && I18N_MAP.get(m[1])) return nl.replace(t, I18N_MAP.get(m[1])[i] + m[2]);
  let out = nl;
  for (const [re, rep] of I18N_WORDS[OPTS.lang] || []) out = out.replace(re, rep);
  return out;
}
let trBusy = false;
function trNode(n) {
  if (n.nodeType === 3) {
    const p = n.parentNode; if (!p || p.nodeName === 'SCRIPT' || p.nodeName === 'STYLE') return;
    const cur = n.nodeValue;
    let nl = origText.get(n);
    // tekst door de app veranderd (niet door ons)? dan is dát het nieuwe origineel
    if (nl == null || (cur !== trText(nl))) nl = cur;
    origText.set(n, nl);
    const want = trText(nl);
    if (want !== cur) n.nodeValue = want;
  } else if (n.nodeType === 1) {
    if (n.id === 'matrix' || n.nodeName === 'SCRIPT' || n.nodeName === 'CANVAS' || n.closest && n.closest('.tradingview-widget-container')) return;
    if (n.placeholder) { if (!n.dataset.nlPh) n.dataset.nlPh = n.placeholder; n.placeholder = trText(n.dataset.nlPh); }
    for (const c of n.childNodes) trNode(c);
  }
}
function trAll() { trBusy = true; try { trNode(document.body); } finally { trBusy = false; } }
new MutationObserver(muts => {
  if (trBusy || OPTS.lang === 'nl') return;
  trBusy = true;
  try { for (const m of muts) { if (m.type === 'characterData') trNode(m.target); else m.addedNodes.forEach(trNode); } }
  finally { trBusy = false; }
}).observe(document.body, { childList: true, subtree: true, characterData: true });
// terug naar Nederlands: overal de originele tekst terugzetten
function restoreNl(n) {
  if (n.nodeType === 3) { const nl = origText.get(n); if (nl != null && n.nodeValue !== nl) n.nodeValue = nl; }
  else if (n.nodeType === 1) { if (n.dataset && n.dataset.nlPh) n.placeholder = n.dataset.nlPh; for (const c of n.childNodes) restoreNl(c); }
}
function setLang(l) {
  const prev = OPTS.lang; OPTS.lang = l; saveOpts();
  document.documentElement.lang = l;
  trBusy = true;
  try { if (prev !== 'nl') restoreNl(document.body); if (l !== 'nl') trNode(document.body); } finally { trBusy = false; }
}

/* ================================================================ Matrix-achtergrond */
const MX = { cv: null, ctx: null, cols: [], fs: 16, raf: 0, last: 0 };
const MX_CHARS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789$€₿%+-<>MALUKU';
const MX_COLORS = [['#00ff41', 'Groen'], ['#00b3ff', 'Blauw'], ['#ff2a2a', 'Rood'], ['#b45cff', 'Paars'], ['#ffd000', 'Goud'], ['#ff4fc3', 'Roze'], ['#ffffff', 'Wit']];
function mxStrength() { return { zacht: 0.22, normaal: 0.38, fel: 0.6 }[OPTS.mstrength] || 0.38; }
function mxSize() {
  const cv = MX.cv; if (!cv) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  MX.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.ceil(innerWidth / MX.fs);
  MX.cols = Array.from({ length: n }, (_, i) => MX.cols[i] != null ? MX.cols[i] : Math.random() * -innerHeight / MX.fs);
}
function mxFrame(t) {
  MX.raf = requestAnimationFrame(mxFrame);
  if (document.hidden || t - MX.last < 55) return; // ±18 beelden per seconde: zuinig voor de batterij
  MX.last = t;
  const ctx = MX.ctx, h = innerHeight;
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, 0, innerWidth, h); // oude tekens langzaam laten vervagen
  ctx.font = MX.fs + 'px monospace';
  for (let i = 0; i < MX.cols.length; i++) {
    const y = MX.cols[i] * MX.fs;
    ctx.fillStyle = Math.random() < 0.06 ? '#ffffff' : OPTS.mcolor; // af en toe een fel wit teken, zoals in de film
    ctx.fillText(MX_CHARS[(Math.random() * MX_CHARS.length) | 0], i * MX.fs, y);
    MX.cols[i] = y > h && Math.random() > 0.975 ? 0 : MX.cols[i] + 1;
  }
}
function applyMatrix() {
  const on = !!OPTS.matrix;
  document.body.classList.toggle('matrix', on);
  if (on && !MX.cv) {
    MX.cv = document.createElement('canvas'); MX.cv.id = 'matrix';
    document.body.insertBefore(MX.cv, document.body.firstChild);
    MX.ctx = MX.cv.getContext('2d'); mxSize();
    window.addEventListener('resize', mxSize);
  }
  if (MX.cv) MX.cv.style.opacity = on ? mxStrength() : 0;
  if (on && !MX.raf) MX.raf = requestAnimationFrame(mxFrame);
  if (!on && MX.raf) { cancelAnimationFrame(MX.raf); MX.raf = 0; if (MX.ctx) MX.ctx.clearRect(0, 0, innerWidth, innerHeight); }
}

/* ================================================================ het Opties-scherm */
function renderOpts() {
  const box = $('#opts-body'); if (!box) return;
  const radio = (on, label, attr) => `<button class="opt radio" ${attr}><span style="flex:1">${label}</span><span class="rd ${on ? 'on' : ''}"></span></button>`;
  box.innerHTML = `
    <div class="sh-sub">Taal</div>
    ${radio(OPTS.lang === 'nl', '🇳🇱 Nederlands', 'data-lang="nl"')}
    ${radio(OPTS.lang === 'en', '🇬🇧 English', 'data-lang="en"')}
    ${radio(OPTS.lang === 'es', '🇪🇸 Español', 'data-lang="es"')}
    <div class="note" style="padding:2px 16px 10px">${OPTS.lang === 'en' ? 'Buttons, titles and labels are translated; longer explanations stay in Dutch.' : OPTS.lang === 'es' ? 'Se traducen botones, títulos y etiquetas; las explicaciones largas siguen en neerlandés.' : 'Knoppen, kopjes en labels worden vertaald; lange uitleg blijft Nederlands.'}</div>
    <div class="sh-sub">Matrix-achtergrond</div>
    <button class="opt" id="mx-on"><span style="flex:1">Matrix-achtergrond</span><span class="sw ${OPTS.matrix ? 'on' : ''}"></span></button>
    <div class="sh-sub">Kleur</div>
    <div class="mx-colors">${MX_COLORS.map(([c, n]) => `<button class="mx-c ${OPTS.mcolor.toLowerCase() === c ? 'on' : ''}" data-mc="${c}" title="${n}" style="background:${c}"></button>`).join('')}
      <label class="mx-c mx-own ${MX_COLORS.some(x => x[0] === OPTS.mcolor.toLowerCase()) ? '' : 'on'}" title="Eigen kleur" style="background:${MX_COLORS.some(x => x[0] === OPTS.mcolor.toLowerCase()) ? '#333' : OPTS.mcolor}">🎨<input type="color" id="mx-own" value="${OPTS.mcolor}"></label></div>
    <div class="sh-sub">Sterkte</div>
    <div class="grid-btns">${[['zacht', 'Zacht'], ['normaal', 'Normaal'], ['fel', 'Fel']].map(([k, n]) => `<button data-ms="${k}" class="${OPTS.mstrength === k ? 'sel' : ''}">${n}</button>`).join('')}</div>
    <div class="note" style="padding:14px 16px">CHARTMAN${(window.Native && Native.version && Native.version()) ? ' · versie ' + Native.version() : ''}</div>`;
  if (OPTS.lang !== 'nl') trAll();
}
function buildOptsView() {
  if ($('#v-opts')) return;
  const sec = document.createElement('section');
  sec.id = 'v-opts'; sec.className = 'view hidden';
  sec.innerHTML = '<header class="bar"><div class="brand">Opties</div><div class="grow"></div></header><div id="opts-body" class="scroll"></div>';
  $('#nav').before(sec);
  const b = document.createElement('button'); b.dataset.v = 'opts'; b.innerHTML = '<span>⚙️</span>Opties';
  b.onclick = () => showView('opts');
  $('#nav').appendChild(b);
  sec.addEventListener('click', e => {
    const l = e.target.closest('[data-lang]'), c = e.target.closest('[data-mc]'), s = e.target.closest('[data-ms]');
    if (l) setLang(l.dataset.lang);
    else if (e.target.closest('#mx-on')) { OPTS.matrix = !OPTS.matrix; saveOpts(); applyMatrix(); }
    else if (c) { OPTS.mcolor = c.dataset.mc; if (!OPTS.matrix) OPTS.matrix = true; saveOpts(); applyMatrix(); }
    else if (s) { OPTS.mstrength = s.dataset.ms; if (!OPTS.matrix) OPTS.matrix = true; saveOpts(); applyMatrix(); }
    else return;
    renderOpts();
  });
  sec.addEventListener('input', e => {
    if (e.target.id !== 'mx-own') return;
    OPTS.mcolor = e.target.value; if (!OPTS.matrix) OPTS.matrix = true; saveOpts(); applyMatrix();
    const own = $('.mx-own'); if (own) { own.style.background = OPTS.mcolor; own.classList.add('on'); document.querySelectorAll('.mx-c[data-mc]').forEach(x => x.classList.remove('on')); }
  });
  sec.addEventListener('change', e => { if (e.target.id === 'mx-own') renderOpts(); });
}
buildOptsView();
// showView kent het nieuwe scherm: inpakken zodat 'opts' werkt en de rest gewoon blijft
(() => {
  const orig = showView;
  showView = function (v) {
    const o = $('#v-opts');
    if (v === 'opts') {
      curView = 'opts';
      ['watch', 'chart', 'cal', 'alerts'].forEach(x => $('#v-' + x).classList.add('hidden'));
      o.classList.remove('hidden');
      document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === 'opts'));
      try { setDraw(false); } catch (e) {}
      renderOpts();
      return;
    }
    if (o) o.classList.add('hidden');
    return orig(v);
  };
})();
applyMatrix();
if (OPTS.lang !== 'nl') { document.documentElement.lang = OPTS.lang; trAll(); }
