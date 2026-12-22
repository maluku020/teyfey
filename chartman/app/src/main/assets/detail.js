/* CHARTMAN: symboolpagina in TradingView-stijl (Overzicht + Nieuws).
 * Gebruikt de globale helpers uit app.js (get, getJSON, Q, fmt, src, sym, ...).
 */
'use strict';

const DET = { mode: store.get('dmode', 'line'), ohlc: [], key: null, range: '1D', tab: 'ov', chart: null, series: null, gen: 0, base: null, pts: [], sum: null, sumKey: null };
const RANGES = ['1D', '5D', '1M', '3M', 'YTD', '1Y', '5Y', 'All'];
const RANGE_TXT = { '1D': '', '5D': 'afgelopen 5 dagen', '1M': 'afgelopen maand', '3M': 'afgelopen 3 maanden', 'YTD': 'dit jaar', '1Y': 'afgelopen jaar', '5Y': 'afgelopen 5 jaar', 'All': 'sinds begin' };
const Y_RANGE = { '1D': ['5m', '1d'], '5D': ['15m', '5d'], '1M': ['60m', '1mo'], '3M': ['1d', '3mo'], 'YTD': ['1d', 'ytd'], '1Y': ['1d', '1y'], '5Y': ['1wk', '5y'], 'All': ['1mo', 'max'] };
const B_RANGE = { '1D': ['5m', 288], '5D': ['30m', 240], '1M': ['4h', 180], '3M': ['1d', 90], 'YTD': ['1d', 366], '1Y': ['1d', 365], '5Y': ['1w', 261], 'All': ['1M', 1000] };

/* ---------------------------------------------------------------- opmaak */
function big(v, cur) {
  if (v == null || isNaN(v)) return '—';
  const a = Math.abs(v); let s;
  if (a >= 1e12) s = fmt(v / 1e12, 2) + ' T';
  else if (a >= 1e9) s = fmt(v / 1e9, 2) + ' B';
  else if (a >= 1e6) s = fmt(v / 1e6, 2) + ' M';
  else if (a >= 1e3) s = fmt(v / 1e3, 2) + ' K';
  else s = fmt(v, 2);
  return s + (cur ? ` <small>${esc(cur)}</small>` : '');
}
const rv = o => (o && typeof o === 'object' ? o.raw : o);
const pctTxt = (v, d = 2) => v == null || isNaN(v) ? '—' : fmt(v * 100, d) + '%';
const dateTxt = s => s ? new Date(s * 1000).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
/* ---------------------------------------------------------------- openen / sluiten */
function openDetail(key) {
  if (DET.chart) { try { DET.chart.remove(); } catch (e) {} DET.chart = null; } // al open: oude grafiek eerst opruimen
  DET.slider = null;
  DET.key = key; DET.range = '1D'; DET.tab = 'ov'; DET.gen++; DET.sum = null;
  const el = $('#detail');
  el.innerHTML = `
    <div class="d-bar"><div class="grip"></div>
      <div class="d-mini hidden" id="d-mini"></div>
      <button class="ibtn d-close" id="d-close">✕</button></div>
    <div class="d-scroll" id="d-scroll">
      <div class="d-head" id="d-head"></div>
      <div class="d-price" id="d-price"></div>
      <div class="d-chart"><div id="d-cv"></div><div id="d-axis"></div><div id="d-touch"></div><div id="d-ohlc" class="hidden"></div><div id="d-slider" class="hidden"><div class="sl-label" id="sl-label"></div><div class="sl-handle" id="sl-handle"><i></i><i></i><i></i><i></i><i></i><i></i></div></div><div class="sl-hint hidden" id="sl-hint">Sleep naar je prijs, tik dan op het vakje</div>
        <button class="pill d-alert" id="d-alert" title="Alarm"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="13" r="7"/><path d="M11 9.5V13l2 1.5M4 5.5 6.5 3M18 5.5 15.5 3M18.5 15.5v5M16 18h5"/></svg></button>
        <button class="pill d-candle" id="d-candle" title="Grafiek"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 3v3M8 17v4M16 3v5M16 16v5"/><rect x="5.5" y="6" width="5" height="11" rx="1" fill="currentColor"/><rect x="13.5" y="8" width="5" height="8" rx="1"/></svg></button></div>
      <div class="d-ranges" id="d-ranges">${RANGES.map(r => `<button data-r="${r}">${r}</button>`).join('')}<button data-full="1" class="full">⛶</button></div>
      <div class="d-tabs" id="d-tabs"><button data-t="ov" class="on">Overzicht</button><button data-t="news">Nieuws</button></div>
      <div id="d-body"></div>
      <div class="d-credit">Grafieken: <a class="lnk" data-url="https://www.tradingview.com/">TradingView Lightweight Charts™</a></div>
    </div>`;
  el.querySelector('.d-credit .lnk').onclick = e => { const u = e.target.dataset.url; if (window.Native && Native.openUrl) Native.openUrl(u); };
  el.classList.remove('hidden');
  renderDHead(); renderDPrice();
  syncTickerWS(); if (src(key) === 'Y') pollYahoo();
  $('#d-close').onclick = closeDetail;
  $('#d-alert').onclick = () => (DET.slider ? stopSlider() : startSlider());
  $('#d-candle').onclick = () => {
    DET.mode = DET.mode === 'candle' ? 'line' : 'candle'; store.set('dmode', DET.mode);
    makeDSeries(); fillDSeries(); setModeIcon();
  };
  setModeIcon();
  $('#d-ranges').onclick = e => {
    if (e.target.closest('[data-full]')) { closeDetail(); openSymbol(key); showView('chart'); return; }
    const b = e.target.closest('[data-r]'); if (!b) return;
    DET.range = b.dataset.r; loadRange();
  };
  $('#d-tabs').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; DET.tab = b.dataset.t; renderTabs(); };
  $('#d-scroll').onscroll = () => {
    const sc = $('#d-scroll').scrollTop > 120;
    $('#d-mini').classList.toggle('hidden', !sc);
    const g = document.querySelector('#detail .grip'); if (g) g.style.visibility = sc ? 'hidden' : ''; // streepje weg, anders zit het door de mini-kop heen
  };
  buildDChart();
  loadRange();
  renderTabs();
  if (src(key) === 'Y') loadSummary(key);
}
function closeDetail() {
  DET.slider = null;
  DET.gen++; DET.key = null; DET.meta = null; DET.pts = []; DET.base = null;
  syncTickerWS();
  if (DET.chart) { DET.chart.remove(); DET.chart = null; }
  $('#detail').classList.add('hidden'); $('#detail').innerHTML = '';
}
const detailOpen = () => !$('#detail').classList.contains('hidden');

