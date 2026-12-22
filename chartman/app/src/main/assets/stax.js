/* CHARTMAN × STAX: Malukus eigen analyse in de app, plus eigen aankopen en kwartaalcijfers-vlag.
 *
 * STAX-gegevens per aandeel (S.stax.items['Y:TICKER']):
 *   rank, naam, map ('STOX'|'XTRA'), score, moat, iw, z [Z1..Z4] (uit het bestand, of berekend),
 *   warnUnder (⚠-grens), rel (betrouwbaarheid), oordeel, oordeelDatum, waarschuwingen[], cijfers, star, extra
 * Zones zonder bestand: Z1 90%, Z2 80%, Z3 70%, Z4 60% van de IW; ⚠-grens 2/3 × IW.
 * HET OORDEEL REKENT DE APP NOOIT ZELF UIT: het komt uit het STAX-bestand (of is "—").
 *
 * Plakken (watchlist ✎ → "STAX-lijst plakken"): het oude tekstformaat ("1 Nvidia (NVDA) 8,0 $268,13 …")
 * of het JSON-formaat { "stax_chartman": 1, "datum", "lijst", "aandelen": [...] }.
 */
'use strict';
/* ✏️ ZELF AANPASSEN: wat er over de angstmeters schuift.
 * Zet tussen de aanhalingstekens een emoji (bijv. '🐂') of de naam van een plaatje
 * dat je in deze map (assets) hebt gezet (bijv. 'hebzucht.gif'). Bewegende gif mag ook.
 *   METER_ANGST     = getal 0 t/m 49  (angst)
 *   METER_HEBZUCHT  = getal 50 t/m 100 (hebzucht)                                    */
const METER_ANGST = '🔥';
const METER_HEBZUCHT = 'jewe.gif';
function meterIcon(v) {
  const x = (+v >= 50) ? METER_HEBZUCHT : METER_ANGST;
  return /\.(png|gif|webp|jpe?g|svg)$/i.test(x) ? `<img src="${esc(x)}" alt="">` : esc(x);
}


const ZONE_PCT = [0.9, 0.8, 0.7, 0.6];
const STAX_DEFAULT = {
  updated: '2026-12-08',
  rows: [
    ['NVDA', 8.0, 268.13, 'Hoog'], ['AMAT', 8.0, 171.13, 'Hoog'], ['TER', 8.0, 174.76, 'Hoog'], ['LRCX', 8.0, 116.79, 'Hoog'],
    ['CARG', 8.0, 36.01, 'Middel', 1], ['AVGO', 6.7, 276.64, 'Hoog'], ['CRDO', 6.7, 90.89, 'Laag'], ['STX', 6.7, 185.91, 'Middel'],
    ['WDC', 6.7, 98.87, 'Middel'], ['SMTC', 6.7, 66.21, 'Laag', 1], ['ANET', 6.7, 137.44, 'Hoog'], ['RDDT', 6.7, 130.55, 'Middel'],
    ['MU', 6.7, 600.50, 'Middel'], ['APP', 6.7, 433.88, 'Middel'], ['ONTO', 6.7, 139.19, 'Middel'], ['FORM', 6.7, 53.37, 'Hoog'],
    ['GRND', 6.7, 7.82, 'Laag', 1], ['CDNS', 6.7, 106.11, 'Middel'], ['OPRA', 6.7, 21.09, 'Hoog', 1], ['FTNT', 6.7, 88.57, 'Hoog'],
    ['VEEV', 6.7, 180.14, 'Hoog'], ['SAP', 6.7, 183.71, 'Middel'], ['ADBE', 6.7, 447.43, 'Middel'], ['TEL', 6.7, 190.39, 'Hoog', 1],
    ['QLYS', 6.7, 142.98, 'Hoog'], ['MITK', 6.7, 11.54, 'Middel', 1], ['MANH', 6.7, 86.91, 'Middel', 1], ['AAPL', 6.7, 180.02, 'Hoog', 1],
    ['NICE', 6.7, 133.65, 'Laag'], ['FFIV', 6.7, 224.62, 'Middel'],
  ],
};
function staxFromRows(rows, updated) {
  const items = {};
  rows.forEach(([t, score, iw, rel, star], i) => { items['Y:' + t] = { rank: i + 1, map: 'STOX', score, iw, rel, star: !!star }; });
  return { updated, items };
}
S.stax = store.get('stax', null) || staxFromRows(STAX_DEFAULT.rows, STAX_DEFAULT.updated);
// extra aandelen buiten de top 30 (zelf ingevuld; blijven bewaard bij een nieuwe lijst)
if (!S.stax.items['Y:FRSH'] && !store.get('stax_frsh', 0)) {
  S.stax.items['Y:FRSH'] = { rank: 0, map: 'XTRA', score: 2.7, iw: 9.96, rel: '—', star: false, extra: true };
  store.set('stax_frsh', 1);
}
store.set('stax', S.stax);
S.staxZone = store.get('stax_zone', {}); // laatst gemelde zone per aandeel
S.buys = store.get('buys', {});          // eigen aankopen: { key: {price, qty, date} }
S.staxNoti = store.get('stax_noti', {}); // laatste zone-melding per aandeel { z, at }
S.earn = store.get('earn', {});          // volgende kwartaalcijfers uit Yahoo: { key: ms }
(() => { const old = Date.now() - 400 * 86400000; let ch = false; Object.keys(S.earn).forEach(k => { if (!(S.earn[k] > old)) { delete S.earn[k]; ch = true; } }); if (ch) store.set('earn', S.earn); })();

/* ================================================================ rekenen */
const dash = v => (v == null || v === '' ? '—' : v);
const ymdToMs = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], 12) : null; };
// "2026-12-21" → "21 dec 2026" (lukt het niet, dan de tekst zoals hij is)
const niceYmd = v => { const ms = v ? ymdToMs(v) : null; return ms ? new Date(ms).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : (v || '—'); };
const shortDate = ms => { const d = new Date(ms); return d.getDate() + '-' + (d.getMonth() + 1); };
function staxInfo(key, price) {
  const it = S.stax.items[key]; if (!it) return null;
  const z = Array.isArray(it.z) && it.z.length === 4 && it.z.every(v => v > 0) ? it.z.slice() : ZONE_PCT.map(p => +(it.iw * p).toFixed(2));
  const warnUnder = it.warnUnder != null ? it.warnUnder : +(it.iw * 2 / 3).toFixed(2);
  const warnOver = it.warnOver != null ? it.warnOver : +(it.iw * 2).toFixed(2);
  const out = { ...it, z, warnUnder, warnOver, zone: 0, near: false, warn: false, warnHigh: false, dist: null };
  if (price == null || !(price > 0)) return out;
  for (let i = 3; i >= 0; i--) if (price <= z[i]) { out.zone = i + 1; break; }
  out.dist = (price / z[0] - 1) * 100;
  out.near = out.zone === 0 && out.dist < 5;
  out.warnHigh = price > warnOver;
  out.warn = price < warnUnder || out.warnHigh;
  return out;
}
const priceOf = k => (Q[k] && Q[k].price) || null;