/* ---------------------------------------------------------------- kop + prijs */
function profile() { const s = DET.sum; return (s && s.assetProfile) || {}; }
function renderDHead() {
  const k = DET.key, pr = (DET.sum && DET.sum.price) || {}, m = DET.meta || {};
  const name = pr.longName || pr.shortName || m.longName || m.shortName || (S.names[k] || '').split(' · ')[0] || displaySym(k);
  let ex = src(k) === 'B' ? 'BINANCE' : (pr.exchangeName || m.fullExchangeName || m.exchangeName || (S.names[k] || '').split(' · ')[1] || '');
  ex = /^nasdaq|^nms|^ngm|^ncm/i.test(ex) ? 'NASDAQ' : /^nyse|^nyq/i.test(ex) ? 'NYSE' : /amsterdam|^ams/i.test(ex) ? 'EURONEXT' : String(ex).toUpperCase();
  const tick = src(k) === 'B' ? sym(k) : sym(k);
  const live = src(k) === 'B' || isYLive(k);
  $('#d-head').innerHTML = `${avatar(k, profile().website)}<div class="d-name"><div class="n">${esc(src(k) === 'B' ? displaySym(k) : name)}</div>
    <div class="t">${esc(tick)} · ${esc(ex)} ${live ? '<span class="badge rt">LIVE</span>' : ''}</div></div>`;
}
function renderDPrice(hover) {
  const k = DET.key; if (!k) return;
  const q = Q[k], cur = src(k) === 'B' ? 'USDT' : ((DET.meta && DET.meta.currency) || 'USD');
  const price = hover ? hover.value : q ? q.price : DET.pts.length ? DET.pts[DET.pts.length - 1].value : null;
  const live = src(k) === 'B' || isYLive(k);
  let day = '';
  if ((!q || q.chgPct == null) && DET.base && DET.pts.length) {
    const lp = DET.pts[DET.pts.length - 1].value, ch = lp - DET.base;
    day = `<div class="d-chg ${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${fmt(ch, decimals(lp))}&nbsp;&nbsp;${pct(ch / DET.base * 100)} <span class="muted">${src(k) === 'B' ? '24 uur' : marketOpenTxt()}</span></div>`;
  } else if (q && q.chgPct != null) {
    const c = q.chg >= 0 ? 'up' : 'down';
    day = `<div class="d-chg ${c}">${q.chg >= 0 ? '+' : ''}${fmt(q.chg, decimals(price))}&nbsp;&nbsp;${pct(q.chgPct)} <span class="muted">${src(k) === 'B' ? '24 uur' : live ? 'live' : marketOpenTxt()}</span></div>`;
  }
  let rng = '';
  if (DET.range !== '1D' && DET.pts.length > 1) {
    const first = DET.pts[0].value, last = hover ? hover.value : DET.pts[DET.pts.length - 1].value, d = last - first, c = d >= 0 ? 'up' : 'down';
    rng = `<div class="d-rng ${c}">${d >= 0 ? '+' : ''}${fmt(d, decimals(last))}&nbsp;&nbsp;${pct(d / first * 100)}&nbsp;&nbsp;${RANGE_TXT[DET.range]}</div>`;
  }
  const when = hover ? `<div class="muted d-when">${new Date((hover.time - TZ) * 1000).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: DET.range === '5Y' || DET.range === 'All' ? 'numeric' : undefined, hour: ['1D', '5D', '1M'].includes(DET.range) ? '2-digit' : undefined, minute: ['1D', '5D', '1M'].includes(DET.range) ? '2-digit' : undefined })}</div>` : '';
  const ex = !hover && EXT[k] ? `<div class="d-ext">${extHtml(k)} <span class="muted">${EXT[k].kind === 'pre' ? 'voorbeurs' : 'nabeurs'}</span></div>` : '';
  $('#d-price').innerHTML = `<div class="d-big">${fmt(price)} <small>${cur}</small></div>${hover ? when : day + ex + rng}`;
  const mc = q && q.chg != null ? (q.chg >= 0 ? 'up' : 'down') : '';
  $('#d-mini').innerHTML = `${avatar(k, profile().website)}<b>${fmt(q ? q.price : price)}</b> <span class="${mc}">${q && q.chgPct != null ? pct(q.chgPct) : ''}</span><span class="muted">${esc(sym(k))}</span>`;
}
function marketOpenTxt() { return inUSSession() ? 'vertraagd' : 'bij slot'; }

/* ---------------------------------------------------------------- bereikgrafiek */
function buildDChart() {
  const c = LW.createChart($('#d-cv'), {
    autoSize: true,
    layout: { background: { type: 'solid', color: 'transparent' }, textColor: '#787b86', fontSize: 11, attributionLogo: false },
    grid: { vertLines: { visible: false }, horzLines: { visible: false } },
    rightPriceScale: { visible: false, scaleMargins: { top: 0.1, bottom: 0.12 } },
    leftPriceScale: { visible: false },
    timeScale: { borderVisible: false, fixLeftEdge: true, timeVisible: true, secondsVisible: false },
    crosshair: { mode: LW.CrosshairMode.Magnet, vertLine: { color: '#787b86', labelVisible: false, style: LW.LineStyle.Solid }, horzLine: { visible: false, labelVisible: false } },
    handleScroll: false, handleScale: false,
    trackingMode: { exitMode: 0 },
    localization: { locale: 'nl-NL', priceFormatter: v => fmt(v) },
  });
  DET.chart = c;
  makeDSeries();
  attachDTouch();
  c.timeScale().subscribeSizeChange(() => requestAnimationFrame(drawDAxis));
  c.subscribeCrosshairMove(p => {
    if (!p || p.time == null) return renderDPrice();
    const v = p.seriesData.get(DET.series);
    if (v) renderDPrice(v.value != null ? v : { time: v.time, value: v.close });
  });
}
/* Eigen vingerspoor: vinger opzij = prijs/tijd op dat punt, loslaten = terug naar nu.
 * Omhoog/omlaag vegen laat de browser de pagina scrollen (touch-action: pan-y) en geeft
 * pointercancel; zo kan het spoor nooit meer "vastlopen". */
/* ---------- alarm-schuifje (zoals TradingView) ---------- */
function sliderPrice(p) { const d = decimals(p); return +p.toFixed(d); }
function startSlider() {
  if (!DET.series || !DET.pts.length) return;
  const q = Q[DET.key], now = q ? q.price : DET.pts[DET.pts.length - 1].value;
  DET.slider = { price: sliderPrice(now * 1.01) };
  $('#d-slider').classList.remove('hidden'); $('#sl-hint').classList.remove('hidden');
  $('.d-chart').classList.add('sliding'); $('#d-alert').classList.add('on');
  try { Native.vibrate(20); } catch (e) {}
  placeSlider();
}
function stopSlider() {
  if (!DET.slider) return;
  if (DET.slider.line) { try { DET.series.removePriceLine(DET.slider.line); } catch (e) {} }
  clearInterval(DET.slider.edgeT);
  DET.slider = null;
  const s = $('#d-slider'); if (s) s.classList.add('hidden');
  const h = $('#sl-hint'); if (h) h.classList.add('hidden');
  const c = $('.d-chart'); if (c) c.classList.remove('sliding');
  const a = $('#d-alert'); if (a) a.classList.remove('on');
  try { DET.series && DET.series.priceScale().applyOptions({ autoScale: true }); } catch (e) {} // schaal weer passend maken zonder het schuifje
  requestAnimationFrame(() => requestAnimationFrame(drawDAxis));
}
function placeSlider() {
  const sl = DET.slider; if (!sl || !DET.series) return;
  // lijn verplaatsen i.p.v. steeds opnieuw maken: soepeler slepen
  if (sl.line) { try { sl.line.applyOptions({ price: sl.price }); } catch (e) { sl.line = null; } }
  if (!sl.line) sl.line = DET.series.createPriceLine({ price: sl.price, color: '#d1d4dc', lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false });
  const q = Q[DET.key], now = q ? q.price : (DET.pts.length ? DET.pts[DET.pts.length - 1].value : null);
  const d = now ? (sl.price / now - 1) * 100 : null;
  $('#sl-label').innerHTML = `${fmt(sl.price)}${d != null ? ` <small>${d >= 0 ? '+' : ''}${fmt(d, 2)}%</small>` : ''} <span>🔔</span>`;
  // de schaal kan meeschuiven (schuifje buiten beeld): pas daarna de plek bepalen
  try { const ps = DET.series.priceScale(); ps.applyOptions({ autoScale: true }); } catch (e) {}
  requestAnimationFrame(() => {
    if (!DET.slider || !DET.series) return;
    const y = DET.series.priceToCoordinate(DET.slider.price);
    if (y != null) { const box = $('#d-slider'); box.style.top = y.toFixed(0) + 'px'; box.classList.toggle('below', y < 80); }
    drawDAxis();
  });
}
function attachSlider() {
  const handle = $('#sl-handle'), label = $('#sl-label'), cv = $('#d-cv'), touch = $('#d-touch');
  let drag = false, lastY = 0;
  // vinger naar een prijs: ook boven of onder de grafiek blijft hij doorschuiven (zoals TradingView)
  const moveTo = clientY => {
    if (!DET.slider || !DET.series) return;
    const r = cv.getBoundingClientRect(), top = 10, bot = r.height - 44;
    const y = clientY - r.top; lastY = y;
    const p = DET.series.coordinateToPrice(Math.max(top, Math.min(bot, y)));
    if (p != null && p > 0) { DET.slider.price = sliderPrice(p); placeSlider(); }
    clearInterval(DET.slider.edgeT); DET.slider.edgeT = null;
    if (y <= top || y >= bot) {
      const up = y <= top;
      const id = setInterval(() => {
        if (!drag || !DET.slider || DET.slider.edgeT !== id) { clearInterval(id); return; } // altijd zelf opruimen, ook als het schuifje al weg is
        DET.slider.price = sliderPrice(DET.slider.price * (up ? 1.004 : 0.996)); placeSlider();
      }, 60);
      DET.slider.edgeT = id;
    }
  };
  const down = (ev, el) => { if (!DET.slider) return; drag = true; try { el.setPointerCapture(ev.pointerId); } catch (e) {} ev.stopPropagation(); ev.preventDefault(); moveTo(ev.clientY); };
  const up = () => { drag = false; if (DET.slider) { clearInterval(DET.slider.edgeT); DET.slider.edgeT = null; } };
  handle.addEventListener('pointerdown', ev => down(ev, handle));
  handle.addEventListener('pointermove', ev => { if (drag) moveTo(ev.clientY); });
  // tijdens het schuifje: overal op de grafiek slepen verplaatst de lijn (niet meer annuleren bij aanraken)
  touch.addEventListener('pointerdown', ev => { if (DET.slider) down(ev, touch); }, true);
  touch.addEventListener('pointermove', ev => { if (drag && DET.slider) { ev.stopPropagation(); moveTo(ev.clientY); } }, true);
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => { handle.addEventListener(t, up); touch.addEventListener(t, up); });
  label.addEventListener('click', ev => {
    ev.stopPropagation(); if (!DET.slider) return;
    const price = DET.slider.price; stopSlider();
    openAlertSheet(price, DET.key); // alarm voor dit aandeel, zonder de grote grafiek te veranderen
  });
}
/* bestaande alarmen als oranje stippellijn op de grafiek */
function drawDAlerts() {
  if (!DET.series || !DET.key) return;
  (DET.alertLines || []).forEach(l => { try { DET.series.removePriceLine(l); } catch (e) {} });
  DET.alertLines = S.alerts.filter(a => a.key === DET.key && a.on).map(a => DET.series.createPriceLine({ price: a.price, color: '#ff9800', lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false, title: '🔔 ' + fmt(a.price) }));
}