/* volgende kwartaalcijfers: eerst uit het STAX-bestand, anders uit Yahoo */
function earnMs(k) {
  const it = S.stax.items[k];
  const f = it && ymdToMs(it.cijfers);
  const y = S.earn[k] && S.earn[k] > Date.now() - 86400000 ? S.earn[k] : null;
  // STAX kan de VORIGE cijferdag geven; weet Yahoo al een nieuwe datum, dan die
  if (f && daysUntil(f) < 0 && y && daysUntil(y) >= 0) return y;
  return f || y;
}
function setEarn(k, sec) {
  if (!sec) return;
  const ms = sec * 1000;
  if (S.earn[k] !== ms) { S.earn[k] = ms; store.set('earn', S.earn); }
}
const dayStart = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const daysUntil = ms => Math.round((dayStart(ms) - dayStart(Date.now())) / 86400000); // 0 = vandaag, <0 = al geweest

/* ================================================================ labels */
const OORDEEL_CLS = { 'KOPEN': 'buy', 'WACHTEN': 'wait', 'EERST CONTROLEREN': 'check', 'CONTROLEREN': 'check' };
function zoneBadge(info) {
  if (!info) return '';
  if (info.zone) return `<span class="zb z${info.zone}">Z${info.zone}${info.warn ? ' ⚠' : ''}</span>`;
  if (info.warn) return `<span class="zb warn">⚠</span>`;
  if (info.near) return `<span class="zb near">dichtbij</span>`;
  return '';
}
function oordeelBadge(it, long) {
  if (it && !it.oordeel && it.fromFile && !long) return '<span class="ob none" title="geen oordeel">—</span>';
  if (!it || !it.oordeel) return '';
  const o = String(it.oordeel).toUpperCase(), cls = OORDEEL_CLS[o] || 'wait';
  const txt = !long && o === 'EERST CONTROLEREN' ? 'CONTROLEREN' : o;
  return `<span class="ob ${cls}">${esc(txt)}</span>`;
}
function relSmall(it) { return it && it.rel === 'Laag' ? '<span class="rel-low">Laag</span>' : ''; }
function earnBadge(k) {
  const ms = earnMs(k); if (!ms) return '';
  const d = daysUntil(ms);
  return d >= 0 && d <= 7 ? `<span class="eb" title="Kwartaalcijfers ${shortDate(ms)}">E</span>` : '';
}
function buyResult(k) {
  const b = S.buys[k], p = priceOf(k);
  if (!b || !(b.price > 0) || !p) return null;
  return (p / b.price - 1) * 100;
}

/* ================================================================ watchlist */
function staxRowExtras(k) {
  const id = cssId(k);
  return { badge: `<span id="zb-${id}">${rowBadges(k)}</span>`, line: `<div class="sx" id="sx-${id}">${rowLine(k)}</div>` };
}
function rowBadges(k) {
  const it = S.stax.items[k];
  const info = it ? staxInfo(k, priceOf(k)) : null;
  return zoneBadge(info) + oordeelBadge(it) + relSmall(it) + earnBadge(k);
}
function rowLine(k) {
  const parts = [];
  const it = S.stax.items[k];
  if (it) {
    const info = staxInfo(k, priceOf(k));
    let s = `<span class="sx-score">STAX ${info.score != null ? fmt(info.score, 1) : '—'}</span> · Z1 ${curSym(k)}${fmt(info.z[0])}`;
    if (!info.zone && info.dist != null) s += ` · ${info.dist >= 0 ? '+' : ''}${fmt(info.dist, 0)}% tot Z1`;
    if (it.oordeelDatum && ymdToMs(it.oordeelDatum)) s += ` · oordeel ${shortDate(ymdToMs(it.oordeelDatum))}`;
    parts.push(s);
  }
  const r = buyResult(k);
  if (r != null) parts.push(`<span class="${r >= 0 ? 'up' : 'down'}">Aankoop ${r >= 0 ? '+' : ''}${fmt(r, 1)}%</span>`);
  return parts.join(' · ');
}
function staxUpdateRow(k) {
  const b = document.getElementById('zb-' + cssId(k)), l = document.getElementById('sx-' + cssId(k));
  if (b) b.innerHTML = rowBadges(k);
  if (l) l.innerHTML = rowLine(k);
}

/* ================================================================ symboolpagina */
function staxCard(k) {
  let cf = '';
  if (src(k) === 'B') { const o = cfgHtml('cfgd'); if (o) { cf = `<div class="card fgm rsim" id="d-cfg">${o.html}</div>`; setTimeout(() => animFG(o), 0); } }
  return '<div id="d-rsi"></div>' + cf + '<div id="d-ath"></div>' + buyCard(k) + staxBlock(k);
}