/* kaarsjes: vakje met O H L C, verandering en tijd boven de vinger (zoals TradingView) */
function showOhlcBox(src, i, x, w) {
  const ob = $('#d-ohlc'); if (!ob) return;
  const p = src[i];
  if (DET.mode !== 'candle' || !p || p.open == null) { ob.classList.add('hidden'); return; }
  const prev = i > 0 ? src[i - 1].close : p.open, ch = p.close - prev, pc = prev ? ch / prev * 100 : 0;
  const cls = p.close >= p.open ? 'up' : 'down', intra = ['1D', '5D', '1M'].includes(DET.range);
  const when = new Date((p.time - TZ) * 1000).toLocaleString('nl-NL', intra
    ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
  ob.innerHTML = `<div class="oh-g"><span>O <b class="${cls}">${fmt(p.open)}</b></span><span>H <b class="${cls}">${fmt(p.high)}</b></span>
    <span>L <b class="${cls}">${fmt(p.low)}</b></span><span>C <b class="${cls}">${fmt(p.close)}</b></span></div>
    <div class="oh-c ${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${fmt(ch)} ${ch >= 0 ? '+' : ''}${fmt(pc, 2)}%</div><div class="oh-t">${when}</div>`;
  ob.classList.remove('hidden');
  const bw = ob.offsetWidth || 170;
  ob.style.left = Math.max(4, Math.min(w - bw - 4, x - bw / 2)) + 'px';
}
function attachDTouch() {
  const el = $('#d-touch'); if (!el) return;
  attachSlider();
  let active = false;
  const show = ev => {
    if (!DET.chart || !DET.series || !DET.pts.length) return;
    const r = el.getBoundingClientRect(), x = ev.clientX - r.left;
    const lg = DET.chart.timeScale().coordinateToLogical(x);
    if (lg == null) return;
    const src = DET.mode === 'candle' ? DET.ohlc : DET.pts;
    const i = Math.max(0, Math.min(src.length - 1, Math.round(lg)));
    const p = src[i]; if (!p) return;
    const val = p.value != null ? p.value : p.close;
    try { DET.chart.setCrosshairPosition(val, p.time, DET.series); } catch (e) {}
    renderDPrice({ time: p.time, value: val });
    showOhlcBox(src, i, x, r.width);
  };
  const end = () => {
    if (!active) return; active = false;
    try { DET.chart && DET.chart.clearCrosshairPosition(); } catch (e) {}
    renderDPrice();
    const ob = $('#d-ohlc'); if (ob) ob.classList.add('hidden');
  };
  el.addEventListener('pointerdown', ev => { if (DET.slider) return; active = true; show(ev); }); // schuifje actief: dat handelt de aanraking af
  el.addEventListener('pointermove', ev => { if (active) show(ev); });
  ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(t => el.addEventListener(t, end));
}

/* lijn (vlak) of kaarsjes, zoals het knopje rechts bij TradingView */
const CANDLE_ICON_HTML = () => $('#d-candle') && $('#d-candle').dataset.ci;
function setModeIcon() {
  const b = $('#d-candle'); if (!b) return;
  if (!b.dataset.ci) b.dataset.ci = b.innerHTML;
  b.innerHTML = DET.mode === 'candle' ? '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l5-6 4 3 6-8 3 3"/><path d="M3 21h18" opacity=".5"/></svg>' : b.dataset.ci;
  b.title = DET.mode === 'candle' ? 'Lijn' : 'Kaarsjes';
}
// prijs-schaal: ook de lijn van het alarm-schuifje moet in beeld passen
function dAutoscale(orig) {
  const r = orig();
  if (r && r.priceRange && DET.slider && DET.slider.price > 0) {
    r.priceRange.minValue = Math.min(r.priceRange.minValue, DET.slider.price);
    r.priceRange.maxValue = Math.max(r.priceRange.maxValue, DET.slider.price);
  }
  return r;
}
function makeDSeries() {
  const c = DET.chart; if (!c) return;
  if (DET.series) { try { c.removeSeries(DET.series); } catch (e) {} DET.series = null; DET.baseLine = null; DET.alertLines = []; DET.zoneLines = []; if (DET.slider) DET.slider.line = null; }
  DET.series = DET.mode === 'candle'
    ? c.addSeries(LW.CandlestickSeries, { autoscaleInfoProvider: dAutoscale, upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, lastValueVisible: false, priceLineVisible: false })
    : c.addSeries(LW.AreaSeries, { autoscaleInfoProvider: dAutoscale, lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerRadius: 5,
        lastPriceAnimation: LW.LastPriceAnimationMode ? LW.LastPriceAnimationMode.Continuous : 1 });
}
/* data in de serie zetten (+ lege rest van de handelsdag bij 1D, zoals TradingView) */
function fillDSeries() {
  if (!DET.series) return;
  const pts = DET.pts, n = pts.length;
  const data = DET.mode === 'candle' ? DET.ohlc.slice() : pts.slice();
  const pad = [];
  if (DET.sessionEnd && n && DET.range === '1D') {
    for (let t = pts[n - 1].time + 300; t <= DET.sessionEnd; t += 300) pad.push({ time: t });
  }
  if (DET.mode !== 'candle') colorDChart();
  DET.series.setData(data.concat(pad));
  if (DET.baseLine) { try { DET.series.removePriceLine(DET.baseLine); } catch (e) {} DET.baseLine = null; }
  if (DET.base != null) DET.baseLine = DET.series.createPriceLine({ price: DET.base, color: '#787b86', lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false });
  // hele breedte gebruiken, met een beetje ruimte rechts van het laatste punt (zoals TradingView)
  const total = n + pad.length;
  if (n) DET.chart.timeScale().setVisibleLogicalRange({ from: 0, to: pad.length ? total - 1 : n - 1 + Math.max(2, n * 0.06) });
  DET.alertLines = []; drawDAlerts();
  DET.zoneLines = []; if (typeof drawDZones === 'function') drawDZones();
  if (DET.slider) { DET.slider.line = null; requestAnimationFrame(placeSlider); }
  requestAnimationFrame(() => requestAnimationFrame(drawDAxis));
}
async function loadRange() {
  const k = DET.key, r = DET.range, gen = ++DET.gen;
  document.querySelectorAll('#d-ranges [data-r]').forEach(b => b.classList.toggle('on', b.dataset.r === r));
  let pts = [], base = null, ohlc = [], sessionEnd = null;
  try {
    if (src(k) === 'B') {
      const [iv, lim] = B_RANGE[r];
      let url = `${BN}/klines?symbol=${sym(k)}&interval=${iv}&limit=${lim}`;
      if (r === 'YTD') url += '&startTime=' + Date.UTC(new Date().getUTCFullYear(), 0, 1);
      const rows = await getJSON(url);
      pts = rows.map(x => ({ time: x[0] / 1000 + TZ, value: +x[4] }));
      ohlc = rows.map(x => ({ time: x[0] / 1000 + TZ, open: +x[1], high: +x[2], low: +x[3], close: +x[4] }));
      if (r === '1D') base = Q[k] && Q[k].prev ? Q[k].prev : rows.length ? +rows[0][1] : null;
    } else {
      const [iv, range] = Y_RANGE[r];
      const j = await getJSON(`${YH}/v8/finance/chart/${encodeURIComponent(sym(k))}?interval=${iv}&range=${range}&includePrePost=false`);
      const res = j.chart.result[0], ts = res.timestamp || [], qq = res.indicators.quote[0] || {}, cl = qq.close || [];
      DET.meta = res.meta;
      for (let i = 0; i < ts.length; i++) {
        if (cl[i] == null) continue;
        const t = ['1D', '5D', '1M'].includes(r) ? ts[i] + TZ : barTime(ts[i], ivOf(Y_RANGE[r][0] === '1wk' ? '1w' : Y_RANGE[r][0] === '1mo' ? '1M' : '1d'));
        pts.push({ time: t, value: cl[i] });
        const o = qq.open && qq.open[i] != null ? qq.open[i] : cl[i];
        ohlc.push({ time: t, open: o, high: qq.high && qq.high[i] != null ? qq.high[i] : Math.max(o, cl[i]), low: qq.low && qq.low[i] != null ? qq.low[i] : Math.min(o, cl[i]), close: cl[i] });
      }
      const dedup = a => { const out = []; for (const p of a) { if (out.length && out[out.length - 1].time >= p.time) out[out.length - 1] = p; else out.push(p); } return out; };
      pts = dedup(pts); ohlc = dedup(ohlc);
      // nog lopende handelsdag: lege ruimte tot het slot (zoals TradingView)
      const reg = res.meta.currentTradingPeriod && res.meta.currentTradingPeriod.regular;
      if (r === '1D' && reg && Date.now() / 1000 < reg.end && pts.length && pts[pts.length - 1].time - TZ >= reg.start) sessionEnd = reg.end + TZ;
      if (r === '1D') base = res.meta.chartPreviousClose != null ? res.meta.chartPreviousClose : res.meta.previousClose;
    }
  } catch (e) {
    // laden mislukt: duidelijk melden in plaats van een lege grafiek
    if (gen === DET.gen && $('#d-axis')) $('#d-axis').innerHTML = '<em class="derr">Grafiek laden lukte niet. Tik op een tijd hieronder (1D, 5D…) om het opnieuw te proberen.</em>';
    return;
  }
  if (gen !== DET.gen || !DET.chart) return;
  DET.pts = pts; DET.ohlc = ohlc; DET.base = base; DET.sessionEnd = sessionEnd;
  fillDSeries();
  renderDHead();
  DET.chart.applyOptions({ timeScale: { timeVisible: ['1D', '5D', '1M'].includes(r) } });
  renderDPrice();
}
/* prijslabels bovenop de grafiek, links, compact ("60 K") zoals TradingView */
function drawDAxis() {
  const box = $('#d-axis'); if (!box || !DET.series || !DET.pts.length) return;
  const vals = DET.mode === 'candle' && DET.ohlc.length ? DET.ohlc.flatMap(c => [c.high, c.low]) : DET.pts.map(p => p.value);
  if (DET.base != null) vals.push(DET.base);
  const min = Math.min(...vals), max = Math.max(...vals);
  const raw = (max - min) / 4 || Math.abs(max) / 10 || 1, p10 = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * p10).find(s => s >= raw) || 10 * p10;
  const h = box.clientHeight, out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 0.01; v += step) {
    const y = DET.series.priceToCoordinate(v);
    if (y == null || y < 14 || y > h - 40) continue;
    out.push(`<span style="top:${y.toFixed(0)}px">${axisLabel(v, step)}</span>`);
  }
  if (typeof detailOverlayTags === 'function') out.push(...detailOverlayTags(h, box.clientWidth));
  box.innerHTML = out.join('');
}
function axisLabel(v, step) {
  if (Math.abs(v) >= 1e6 && step >= 1e4) return (v / 1e6).toLocaleString('nl-NL', { maximumFractionDigits: 2 }) + ' M';
  if (Math.abs(v) >= 1e4 && step >= 100) return (v / 1e3).toLocaleString('nl-NL', { maximumFractionDigits: 1 }) + ' K';
  const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9) + (step / 10 ** Math.floor(Math.log10(step)) === 2.5 ? 1 : 0));
  return v.toLocaleString('nl-NL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function colorDChart() {
  const p = DET.pts; if (!p.length || DET.mode === 'candle') return;
  const ref = DET.base != null ? DET.base : p[0].value, up = p[p.length - 1].value >= ref;
  const col = up ? '#089981' : '#f23645';
  DET.series.applyOptions({ lineColor: col, topColor: up ? 'rgba(8,153,129,.28)' : 'rgba(242,54,69,.28)', bottomColor: 'rgba(0,0,0,0)', crosshairMarkerBackgroundColor: col });
}
// live koers in de 1D-grafiek en de prijs bovenin
onQuote((k, q) => {
  if (!DET.key || k !== DET.key || !DET.chart) return;
  renderDPrice();
  // aandelen: alleen tijdens de handelsdag punten toevoegen (anders groeit de 1D-lijn na het slot of in het weekend
  // door met vlakke punten op het verkeerde tijdstip)
  const tNow = Math.floor(Date.now() / 1000 / 300) * 300 + TZ;
  const yOpen = src(k) !== 'Y' || (DET.sessionEnd && tNow <= DET.sessionEnd);
  if (DET.range === '1D' && DET.pts.length && yOpen) {
    const last = DET.pts[DET.pts.length - 1];
    const t = tNow;
    const pt = { time: Math.max(t, last.time), value: q.price };
    if (pt.time === last.time) DET.pts[DET.pts.length - 1] = pt; else DET.pts.push(pt);
    const lc = DET.ohlc[DET.ohlc.length - 1];
    let cd = null;
    if (lc && pt.time === lc.time) cd = DET.ohlc[DET.ohlc.length - 1] = { time: lc.time, open: lc.open, high: Math.max(lc.high, q.price), low: Math.min(lc.low, q.price), close: q.price };
    else if (lc) { cd = { time: pt.time, open: lc.close, high: Math.max(lc.close, q.price), low: Math.min(lc.close, q.price), close: q.price }; DET.ohlc.push(cd); }
    try {
      if (DET.sessionEnd) { if (!DET.fillT) DET.fillT = setTimeout(() => { DET.fillT = null; fillDSeries(); }, 500); }
      else if (DET.mode === 'candle') { if (cd) DET.series.update(cd); }
      else { DET.series.update(pt); colorDChart(); }
    } catch (e) {}
    if (!DET.axT) DET.axT = setTimeout(() => { DET.axT = null; drawDAxis(); }, 1000);
  }
});

/* ---------------------------------------------------------------- Yahoo-bedrijfsdata (crumb) */
const MODULES = 'price,summaryDetail,defaultKeyStatistics,financialData,assetProfile,calendarEvents,earnings,recommendationTrend,earningsTrend';
const sumCache = {};
async function loadSummary(key) {
  const gen = DET.gen;
  if (sumCache[key] && Date.now() - sumCache[key].t < 30 * 60000) { DET.sum = sumCache[key].d; renderDHead(); renderTabs(); return; }
  let d = null;
  for (let attempt = 0; attempt < 3 && !d; attempt++) {
    try {
      const c = await getCrumb();
      const mods = attempt === 2 ? MODULES.replace(',earningsTrend', '') : MODULES; // laatste poging zonder schattingen
      const j = await getJSON(`${(attempt === 1 ? YH : YH.replace('query1', 'query2'))}/v10/finance/quoteSummary/${encodeURIComponent(sym(key))}?modules=${mods}&crumb=${encodeURIComponent(c)}`);
      d = j.quoteSummary && j.quoteSummary.result && j.quoteSummary.result[0];
    } catch (e) { crumbP = null; }
  }
  if (DET.key !== key) return;
  DET.sum = d || false;
  try { const ed = d && d.calendarEvents && d.calendarEvents.earnings && d.calendarEvents.earnings.earningsDate; if (ed && ed[0] && typeof setEarn === 'function') setEarn(key, rv(ed[0])); } catch (e) {}
  if (d) { sumCache[key] = { t: Date.now(), d }; if (d.assetProfile && d.assetProfile.website && S.sites[key] !== d.assetProfile.website) { S.sites[key] = d.assetProfile.website; store.set('sites', S.sites); } }
  renderDHead(); renderTabs();
}