/* ================================================================ hoogste prijs ooit (ATH) */
// eerst maandkaarsen (hele geschiedenis) → beste maand; dan dagkaarsen van die maand → precieze dag
const ATH = {};
async function athLoad(k) {
  const c = ATH[k];
  if (c && Date.now() - c.at < 6 * 3600e3) return c;
  let best = null;
  if (src(k) === 'B') {
    const m = await getJSON(`${BN}/klines?symbol=${sym(k)}&interval=1M&limit=1000`);
    m.forEach(x => { if (!best || +x[2] > best.high) best = { high: +x[2], t0: x[0], t1: x[6] }; });
    if (!best) return null;
    const d = await getJSON(`${BN}/klines?symbol=${sym(k)}&interval=1d&startTime=${best.t0}&endTime=${best.t1}&limit=40`);
    let day = null; d.forEach(x => { if (!day || +x[2] > day.high) day = { high: +x[2], time: x[0] }; });
    if (day) { best.high = day.high; best.time = day.time; }
    best.first = m.length ? m[0][0] : null;
  } else {
    const j = await getJSON(`${YH}/v8/finance/chart/${encodeURIComponent(sym(k))}?interval=1mo&range=max`);
    const r = j.chart.result[0], q = r.indicators.quote[0];
    (r.timestamp || []).forEach((ts, i) => { const h = q.high[i]; if (h != null && (!best || h > best.high)) best = { high: h, ts }; });
    if (!best) return null;
    const p1 = best.ts - 3 * 86400, p2 = best.ts + 35 * 86400;
    try {
      const dj = await getJSON(`${YH}/v8/finance/chart/${encodeURIComponent(sym(k))}?interval=1d&period1=${p1}&period2=${p2}`);
      const dr = dj.chart.result[0], dq = dr.indicators.quote[0];
      let day = null; (dr.timestamp || []).forEach((ts, i) => { const h = dq.high[i]; if (h != null && (!day || h > day.high)) day = { high: h, ts }; });
      if (day) { best.high = day.high; best.ts = day.ts; }
    } catch (e) {}
    best.time = best.ts * 1000;
    best.first = r.timestamp && r.timestamp.length ? r.timestamp[0] * 1000 : null;
  }
  best.at = Date.now();
  return (ATH[k] = best);
}
async function renderAth(k) {
  let a; try { a = await athLoad(k); } catch (e) { return; }
  const box = document.getElementById('d-ath'); if (!box || !a || typeof DET === 'undefined' || DET.key !== k) return;
  const p = priceOf(k);
  let high = a.high, time = a.time, nu = false;
  if (p && p > high) { high = p; time = Date.now(); nu = true; } // vandaag nieuwe top
  const d = p ? (p / high - 1) * 100 : null, cur = curCode(k);
  const dag = new Date(time).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
  const ago = Math.floor((Date.now() - time) / 86400000);
  const agoTxt = nu || ago < 1 ? 'vandaag' : ago < 60 ? ago + ' dagen geleden' : ago < 730 ? Math.round(ago / 30.4) + ' maanden geleden' : (ago / 365.25).toFixed(1).replace('.', ',') + ' jaar geleden';
  const sinds = a.first ? new Date(a.first).getFullYear() : null;
  box.innerHTML = `<div class="card ath-card"><div class="card-t">🏔️ Hoogste prijs ooit${nu ? ' <span class="ob buy">NIEUW</span>' : ''}</div>
    <div class="ath-big">${fmt(high)} <small>${cur}</small></div>
    <div class="kv">
      <div><span>Datum</span><b>${dag} <span class="muted" style="font-weight:400">(${agoTxt})</span></b></div>
      <div><span>Nu ten opzichte van de top</span><b class="${d == null ? '' : d >= -0.05 ? 'up' : 'down'}">${d == null ? '—' : d >= -0.05 ? 'op de top' : fmt(d, 1) + '%'}</b></div>
      ${d != null && d < -0.05 ? `<div><span>Nodig om terug te komen</span><b>+${fmt((high / p - 1) * 100, 1)}%</b></div>` : ''}
    </div>
    <div class="note" style="padding:6px 0 0">${src(k) === 'B' ? `Binance-koersen${sinds ? ' sinds ' + sinds : ''} (eerdere koersen op andere beurzen tellen niet mee)` : `Yahoo-koersen${sinds ? ' sinds ' + sinds : ''}, aangepast voor aandelensplitsingen`}. Hoogste koers binnen een dag.</div>
  </div>`;
  // ook als regel in Kerncijfers, zoals TradingView ("All time high")
  const kc = [...document.querySelectorAll('#d-body .card')].find(c => /^Kerncijfers/.test((c.querySelector('.card-t') || {}).textContent || ''));
  const kv = kc && kc.querySelector('.kv');
  if (kv) { let r = kv.querySelector('.ath-row'); if (!r) { r = document.createElement('div'); r.className = 'ath-row'; kv.appendChild(r); } r.innerHTML = `<span>Hoogste ooit</span><b>${fmt(high)} <small>${cur}</small></b>`; }
}