/* ---------------------------------------------------------------- tabs */
function renderTabs() {
  document.querySelectorAll('#d-tabs [data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === DET.tab));
  const body = $('#d-body'); if (!body) return;
  if (DET.tab === 'news') return renderNews(body);
  renderOverview(body);
}

/* ---------- Nieuws ---------- */
const newsCache = {};
async function renderNews(body) {
  const k = DET.key;
  body.innerHTML = '<div class="card"><div class="empty">Nieuws laden…</div></div>';
  // nieuws max 15 minuten bewaren, anders zag je de hele dag hetzelfde oude nieuws
  let items = newsCache[k] && Date.now() - newsCache[k].at < 15 * 60000 ? newsCache[k].items : null;
  if (!items) {
    const q = src(k) === 'B' ? displaySym(k).split('/')[0] + '-USD' : sym(k);
    try {
      const j = await getJSON(`${YH}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=0&newsCount=25&listsCount=0`);
      items = (j.news || []).sort((a, b) => b.providerPublishTime - a.providerPublishTime);
      newsCache[k] = { items, at: Date.now() };
    } catch (e) { items = null; }
  }
  if (DET.key !== k || DET.tab !== 'news') return;
  if (!items || !items.length) { body.innerHTML = '<div class="card"><div class="empty">Geen nieuws gevonden.</div></div>'; return; }
  body.innerHTML = `<div class="card news">${items.map((n, i) => {
    const d = new Date(n.providerPublishTime * 1000);
    const t = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) + ' · ' + d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
    const thumb = n.thumbnail && n.thumbnail.resolutions && n.thumbnail.resolutions.find(r => r.width <= 200) || null;
    return `<a class="nw" data-i="${i}"><div class="nw-t">${avatar(k)}<span>${t} · ${esc(n.publisher || '')}</span></div><div class="nw-h">${esc(n.title)}</div>${thumb ? '' : ''}</a>`;
  }).join('')}</div>`;
  body.querySelector('.news').onclick = e => {
    const a = e.target.closest('[data-i]'); if (!a) return;
    const n = items[+a.dataset.i]; if (!n || !n.link) return;
    if (window.Native && Native.openUrl) Native.openUrl(n.link); else window.open(n.link, '_blank');
  };
}

/* ---------- Overzicht ---------- */
const staxPre = () => (typeof staxCard === 'function' && DET.key ? staxCard(DET.key) : '');
async function renderOverview(body) {
  const k = DET.key;
  if (src(k) === 'B') return renderCryptoOverview(body);
  const s = DET.sum;
  if (s === null) { body.innerHTML = staxPre() + '<div class="card"><div class="empty">Bedrijfsgegevens laden…</div></div>'; techAndSeasonals(body, true); return; }
  if (s === false) {
    body.innerHTML = staxPre() + keyStatsFromMeta() + '<div class="card"><div class="note" style="padding:0">Een deel van de bedrijfsgegevens (dividend, resultaten) kon niet bij Yahoo worden opgehaald. Probeer het later nog eens.</div></div>' + '<div id="d-fund"></div><div id="d-extra"></div>' + analystCard(k, null, Q[k] && Q[k].price);
    if (typeof renderFund === 'function') renderFund(k, null);
    techAndSeasonals(body); return;
  }
  const sd = s.summaryDetail || {}, ks = s.defaultKeyStatistics || {}, fd = s.financialData || {}, pr = s.price || {}, ap = s.assetProfile || {}, ce = s.calendarEvents || {}, ea = s.earnings || {};
  const cur = rv(pr.currency) || pr.currency || 'USD';
  const price = (Q[k] && Q[k].price) || rv(pr.regularMarketPrice);
  let h = '';
  // Kerncijfers
  h += card('Kerncijfers', rows([
    ['Volume', big(rv(sd.volume) || rv(pr.regularMarketVolume))],
    ['Gem. volume (3M)', big(rv(sd.averageVolume))],
    ['Beurswaarde', big(rv(sd.marketCap) || rv(pr.marketCap), cur)],
    ['Dividendrendement', sd.dividendYield ? pctTxt(rv(sd.dividendYield)) : '—'],
    ['Koers/winst (TTM)', rv(sd.trailingPE) != null ? fmt(rv(sd.trailingPE), 2) : '—'],
    ['Winst per aandeel (TTM)', rv(ks.trailingEps) != null ? fmt(rv(ks.trailingEps), 2) + ` <small>${cur}</small>` : '—'],
    ['Nettowinst (FY)', big(rv(ks.netIncomeToCommon), cur)],
    ['Omzet (FY)', big(rv(fd.totalRevenue), cur)],
    ['Vrij verhandelbare aandelen', big(rv(ks.floatShares))],
    ['Beta (5J)', rv(sd.beta) != null ? fmt(rv(sd.beta), 2) : '—'],
  ]));
  // Dividend
  if (rv(sd.dividendRate)) {
    const payout = rv(sd.payoutRatio) || 0;
    h += card('Dividend', donut(payout) + rows([
      ['Dividendrendement TTM', pctTxt(rv(sd.trailingAnnualDividendYield) || rv(sd.dividendYield))],
      ['Dividend per jaar', fmt(rv(sd.dividendRate), 2) + ` <small>${cur}</small>`],
      ['Volgende uitbetaling', dateTxt(rv(ce.dividendDate))],
      ['Volgende ex-dividenddatum', dateTxt(rv(ce.exDividendDate) || rv(sd.exDividendDate))],
    ]));
  }
  // Winst-en-verliesrekening
  const fc = ea.financialsChart || {};
  if ((fc.quarterly && fc.quarterly.length) || (fc.yearly && fc.yearly.length)) {
    h += card('Winst-en-verliesrekening', `<div class="seg" id="inc-seg"><button data-p="yearly">Jaarlijks</button><button data-p="quarterly" class="on">Per kwartaal</button></div><div id="inc-chart">${incomeSvg(fc.quarterly || [])}</div>`);
  }
  // Earnings
  const ec = ea.earningsChart || {};
  if (ec.quarterly && ec.quarterly.length) {
    const nextD = ec.earningsDate && ec.earningsDate[0] ? rv(ec.earningsDate[0]) : null;
    h += card('Earnings', earningsSvg(ec) + rows([
      ['Volgende kwartaalcijfers', nextD ? '≈ ' + dateTxt(nextD) : '—'],
      ['Periode', esc(ec.currentQuarterEstimateDate && ec.currentQuarterEstimateYear ? ec.currentQuarterEstimateDate.toUpperCase() + ' ' + ec.currentQuarterEstimateYear : '—')],
      ['Verwachte winst per aandeel', rv(ec.currentQuarterEstimate) != null ? fmt(rv(ec.currentQuarterEstimate), 2) + ` <small>${cur}</small>` : '—'],
      ['Verwachte omzet', ce.earnings && ce.earnings.revenueAverage ? big(rv(ce.earnings.revenueAverage), cur) : '—'],
    ]));
  }
  h += '<div id="d-fund"></div><div id="d-extra"></div>';
  const analyst = analystCard(k, s, price);
  // Medewerkers
  let emp = '';
  const n = ap.fullTimeEmployees;
  if (n) {
    const rev = rv(fd.totalRevenue), ni = rv(ks.netIncomeToCommon);
    emp = card('Medewerkers', rows([
      ['Medewerkers (FY)', big(n)],
      ['Omzet per medewerker', rev ? big(rev / n, cur) : '—'],
      ['Nettowinst per medewerker', ni ? big(ni / n, cur) : '—'],
    ]));
  }
  // Over
  let about = '';
  if (ap.sector || ap.longBusinessSummary) {
    const ceo = (ap.companyOfficers || []).find(o => /CEO|Chief Executive/i.test(o.title || '')) || (ap.companyOfficers || [])[0];
    const site = ap.website ? ap.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : '';
    about = card('Over', rows([
      ['Sector', esc(ap.sector || '—')],
      ['Branche', esc(ap.industry || '—')],
      ['CEO', esc(ceo ? ceo.name : '—')],
      ['Website', site ? `<a class="lnk" data-url="${esc(ap.website)}">${esc(site)}</a>` : '—'],
      ['Hoofdkantoor', esc([ap.city, ap.country].filter(Boolean).join(', ') || '—')],
    ]) + (ap.longBusinessSummary ? `<div class="about clamp" id="about">${esc(ap.longBusinessSummary)}</div><button class="more" id="about-more">⌄</button>` : ''));
  }
  body.innerHTML = staxPre() + h + analyst + emp + about;
  // interactie
  const seg = $('#inc-seg');
  if (seg) seg.onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); $('#inc-chart').innerHTML = incomeSvg(fc[b.dataset.p] || []); };
  const more = $('#about-more'); if (more) more.onclick = () => { $('#about').classList.toggle('clamp'); more.textContent = $('#about').classList.contains('clamp') ? '⌄' : '⌃'; };
  body.querySelectorAll('.lnk').forEach(a => a.onclick = () => { const u = a.dataset.url; if (window.Native && Native.openUrl) Native.openUrl(u); });
  if (typeof renderFund === 'function') renderFund(k, s);
  techAndSeasonals(body);
}
/* analistenoordeel: financialData → anders recommendationTrend → anders v7-quote (averageAnalystRating) */
function analystCard(k, s, price) {
  s = s || {};
  const fd = s.financialData || {}, rt = ((s.recommendationTrend || {}).trend || [])[0];
  let mean = rv(fd.recommendationMean), n = rv(fd.numberOfAnalystOpinions), src2 = '';
  if (!mean && rt) {
    const w = [[rt.strongBuy, 1], [rt.buy, 2], [rt.hold, 3], [rt.sell, 4], [rt.strongSell, 5]], tot = w.reduce((a, [c]) => a + (c || 0), 0);
    if (tot) { mean = w.reduce((a, [c, v]) => a + (c || 0) * v, 0) / tot; n = n || tot; }
  }
  if (!mean && typeof AR !== 'undefined' && AR[k]) { const m = parseFloat(String(AR[k])); if (m > 0) { mean = m; src2 = ' (gemiddelde uit de koerslijst)'; } }
  if (!mean) return card('Analistenoordeel', '<div class="note" style="padding:0">Voor dit aandeel is er nu geen analistenoordeel bij Yahoo te vinden.</div>');
  const score = Math.max(-1, Math.min(1, (3 - mean) / 2)), tgt = rv(fd.targetMeanPrice);
  const lst = rt ? `<div class="an-bars">${[['Sterk kopen', rt.strongBuy, '#089981'], ['Kopen', rt.buy, '#4caf50'], ['Houden', rt.hold, '#787b86'], ['Verkopen', rt.sell, '#ff7b52'], ['Sterk verkopen', rt.strongSell, '#f23645']].map(([t, c, col]) => `<div><span>${t}</span><i style="width:${Math.round((c || 0) / Math.max(1, (rt.strongBuy || 0) + (rt.buy || 0) + (rt.hold || 0) + (rt.sell || 0) + (rt.strongSell || 0)) * 100)}%;background:${col}"></i><b>${c || 0}</b></div>`).join('')}</div>` : '';
  return card('Analistenoordeel', gauge(score, 'analist') + rows([
    ['Koersdoel over 1 jaar', tgt && price ? `${fmt(tgt, 2)} <span class="${tgt >= price ? 'up' : 'down'}">(${pct((tgt / price - 1) * 100)})</span>` : '—'],
    ['Laagste / hoogste koersdoel', rv(fd.targetLowPrice) && rv(fd.targetHighPrice) ? `${fmt(rv(fd.targetLowPrice), 2)} / ${fmt(rv(fd.targetHighPrice), 2)}` : '—'],
    ['Aantal analisten', n || '—'],
  ]) + lst + `<div class="note" style="padding:6px 0 0">Mening van analisten via Yahoo${src2}. Geen advies van de app.</div>`);
}
function keyStatsFromMeta() {
  const m = DET.meta || {};
  return card('Kerncijfers', rows([
    ['Volume', big(m.regularMarketVolume)],
    ['Dagbereik', m.regularMarketDayLow ? fmt(m.regularMarketDayLow) + ' – ' + fmt(m.regularMarketDayHigh) : '—'],
    ['52-weken bereik', m.fiftyTwoWeekLow ? fmt(m.fiftyTwoWeekLow) + ' – ' + fmt(m.fiftyTwoWeekHigh) : '—'],
  ]));
}
async function renderCryptoOverview(body) {
  const k = DET.key;
  body.innerHTML = '<div class="card"><div class="empty">Laden…</div></div>';
  let t = null; try { t = await getJSON(`${BN}/ticker/24hr?symbol=${sym(k)}`); } catch (e) {}
  if (DET.key !== k || DET.tab !== 'ov') return;
  const base = displaySym(k).split('/')[0], quote = displaySym(k).split('/')[1] || '';
  body.innerHTML = staxPre() + (t ? card('Kerncijfers (24 uur)', rows([
    ['Volume', big(+t.volume, base)],
    ['Volume in ' + quote, big(+t.quoteVolume, quote)],
    ['Hoogste', fmt(+t.highPrice)],
    ['Laagste', fmt(+t.lowPrice)],
    ['Gem. prijs', fmt(+t.weightedAvgPrice)],
    ['Aantal trades', big(+t.count)],
  ])) : '') + '<div id="d-extra"></div>';
  techAndSeasonals(body);
}
/* seizoenen + technische analyse (uit dagkoersen, zelf berekend) */
async function techAndSeasonals(body, only) {
  const k = DET.key;
  let rows = [];
  try {
    if (src(k) === 'B') {
      const r = await getJSON(`${BN}/klines?symbol=${sym(k)}&interval=1d&limit=1000`);
      rows = r.map(x => ({ time: x[0] / 1000, open: +x[1], high: +x[2], low: +x[3], close: +x[4] }));
    } else {
      const j = await getJSON(`${YH}/v8/finance/chart/${encodeURIComponent(sym(k))}?interval=1d&range=5y`);
      const res = j.chart.result[0], q = res.indicators.quote[0];
      res.timestamp.forEach((ts, i) => { if (q.close[i] != null) rows.push({ time: ts, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i] }); });
    }
  } catch (e) {
    // dagkoersen lukten niet: 'Hoogste ooit' haalt zijn eigen gegevens, dus die toch tonen
    if (DET.key === k && DET.tab === 'ov' && typeof renderAth === 'function') renderAth(k);
    return;
  }
  if (DET.key !== k || DET.tab !== 'ov') return;
  DET.dayRows = rows;
  if (typeof renderRsiMeter === 'function') renderRsiMeter(k, rows);
  if (typeof renderAth === 'function') renderAth(k);
  const box = $('#d-extra'); if (!box) return;
  let h = '';
  const sea = seasonalsSvg(rows); if (sea) h += card('Seizoenspatroon', sea);
  const tech = technicals(rows); if (tech) h += card('Technische analyse', gauge(tech.score, 'tech') + `<div class="note" style="padding:4px 0 0;text-align:center">${tech.buy} kopen · ${tech.neutral} neutraal · ${tech.sell} verkopen (dagbasis)</div>`);
  box.innerHTML = h;
}