/* ================================================================ angstmeter per aandeel (RSI 14, dagbasis) */
function rsiSeries(closes, n = 14) {
  if (closes.length < n + 2) return [];
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = closes[i] - closes[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  const out = new Array(n).fill(null);
  out.push(l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l)); // vlak (geen beweging) = neutraal 50
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n;
    out.push(l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l)); // vlak (geen beweging) = neutraal 50
  }
  return out;
}
const rsiShown = {};
function renderRsiMeter(k, rows) {
  const box = document.getElementById('d-rsi'); if (!box || !rows || rows.length < 20) return;
  const closes = rows.map(r => r.close).filter(v => v != null);
  const p = priceOf(k); if (p) closes[closes.length - 1] = p; // laatste koers live meenemen
  const rs = rsiSeries(closes); if (!rs.length) return;
  const v = rs[rs.length - 1], weekAgo = rs[rs.length - 1 - (src(k) === 'B' ? 7 : 5)];
  const lbl = v < 30 ? 'Veel angst' : v < 45 ? 'Angst' : v <= 55 ? 'Neutraal' : v <= 70 ? 'Hebzucht' : 'Veel hebzucht';
  const col = v < 30 ? '#f23645' : v < 45 ? '#ff7b52' : v <= 55 ? '#b2b5be' : v <= 70 ? '#4caf50' : '#089981';
  const sig = k + '|' + Math.round(v), anim = rsiShown[k] !== Math.round(v); rsiShown[k] = Math.round(v);
  const hot = v < 30 || v > 70;
  box.innerHTML = `<div class="card fgm rsim">
    <div class="fg-top"><span class="fg-t">Angstmeter ${esc(displaySym(k).split('/')[0])}</span><b id="rsi-num" style="color:${col}">${fmt(anim ? 0 : v, 0)}</b><span class="fg-l" style="color:${col}">${lbl}</span><span class="grow"></span>
      <span class="muted">week eerder <b>${weekAgo != null ? fmt(weekAgo, 0) : '—'}</b></span></div>
    <div class="fg-bar">${weekAgo != null ? `<s style="left:${Math.max(0, Math.min(100, weekAgo))}%"></s>` : ''}<span class="fg-fire ${hot ? 'hot' : ''}" id="rsi-fire" style="left:${anim ? 0 : v}%"><em>${meterIcon(v)}</em></span></div>
    <div class="fg-src">RSI 14 dagen, berekend uit de koersen · onder 30 = hard gezakt, boven 70 = hard gestegen · geen advies</div>
  </div>`;
  if (anim) {
    requestAnimationFrame(() => requestAnimationFrame(() => { const f = document.getElementById('rsi-fire'); if (f) f.style.left = v + '%'; }));
    const t0 = performance.now(), num = document.getElementById('rsi-num');
    const step = t => { const q = Math.min(1, (t - t0) / 1400), e = 1 - Math.pow(1 - q, 3); if (num && num.isConnected) num.textContent = fmt(Math.round(v * e), 0); if (q < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
}
function staxBlock(k) {
  if (src(k) !== 'Y' || k.startsWith('Y:^')) return '';
  const p = priceOf(k), info = staxInfo(k, p);
  if (!info) return `<div class="card stax-card"><div class="card-t">STAX</div>
    <div class="note" style="padding:0 0 10px">Dit aandeel staat niet in je STAX-lijst. Vul zelf de cijfers in, dan rekent de app de koopzones Z1–Z4 uit.</div>
    <button class="btn" data-stax-edit="${esc(k)}" style="width:100%;margin:0">STAX-cijfers invullen</button></div>`;
  const relCls = info.rel === 'Hoog' ? 'up' : info.rel === 'Laag' ? 'down' : '';
  const zrows = info.z.map((v, i) => {
    const here = info.zone === i + 1, d = p ? (p / v - 1) * 100 : null;
    return `<div class="zr ${here ? 'here' : ''}"><span class="zb z${i + 1}">Z${i + 1}</span><span class="muted">zone ${i + 1}</span><b>${curSym(k)}${fmt(v)}</b><span class="zd">${d == null ? '' : (d >= 0 ? '+' : '') + fmt(d, 1) + '%'}</span></div>`;
  }).join('');
  const wd = p ? (p / info.warnUnder - 1) * 100 : null;
  let state = p ? 'Boven zone 1' : 'Koers onbekend'; // zonder koers niet doen alsof we het weten
  if (info.zone) state = `In zone ${info.zone}`; else if (info.near) state = 'Dichtbij zone 1';
  const od = info.oordeelDatum && ymdToMs(info.oordeelDatum) ? new Date(ymdToMs(info.oordeelDatum)).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) : '';
  const em = earnMs(k);
  const warns = Array.isArray(info.waarschuwingen) && info.waarschuwingen.length
    ? `<div class="sh-sub" style="padding:12px 0 4px">Waarschuwingen</div><ul class="sx-list">${info.waarschuwingen.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '';
  return `<div class="card stax-card">
    <div class="card-t">STAX ${info.moat ? '<span title="Moat (duurzaam voordeel)">🏰</span>' : ''}${info.star ? '<span class="muted" style="font-size:14px">★ nieuw</span>' : ''}<span class="grow"></span><span class="stax-state ${info.zone ? 'up' : info.near ? 'near' : 'muted'}">${state}</span></div>
    <div class="sx-oordeel">${info.oordeel ? oordeelBadge(info, true) : '<span class="ob none">geen oordeel —</span>'}${od ? `<span class="muted">oordeel van ${od}</span>` : ''}</div>
    <div class="kv">
      <div><span>Positie</span><b>${info.map === 'XTRA' || (info.extra && !info.rank) ? 'XTRA' : info.rank ? '#' + info.rank : '—'}</b></div>
      <div><span>STAX-score</span><b>${info.score != null ? fmt(info.score, 1) : '—'}${info.moat ? ' 🏰' : ''}</b></div>
      <div><span>Intrinsieke waarde</span><b>${curSym(k)}${fmt(info.iw)}</b></div>
      <div><span>Betrouwbaarheid</span><b class="${relCls}">${esc(dash(info.rel))}</b></div>
      <div><span>⚠-grens onder</span><b>${curSym(k)}${fmt(info.warnUnder)}${wd != null ? ` <span class="muted" style="font-weight:400">(${wd >= 0 ? '+' : ''}${fmt(wd, 1)}%)</span>` : ''}</b></div>
      <div><span>⚠-grens boven</span><b>${curSym(k)}${fmt(info.warnOver)}${p ? ` <span class="muted" style="font-weight:400">(${fmt((p / info.warnOver - 1) * 100, 1)}%)</span>` : ''}</b></div>
      <div><span>Waardering van</span><b>${info.waardDatum && ymdToMs(info.waardDatum) ? new Date(ymdToMs(info.waardDatum)).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</b></div>
      <div><span>Kwartaalcijfers</span><b>${em ? new Date(em).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) + ` <span class="muted" style="font-weight:400">(${daysUntil(em) > 0 ? 'over ' + daysUntil(em) + ' d' : daysUntil(em) === 0 ? 'vandaag' : 'geweest'})</span>` : '—'}</b></div>
    </div>
    <div class="zones">${zrows}</div>
    ${info.warn ? `<div class="sx-warn">⚠ Koers ligt ${info.warnHigh ? 'boven de bovenste ⚠-grens (meer dan 2× de intrinsieke waarde)' : 'onder de ⚠-grens (meer dan een derde onder de intrinsieke waarde)'}. Volgens STAX: eerst controleren.</div>` : ''}
    ${warns}
    <div class="note" style="padding:8px 0 0">Bron: ${info.fromFile ? 'STAX-bestand van ' + esc(niceYmd(S.stax.updated)) : info.extra ? 'zelf ingevuld' : 'jouw STAX-lijst van ' + esc(niceYmd(S.stax.updated))}. Percentages = afstand van de koers nu.</div>
    <button class="btn ghost" data-stax-edit="${esc(k)}" style="width:100%;margin:10px 0 0">Cijfers aanpassen</button>
  </div>`;
}
/* eigen aankoop */
function buyCard(k) {
  const b = S.buys[k];
  if (!b) return `<div class="card buy-card"><button class="btn ghost" data-buy-edit="${esc(k)}" style="width:100%;margin:0">＋ Mijn aankoop</button></div>`;
  const p = priceOf(k), r = buyResult(k), cur = curCode(k);
  const value = p && b.qty ? p * b.qty : null, cost = b.price * (b.qty || 0);
  return `<div class="card buy-card"><div class="card-t">Mijn aankoop</div>
    <div class="kv">
      <div><span>Aankoopprijs</span><b>${fmt(b.price)} <small>${cur}</small></b></div>
      <div><span>Aantal</span><b>${b.qty ? fmt(b.qty, b.qty % 1 ? 4 : 0) : '—'}</b></div>
      <div><span>Datum</span><b>${b.date && ymdToMs(b.date) ? new Date(ymdToMs(b.date)).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</b></div>
      <div><span>Resultaat</span><b class="${r == null ? '' : r >= 0 ? 'up' : 'down'}">${r == null ? '—' : (r >= 0 ? '+' : '') + fmt(r, 2) + '%'}${value != null && cost ? ` · ${value - cost >= 0 ? '+' : ''}${fmt(value - cost, 2)} <small>${cur}</small>` : ''}</b></div>
      ${value != null ? `<div><span>Waarde nu</span><b>${fmt(value, 2)} <small>${cur}</small></b></div>` : ''}
    </div>
    <button class="btn ghost" data-buy-edit="${esc(k)}" style="width:100%;margin:10px 0 0">Aanpassen</button>
  </div>`;
}
function openBuyEdit(k) {
  const b = S.buys[k] || {};
  const today = new Date().toLocaleDateString('sv-SE');
  sheet(`<div class="sh-title">Mijn aankoop · ${esc(displaySym(k))}</div>
    <div class="pad"><label class="lbl">Aankoopprijs</label><input id="bu-price" type="text" inputmode="decimal" autocomplete="off" step="any" value="${b.price != null ? b.price : ''}" placeholder="bijv. 95,15"></div>
    <div class="pad" style="margin-top:10px"><label class="lbl">Aantal (stuks)</label><input id="bu-qty" type="text" inputmode="decimal" autocomplete="off" step="any" value="${b.qty != null ? b.qty : ''}" placeholder="bijv. 2"></div>
    <div class="pad" style="margin-top:10px"><label class="lbl">Datum</label><input id="bu-date" type="date" value="${b.date || today}"></div>
    <div class="note">Alleen voor jezelf: bewaard op dit toestel, geen advies.</div>
    <button class="btn" id="bu-save">Opslaan</button>
    ${S.buys[k] ? '<button class="btn ghost" id="bu-del">Aankoop weghalen</button>' : ''}`);
  const num = parseNum;
  $('#sheet-body').onclick = e => {
    if (e.target.closest('#bu-del')) { delete S.buys[k]; store.set('buys', S.buys); closeSheet(); afterStaxChange(k); return; }
    if (!e.target.closest('#bu-save')) return;
    const price = num($('#bu-price').value), qty = num($('#bu-qty').value);
    if (!(price > 0)) { toast('Vul de aankoopprijs in'); return; }
    S.buys[k] = { price, qty: qty > 0 ? qty : null, date: $('#bu-date').value || null };
    store.set('buys', S.buys); closeSheet(); afterStaxChange(k); toast('Aankoop opgeslagen');
  };
}

/* lijnen in de grafiek van de symboolpagina: zones (groen gestippeld) en aankoop (blauw gestreept) */
function drawDZones() {
  if (typeof DET === 'undefined' || !DET.series || !DET.key) return;
  (DET.zoneLines || []).forEach(l => { try { DET.series.removePriceLine(l); } catch (e) {} });
  const info = staxInfo(DET.key, priceOf(DET.key));
  DET.zoneLines = info ? info.z.map((v, i) => DET.series.createPriceLine({ price: v, color: ['#26a69a', '#1e8c7e', '#16705f', '#0e5444'][i], lineWidth: 1, lineStyle: LW.LineStyle.SparseDotted, axisLabelVisible: false })) : [];
  const b = S.buys[DET.key];
  if (b && b.price > 0) DET.zoneLines.push(DET.series.createPriceLine({ price: b.price, color: '#2962ff', lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false }));
}
/* tags rechts in de grafiek + "E" voor kwartaalcijfers onderaan (via drawDAxis in detail.js) */
function detailOverlayTags(h, w) {
  const out = [];
  if (typeof DET === 'undefined' || !DET.series || !DET.key) return out;
  const info = staxInfo(DET.key, null);
  if (info) info.z.forEach((v, i) => {
    const y = DET.series.priceToCoordinate(v);
    if (y != null && y > 10 && y < h - 36) out.push(`<em class="ztag" style="top:${y.toFixed(0)}px">Z${i + 1}</em>`);
  });
  const b = S.buys[DET.key];
  if (b && b.price > 0) {
    const y = DET.series.priceToCoordinate(b.price);
    if (y != null && y > 10 && y < h - 36) out.push(`<em class="ztag buytag" style="top:${y.toFixed(0)}px">Aankoop</em>`);
  }
  const ms = earnMs(DET.key), pts = DET.pts;
  if (ms && pts && pts.length > 1) {
    const intraday = ['1D', '5D', '1M'].includes(DET.range);
    const target = ms / 1000 + (intraday ? TZ : 0);
    const n = pts.length, first = pts[0].time, last = pts[n - 1].time;
    let logical;
    if (target <= last) { logical = pts.findIndex(p => p.time >= target); if (logical < 0) logical = n - 1; }
    else logical = (n - 1) + (target - last) / ((last - first) / (n - 1));
    const ts = DET.chart.timeScale(), xa = ts.logicalToCoordinate(n - 1), xb = ts.logicalToCoordinate(n - 2);
    let x = logical <= n - 1 ? ts.logicalToCoordinate(Math.round(logical)) : (xa != null && xb != null ? xa + (logical - (n - 1)) * (xa - xb) : null);
    // ligt de datum verder weg dan nog eens de hele getoonde periode (bijv. 44 dagen bij 1D), dan geen vlag aan de rand
    const tooFar = target > last + (last - first);
    if (target >= first && x != null && !tooFar) {
      const off = x > w - 14;
      x = Math.min(Math.max(x, 16), w - 22);
      // aan de rand: boven de kaarsjes-knop zetten, anders zit de vlag eroverheen
      const ty = off ? h - 118 : h - 52, dy = off ? h - 96 : h - 30;
      out.push(`<em class="etag" style="left:${x.toFixed(0)}px;top:${ty}px" title="Kwartaalcijfers">E${off ? '›' : ''}</em><em class="edate" style="left:${x.toFixed(0)}px;top:${dy}px">${shortDate(ms)}</em>`);
    }
  }
  return out;
}

/* ================================================================ meldingen: een zone dieper */
onQuote((k, q) => {
  staxUpdateRow(k);
  if (!S.stax.items[k]) return;
  const info = staxInfo(k, q.price); if (!info) return;
  const prev = S.staxZone[k] || 0;
  if (info.zone !== prev) {
    S.staxZone[k] = info.zone; store.set('stax_zone', S.staxZone);
    // niet steeds opnieuw melden als de koers rond een zonegrens heen en weer wiebelt: zelfde of ondiepere zone pas na 12 uur weer
    const nt = S.staxNoti[k] || {}, fresh = !(nt.z >= info.zone && Date.now() - nt.at < 12 * 3600000);
    if (info.zone > prev && info.zone > 0 && fresh) {
      S.staxNoti[k] = { z: info.zone, at: Date.now() }; store.set('stax_noti', S.staxNoti);
      const name = displaySym(k), title = `🟢 ${name} in zone ${info.zone}${info.warn ? ' ⚠' : ''}`;
      const text = `Koers ${curSym(k)}${fmt(q.price)} · Z${info.zone} = ${curSym(k)}${fmt(info.z[info.zone - 1])} · STAX ${info.score != null ? fmt(info.score, 1) : '—'}${info.oordeel ? ' · oordeel ' + info.oordeel : ''}${info.warn ? ' · onder ⚠-grens' : ''}`;
      try { Native.notify(title, text); Native.vibrate(300); } catch (e) {}
      toast(title + ' · ' + text);
    }
  }
});

/* ================================================================ STAX-lijst plakken */
function parseStax(text) { // oud tekstformaat
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/\(([A-Z][A-Z0-9.\-]{0,9})\)/); if (!m) continue;
    const after = line.slice(line.indexOf(m[0]) + m[0].length);
    const nums = [...after.matchAll(/\$?\s*(\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+(?:\.\d+)?)/g)].map(x => x[1]);
    const toNum = s => /,/.test(s) ? +s.replace(/\./g, '').replace(',', '.') : +s;
    if (nums.length < 2) continue;
    const score = toNum(nums[0]), iw = toNum(nums[1]);
    const rel = (after.match(/\b(Hoog|Middel|Laag)\b/i) || [])[1] || '';
    if (!(iw > 0) || !(score >= 0 && score <= 10)) continue;
    rows.push([m[1], score, iw, rel ? rel[0].toUpperCase() + rel.slice(1).toLowerCase() : '—', /★/.test(line) ? 1 : 0]);
  }
  return rows;
}
/* nieuw JSON-formaat; ontbrekende velden blijven leeg ("—"), niets verzinnen */
function parseStaxJson(text) {
  let j;
  try { j = JSON.parse(text.trim().replace(/^```(?:json)?/, '').replace(/```$/, '').trim()); } catch (e) { return { error: 'Dit is geen geldige JSON. Kopieer het hele bestand, van { tot }.' }; }
  if (!j || !Array.isArray(j.aandelen)) return { error: 'Ik mis de lijst "aandelen".' };
  const num = v => { const x = typeof v === 'number' ? v : v == null || v === '' ? null : parseFloat(String(v).replace(',', '.')); return x != null && isFinite(x) ? x : null; };
  const items = {}, order = { STOX: [], XTRA: [] };
  let stoxRank = 0;
  for (const a of j.aandelen) {
    if (!a || !a.ticker) continue;
    const t = String(a.ticker).trim().toUpperCase(), key = 'Y:' + t;
    if (!t || items[key]) continue; // dubbel in de lijst: alleen de eerste telt
    const map = String(a.map || 'STOX').toUpperCase() === 'XTRA' ? 'XTRA' : 'STOX';
    const iw = num(a.iw);
    if (!(iw > 0)) continue;
    const zs = [a.z1, a.z2, a.z3, a.z4].map(num);
    items[key] = {
      rank: map === 'STOX' ? ++stoxRank : 0, map, naam: typeof a.naam === 'string' && a.naam.trim() ? a.naam.trim() : null,
      score: num(a.score), moat: a.moat === true, iw,
      z: zs.every(v => v > 0) ? zs : null,
      warnUnder: num(a.waarschuwing_onder),
      warnOver: num(a.waarschuwing_boven),
      waardDatum: a.waarderingsdatum ? String(a.waarderingsdatum) : null,
      rel: a.betrouwbaarheid ? String(a.betrouwbaarheid) : null,
      oordeel: a.oordeel ? String(a.oordeel).toUpperCase() : null,
      oordeelDatum: a.oordeel_datum ? String(a.oordeel_datum) : null,
      waarschuwingen: Array.isArray(a.waarschuwingen) ? a.waarschuwingen.filter(w => w != null && w !== '').map(String) : [],
      cijfers: a.cijfers ? String(a.cijfers) : null,
      star: false, extra: map === 'XTRA', fromFile: true,
    };
    order[map].push(key);
  }
  if (!Object.keys(items).length) return { error: 'Ik vond geen aandelen met een intrinsieke waarde.' };
  return { items, order, datum: j.datum || new Date().toISOString().slice(0, 10), markt: j.markt && typeof j.markt === 'object' ? j.markt : null };
}
/* lijst toepassen (plakken én automatisch laden) */
function applyStax(items, maps, datum, order, markt) {
  // zelf ingevulde extra's die niet in de nieuwe lijst staan blijven bewaard
  const keep = Object.fromEntries(Object.entries(S.stax.items).filter(([key, v]) => v.extra && !v.fromFile && !items[key]));
  S.stax = { updated: datum, items: Object.assign({}, items, keep), markt: markt === undefined ? S.stax.markt : markt };
  store.set('stax', S.stax);
  // zones stil bijwerken naar de huidige koers: anders krijg je na elke nieuwe lijst (elke avond)
  // opnieuw een melding voor ieder aandeel dat al in een zone stond
  const zNew = {};
  for (const key of Object.keys(S.stax.items)) {
    const p = priceOf(key), info = p ? staxInfo(key, p) : null;
    zNew[key] = info ? info.zone : (S.staxZone[key] || 0);
  }
  S.staxZone = zNew; store.set('stax_zone', S.staxZone);
  if (order) {
    // aandelen die uit de top 30 vallen maar waar je een eigen aankoop van hebt: niet weggooien, naar XTRA
    const fileKeys = new Set(Object.values(maps).flat().filter(Boolean));
    const secOf = k => { let cur = null; for (const w of S.watch) { if (isSec(w)) cur = w; else if (w === k) return cur; } return null; };
    const rescue = S.watch.filter(k => !isSec(k) && secOf(k) === '#STOX' && !fileKeys.has(k) && S.buys[k]);
    // wat je zelf in XTRA hebt gezet (zonder STAX-cijfers) blijft daar ook staan
    const xtraOwn = S.watch.filter(k => !isSec(k) && secOf(k) === '#XTRA' && !fileKeys.has(k));
    if (rescue.length && !maps.XTRA) maps = Object.assign({}, maps, { XTRA: [] });
    for (const [sec, keys] of Object.entries(maps)) {
      if (!keys) continue;
      const extraKeep = sec === 'XTRA' ? Object.keys(keep).filter(k => S.watch.includes(k)).concat(xtraOwn, rescue) : [];
      const all = keys.concat([...new Set(extraKeep)].filter(k => !keys.includes(k)));
      if (!all.length && !S.watch.includes('#' + sec)) continue;
      const out = []; let inSec = false;
      for (const k of S.watch) {
        if (isSec(k)) { inSec = k === '#' + sec; out.push(k); if (inSec) out.push(...all); continue; }
        if (inSec || all.includes(k)) continue;
        out.push(k);
      }
      if (!out.includes('#' + sec)) out.push('#' + sec, ...all);
      S.watch = out;
    }
    save(); syncTickerWS(); pollYahoo();
  }
  renderWatch();
  if (typeof DET !== 'undefined' && DET.key) { renderTabs(); drawDZones(); drawDAxis(); }
}

/* ================================================================ automatisch laden (bij openen + elk uur) */
const STAX_URL = 'https://raw.githubusercontent.com/maluku020/Staxdata/main/stax_chartman.json';
const IS_PC = ['127.0.0.1', 'localhost'].includes(location.hostname);
S.staxAuto = store.get('stax_auto', { on: true, order: true, hash: '', at: 0, from: '', err: '' });
const hashStr = t => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return String(h); };
async function staxLoadText() {
  if (IS_PC) { // PC: eerst het bestand op de Mac (via server.py, alleen lezen)
    try { const r = await fetch('/staxfile', { cache: 'no-store' }); if (r.ok) return { text: await r.text(), from: 'bestand op de Mac' }; } catch (e) {}
  }
  return { text: await get(STAX_URL + '?t=' + Math.floor(Date.now() / 60000)), from: 'GitHub Staxdata' };
}
async function staxAutoLoad(manual) {
  if (!S.staxAuto.on && !manual) return;
  try {
    const { text, from } = await staxLoadText();
    const r = parseStaxJson(text);
    if (r.error) throw new Error(r.error);
    const h = hashStr(text);
    S.staxAuto.at = Date.now(); S.staxAuto.from = from; S.staxAuto.err = '';
    if (h !== S.staxAuto.hash) {
      const newList = r.datum !== S.stax.updated;
      S.staxAuto.hash = h;
      applyStax(r.items, r.order, r.datum, S.staxAuto.order && newList, r.markt);
      if (manual) toast(`STAX geladen: ${Object.keys(r.items).length} aandelen (${niceYmd(r.datum)})`);
    } else if (manual) toast('STAX is al bijgewerkt (' + niceYmd(S.stax.updated) + ')');
  } catch (e) {
    S.staxAuto.err = nlErr(e).slice(0, 120); // laatste lijst blijft gewoon staan
    if (manual) toast('STAX-lijst ophalen lukte niet; de laatste lijst blijft staan');
  }
  store.set('stax_auto', S.staxAuto);
}
setTimeout(() => staxAutoLoad(false), 1500);
setInterval(() => staxAutoLoad(false), 3600 * 1000);

/* ================================================================ angstmeter (CNN Fear & Greed + VIX uit het STAX-bestand) */
let fgShown = null; // laatst getoonde stand (alleen bij een nieuwe stand opnieuw animeren)
function fgShort(m) {
  const t = String(m.tijdstip || ''), d = /(\d{4})-(\d{2})-(\d{2})/.exec(t), nl = /(\d{1,2}:\d{2})\s*NL/.exec(t);
  const when = [d ? (+d[3]) + ' ' + ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'][+d[2] - 1] : '', nl ? nl[1] + ' NL' : (!d && t ? t : '')].filter(Boolean).join(' · ');
  const src = String(m.bron || '').replace(/\s*\([^)]*\)/g, '').trim();
  return [when || '—', src || '—'].join(' · ');
}
function renderFearGreed() {
  const box = document.getElementById('fg'); if (!box) return;
  const m = S.stax.markt;
  const has = m && typeof m === 'object' && ['fear_greed', 'label', 'week_eerder', 'vix'].some(f => m[f] != null && m[f] !== '');
  if (!has) { box.innerHTML = ''; box.classList.add('hidden'); fgShown = null; return; }
  box.classList.remove('hidden');
  const n = x => (x == null || x === '' || isNaN(+x) ? null : +x);
  const fg = n(m.fear_greed), we = n(m.week_eerder), vix = n(m.vix);
  const v = fg == null ? null : Math.max(0, Math.min(100, fg));
  const lbl = { 'extreme fear': 'Extreme angst', fear: 'Angst', neutral: 'Neutraal', greed: 'Hebzucht', 'extreme greed': 'Extreme hebzucht' }[String(m.label || '').toLowerCase()] || (m.label ? esc(m.label) : '—');
  const col = v == null ? '#b2b5be' : v < 25 ? '#f23645' : v < 45 ? '#ff7b52' : v <= 55 ? '#b2b5be' : v <= 75 ? '#4caf50' : '#089981';
  const sig = JSON.stringify(m), anim = sig !== fgShown; fgShown = sig;
  const start = anim ? 0 : v;
  const hot = v != null && (v < 25 || v > 75); // extreem = grotere vlam
  box.innerHTML = `<div class="fg-top"><span class="fg-t">Angstmeter aandelen</span><b id="fg-num" style="color:${col}">${v == null ? '—' : fmt(anim ? 0 : v, 0)}</b><span class="fg-l" style="color:${col}">${lbl}</span><span class="grow"></span>
      <span class="muted">week eerder <b>${we == null ? '—' : fmt(we, 0)}</b></span><span class="muted">VIX <b>${vix == null ? '—' : fmt(vix, 2)}</b></span></div>
    <div class="fg-bar">${we != null ? `<s style="left:${Math.max(0, Math.min(100, we))}%"></s>` : ''}${v != null ? `<span class="fg-fire ${hot ? 'hot' : ''}" id="fg-fire" style="left:${start}%"><em>${meterIcon(v)}</em></span>` : ''}</div>
    <div class="fg-src">${esc(fgShort(m))} <span class="fg-more">ⓘ</span></div>`;
  if (anim && v != null) {
    requestAnimationFrame(() => requestAnimationFrame(() => { const f = document.getElementById('fg-fire'); if (f) f.style.left = v + '%'; }));
    const t0 = performance.now(), num = document.getElementById('fg-num');
    const step = t => { const p = Math.min(1, (t - t0) / 1400), e = 1 - Math.pow(1 - p, 3); if (num && num.isConnected) num.textContent = fmt(Math.round(v * e), 0); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
}
document.addEventListener('click', e => {
  if (!e.target.closest('#fg') || wlEdit) return;
  const m = S.stax.markt; if (!m) return;
  sheet(`<div class="sh-title">Angstmeter</div>
    <div class="note" style="padding:0 16px 10px">De CNN Fear &amp; Greed-index (0 = extreme angst, 100 = extreme hebzucht) en de VIX, uit je STAX-bestand. Alleen informatie, geen advies.</div>
    <div class="kv" style="padding:0 16px">
      <div><span>Stand</span><b>${m.fear_greed != null ? esc(m.fear_greed) : '—'} ${m.label ? '(' + esc(m.label) + ')' : ''}</b></div>
      <div><span>Week eerder</span><b>${m.week_eerder != null ? esc(m.week_eerder) : '—'}</b></div>
      <div><span>VIX</span><b>${m.vix != null ? esc(m.vix) : '—'}</b></div>
    </div>
    <div class="sh-sub">Tijdstip</div><div class="note" style="padding:0 16px;word-break:break-word">${esc(m.tijdstip || '—')}</div>
    <div class="sh-sub">Bron</div><div class="note" style="padding:0 16px 16px;word-break:break-word">${esc(m.bron || '—')}</div>`);
});
/* ================================================================ crypto-angstmeter (Alternative.me Crypto Fear & Greed Index, gratis) */
S.cfg = store.get('cfg', null); // { v, lbl, week, t, at }
const CFG_LBL = { 'extreme fear': 'Extreme angst', fear: 'Angst', neutral: 'Neutraal', greed: 'Hebzucht', 'extreme greed': 'Extreme hebzucht' };
const cfgShown = {};
async function cfgLoad() {
  try {
    const j = await getJSON('https://api.alternative.me/fng/?limit=8');
    const d = (j && j.data) || []; if (!d.length) return;
    S.cfg = { v: +d[0].value, lbl: d[0].value_classification, week: d[7] ? +d[7].value : null, t: +d[0].timestamp * 1000, at: Date.now() };
    store.set('cfg', S.cfg); renderCryptoFG();
  } catch (e) {} // lukt het niet: laatste stand blijft staan
}
function cfgHtml(idp) {
  const m = S.cfg; if (!m || m.v == null || isNaN(m.v)) return '';
  const v = Math.max(0, Math.min(100, m.v));
  const col = v < 25 ? '#f23645' : v < 45 ? '#ff7b52' : v <= 55 ? '#b2b5be' : v <= 75 ? '#4caf50' : '#089981';
  const lbl = CFG_LBL[String(m.lbl || '').toLowerCase()] || esc(m.lbl || '—');
  const anim = cfgShown[idp] !== v; cfgShown[idp] = v;
  const html = `<div class="fg-top"><span class="fg-t">Angstmeter crypto</span><b id="${idp}-num" style="color:${col}">${fmt(anim ? 0 : v, 0)}</b><span class="fg-l" style="color:${col}">${lbl}</span><span class="grow"></span>
      <span class="muted">week eerder <b>${m.week != null ? fmt(m.week, 0) : '—'}</b></span></div>
    <div class="fg-bar">${m.week != null ? `<s style="left:${Math.max(0, Math.min(100, m.week))}%"></s>` : ''}<span class="fg-fire ${v < 25 || v > 75 ? 'hot' : ''}" id="${idp}-fire" style="left:${anim ? 0 : v}%"><em>${meterIcon(v)}</em></span></div>
    <div class="fg-src">${new Date(m.t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })} · Crypto Fear &amp; Greed Index (alternative.me) · geen advies</div>`;
  return { html, anim, v, idp };
}
function animFG(o) {
  if (!o.anim) return;
  requestAnimationFrame(() => requestAnimationFrame(() => { const f = document.getElementById(o.idp + '-fire'); if (f) f.style.left = o.v + '%'; }));
  const t0 = performance.now(), num = document.getElementById(o.idp + '-num');
  const step = t => { const q = Math.min(1, (t - t0) / 1400), e = 1 - Math.pow(1 - q, 3); if (num && num.isConnected) num.textContent = fmt(Math.round(o.v * e), 0); if (q < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function renderCryptoFG() {
  const box = document.getElementById('fgc'); if (!box) return;
  const o = cfgHtml('cfgw');
  if (!o) { box.innerHTML = ''; box.classList.add('hidden'); return; }
  box.classList.remove('hidden'); box.innerHTML = o.html; animFG(o);
}
setTimeout(cfgLoad, 2000);
setInterval(cfgLoad, 3600 * 1000);

const _renderWatch0 = renderWatch;
renderWatch = function () { _renderWatch0(); renderFearGreed(); renderCryptoFG(); };

function openStaxImport() {
  sheet(`<div class="sh-title">STAX-lijst plakken</div>
    <div class="note" style="padding:0 16px 8px">Plak het STAX-bestand (JSON, begint met <b>{</b>) of je top 30 als tekst (zoals: <i>1 Nvidia (NVDA) 8,0 $268,13 $241,32 Hoog</i>).</div>
    <div class="pad"><textarea id="sx-in" rows="10" placeholder="Plak hier…"></textarea></div>
    <button class="opt" id="sx-order"><span style="flex:1">Mapjes STOX (en XTRA) ook in deze volgorde zetten</span><span class="sw on"></span></button>
    <button class="btn" id="sx-go">Bijwerken</button>
    <div class="note" id="sx-msg"></div>
    <div class="sh-sub">Automatisch laden</div>
    <div class="note" style="padding:0 16px 6px">Bij openen en elk uur: ${IS_PC ? 'eerst het bestand op je Mac (~/STAXMAN/uitvoer/chartman/stax_chartman.json), anders ' : ''}GitHub <i>maluku020/Staxdata</i>.<br>
      ${S.staxAuto.at ? `Laatst gelukt: ${new Date(S.staxAuto.at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} (${esc(S.staxAuto.from)})` : 'Nog niet gelukt'}${S.staxAuto.err ? `<br><span class="down">Laatste poging mislukt: ${esc(S.staxAuto.err)}</span>` : ''}<br>Lijst nu: ${esc(niceYmd(S.stax.updated))}</div>
    <button class="opt" id="sx-auto"><span style="flex:1">Automatisch laden aan</span><span class="sw ${S.staxAuto.on ? 'on' : ''}"></span></button>
    <button class="btn ghost" id="sx-now">Nu ophalen</button>`, true);
  $('#sx-auto').onclick = () => { S.staxAuto.on = !S.staxAuto.on; store.set('stax_auto', S.staxAuto); $('#sx-auto .sw').classList.toggle('on', S.staxAuto.on); };
  $('#sx-now').onclick = () => { closeSheet(); staxAutoLoad(true); };
  let order = true;
  $('#sx-order').onclick = () => { order = !order; $('#sx-order .sw').classList.toggle('on', order); };
  $('#sx-go').onclick = () => {
    const txt = $('#sx-in').value;
    let items, maps, datum, n, markt = null;
    if (/^\s*(```)?\s*(json)?\s*\{/.test(txt)) {
      const r = parseStaxJson(txt);
      if (r.error) { $('#sx-msg').textContent = r.error; return; }
      items = r.items; maps = r.order; datum = r.datum; markt = r.markt; n = Object.keys(items).length;
    } else {
      const rows = parseStax(txt);
      if (rows.length < 3) { $('#sx-msg').textContent = 'Ik vond maar ' + rows.length + ' aandelen. Staan de tickers tussen haakjes, zoals (NVDA)?'; return; }
      items = staxFromRows(rows, '').items; maps = { STOX: rows.map(r => 'Y:' + r[0]), XTRA: null }; datum = new Date().toISOString().slice(0, 10); n = rows.length;
    }
    applyStax(items, maps, datum, order, markt);
    closeSheet(); renderWatch();
    toast(`STAX bijgewerkt: ${n} aandelen${order ? ', mapjes in nieuwe volgorde' : ''}`);
  };
}

/* ================================================================ cijfers zelf invullen */
function openStaxEdit(k) {
  const it = S.stax.items[k] || {};
  sheet(`<div class="sh-title">STAX-cijfers · ${esc(displaySym(k))}</div>
    <div class="pad"><label class="lbl">Score (0–10)</label><input id="se-score" type="text" inputmode="decimal" autocomplete="off" step="0.1" value="${it.score != null ? it.score : ''}" placeholder="bijv. 6,7"></div>
    <div class="pad" style="margin-top:10px"><label class="lbl">Intrinsieke waarde ($)</label><input id="se-iw" type="text" inputmode="decimal" autocomplete="off" step="any" value="${it.iw != null ? it.iw : ''}" placeholder="bijv. 18,50"></div>
    <div class="sh-sub">Betrouwbaarheid</div>
    <div class="grid-btns" style="grid-template-columns:repeat(3,1fr)">${['Hoog', 'Middel', 'Laag'].map(r => `<button data-rel="${r}" class="${(it.rel || 'Middel') === r ? 'sel' : ''}">${r}</button>`).join('')}</div>
    <div class="note" id="se-prev"></div>
    <button class="btn" id="se-save">Opslaan</button>
    ${S.stax.items[k] ? '<button class="btn ghost" id="se-del">STAX-cijfers weghalen</button>' : ''}`);
  let rel = it.rel && it.rel !== '—' ? it.rel : 'Middel';
  const num = parseNum;
  const prev = () => { const iw = num($('#se-iw').value); $('#se-prev').textContent = iw > 0 ? 'Zones: ' + ZONE_PCT.map((p, i) => `Z${i + 1} ${curSym(k)}${fmt(iw * p)}`).join(' · ') : ''; };
  $('#se-iw').oninput = prev; prev();
  $('#sheet-body').onclick = e => {
    const r = e.target.closest('[data-rel]');
    if (r) { rel = r.dataset.rel; document.querySelectorAll('[data-rel]').forEach(b => b.classList.toggle('sel', b === r)); return; }
    if (e.target.closest('#se-del')) { delete S.stax.items[k]; store.set('stax', S.stax); closeSheet(); afterStaxChange(k); return; }
    if (!e.target.closest('#se-save')) return;
    const score = num($('#se-score').value), iw = num($('#se-iw').value);
    if (!(iw > 0)) { toast('Vul de intrinsieke waarde in'); return; }
    const old = S.stax.items[k] || {};
    const sameIw = old.iw === iw;
    S.stax.items[k] = Object.assign({}, old, {
      rank: old.rank || 0, score: score >= 0 ? score : null, iw, rel,
      extra: old.rank ? !!old.extra : true,
      // andere IW → zones en ⚠-grens opnieuw uitrekenen (90/80/70/60%, 2/3)
      z: sameIw ? old.z : null, warnUnder: sameIw ? old.warnUnder : null, warnOver: sameIw ? old.warnOver : null, fromFile: sameIw ? !!old.fromFile : false,
    });
    store.set('stax', S.stax); delete S.staxZone[k]; store.set('stax_zone', S.staxZone);
    closeSheet(); afterStaxChange(k); toast('STAX-cijfers opgeslagen');
  };
}
function afterStaxChange(k) {
  renderWatch();
  if (typeof DET !== 'undefined' && DET.key === k) { renderTabs(); drawDZones(); drawDAxis(); }
}
document.addEventListener('click', e => {
  const s = e.target.closest('[data-stax-edit]'); if (s) return openStaxEdit(s.dataset.staxEdit);
  const b = e.target.closest('[data-buy-edit]'); if (b) return openBuyEdit(b.dataset.buyEdit);
});

renderWatch();