/* ---------------------------------------------------------------- bouwstenen */
const card = (title, inner) => `<div class="card"><div class="card-t">${title}</div>${inner}</div>`;
const rows = list => `<div class="kv">${list.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;

function gauge(score, kind) {
  // score -1 (sterk verkopen) .. +1 (sterk kopen); zelfde grenzen als TradingView
  const label = score <= -0.5 ? 'Sterk verkopen' : score < -0.1 ? 'Verkopen' : score <= 0.1 ? 'Neutraal' : score < 0.5 ? 'Kopen' : 'Sterk kopen';
  const cls = score < -0.1 ? 'down' : score > 0.1 ? 'up' : '';
  const R = 90, cx = 150, cy = 120;
  const pt = (a, r = R) => [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  const arc = (a0, a1, r = R) => { const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r); return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r},${r} 0 0 ${a0 > a1 ? 1 : 0} ${x1.toFixed(1)},${y1.toFixed(1)}`; };
  const ang = Math.PI / 2 - score * Math.PI / 2; // +1 => 0 rad (rechts), -1 => pi (links)
  const col = score < 0 ? (kind === 'tech' ? '#c2185b' : '#f9a825') : '#089981';
  const [nx, ny] = pt(ang, R - 14);
  return `<svg viewBox="0 0 300 165" class="gauge">
    <path d="${arc(Math.PI, 0)}" stroke="#2a2e39" stroke-width="12" fill="none" stroke-linecap="butt"/>
    <path d="${arc(Math.PI / 2, ang)}" stroke="${col}" stroke-width="12" fill="none"/>
    <text x="18" y="112" class="gl">Sterk verkopen</text><text x="62" y="44" class="gl">Verkopen</text>
    <text x="150" y="20" class="gl" text-anchor="middle">Neutraal</text>
    <text x="238" y="44" class="gl" text-anchor="end">Kopen</text><text x="282" y="112" class="gl" text-anchor="end">Sterk kopen</text>
    <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#d1d4dc" stroke-width="3" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="6" fill="#d1d4dc"/>
    <text x="150" y="152" text-anchor="middle" class="gv ${cls}">${label}</text></svg>`;
}
function donut(ratio) {
  const r = 52, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, ratio || 0));
  return `<svg viewBox="0 0 300 170" class="donut">
    <circle cx="150" cy="80" r="${r}" stroke="#2a2e39" stroke-width="22" fill="none"/>
    <circle cx="150" cy="80" r="${r}" stroke="#089981" stroke-width="22" fill="none" stroke-dasharray="${(v * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 150 80)"/>
    <text x="150" y="87" text-anchor="middle" class="dv">${fmt(v * 100, 2)}%</text>
    <rect x="52" y="152" width="9" height="9" rx="2" fill="#2a2e39"/><text x="66" y="161" class="gl">Ingehouden winst</text>
    <rect x="170" y="152" width="9" height="9" rx="2" fill="#089981"/><text x="184" y="161" class="gl">Uitbetaling (TTM)</text></svg>`;
}
function incomeSvg(list) {
  list = list.slice(-5);
  if (!list.length) return '<div class="empty">Geen data</div>';
  const W = 320, H = 190, L = 40, Rr = 44, T = 10, B = 40, cw = W - L - Rr, ch = H - T - B;
  const rev = list.map(x => rv(x.revenue) || 0), ern = list.map(x => rv(x.earnings) || 0);
  const mx = Math.max(...rev, ...ern, 1), mg = list.map((x, i) => rev[i] ? ern[i] / rev[i] : 0);
  const mMin = Math.min(...mg, 0), mMax = Math.max(...mg) || 1;
  const step = cw / list.length, bw = Math.min(14, step / 3.2);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="fin">`;
  for (let i = 0; i <= 4; i++) { const y = T + ch * i / 4; s += `<line x1="${L}" x2="${L + cw}" y1="${y}" y2="${y}" stroke="#2a2e39"/><text x="${W - 2}" y="${y + 4}" text-anchor="end" class="ax">${big(mx * (1 - i / 4)).replace(/<[^>]+>/g, '')}</text><text x="2" y="${y + 4}" class="ax">${fmt((mMax - (mMax - mMin) * i / 4) * 100, 1)}%</text>`; }
  const pts = [];
  list.forEach((x, i) => {
    const cx = L + step * i + step / 2, hr = rev[i] / mx * ch, he = Math.max(0, ern[i]) / mx * ch;
    s += `<rect x="${cx - bw - 1}" y="${T + ch - hr}" width="${bw}" height="${hr}" fill="#2962ff" rx="1"/>`;
    s += `<rect x="${cx + 1}" y="${T + ch - he}" width="${bw}" height="${he}" fill="#4dd0e1" rx="1"/>`;
    s += `<text x="${cx}" y="${H - 22}" text-anchor="middle" class="ax">${esc(String(x.date).replace(/^(\d)Q(\d{2})(\d{2})$/, "Q$1 '$3"))}</text>`;
    pts.push([cx, T + ch - (mg[i] - mMin) / (mMax - mMin || 1) * ch]);
  });
  s += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="#ff9800" stroke-width="2"/>`;
  pts.forEach(p => s += `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="#131722" stroke="#ff9800" stroke-width="2"/>`);
  s += `<rect x="40" y="${H - 11}" width="9" height="9" rx="2" fill="#2962ff"/><text x="53" y="${H - 3}" class="ax">Omzet</text>
    <rect x="110" y="${H - 11}" width="9" height="9" rx="2" fill="#4dd0e1"/><text x="123" y="${H - 3}" class="ax">Nettowinst</text>
    <rect x="200" y="${H - 11}" width="9" height="9" rx="2" fill="#ff9800"/><text x="213" y="${H - 3}" class="ax">Nettomarge %</text></svg>`;
  return s;
}
function earningsSvg(ec) {
  const q = ec.quarterly.slice(-4).map(x => ({ d: x.date, a: rv(x.actual), e: rv(x.estimate) }));
  if (rv(ec.currentQuarterEstimate) != null) q.push({ d: (ec.currentQuarterEstimateDate || '') + (ec.currentQuarterEstimateYear || ''), a: null, e: rv(ec.currentQuarterEstimate) });
  const vals = q.flatMap(x => [x.a, x.e]).filter(v => v != null);
  if (!vals.length) return '';
  const W = 320, H = 170, L = 10, Rr = 44, T = 14, B = 40, cw = W - L - Rr, ch = H - T - B;
  const mx = Math.max(...vals) * 1.2, mn = Math.min(0, ...vals);
  const y = v => T + ch - (v - mn) / (mx - mn || 1) * ch, step = cw / q.length;
  let s = `<svg viewBox="0 0 ${W} ${H}" class="fin">`;
  for (let i = 0; i <= 4; i++) { const yy = T + ch * i / 4; s += `<line x1="${L}" x2="${L + cw}" y1="${yy}" y2="${yy}" stroke="#2a2e39"/><text x="${W - 2}" y="${yy + 4}" text-anchor="end" class="ax">${fmt(mx - (mx - mn) * i / 4, 2)}</text>`; }
  q.forEach((x, i) => {
    const cx = L + step * i + step / 2;
    if (x.e != null) s += `<circle cx="${cx}" cy="${y(x.e)}" r="11" fill="none" stroke="#787b86" stroke-width="1.5"/>`;
    if (x.a != null) s += `<circle cx="${cx}" cy="${y(x.a)}" r="11" fill="${x.e == null || x.a >= x.e ? '#089981' : '#f23645'}"/>`;
    s += `<text x="${cx}" y="${H - 22}" text-anchor="middle" class="ax">${esc(String(x.d).replace(/^(\d)Q(\d{2})(\d{2})$/, "Q$1 '$3"))}</text>`;
  });
  s += `<circle cx="104" cy="${H - 7}" r="5" fill="#089981"/><text x="113" y="${H - 3}" class="ax">Werkelijk</text>
    <circle cx="184" cy="${H - 7}" r="5" fill="none" stroke="#787b86"/><text x="193" y="${H - 3}" class="ax">Verwachting</text></svg>`;
  return s;
}
function seasonalsSvg(rowsIn) {
  if (rowsIn.length < 30) return '';
  const byYear = {};
  for (const r of rowsIn) { const d = new Date(r.time * 1000), yr = d.getUTCFullYear(); (byYear[yr] = byYear[yr] || []).push({ doy: (Date.UTC(yr, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(yr, 0, 1)) / 86400000, c: r.close }); }
  const years = Object.keys(byYear).map(Number).sort().slice(-3).reverse();
  const W = 320, H = 190, L = 6, Rr = 6, T = 10, B = 48, cw = W - L - Rr, ch = H - T - B;
  const lines = years.map(y => { const a = byYear[y], f = a[0].c; return a.map(p => [p.doy, (p.c / f - 1) * 100]); });
  const all = lines.flat().map(p => p[1]); const mx = Math.max(...all, 1), mn = Math.min(...all, -1);
  const X = d => L + d / 365 * cw, Y = v => T + ch - (v - mn) / (mx - mn) * ch;
  const cols = ['#2962ff', '#00c853', '#ff9800'];
  let s = `<svg viewBox="0 0 ${W} ${H}" class="fin">`;
  [0, 90, 181, 273].forEach((d, i) => { s += `<line x1="${X(d)}" x2="${X(d)}" y1="${T}" y2="${T + ch}" stroke="#2a2e39" stroke-dasharray="4 4"/><text x="${X(d) + 2}" y="${H - 30}" class="ax">${['jan', 'apr', 'jul', 'okt'][i]}</text>`; });
  s += `<line x1="${L}" x2="${L + cw}" y1="${Y(0)}" y2="${Y(0)}" stroke="#787b86" stroke-width="1"/>`;
  lines.slice().reverse().forEach((ln, ri) => { const i = lines.length - 1 - ri; s += `<polyline points="${ln.map(p => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join(' ')}" fill="none" stroke="${cols[i]}" stroke-width="${i === 0 ? 2 : 1.4}"/>`; });
  if (lines[0].length) { const p = lines[0][lines[0].length - 1]; s += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="4" fill="${cols[0]}"/>`; }
  years.forEach((y, i) => { s += `<circle cx="${80 + i * 70}" cy="${H - 8}" r="5" fill="${cols[i]}"/><text x="${89 + i * 70}" y="${H - 4}" class="ax">${y}</text>`; });
  return s + '</svg>';
}
function technicals(r) {
  if (r.length < 60) return null;
  const c = r.map(x => x.close), last = c[c.length - 1];
  let buy = 0, sell = 0, neutral = 0;
  const vote = v => v > 0 ? buy++ : v < 0 ? sell++ : neutral++;
  // voortschrijdende gemiddelden
  for (const n of [10, 20, 30, 50, 100, 200]) {
    if (c.length < n) continue;
    const s = smaArr(c, n), e = emaArr(c, n);
    vote(Math.sign(last - s[s.length - 1])); vote(Math.sign(last - e[e.length - 1]));
  }
  // oscillatoren
  const rsiL = computeInd({ t: 'rsi', p: [14] }, r, 86400)[0].data, rsi = rsiL[rsiL.length - 1].value, rsiP = rsiL[rsiL.length - 2].value;
  vote(rsi < 30 && rsi > rsiP ? 1 : rsi > 70 && rsi < rsiP ? -1 : 0);
  const st = computeInd({ t: 'stoch', p: [14, 3, 3] }, r, 86400), k = st[0].data[st[0].data.length - 1].value, d = st[1].data[st[1].data.length - 1].value;
  vote(k < 20 && k > d ? 1 : k > 80 && k < d ? -1 : 0);
  const m = computeInd({ t: 'macd', p: [12, 26, 9] }, r, 86400), ml = m[1].data[m[1].data.length - 1].value, sg = m[2].data[m[2].data.length - 1].value;
  vote(Math.sign(ml - sg));
  const mom = last - c[c.length - 11], momP = c[c.length - 2] - c[c.length - 12];
  vote(mom > momP ? 1 : mom < momP ? -1 : 0);
  const tot = buy + sell + neutral;
  return { score: (buy - sell) / tot, buy, sell, neutral };
}

/* ---------------------------------------------------------------- koppelen aan de app */
const _onBack = window.onBack;
window.onBack = () => {
  if (!$('#sheet').classList.contains('hidden')) return _onBack();
  if (detailOpen()) { closeDetail(); return true; }
  return _onBack();
};

// terug na een tijdje weg (telefoon sliep): korte grafieken (1D/5D) opnieuw ophalen, zodat er geen rechte streep over het gat komt
(() => {
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 10 * 60000 && DET.key && (DET.range === '1D' || DET.range === '5D')) loadRange();
    hiddenAt = 0;
  });
})();
