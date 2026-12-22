/* CHARTMAN: eigen TradingView-achtige app van MALUKU.
 * Grafieken: TradingView Lightweight Charts (Apache 2.0, attributie via het logo in de grafiek).
 * Data: crypto via Binance (realtime, websocket), aandelen/indexen via Yahoo Finance (polling).
 * Symbool-sleutel: "B:BTCUSDT" (Binance) of "Y:AAPL" (Yahoo).
 */
'use strict';
const LW = window.LightweightCharts;
const $ = (s, el = document) => el.querySelector(s);
const TZ = -new Date().getTimezoneOffset() * 60; // seconden; grafiek toont lokale tijd

/* ================================================================ opslag */
const DEFAULT_WL = [
  '#MARKT',
  'Y:^GSPC', 'Y:^IXIC', 'Y:^AEX', 'Y:AAPL', 'Y:NVDA', 'Y:TSLA', 'Y:MSFT', 'Y:ASML.AS',
];
const store = {
  get(k, d) { try { const v = localStorage.getItem('cm_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('cm_' + k, JSON.stringify(v)); } catch (e) {} },
};
// getal uit een invulveld: "95,15", "95.15", "1.234,56" en "1,234.56" werken allemaal
function parseNum(v) {
  let s = String(v == null ? '' : v).replace(/[\s€$]/g, '');
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c >= 0 && d >= 0) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c >= 0) s = s.replace(',', '.');
  const x = parseFloat(s);
  return isFinite(x) ? x : NaN;
}
const S = {
  watch: store.get('watch', DEFAULT_WL),
  layout: store.get('layout', 1),
  panes: store.get('panes', null),
  active: store.get('active', 0),
  alerts: store.get('alerts', []),
  lines: store.get('lines', {}),
  names: store.get('names', {}),
  collapsed: store.get('collapsed', {}),
  sites: store.get('sites', {}),
};
/* Eenmalige updates van de lijst (ook voor wie de app al had) */
const STOX = ['NVDA', 'AMAT', 'MU', 'MRVL', 'AVGO', 'TER', 'LRCX', 'ONTO', 'FORM',
  'UI', 'ANET', 'APH', 'STX', 'WDC',
  'NICE', 'APP', 'PLTR', 'GDDY', 'HUBS', 'SPSC', 'ACIW', 'SAP', 'CDNS', 'FFIV', 'FTNT', 'ADBE', 'QLYS', 'RDDT', 'FRSH'].map(x => 'Y:' + x);
if (store.get('mig', 0) < 1) {
  if (!S.watch.includes('#STOX')) {
    S.watch = S.watch.filter(k => !STOX.includes(k));
    if (S.watch.length && !isSecKey(S.watch[0])) S.watch.unshift('#MARKT');
    S.watch.push('#STOX', ...STOX);
  }
  store.set('mig', 1);
}
// v2: aparte uitklapbare sectie CRYPTO bovenaan, in Malukus volgorde
const CRYPTO = ['BTC', 'PEPE', 'XRP', 'DOGE', 'SOL', 'ADA', 'TRUMP', 'ETH'].map(x => 'B:' + x + 'USDT');
if (store.get('mig', 0) < 2) {
  if (!S.watch.includes('#CRYPTO')) {
    const extra = S.watch.filter(k => k.startsWith('B:') && !CRYPTO.includes(k));
    S.watch = ['#CRYPTO', ...CRYPTO, ...extra, ...S.watch.filter(k => !k.startsWith('B:'))];
  }
  store.set('mig', 2);
}
function isSecKey(k) { return k.startsWith('#'); }
// v3: nieuwe STOX top 30 (8 dec 2026), in Malukus volgorde; staat een aandeel ook elders, dan alleen nog in STOX
const STOX3 = ['NVDA', 'AMAT', 'TER', 'LRCX', 'CARG', 'AVGO', 'CRDO', 'STX', 'WDC', 'SMTC', 'ANET', 'RDDT', 'MU', 'APP', 'ONTO',
  'FORM', 'GRND', 'CDNS', 'OPRA', 'FTNT', 'VEEV', 'SAP', 'ADBE', 'TEL', 'QLYS', 'MITK', 'MANH', 'AAPL', 'NICE', 'FFIV'].map(x => 'Y:' + x);
if (store.get('mig', 0) < 3) {
  const out = []; let inStox = false;
  for (const k of S.watch) {
    if (isSecKey(k)) { inStox = k === '#STOX'; out.push(k); if (inStox) out.push(...STOX3); continue; }
    if (inStox || STOX3.includes(k)) continue; // oude STOX-inhoud weg, dubbele elders weg
    out.push(k);
  }
  if (!out.includes('#STOX')) out.push('#STOX', ...STOX3);
  S.watch = out;
  store.set('watch', S.watch);
  store.set('mig', 3);
}
// v4: sectie EXTRA met Freshworks (8 dec)
if (store.get('mig', 0) >= 3 && store.get('mig', 0) < 4) {
  if (!S.watch.includes('Y:FRSH')) { if (!S.watch.includes('#EXTRA')) S.watch.push('#EXTRA'); S.watch.splice(S.watch.indexOf('#EXTRA') + 1, 0, 'Y:FRSH'); }
  store.set('watch', S.watch); store.set('mig', 4);
}
// v5: mapje XTRA (i.p.v. EXTRA); aandelen (Y:) die per ongeluk in CRYPTO stonden, plus FRSH, gaan naar XTRA
if (store.get('mig', 0) >= 4 && store.get('mig', 0) < 5) {
  const ei = S.watch.indexOf('#EXTRA'); if (ei >= 0) S.watch[ei] = '#XTRA';
  const moving = []; let sec = null;
  S.watch = S.watch.filter(k => {
    if (isSecKey(k)) { sec = k; return true; }
    if ((sec === '#CRYPTO' && k.startsWith('Y:')) || k === 'Y:FRSH') { moving.push(k); return false; }
    return true;
  });
  if (!moving.includes('Y:FRSH')) moving.unshift('Y:FRSH');
  if (!S.watch.includes('#XTRA')) S.watch.push('#XTRA');
  S.watch.splice(S.watch.indexOf('#XTRA') + 1, 0, ...moving.filter(k => !S.watch.includes(k)));
  if (S.collapsed && S.collapsed.EXTRA) { S.collapsed.XTRA = S.collapsed.EXTRA; delete S.collapsed.EXTRA; }
  store.set('watch', S.watch); store.set('collapsed', S.collapsed); store.set('mig', 5);
}
const DEFAULT_INDS = () => [{ t: 'vol' }];
if (!S.panes) S.panes = [
  { key: 'B:BTCUSDT', iv: '1h', type: 'candle', inds: DEFAULT_INDS(), tv: false },
  { key: 'Y:^GSPC', iv: '1d', type: 'candle', inds: DEFAULT_INDS(), tv: false },
  { key: 'B:ETHUSDT', iv: '15m', type: 'candle', inds: DEFAULT_INDS(), tv: false },
  { key: 'Y:NVDA', iv: '1d', type: 'candle', inds: DEFAULT_INDS(), tv: false },
];
function save() {
  store.set('watch', S.watch); store.set('layout', S.layout); store.set('panes', S.panes);
  store.set('active', S.active); store.set('alerts', S.alerts); store.set('lines', S.lines);
  store.set('names', S.names);
  store.set('collapsed', S.collapsed); store.set('sites', S.sites); store.set('watch', S.watch);
}

/* ================================================================ netwerk */
const pending = new Map();
let reqId = 1;
window.__native = (id, ok, status, body) => {
  const p = pending.get(id); if (!p) return; pending.delete(id);
  ok ? p.res(body) : p.rej(new Error(status ? 'HTTP ' + status : body));
};
function get(url) {
  if (window.Native && Native.fetch) {
    return new Promise((res, rej) => { const id = reqId++; pending.set(id, { res, rej }); Native.fetch(id, url); });
  }
  return fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
}
const getJSON = url => get(url).then(t => JSON.parse(t));
// foutmelding in gewone taal (de echte fout staat er klein achter, handig bij een screenshot)
function nlErr(e) {
  const m = String((e && e.message) || e || '');
  if (/failed to fetch|networkerror|unknownhost|unable to resolve|no address|network is unreachable|connect|econn|internet/i.test(m)) return 'Geen internet? Controleer je verbinding.';
  if (/timeout|timed out/i.test(m)) return 'Het duurde te lang. Probeer het zo nog eens.';
  if (/429/.test(m)) return 'Te veel verzoeken bij de bron. Wacht even.';
  if (/JSON|Unexpected token/i.test(m)) return 'De bron gaf een vreemd antwoord.';
  return m || 'Onbekende fout';
}

const BN = 'https://data-api.binance.vision/api/v3';
const BN_WS = 'wss://data-stream.binance.vision';
const YH = 'https://query1.finance.yahoo.com';

const src = k => k.slice(0, 1);
const sym = k => k.slice(2);

/* ================================================================ intervallen */
const IVS = [
  { id: '1m', label: '1m', bn: '1m', yi: '1m', yr: '5d', live: '1d', sec: 60 },
  { id: '5m', label: '5m', bn: '5m', yi: '5m', yr: '1mo', live: '1d', sec: 300 },
  { id: '15m', label: '15m', bn: '15m', yi: '15m', yr: '1mo', live: '1d', sec: 900 },
  { id: '30m', label: '30m', bn: '30m', yi: '30m', yr: '1mo', live: '1d', sec: 1800 },
  { id: '1h', label: '1u', bn: '1h', yi: '60m', yr: '1y', live: '5d', sec: 3600 },
  { id: '4h', label: '4u', bn: '4h', yi: '60m', yr: '2y', live: '5d', sec: 14400, agg: 14400 },
  { id: '1d', label: '1D', bn: '1d', yi: '1d', yr: '10y', live: '5d', sec: 86400 },
  { id: '1w', label: '1W', bn: '1w', yi: '1wk', yr: 'max', live: '1mo', sec: 604800 },
  { id: '1M', label: '1M', bn: '1M', yi: '1mo', yr: 'max', live: '3mo', sec: 2592000 },
];
const ivOf = id => IVS.find(i => i.id === id) || IVS[4];

/* ================================================================ opmaak */
function decimals(p) {
  const a = Math.abs(p);
  if (!a) return 2;
  if (a >= 1) return 2;
  if (a >= 0.1) return 4;
  if (a >= 0.001) return 5;
  if (a >= 0.00001) return 7;
  return 9;
}
function fmt(p, d) {
  if (p == null || isNaN(p)) return '—';
  d = d == null ? decimals(p) : d;
  return p.toLocaleString('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtVol(v) {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (a >= 1e3) return (v / 1e3).toFixed(2) + 'K';
  return v.toFixed(0);
}
const pct = v => (v == null || !isFinite(v)) ? '—' : (v >= 0 ? '+' : '') + v.toFixed(2).replace('.', ',') + '%'; // leeg/kapot getal → streepje i.p.v. crash
function displaySym(k) {
  const s = sym(k);
  if (src(k) === 'B') {
    for (const q of ['USDT', 'USDC', 'FDUSD', 'BTC', 'ETH', 'EUR']) if (s.endsWith(q) && s.length > q.length) return s.slice(0, -q.length) + '/' + q;
    return s;
  }
  const map = { '^GSPC': 'S&P 500', '^IXIC': 'NASDAQ', '^DJI': 'DOW 30', '^AEX': 'AEX', '^GDAXI': 'DAX', '^FTSE': 'FTSE 100', '^N225': 'NIKKEI', '^VIX': 'VIX' };
  return map[s] || s;
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function nameOf(k) {
  if (S.names[k]) return S.names[k];
  if (src(k) === 'B') return displaySym(k).split('/')[0] + ' · Binance';
  // nog geen naam van Yahoo (bijv. eerste keer of Yahoo lukt niet): de naam uit het STAX-bestand
  const it = S.stax && S.stax.items && S.stax.items[k];
  return it && it.naam ? it.naam : '';
}

/* ================================================================ data ophalen */
async function loadCandles(key, ivId, endTime) {
  const iv = ivOf(ivId);
  if (src(key) === 'B') {
    let url = `${BN}/klines?symbol=${sym(key)}&interval=${iv.bn}&limit=1000`;
    if (endTime) url += '&endTime=' + endTime;
    const rows = await getJSON(url);
    return rows.map(r => ({ time: r[0] / 1000 + TZ, open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] }));
  }
  return yahooCandles(key, iv, iv.yr);
}
async function yahooCandles(key, iv, range) {
  const url = `${YH}/v8/finance/chart/${encodeURIComponent(sym(key))}?interval=${iv.yi}&range=${range}&includePrePost=false`;
  const j = await getJSON(url);
  const r = j.chart && j.chart.result && j.chart.result[0];
  if (!r) throw new Error((j.chart && j.chart.error && j.chart.error.description) || 'Geen data');
  const m = r.meta || {};
  rememberName(key, m.longName || m.shortName, m.fullExchangeName || m.exchangeName);
  const ts = r.timestamp || [], q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
  let out = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open && q.open[i], h = q.high && q.high[i], l = q.low && q.low[i], c = q.close && q.close[i];
    if (o == null || h == null || l == null || c == null) continue;
    out.push({ time: barTime(ts[i], iv), open: o, high: h, low: l, close: c, volume: (q.volume && q.volume[i]) || 0 });
  }
  // laatste candle meteen op de actuele prijs zetten
  if (out.length && m.regularMarketPrice && iv.sec < 86400) {
    const last = out[out.length - 1];
    last.close = m.regularMarketPrice; last.high = Math.max(last.high, last.close); last.low = Math.min(last.low, last.close);
  }
  if (iv.agg) out = aggregate(out, iv.agg);
  // dubbele tijden weghalen (Yahoo geeft soms twee keer dezelfde)
  const dedup = [];
  for (const c of out) { if (dedup.length && dedup[dedup.length - 1].time >= c.time) dedup[dedup.length - 1] = c; else dedup.push(c); }
  return dedup;
}
function barTime(t, iv) {
  if (iv.sec < 86400) return t + TZ;
  const d = new Date(t * 1000);
  // de beurs-datum: Yahoo-tijden van dagcandles liggen tijdens de handelsdag (UTC), dus de UTC-datum klopt
  let y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  if (iv.id === '1w') { const wd = (d.getUTCDay() + 6) % 7; const mon = new Date(Date.UTC(y, m, day - wd)); return mon.getTime() / 1000; }
  if (iv.id === '1M') return Date.UTC(y, m, 1) / 1000;
  return Date.UTC(y, m, day) / 1000;
}
function aggregate(rows, sec) {
  const out = [];
  for (const c of rows) {
    const b = Math.floor((c.time - TZ) / sec) * sec + TZ;
    const last = out[out.length - 1];
    if (last && last.time === b) {
      last.high = Math.max(last.high, c.high); last.low = Math.min(last.low, c.low);
      last.close = c.close; last.volume += c.volume;
    } else out.push({ time: b, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
  }
  return out;
}
function rememberName(key, name, ex) {
  if (!name) return;
  const v = name + (ex ? ' · ' + ex : '');
  if (S.names[key] !== v) { S.names[key] = v; store.set('names', S.names); }
}

/* ================================================================ koersen (watchlist + alarmen) */
const Q = {}; // key -> {price, chg, chgPct, prev}
const quoteListeners = new Set();
function onQuote(fn) { quoteListeners.add(fn); }
function setQuote(key, price, prev) {
  if (price == null || !isFinite(price) || price <= 0) return; // 0 of leeg = foute tik, geen nep-alarm
  const old = Q[key];
  const q = Q[key] = { price, prev: prev != null ? prev : (old && old.prev), dir: old ? Math.sign(price - old.price) : 0 };
  if (q.prev) { q.chg = price - q.prev; q.chgPct = q.chg / q.prev * 100; }
  checkAlerts(key, price, old && old.price);
  quoteListeners.forEach(fn => fn(key, q));
}
function quoteKeys() {
  const set = new Set(S.watch.filter(k => !k.startsWith('#')));
  S.panes.slice(0, S.layout).forEach(p => set.add(p.key));
  S.alerts.filter(a => a.on).forEach(a => set.add(a.key));
  if (typeof DET !== 'undefined' && DET.key) set.add(DET.key);
  return [...set];
}

// Binance: één websocket met 24u-miniticker voor alle crypto
let tickWS = null, tickSet = '', tickRetry = 0;
function syncTickerWS() {
  const keys = quoteKeys().filter(k => src(k) === 'B').sort();
  const sig = keys.join(',');
  if (sig === tickSet && tickWS && tickWS.readyState <= 1) return;
  tickSet = sig;
  if (tickWS) { tickWS.onclose = null; tickWS.close(); tickWS = null; }
  if (!keys.length) return;
  // eerst een snelle momentopname via REST
  getJSON(`${BN}/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(keys.map(sym)))}&type=MINI`)
    .then(arr => arr.forEach(t => setQuote('B:' + t.symbol, +t.lastPrice, +t.openPrice)))
    .catch(() => keys.forEach(k => getJSON(`${BN}/ticker/24hr?symbol=${sym(k)}&type=MINI`).then(t => setQuote(k, +t.lastPrice, +t.openPrice)).catch(() => {})));
  const ws = new WebSocket(`${BN_WS}/stream?streams=` + keys.map(k => sym(k).toLowerCase() + '@miniTicker').join('/'));
  ws.onmessage = e => {
    try {
      const d = JSON.parse(e.data).data; if (!d || !d.s) return;
      const k = 'B:' + d.s, first = !isBLive(k); bLive[k] = Date.now();
      setQuote(k, +d.c, +d.o);
      // eerste echte live-tik: LIVE-labeltje tonen (samengevoegd, niet per munt opnieuw tekenen)
      if (first && curView === 'watch' && !wlEdit) { clearTimeout(window.__rwT); window.__rwT = setTimeout(() => { if (curView === 'watch' && !wlEdit) renderWatch(); }, 300); }
    } catch (er) {}
  };
  ws.onopen = () => { tickRetry = 0; };
  ws.onclose = () => { tickWS = null; setTimeout(syncTickerWS, Math.min(30000, 1000 * 2 ** tickRetry++)); };
  tickWS = ws;
}

// Yahoo: elke 10 s (op de achtergrond 30 s)
let yBusy = false;
/* Voor-/nabeurs (zoals het 🌙/☀️-regeltje bij TradingView): EXT[key] = {price, chg, pct, kind:'pre'|'post'} */
const EXT = {};
function setExt(key, price, kind) {
  const q = Q[key];
  if (price == null || !q || !q.price) return;
  const chg = price - q.price;
  EXT[key] = { price, chg, pct: chg / q.price * 100, kind };
  quoteListeners.forEach(fn => fn(key, q));
}
function clearExt(key) { if (EXT[key]) { delete EXT[key]; const q = Q[key]; if (q) quoteListeners.forEach(fn => fn(key, q)); } }
const YH2 = YH.replace('query1', 'query2');
const AR = {}; // gemiddeld analistenoordeel uit de v7-quote
const CUR = {}; // valuta per Yahoo-symbool (uit de quote), bv. USD, EUR
// valutacode: uit Yahoo, anders geraden aan de beurs-achtervoegsel; crypto = USDT
function curCode(k) {
  if (src(k) === 'B') { const s = sym(k); return /EUR$/.test(s) ? 'EUR' : /BTC$/.test(s) ? 'BTC' : 'USDT'; }
  if (CUR[k]) return CUR[k];
  const s = sym(k);
  return /\.(AS|PA|DE|F|MI|MC|BR|LS|VI|HE|IR)$/.test(s) ? 'EUR' : /\.L$/.test(s) ? 'GBp' : /\.SW$/.test(s) ? 'CHF' : /\.TO$/.test(s) ? 'CAD' : /\.T$/.test(s) ? 'JPY' : /\.HK$/.test(s) ? 'HKD' : 'USD';
}
// teken voor vóór een bedrag ($, €, £…); onbekend → code met spatie
function curSym(k) {
  const c = curCode(k);
  return { USD: '$', USDT: '$', EUR: '€', GBP: '£', GBp: 'p ', CHF: 'CHF ', JPY: '¥', CAD: 'C$', HKD: 'HK$', BTC: '₿' }[c] || c + ' ';
}
let crumbP = null;
function getCrumb() {
  if (crumbP) return crumbP;
  crumbP = (async () => {
    try { await get('https://fc.yahoo.com/'); } catch (e) {}
    let c = '';
    try { c = await get(YH + '/v1/test/getcrumb'); } catch (e) { c = await get(YH.replace('query1', 'query2') + '/v1/test/getcrumb'); }
    c = (c || '').trim();
    if (!c || c.length > 30 || /[<{ ]/.test(c)) throw new Error('geen crumb');
    return c;
  })();
  crumbP.catch(() => { crumbP = null; });
  return crumbP;
}

async function pollYahoo() {
  if (yBusy) return; yBusy = true;
  const all = quoteKeys().filter(k => src(k) === 'Y');
  let done = false;
  try {
    const c = await getCrumb();
    for (let i = 0; i < all.length; i += 40) {
      const part = all.slice(i, i + 40);
      const j = await getJSON(`${YH2}/v7/finance/quote?symbols=${encodeURIComponent(part.map(sym).join(','))}&crumb=${encodeURIComponent(c)}`);
      for (const r of (j.quoteResponse && j.quoteResponse.result) || []) {
        const k = 'Y:' + r.symbol;
        rememberName(k, r.longName || r.shortName, r.fullExchangeName || r.exchange);
        if (typeof setEarn === 'function') setEarn(k, r.earningsTimestampStart || r.earningsTimestamp);
        if (r.currency) CUR[k] = r.currency;
        if (r.averageAnalystRating) AR[k] = r.averageAnalystRating; // bv. "1.8 - Buy" (reserve voor analistenoordeel)
        if (!(yLive[k] && Date.now() - yLive[k] < 30000)) setQuote(k, r.regularMarketPrice, r.regularMarketPreviousClose);
        const st = r.marketState || '';
        if (st === 'PRE' && r.preMarketPrice) setExt(k, r.preMarketPrice, 'pre');
        else if (st !== 'REGULAR' && r.postMarketPrice) setExt(k, r.postMarketPrice, 'post');
        else clearExt(k);
      }
    }
    done = true;
  } catch (e) { crumbP = null; }
  if (!done) {
    const keys = all.filter(k => !(yLive[k] && Date.now() - yLive[k] < 30000));
    await Promise.all(keys.map(async k => {
      try {
        const j = await getJSON(`${YH}/v8/finance/chart/${encodeURIComponent(sym(k))}?interval=1d&range=1d`);
        const m = j.chart.result[0].meta;
        rememberName(k, m.longName || m.shortName, m.fullExchangeName || m.exchangeName);
        if (m.currency) CUR[k] = m.currency;
        setQuote(k, m.regularMarketPrice, m.chartPreviousClose != null ? m.chartPreviousClose : m.previousClose);
      } catch (e) {}
    }));
  }
  yBusy = false;
  fetchSites();
}
/* websites (voor de logo's) eenmalig per aandeel ophalen en onthouden */
let sitesBusy = false;
async function fetchSites() {
  if (sitesBusy) return; sitesBusy = true;
  try {
    const todo = S.watch.filter(k => src(k) === 'Y' && !k.startsWith('Y:^') && S.sites[k] === undefined);
    for (const k of todo) {
      try {
        const c = await getCrumb();
        const j = await getJSON(`${YH2}/v10/finance/quoteSummary/${encodeURIComponent(sym(k))}?modules=assetProfile&crumb=${encodeURIComponent(c)}`);
        const ap = j.quoteSummary.result[0].assetProfile || {};
        S.sites[k] = ap.website || '';
      } catch (e) { break; }
      store.set('sites', S.sites);
      await new Promise(r => setTimeout(r, 400));
    }
    if (todo.length && curView === 'watch' && !wlEdit) renderWatch();
  } finally { sitesBusy = false; }
}
/* ---- Yahoo live-stream (echt realtime voor Amerikaanse aandelen) ----
 * De websocket zelf draait in Kotlin (MainActivity); hier pakken we de berichten uit.
 * Een bericht is base64 met een protobuf "PricingData": 1 id, 2 price, 3 time (ms),
 * 8 change_percent, 9 day_volume, 12 change, 16 previous_close. */
const yLive = {};   // key -> tijd (ms) van de laatste live tick
let yStreamOn = false;
function readPricing(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const dv = new DataView(u.buffer); let pos = 0; const out = {};
  const varint = () => { let r = 0, m = 1, b; do { b = u[pos++]; r += (b & 0x7f) * m; m *= 128; } while (b & 0x80 && pos < u.length); return r; };
  const zz = v => (v % 2 === 1 ? -(v + 1) / 2 : v / 2);
  while (pos < u.length) {
    const tag = varint(), f = Math.floor(tag / 8), w = tag & 7;
    if (w === 0) { const v = varint(); if (f === 3) out.time = zz(v); else if (f === 9) out.dayVolume = zz(v); else if (f === 7) out.marketHours = v; }
    else if (w === 5) { const v = dv.getFloat32(pos, true); pos += 4;
      if (f === 2) out.price = v; else if (f === 8) out.changePercent = v; else if (f === 12) out.change = v; else if (f === 16) out.prevClose = v; }
    else if (w === 1) pos += 8;
    else if (w === 2) { const len = varint(); if (f === 1) out.id = new TextDecoder().decode(u.subarray(pos, pos + len)); pos += len; }
    else break;
  }
  return out;
}
window.__yq = b64 => {
  let d; try { d = readPricing(b64); } catch (e) { return; }
  if (!d.id || !d.price) return;
  const key = 'Y:' + d.id;
  // voor-/nabeurs: alleen het 🌙/☀️-regeltje bijwerken, niet de gewone koers en grafiek
  const outside = (d.marketHours != null && d.marketHours !== 1) || (d.marketHours == null && isUSsym(d.id) && !inUSSession());
  if (outside) { setExt(key, d.price, d.marketHours === 0 || (d.marketHours == null && nyMinutes() < 570) ? 'pre' : 'post'); return; }
  if (EXT[key]) clearExt(key);
  const first = !isYLive(key);
  yLive[key] = Date.now();
  // eerste live-tick: LIVE-labeltje tonen; samengevoegd zodat 30 aandelen niet 30× de lijst opnieuw tekenen
  if (first && curView === 'watch' && !wlEdit) { clearTimeout(window.__rwT); window.__rwT = setTimeout(() => { if (curView === 'watch' && !wlEdit) renderWatch(); }, 300); }
  const prev = d.prevClose || (d.change != null ? d.price - d.change : undefined);
  setQuote(key, d.price, prev);
  panes.forEach(p => p.st && p.st.key === key && p.liveTick(d.price, d.time || Date.now(), d.dayVolume));
};
function isUSsym(s) { return !/\.[A-Z]{1,3}$/.test(s) && !['^AEX', '^GDAXI', '^FTSE', '^N225', '^STOXX50E', '^FCHI'].includes(s); }
const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
function nyMinutes() { const p = Object.fromEntries(nyFmt.formatToParts(new Date()).map(x => [x.type, x.value])); return (+p.hour % 24) * 60 + +p.minute; }
function inUSSession() {
  const parts = Object.fromEntries(nyFmt.formatToParts(new Date()).map(x => [x.type, x.value]));
  if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return false;
  const m = (+parts.hour % 24) * 60 + +parts.minute;
  return m >= 570 && m < 960; // 9:30 - 16:00 New York
}
window.__ystate = on => { yStreamOn = on; if (curView === 'watch' && !wlEdit) renderWatch(); };
const isYLive = k => yLive[k] && Date.now() - yLive[k] < 120000;
// crypto: LIVE alleen als er echt live-tikken van Binance binnenkomen (niet als er geen verbinding is)
const bLive = {};
const isBLive = k => bLive[k] && Date.now() - bLive[k] < 120000;
let ySig = '';
function syncYahooStream() {
  if (!(window.Native && Native.yahooStream)) return;
  const list = quoteKeys().filter(k => src(k) === 'Y').map(sym).sort();
  const sig = list.join(',');
  if (sig === ySig) return;
  ySig = sig; Native.yahooStream(JSON.stringify(list));
}
const _syncTicker = syncTickerWS;
syncTickerWS = function () { _syncTicker(); syncYahooStream(); };

function yahooLoop() {
  const n = quoteKeys().filter(k => src(k) === 'Y').length;
  pollYahoo().finally(() => setTimeout(yahooLoop, document.hidden ? 30000 : Math.max(10000, n * 400)));
}

/* ================================================================ indicatoren */
const PALETTE = ['#2962ff', '#ff9800', '#e91e63', '#00bcd4', '#ab47bc', '#ffeb3b', '#8bc34a', '#f06292'];
const IND = {
  vol: { name: 'Volume', short: 'Vol' },
  sma: { name: 'Moving Average (MA)', short: 'MA', params: [20], labels: ['Lengte'] },
  ema: { name: 'Exponential MA (EMA)', short: 'EMA', params: [50], labels: ['Lengte'] },
  bb: { name: 'Bollinger Bands', short: 'BB', params: [20, 2], labels: ['Lengte', 'StdDev'] },
  vwap: { name: 'VWAP', short: 'VWAP' },
  rsi: { name: 'Relative Strength Index (RSI)', short: 'RSI', params: [14], labels: ['Lengte'], pane: true },
  macd: { name: 'MACD', short: 'MACD', params: [12, 26, 9], labels: ['Snel', 'Traag', 'Signaal'], pane: true },
  stoch: { name: 'Stochastic', short: 'Stoch', params: [14, 3, 3], labels: ['%K', 'K-glad', '%D'], pane: true },
  atr: { name: 'Average True Range (ATR)', short: 'ATR', params: [14], labels: ['Lengte'], pane: true },
};
const IND_ORDER = ['vol', 'sma', 'ema', 'bb', 'vwap', 'rsi', 'macd', 'stoch', 'atr'];

function smaArr(v, n) {
  const out = new Array(v.length).fill(null); let s = 0;
  for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= n) s -= v[i - n]; if (i >= n - 1) out[i] = s / n; }
  return out;
}
function emaArr(v, n) {
  const out = new Array(v.length).fill(null), k = 2 / (n + 1); let e = null, s = 0, cnt = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] == null) continue;
    if (e == null) { s += v[i]; cnt++; if (cnt === n) { e = s / n; out[i] = e; } continue; }
    e = v[i] * k + e * (1 - k); out[i] = e;
  }
  return out;
}
function rmaArr(v, n) { // Wilder
  const out = new Array(v.length).fill(null); let e = null, s = 0;
  for (let i = 0; i < v.length; i++) {
    if (i < n) { s += v[i]; if (i === n - 1) { e = s / n; out[i] = e; } continue; }
    e = (e * (n - 1) + v[i]) / n; out[i] = e;
  }
  return out;
}
const toLine = (data, arr) => { const o = []; for (let i = 0; i < arr.length; i++) if (arr[i] != null && isFinite(arr[i])) o.push({ time: data[i].time, value: arr[i] }); return o; };

/** Geeft per indicator een lijst van lijnen: [{kind:'line'|'hist', color, data, title}] */
function computeInd(ind, data, ivSec) {
  const c = data.map(d => d.close), p = ind.p || IND[ind.t].params || [];
  const col = ind.c || '#2962ff';
  switch (ind.t) {
    case 'sma': return [{ kind: 'line', color: col, data: toLine(data, smaArr(c, p[0])) }];
    case 'ema': return [{ kind: 'line', color: col, data: toLine(data, emaArr(c, p[0])) }];
    case 'bb': {
      const m = smaArr(c, p[0]), up = [], lo = [];
      for (let i = 0; i < c.length; i++) {
        if (m[i] == null) { up.push(null); lo.push(null); continue; }
        let s = 0; for (let j = i - p[0] + 1; j <= i; j++) s += (c[j] - m[i]) ** 2;
        const sd = Math.sqrt(s / p[0]); up.push(m[i] + p[1] * sd); lo.push(m[i] - p[1] * sd);
      }
      return [
        { kind: 'line', color: '#2962ff', data: toLine(data, up), w: 1 },
        { kind: 'line', color: '#ff6d00', data: toLine(data, m), w: 1 },
        { kind: 'line', color: '#2962ff', data: toLine(data, lo), w: 1 },
      ];
    }
    case 'vwap': {
      const out = []; let pv = 0, vv = 0, day = null;
      for (const d of data) {
        const dd = ivSec < 86400 ? Math.floor(d.time / 86400) : 0;
        if (dd !== day) { day = dd; pv = 0; vv = 0; }
        const tp = (d.high + d.low + d.close) / 3; pv += tp * d.volume; vv += d.volume;
        out.push(vv ? pv / vv : tp);
      }
      return [{ kind: 'line', color: col, data: toLine(data, out) }];
    }
    case 'rsi': {
      const g = [0], l = [0];
      for (let i = 1; i < c.length; i++) { const ch = c[i] - c[i - 1]; g.push(Math.max(ch, 0)); l.push(Math.max(-ch, 0)); }
      const ag = rmaArr(g.slice(1), p[0]), al = rmaArr(l.slice(1), p[0]);
      const r = [null].concat(ag.map((a, i) => a == null ? null : al[i] === 0 ? (a === 0 ? 50 : 100) : 100 - 100 / (1 + a / al[i])));
      return [{ kind: 'line', color: '#7e57c2', data: toLine(data, r), levels: [70, 30], range: [0, 100] }];
    }
    case 'macd': {
      const f = emaArr(c, p[0]), s = emaArr(c, p[1]);
      const m = c.map((_, i) => f[i] != null && s[i] != null ? f[i] - s[i] : null);
      const sigRaw = emaArr(m.map(v => v), p[2]);
      const h = m.map((v, i) => v != null && sigRaw[i] != null ? v - sigRaw[i] : null);
      const hist = []; let prev = null;
      for (let i = 0; i < h.length; i++) {
        if (h[i] == null) continue;
        const color = h[i] >= 0 ? (prev != null && h[i] < prev ? '#b2dfdb' : '#26a69a') : (prev != null && h[i] > prev ? '#ffcdd2' : '#ff5252');
        hist.push({ time: data[i].time, value: h[i], color }); prev = h[i];
      }
      return [
        { kind: 'hist', data: hist },
        { kind: 'line', color: '#2962ff', data: toLine(data, m) },
        { kind: 'line', color: '#ff6d00', data: toLine(data, sigRaw) },
      ];
    }
    case 'stoch': {
      const k = [];
      for (let i = 0; i < data.length; i++) {
        if (i < p[0] - 1) { k.push(null); continue; }
        let hh = -Infinity, ll = Infinity;
        for (let j = i - p[0] + 1; j <= i; j++) { hh = Math.max(hh, data[j].high); ll = Math.min(ll, data[j].low); }
        k.push(hh === ll ? 50 : (c[i] - ll) / (hh - ll) * 100);
      }
      const smooth = (arr, n) => { const o = new Array(arr.length).fill(null); for (let i = 0; i < arr.length; i++) { let s = 0, ok = true; for (let j = i - n + 1; j <= i; j++) { if (j < 0 || arr[j] == null) { ok = false; break; } s += arr[j]; } if (ok) o[i] = s / n; } return o; };
      const ks = smooth(k, p[1]), d = smooth(ks, p[2]);
      return [
        { kind: 'line', color: '#2962ff', data: toLine(data, ks), levels: [80, 20], range: [0, 100] },
        { kind: 'line', color: '#ff6d00', data: toLine(data, d) },
      ];
    }
    case 'atr': {
      const tr = data.map((d, i) => i === 0 ? d.high - d.low : Math.max(d.high - d.low, Math.abs(d.high - data[i - 1].close), Math.abs(d.low - data[i - 1].close)));
      return [{ kind: 'line', color: '#b71c1c', data: toLine(data, rmaArr(tr, p[0])) }];
    }
  }
  return [];
}
function heikin(data) {
  const out = [];
  for (let i = 0; i < data.length; i++) {
    const d = data[i], close = (d.open + d.high + d.low + d.close) / 4;
    const open = i === 0 ? (d.open + d.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    out.push({ time: d.time, open, close, high: Math.max(d.high, open, close), low: Math.min(d.low, open, close), volume: d.volume });
  }
  return out;
}

/* ================================================================ grafiek-paneel */
const TYPES = [
  { id: 'candle', label: 'Candles', icon: '▮▯' },
  { id: 'hollow', label: 'Holle candles', icon: '▯▯' },
  { id: 'heikin', label: 'Heikin Ashi', icon: 'HA' },
  { id: 'bar', label: 'Bars (OHLC)', icon: '┤├' },
  { id: 'line', label: 'Lijn', icon: '╱' },
  { id: 'area', label: 'Vlak', icon: '◿' },
];
const UP = '#089981', DOWN = '#f23645';

class Pane {
  constructor(idx) {
    this.idx = idx;
    this.el = document.createElement('div');
    this.el.className = 'pane';
    this.el.innerHTML = '<div class="cv"></div><div class="legend"></div><div class="msg hidden"></div><div class="tvw hidden"></div>';
    this.cv = $('.cv', this.el); this.legend = $('.legend', this.el); this.msg = $('.msg', this.el); this.tvw = $('.tvw', this.el);
    this.el.addEventListener('pointerdown', () => setActive(this.idx), true);
    this.data = []; this.chart = null; this.ws = null; this.timer = null; this.gen = 0;
    this.priceLines = [];
    // opgebouwd terwijl verborgen (breedte 0)? Zodra hij zichtbaar wordt opnieuw goed inzoomen.
    new ResizeObserver(() => {
      if (!this.needFit || !this.cv.clientWidth || !this.chart || !this.data.length) return;
      this.needFit = false;
      setTimeout(() => {
        const n = this.data.length, show = Math.min(n, S.layout === 1 ? 110 : 70);
        this.chart.timeScale().setVisibleLogicalRange({ from: n - show, to: n + 5 });
      }, 60);
    }).observe(this.cv);
  }
  get st() { return S.panes[this.idx]; }

  async load() {
    const gen = ++this.gen, st = this.st;
    this.stopLive();
    this.renderTV();
    this.data = []; this.noMore = false;
    this.showMsg('Laden…');
    try {
      const data = await loadCandles(st.key, st.iv);
      if (gen !== this.gen) return;
      if (!data.length) throw new Error('Geen koersdata voor dit symbool.');
      this.data = data;
      this.showMsg(null);
      this.build(true);
      this.startLive(gen);
      if (this.idx === S.active) renderHeader();
    } catch (e) {
      if (gen !== this.gen) return;
      if (this.chart) { this.chart.remove(); this.chart = null; }
      this.showMsg('Kon geen data laden.\n' + nlErr(e));
      setTimeout(() => { if (gen === this.gen) this.load(); }, 15000);
    }
  }
  showMsg(t) { this.msg.classList.toggle('hidden', !t); this.msg.textContent = t || ''; }

  build(fresh) {
    const st = this.st, iv = ivOf(st.iv);
    let range = null;
    if (this.chart) { if (!fresh) range = this.chart.timeScale().getVisibleLogicalRange(); this.chart.remove(); }
    const chart = this.chart = LW.createChart(this.cv, {
      autoSize: true,
      layout: { background: { type: 'solid', color: '#000000' }, textColor: '#b2b5be', fontSize: 11, panes: { separatorColor: '#2a2e39', separatorHoverColor: 'rgba(41,98,255,.3)', enableResize: true } },
      grid: { vertLines: { color: '#161616' }, horzLines: { color: '#161616' } },
      crosshair: { mode: LW.CrosshairMode.Normal, vertLine: { color: '#758696', labelBackgroundColor: '#2a2e39' }, horzLine: { color: '#758696', labelBackgroundColor: '#2a2e39' } },
      rightPriceScale: { borderColor: '#2a2e39', scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderColor: '#2a2e39', timeVisible: iv.sec < 86400, secondsVisible: false, rightOffset: 6, barSpacing: 7 },
      localization: { locale: 'nl-NL', priceFormatter: v => fmt(v) },
    });

    const last = this.data[this.data.length - 1].close, d = decimals(last);
    const pf = { type: 'price', precision: d, minMove: 1 / 10 ** d };
    let main;
    if (st.type === 'line') main = chart.addSeries(LW.LineSeries, { color: '#2962ff', lineWidth: 2, priceFormat: pf });
    else if (st.type === 'area') main = chart.addSeries(LW.AreaSeries, { lineColor: '#2962ff', topColor: 'rgba(41,98,255,.35)', bottomColor: 'rgba(41,98,255,0)', lineWidth: 2, priceFormat: pf });
    else if (st.type === 'bar') main = chart.addSeries(LW.BarSeries, { upColor: UP, downColor: DOWN, thinBars: false, priceFormat: pf });
    else main = chart.addSeries(LW.CandlestickSeries, {
      upColor: st.type === 'hollow' ? 'rgba(0,0,0,0)' : UP, downColor: DOWN,
      borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, priceFormat: pf,
    });
    this.main = main;
    main.setData(this.mainData());

    // indicatoren
    this.indSeries = [];
    let paneNo = 0;
    for (const ind of st.inds) {
      const def = IND[ind.t]; if (!def) continue;
      if (ind.t === 'vol') {
        const s = chart.addSeries(LW.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false }, 0);
        s.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
        s.setData(this.volData());
        this.indSeries.push({ ind, series: [s], vol: true });
        continue;
      }
      const pi = def.pane ? ++paneNo : 0;
      const lines = computeInd(ind, this.data, iv.sec);
      const series = lines.map((ln, i) => {
        const s = ln.kind === 'hist'
          ? chart.addSeries(LW.HistogramSeries, { lastValueVisible: false, priceLineVisible: false }, pi)
          : chart.addSeries(LW.LineSeries, { color: ln.color, lineWidth: ln.w || (def.pane ? 1.5 : 2), lastValueVisible: def.pane, priceLineVisible: false, crosshairMarkerVisible: false, priceFormat: def.pane ? { type: 'price', precision: 2, minMove: 0.01 } : pf }, pi);
        s.setData(ln.data);
        if (ln.levels) ln.levels.forEach(lv => s.createPriceLine({ price: lv, color: '#787b86', lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false }));
        if (ln.range) s.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: ln.range[0], maxValue: ln.range[1] } }) });
        return s;
      });
      this.indSeries.push({ ind, series, pane: pi });
    }
    try { const panes = chart.panes(); panes.forEach((p, i) => p.setStretchFactor(i === 0 ? 3.2 : 1)); } catch (e) {}

    this.drawPriceLines();

    // legenda
    chart.subscribeCrosshairMove(param => this.renderLegend(param && param.time != null ? param : null));
    this.renderLegend(null);

    // klikken: lijn tekenen
    chart.subscribeClick(param => {
      if (!drawMode || !param.point || S.active !== this.idx) return;
      const price = this.main.coordinateToPrice(param.point.y);
      if (price == null) return;
      const k = st.key; (S.lines[k] = S.lines[k] || []).push(+price.toPrecision(8));
      save(); setDraw(false); panes.forEach(p => p.st && p.st.key === k && p.drawPriceLines());
      toast('Lijn geplaatst op ' + fmt(price));
    });

    // meer geschiedenis laden bij terugscrollen (Binance)
    chart.timeScale().subscribeVisibleLogicalRangeChange(r => { if (r && r.from < 15) this.loadMore(); });

    this.needFit = !this.cv.clientWidth;
    if (range) chart.timeScale().setVisibleLogicalRange(range);
    else {
      const n = this.data.length, show = Math.min(n, S.layout === 1 ? 110 : 70);
      chart.timeScale().setVisibleLogicalRange({ from: n - show, to: n + 5 });
    }
  }
  mainData() {
    const t = this.st.type;
    if (t === 'line' || t === 'area') return this.data.map(d => ({ time: d.time, value: d.close }));
    if (t === 'heikin') return heikin(this.data);
    return this.data.map(d => ({ time: d.time, open: d.open, high: d.high, low: d.low, close: d.close }));
  }
  volData() {
    return this.data.map(d => ({ time: d.time, value: d.volume, color: d.close >= d.open ? 'rgba(8,153,129,.45)' : 'rgba(242,54,69,.45)' }));
  }
  drawPriceLines() {
    if (!this.main) return;
    this.priceLines.forEach(l => { try { this.main.removePriceLine(l); } catch (e) {} });
    this.priceLines = [];
    const k = this.st.key;
    (S.lines[k] || []).forEach(p => this.priceLines.push(this.main.createPriceLine({ price: p, color: '#2962ff', lineWidth: 1, lineStyle: LW.LineStyle.Solid, axisLabelVisible: true })));
    S.alerts.filter(a => a.key === k && a.on).forEach(a => this.priceLines.push(this.main.createPriceLine({ price: a.price, color: '#ff9800', lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: true, title: '🔔' })));
  }

  async loadMore() {
    if (src(this.st.key) !== 'B' || this.loadingMore || this.noMore || !this.data.length || this.needFit || !this.cv.clientWidth) return;
    this.loadingMore = true; const gen = this.gen;
    try {
      const first = this.data[0].time;
      const older = (await loadCandles(this.st.key, this.st.iv, (first - TZ) * 1000 - 1)).filter(c => c.time < first);
      if (gen !== this.gen) return;
      if (!older.length) { this.noMore = true; return; }
      const r = this.chart.timeScale().getVisibleLogicalRange();
      this.data = older.concat(this.data);
      this.build(false);
      if (r) this.chart.timeScale().setVisibleLogicalRange({ from: r.from + older.length, to: r.to + older.length });
    } catch (e) {} finally { this.loadingMore = false; }
  }

  /* ---- realtime ---- */
  startLive(gen) {
    const st = this.st, iv = ivOf(st.iv);
    if (src(st.key) === 'B') {
      let first = true;
      const open = () => {
        if (gen !== this.gen) return;
        const ws = new WebSocket(`${BN_WS}/ws/${sym(st.key).toLowerCase()}@kline_${iv.bn}`);
        // na een onderbreking (telefoon sliep, internet weg): gemiste kaarsjes bijvullen
        ws.onopen = () => { if (!first) this.backfill(); first = false; };
        ws.onmessage = e => {
          try {
            const k = JSON.parse(e.data).k;
            this.upsert({ time: k.t / 1000 + TZ, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v });
          } catch (er) {}
        };
        ws.onclose = () => { if (this.ws === ws && gen === this.gen) setTimeout(open, 3000); };
        this.ws = ws;
      };
      open();
    } else {
      const tick = async () => {
        if (gen !== this.gen) return;
        if (!document.hidden && curView === 'chart') {
          try {
            const rows = await yahooCandles(st.key, iv, iv.live);
            if (gen !== this.gen) return;
            const lastT = this.data.length ? this.data[this.data.length - 1].time : 0;
            const fresh = rows.filter(r => r.time >= lastT);
            // de stream is sneller dan de poll: houd de live prijs aan in de laatste candle
            if (fresh.length && isYLive(st.key) && Q[st.key]) {
              const r = fresh[fresh.length - 1], p = Q[st.key].price;
              r.close = p; r.high = Math.max(r.high, p); r.low = Math.min(r.low, p);
            }
            fresh.forEach(r => this.upsert(r));
          } catch (e) {}
        }
        this.timer = setTimeout(tick, isYLive(st.key) ? 15000 : 5000);
      };
      this.timer = setTimeout(tick, 5000);
    }
  }
  /** Een live koers (Yahoo-stream) in de laatste candle verwerken. */
  liveTick(price, timeMs, dayVol) {
    if (!this.chart || !this.data.length) return;
    const iv = ivOf(this.st.iv), last = this.data[this.data.length - 1];
    const t = Math.floor(timeMs / 1000);
    let vol = 0;
    if (dayVol != null) { if (this.lastDayVol != null && dayVol >= this.lastDayVol) vol = dayVol - this.lastDayVol; this.lastDayVol = dayVol; }
    if (iv.sec < 86400) {
      const bucket = Math.floor(t / iv.sec) * iv.sec + TZ;
      if (bucket > last.time) { this.upsert({ time: bucket, open: last.close, high: Math.max(last.close, price), low: Math.min(last.close, price), close: price, volume: vol }); return; }
    }
    // dag/week/maand: hoort de tik al bij de volgende kaars, dan niet in die van gisteren stoppen (de poll maakt de nieuwe kaars zo aan)
    else if (iv.sec >= 2592000 ? new Date(t * 1000).getUTCMonth() !== new Date((last.time - TZ + 43200) * 1000).getUTCMonth() : t >= last.time - TZ + iv.sec - 3600) { this.lastDayVol = null; return; }
    this.upsert({ time: last.time, open: last.open, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price, volume: last.volume + vol });
  }
  stopLive() {
    if (this.ws) { const w = this.ws; this.ws = null; w.onclose = null; try { w.close(); } catch (e) {} }
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
  }
  async backfill() {
    const gen = this.gen, st = this.st;
    if (!this.chart || !this.data.length) return;
    try {
      const rows = await loadCandles(st.key, st.iv);
      if (gen !== this.gen || !this.data.length) return;
      const lastT = this.data[this.data.length - 1].time, fresh = rows.filter(r => r.time >= lastT);
      if (!fresh.length) return;
      if (fresh[0].time !== lastT) return this.load(); // gat groter dan de opgehaalde reeks: alles opnieuw
      if (fresh.length > 40) return this.load();       // veel gemist: in één keer opnieuw tekenen
      fresh.forEach(r => this.upsert(r));
    } catch (e) {}
  }
  upsert(c) {
    if (!this.chart || !this.data.length) return;
    const last = this.data[this.data.length - 1];
    if (c.time < last.time) return;
    if (c.time === last.time) this.data[this.data.length - 1] = c; else this.data.push(c);
    const t = this.st.type;
    try {
      if (t === 'line' || t === 'area') this.main.update({ time: c.time, value: c.close });
      else if (t === 'heikin') { const ha = heikin(this.data.slice(-300)); this.main.update(ha[ha.length - 1]); }
      else this.main.update({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close });
      const iv = ivOf(this.st.iv);
      for (const is of this.indSeries) {
        if (is.vol) { is.series[0].update({ time: c.time, value: c.volume, color: c.close >= c.open ? 'rgba(8,153,129,.45)' : 'rgba(242,54,69,.45)' }); continue; }
        const lines = computeInd(is.ind, this.data.slice(-600), iv.sec);
        lines.forEach((ln, i) => { const p = ln.data[ln.data.length - 1]; if (p && is.series[i]) is.series[i].update(p); });
      }
    } catch (e) {}
    if (src(this.st.key) === 'B') setQuote(this.st.key, c.close, Q[this.st.key] && Q[this.st.key].prev);
    this.renderLegend(null);
  }

  renderLegend(param) {
    if (!this.data.length) { this.legend.innerHTML = ''; return; }
    const st = this.st;
    let bar = null;
    if (param) { const v = param.seriesData.get(this.main); if (v) bar = this.data.find(d => d.time === v.time) || null; }
    const live = !bar; bar = bar || this.data[this.data.length - 1];
    const prevIdx = this.data.indexOf(bar) - 1, prev = prevIdx >= 0 ? this.data[prevIdx].close : bar.open;
    const ch = bar.close - prev, cls = ch >= 0 ? 'up' : 'down';
    const d = decimals(bar.close);
    let h = `<div class="t">${esc(displaySym(st.key))} · ${ivOf(st.iv).label} · <span class="muted">${src(st.key) === 'B' ? 'Binance · live' : isYLive(st.key) ? 'Yahoo · live' : 'Yahoo'}</span></div>`;
    h += `<div class="ohlc ${cls}"><span><i class="muted">O</i> ${fmt(bar.open, d)}</span><span><i class="muted">H</i> ${fmt(bar.high, d)}</span><span><i class="muted">L</i> ${fmt(bar.low, d)}</span><span><i class="muted">C</i> ${fmt(bar.close, d)}</span><span>${pct(prev ? ch / prev * 100 : 0)}</span></div>`;
    for (const is of this.indSeries || []) {
      const def = IND[is.ind.t], p = is.ind.p || def.params || [];
      let val = '';
      if (is.vol) val = fmtVol(bar.volume);
      else {
        const vals = is.series.map(s => { const x = param ? param.seriesData.get(s) : s.data()[s.data().length - 1]; return x && x.value != null ? x.value : null; }).filter(v => v != null);
        val = vals.map(v => fmt(v, def.pane ? 2 : d)).join(' ');
      }
      h += `<div class="ind"><b style="color:${is.ind.c || '#b2b5be'}">${def.short}${p.length ? ' ' + p.join(' ') : ''}</b> <span class="${is.vol ? cls : ''}">${val}</span></div>`;
    }
    this.legend.innerHTML = h;
  }

  /* ---- TradingView-widget ---- */
  renderTV() {
    const st = this.st;
    this.tvw.classList.toggle('hidden', !st.tv);
    this.legend.classList.toggle('hidden', !!st.tv);
    if (!st.tv) { this.tvw.innerHTML = ''; this.tvSig = ''; return; }
    const sig = st.key + st.iv;
    if (sig === this.tvSig) return;
    this.tvSig = sig;
    const ivMap = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '1d': 'D', '1w': 'W', '1M': 'M' };
    this.tvw.innerHTML = '<div class="tradingview-widget-container" style="height:100%;width:100%"><div class="tradingview-widget-container__widget" style="height:100%;width:100%"></div></div>';
    const s = document.createElement('script');
    s.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    s.async = true;
    s.textContent = JSON.stringify({
      autosize: true, symbol: tvSymbol(st.key), interval: ivMap[st.iv] || 'D', timezone: 'Europe/Amsterdam',
      theme: 'dark', style: '1', locale: 'nl_NL', backgroundColor: '#000000', gridColor: 'rgba(30,30,30,1)',
      hide_side_toolbar: false, allow_symbol_change: true, save_image: false, calendar: false, support_host: 'https://www.tradingview.com',
    });
    this.tvw.firstChild.appendChild(s);
  }
  destroy() { this.gen++; this.stopLive(); if (this.chart) this.chart.remove(); this.el.remove(); }
}

function tvSymbol(key) {
  const s = sym(key);
  if (src(key) === 'B') return 'BINANCE:' + s;
  const idx = { '^GSPC': 'SP:SPX', '^IXIC': 'NASDAQ:IXIC', '^DJI': 'DJ:DJI', '^AEX': 'EURONEXT:AEX', '^GDAXI': 'XETR:DAX', '^FTSE': 'FTSE:UKX', '^N225': 'TVC:NI225', '^VIX': 'CBOE:VIX' };
  if (idx[s]) return idx[s];
  const suf = { AS: 'EURONEXT', PA: 'EURONEXT', BR: 'EURONEXT', LS: 'EURONEXT', DE: 'XETR', F: 'FWB', L: 'LSE', MI: 'MIL', MC: 'BME', SW: 'SIX', TO: 'TSX', HK: 'HKEX', T: 'TSE', ST: 'OMXSTO', CO: 'OMXCOP', OL: 'OSL' };
  const m = s.match(/^(.+)\.([A-Z]+)$/);
  if (m && suf[m[2]]) return suf[m[2]] + ':' + m[1].replace(/-/g, '_');
  if (/^[A-Z]+-USD$/.test(s)) return 'COINBASE:' + s.replace('-', '');
  if (/=X$/.test(s)) return 'FX:' + s.replace('=X', '');
  return s;
}

/* ================================================================ paneel-beheer */
let panes = [];
let drawMode = false;
function buildPanes() {
  panes.forEach(p => p.destroy());
  panes = [];
  const box = $('#panes');
  box.className = 'l' + S.layout + (S.layout > 1 ? ' multi' : '');
  if (S.active >= S.layout) S.active = 0;
  for (let i = 0; i < S.layout; i++) {
    if (!S.panes[i]) S.panes[i] = { key: 'B:BTCUSDT', iv: '1h', type: 'candle', inds: DEFAULT_INDS(), tv: false };
    const p = new Pane(i); panes.push(p); box.appendChild(p.el);
  }
  panes.forEach(p => p.el.classList.toggle('active', p.idx === S.active));
  panes.forEach(p => p.load());
  syncTickerWS();
  renderHeader();
}
function setActive(i) {
  if (S.active === i) return;
  S.active = i; save();
  panes.forEach(p => p.el.classList.toggle('active', p.idx === i));
  renderHeader();
}
const activePane = () => panes[S.active];
function openSymbol(key, inPane) {
  const i = inPane != null ? inPane : S.active;
  S.panes[i].key = key; save();
  if (panes[i]) panes[i].load();
  syncTickerWS(); renderHeader();
}
function setDraw(on) {
  drawMode = on;
  $('#t-line').classList.toggle('on', on);
  panes.forEach(p => { const h = $('.draw-hint', p.el); if (h) h.remove(); });
  if (on && activePane()) {
    const h = document.createElement('div'); h.className = 'draw-hint'; h.textContent = 'Tik op de grafiek om een lijn te zetten';
    activePane().el.appendChild(h);
  }
}

/* ================================================================ header grafiek */
function renderHeader() {
  const st = S.panes[S.active]; if (!st) return;
  $('#q-sym').textContent = displaySym(st.key);
  $('#q-name').textContent = nameOf(st.key) || (src(st.key) === 'Y' ? 'Yahoo Finance' : '');
  $('#t-iv').textContent = ivOf(st.iv).label;
  $('#t-type').textContent = (TYPES.find(t => t.id === st.type) || TYPES[0]).icon;
  $('#t-layout').textContent = '▦ ' + S.layout;
  $('#t-tv').classList.toggle('on', !!st.tv);
  const q = Q[st.key];
  const p = activePane();
  const price = q ? q.price : (p && p.data.length ? p.data[p.data.length - 1].close : null);
  $('#q-price').textContent = fmt(price);
  const el = $('#q-chg');
  if (q && q.chgPct != null) { el.textContent = (q.chg >= 0 ? '+' : '') + fmt(q.chg, decimals(price)) + '  ' + pct(q.chgPct); el.className = 'q-chg ' + (q.chg >= 0 ? 'up' : 'down'); }
  else { el.textContent = ''; }
}

/* ================================================================ watchlist */
// Secties werken zoals bij TradingView: een regel "#NAAM" in de lijst is een kop;
// alles eronder hoort bij die sectie tot de volgende kop.
const isSec = k => k.startsWith('#');
let wlEdit = false;
function renderWatch() {
  const box = $('#wl');
  if (!S.watch.length) { box.innerHTML = '<div class="empty">Je watchlist is leeg.<br>Tik op ＋ om aandelen of crypto toe te voegen.</div>'; return; }
  let hidden = false, html = '';
  S.watch.forEach((k, i) => {
    if (isSec(k)) {
      const name = k.slice(1), shut = !!S.collapsed[name];
      hidden = shut;
      const count = countIn(i);
      html += wlEdit
        ? `<div class="sec edit"><span class="arr ${shut ? '' : 'open'}" data-sec="${esc(name)}">›</span><span class="sn" data-ren="${i}">${esc(name)} ✎</span><span class="cnt">${count}</span><span class="grow"></span><button class="mv" data-sup="${i}" title="Hele sectie omhoog">▲</button><button class="mv" data-sdown="${i}" title="Hele sectie omlaag">▼</button><button class="del" data-del="${i}">✕</button></div>`
        : `<div class="sec" data-sec="${esc(name)}"><span class="arr ${shut ? '' : 'open'}">›</span><span class="sn">${esc(name)}</span><span class="cnt">${count}</span></div>`;
      return;
    }
    if (hidden) return;
    const q = Q[k], id = cssId(k);
    const badge = (src(k) === 'B' ? isBLive(k) : isYLive(k)) ? '<span class="badge rt">LIVE</span>' : '';
    const nm = esc((nameOf(k) || '').split(' · ')[0]);
    const right = wlEdit
      ? `<div class="ed"><button class="mv" data-up="${i}">▲</button><button class="del" data-del="${i}">✕</button></div>`
      : `<div class="rt"><div class="p" id="p-${id}">${q ? fmt(q.price) : '—'}</div><div class="c" id="c-${id}">${chgHtml(q)}</div></div><div class="ext" id="e-${id}">${extHtml(k)}</div>`;
    const sx = typeof staxRowExtras === 'function' && !wlEdit ? staxRowExtras(k) : { badge: '', line: '' };
    html += `<div class="row" data-k="${esc(k)}">${avatar(k)}<div class="mid"><div class="s">${esc(displaySym(k))} ${badge}${sx.badge}</div><div class="n">${nm}</div>${sx.line}</div>${right}</div>`;
  });
  if (wlEdit) html += `<button class="btn ghost" id="sec-add">＋ Sectie toevoegen</button><button class="btn ghost" id="stax-import" style="margin-bottom:16px">📋 STAX-lijst plakken (nieuwe top 30)</button>`;
  box.innerHTML = html;
}
/* hele sectie (kop + alles eronder) verplaatsen */
function moveSection(i, dir) {
  const blocks = []; let cur = null;
  S.watch.forEach((k, j) => { if (isSec(k) || j === 0) { cur = { start: j, items: [] }; blocks.push(cur); } cur.items.push(k); });
  const bi = blocks.findIndex(b => b.start === i), to = bi + dir;
  if (bi < 0 || to < 0 || to >= blocks.length) return;
  if (!isSec(blocks[to].items[0])) return; // losse symbolen bovenaan blijven bovenaan
  [blocks[bi], blocks[to]] = [blocks[to], blocks[bi]];
  S.watch = blocks.flatMap(b => b.items);
  save(); renderWatch();
}
function countIn(i) { let n = 0; for (let j = i + 1; j < S.watch.length && !isSec(S.watch[j]); j++) n++; return n; }
function sectionSheet(idx) {
  const old = idx != null ? S.watch[idx].slice(1) : '';
  sheet(`<div class="sh-title">${idx != null ? 'Sectie hernoemen' : 'Nieuwe sectie'}</div>
    <div class="pad"><input id="sec-n" value="${esc(old)}" placeholder="Bijv. STOX, CRYPTO, Forex" autocapitalize="characters"></div>
    <button class="btn" id="sec-ok">Opslaan</button>`);
  setTimeout(() => $('#sec-n').focus(), 150);
  $('#sec-ok').onclick = () => {
    const n = $('#sec-n').value.trim(); if (!n) return;
    if (idx != null && n === old) { closeSheet(); return; }
    // STAX zoekt de mapjes STOX en XTRA op naam: die niet hernoemen
    if (idx != null && (old === 'STOX' || old === 'XTRA')) return toast(`De sectie ${old} gebruikt STAX: die naam kan niet veranderen`);
    if (S.watch.some(w => isSec(w) && w.slice(1).toUpperCase() === n.toUpperCase())) return toast('Er is al een sectie met die naam');
    if (idx != null) { if (S.collapsed[old]) { S.collapsed[n] = true; delete S.collapsed[old]; } S.watch[idx] = '#' + n; }
    else S.watch.push('#' + n);
    save(); closeSheet(); renderWatch();
  };
}
const cssId = k => k.replace(/[^a-zA-Z0-9]/g, '_');
function chgHtml(q) {
  if (!q || q.chgPct == null) return '';
  const c = q.chg >= 0 ? 'up' : 'down';
  return `<span class="${c}">${q.chg >= 0 ? '+' : ''}${fmt(q.chg, decimals(q.price))}&nbsp;&nbsp;${pct(q.chgPct)}</span>`;
}
function extHtml(k) {
  const e = EXT[k]; if (!e) return '';
  const c = e.chg >= 0 ? 'up' : 'down';
  return `<span class="ico ${e.kind}" title="${e.kind === 'pre' ? 'Voorbeurs' : 'Nabeurs'}">${e.kind === 'pre' ? '☀' : '☾'}</span>${fmt(e.price)}&nbsp;&nbsp;<span class="${c}">${e.chg >= 0 ? '+' : ''}${fmt(e.chg, decimals(e.price))}&nbsp;&nbsp;${pct(e.pct)}</span>`;
}
function updateWatchRow(k, q) {
  if (curView !== 'watch' || wlEdit) return;
  const p = document.getElementById('p-' + cssId(k)), c = document.getElementById('c-' + cssId(k));
  if (!p) return;
  p.textContent = fmt(q.price);
  if (q.dir) { p.classList.remove('flash-up', 'flash-down'); void p.offsetWidth; p.classList.add(q.dir > 0 ? 'flash-up' : 'flash-down'); clearTimeout(p._t); p._t = setTimeout(() => p.classList.remove('flash-up', 'flash-down'), 700); }
  c.innerHTML = chgHtml(q);
  const e = document.getElementById('e-' + cssId(k)); if (e) e.innerHTML = extHtml(k);
}
$('#wl').addEventListener('click', e => {
  const del = e.target.closest('[data-del]'), mv = e.target.closest('[data-up]'), ren = e.target.closest('[data-ren]');
  if (e.target.closest('#sec-add')) return sectionSheet(null);
  if (e.target.closest('#stax-import')) return openStaxImport();
  if (ren) return sectionSheet(+ren.dataset.ren);
  const su = e.target.closest('[data-sup]'), sd = e.target.closest('[data-sdown]');
  if (su) return moveSection(+su.dataset.sup, -1);
  if (sd) return moveSection(+sd.dataset.sdown, 1);
  if (del) { S.watch.splice(+del.dataset.del, 1); save(); renderWatch(); syncTickerWS(); return; }
  if (mv) { const i = +mv.dataset.up; if (i > 0) { [S.watch[i - 1], S.watch[i]] = [S.watch[i], S.watch[i - 1]]; save(); renderWatch(); } return; }
  const sec = e.target.closest('[data-sec]');
  if (sec) { const n = sec.dataset.sec; S.collapsed[n] = !S.collapsed[n]; save(); renderWatch(); return; }
  const row = e.target.closest('.row'); if (!row || wlEdit) return;
  openDetail(row.dataset.k);
});
$('#wl-edit').onclick = () => { wlEdit = !wlEdit; $('#wl-edit').classList.toggle('on', wlEdit); renderWatch(); };
$('#wl-add').onclick = () => openSearch('add');

/* ================================================================ zoeken */
let bnSymbols = null;
async function binanceList() {
  if (bnSymbols) return bnSymbols;
  const arr = await getJSON(`${BN}/ticker/price`);
  bnSymbols = arr.map(x => x.symbol).filter(s => /(USDT|USDC|BTC|EUR|FDUSD)$/.test(s));
  return bnSymbols;
}
function openSearch(mode) {
  sheet(`<div class="sh-title">${mode === 'add' ? 'Symbool toevoegen' : 'Symbool zoeken'}</div>
    <div class="search-wrap"><input id="sq" placeholder="Bijv. BTC, PEPE, Apple, ASML, AEX…" autocomplete="off" autocapitalize="characters"></div>
    <div id="sr"><div class="note">Crypto komt realtime van Binance. Aandelen en indexen komen van Yahoo Finance; Europese beurzen lopen daar vaak ±15 min achter.</div></div>`, true);
  const inp = $('#sq'); let t = null, gen = 0;
  setTimeout(() => inp.focus(), 150);
  inp.oninput = () => { clearTimeout(t); t = setTimeout(() => runSearch(inp.value.trim(), ++gen, () => gen, mode), 280); };
}
async function runSearch(q, myGen, curGen, mode) {
  const box = $('#sr'); if (!box) return;
  if (!q) { box.innerHTML = ''; return; }
  const Q_ = q.toUpperCase().replace(/[\s\/-]/g, '');
  let crypto = [], stocks = [];
  try {
    const list = await binanceList();
    const pref = ['USDT', 'USDC', 'EUR', 'BTC', 'FDUSD'];
    // eerst de munt die precies klopt (BTC → BTCUSDT), dan de bekende munt-paren (USDT, USDC, EUR…), dan de rest
    const quoteOf = s => pref.find(p => s.endsWith(p) && s.length > p.length);
    const rank = s => { const qt = quoteOf(s), i = qt ? pref.indexOf(qt) : 99; return (qt && s.slice(0, -qt.length) === Q_ ? 0 : 1000) + i; };
    crypto = list.filter(s => s.startsWith(Q_) || s === Q_)
      .sort((a, b) => (rank(a) - rank(b)) || (a.length - b.length) || (a < b ? -1 : 1))
      .slice(0, 6).map(s => ({ key: 'B:' + s, s: displaySym('B:' + s), n: 'Crypto', ex: 'Binance · realtime' }));
  } catch (e) {}
  try {
    const j = await getJSON(`${YH}/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=12&newsCount=0&listsCount=0`);
    stocks = (j.quotes || []).filter(x => x.symbol && x.quoteType !== 'OPTION')
      .map(x => ({ key: 'Y:' + x.symbol, s: x.symbol, n: x.shortname || x.longname || '', ex: (x.exchDisp || x.exchange || '') + ' · ' + (x.typeDisp || x.quoteType || ''), name: x.longname || x.shortname, exn: x.exchDisp }));
  } catch (e) {}
  if (myGen !== curGen()) return;
  const all = crypto.concat(stocks);
  if (!all.length) { box.innerHTML = '<div class="empty">Niets gevonden.</div>'; return; }
  box.innerHTML = all.map(r => {
    const inWl = S.watch.includes(r.key);
    return `<div class="sr" data-k="${esc(r.key)}" data-name="${esc(r.name || '')}" data-ex="${esc(r.exn || '')}"><div class="info"><div class="s">${esc(r.s)}</div><div class="n">${esc(r.n)}</div></div><div class="ex">${esc(r.ex)}</div><button class="star ${inWl ? 'on' : ''}" data-star="1">${inWl ? '★' : '☆'}</button></div>`;
  }).join('');
  box.onclick = e => {
    const row = e.target.closest('.sr'); if (!row) return;
    const k = row.dataset.k;
    if (row.dataset.name) rememberName(k, row.dataset.name, row.dataset.ex);
    if (e.target.closest('[data-star]') || mode === 'add') {
      const i = S.watch.indexOf(k);
      if (i >= 0 && e.target.closest('[data-star]')) {
        S.watch.splice(i, 1); save(); syncTickerWS(); renderWatch();
        const st = $('[data-star]', row); st.classList.remove('on'); st.textContent = '☆';
        return;
      }
      if (i >= 0) { closeSheet(); showView('watch'); revealInWatch(k); toast(displaySym(k) + ' staat al in je lijst'); return; }
      pickSection(k); // vraag in welke sectie hij moet
      return;
    }
    closeSheet(); openSymbol(k);
  };
}

/* nieuw symbool: kies de sectie, zet hem onderaan die sectie, spring ernaartoe */
function pickSection(k) {
  const secs = S.watch.filter(isSec).map(s => s.slice(1));
  sheet(`<div class="sh-title">${esc(displaySym(k))} toevoegen aan…</div>
    ${secs.map(s => `<button class="opt" data-ps="${esc(s)}"><span style="flex:1">${esc(s)}</span><span class="r">${countIn(S.watch.indexOf('#' + s))}</span></button>`).join('')}
    <div class="pad" style="display:flex;gap:8px;margin-top:8px"><input id="ps-new" placeholder="Nieuwe sectie, bijv. XTRA"><button class="btn" id="ps-make" style="width:auto;margin:0;padding:0 16px">＋</button></div>`);
  const add = name => {
    const hi = S.watch.indexOf('#' + name);
    if (hi < 0) S.watch.push('#' + name, k);
    else { let j = hi + 1; while (j < S.watch.length && !isSec(S.watch[j])) j++; S.watch.splice(j, 0, k); }
    S.collapsed[name] = false;
    save(); syncTickerWS(); pollYahoo(); closeSheet(); showView('watch'); revealInWatch(k);
    toast(`${displaySym(k)} toegevoegd aan ${name}`);
  };
  $('#sheet-body').onclick = e => {
    const b = e.target.closest('[data-ps]'); if (b) return add(b.dataset.ps);
    if (e.target.closest('#ps-make')) { const n = $('#ps-new').value.trim().toUpperCase(); if (n) add(n); }
  };
}
function revealInWatch(k) {
  const sec = (() => { let s = null; for (const x of S.watch) { if (isSec(x)) s = x.slice(1); if (x === k) return s; } return null; })();
  if (sec && S.collapsed[sec]) { S.collapsed[sec] = false; save(); }
  renderWatch();
  requestAnimationFrame(() => {
    const r = document.querySelector(`#wl .row[data-k="${CSS.escape(k)}"]`);
    if (r) { r.scrollIntoView({ block: 'center', behavior: 'smooth' }); r.classList.add('just-added'); setTimeout(() => r.classList.remove('just-added'), 2500); }
  });
}

/* ================================================================ alarmen */
function checkAlerts(key, price, prevPrice) {
  for (const a of S.alerts) {
    if (!a.on || a.key !== key) continue;
    const hit = a.dir === 'up' ? price >= a.price : price <= a.price;
    if (!hit) continue;
    a.on = false; a.hitAt = Date.now(); a.hitPrice = price; save();
    const title = `🔔 ${displaySym(key)} ${a.dir === 'up' ? 'boven' : 'onder'} ${fmt(a.price)}`;
    const text = `Koers nu ${fmt(price)}${a.note ? ' · ' + a.note : ''}`;
    try { Native.notify(title, text); Native.vibrate(400); } catch (e) {}
    toast(title + ' · ' + text);
    panes.forEach(p => p.st && p.st.key === key && p.drawPriceLines());
    if (curView === 'alerts') renderAlerts();
  }
}
// key: voor welk symbool (vanaf de symboolpagina); zonder key = het symbool van de grote grafiek
function openAlertSheet(preset, key) {
  const st = S.panes[S.active], k = key || st.key, q = Q[k];
  if (typeof preset !== 'number' || !isFinite(preset)) preset = null;
  const p = activePane();
  const lastKnown = q ? q.price
    : (p && p.st && p.st.key === k && p.data.length) ? p.data[p.data.length - 1].close
    : (typeof DET !== 'undefined' && DET.key === k && DET.pts && DET.pts.length) ? DET.pts[DET.pts.length - 1].value : 0;
  const price = preset != null ? preset : lastKnown;
  const lines = S.lines[k] || [], als = S.alerts.filter(a => a.key === k && a.on);
  sheet(`<div class="sh-title">Alarm · ${esc(displaySym(k))}</div>
    <div class="pad"><input id="al-p" type="text" inputmode="decimal" autocomplete="off" step="any" value="${price ? +price.toPrecision(6) : ''}"></div>
    <div class="note">Je krijgt een melding zodra de koers deze prijs raakt (nu ${fmt(price)}). Werkt zolang CHARTMAN open is of op de achtergrond draait.</div>
    <div class="pad" style="margin-top:10px"><input id="al-n" placeholder="Notitie (optioneel)"></div>
    <button class="btn" id="al-make">Alarm maken</button>
    ${als.length ? '<div class="sh-sub">Actieve alarmen</div>' + als.map(a => `<div class="opt"><span class="dot" style="background:#ff9800"></span>${a.dir === 'up' ? '▲ boven' : '▼ onder'} ${fmt(a.price)}<button class="x" data-al="${a.id}">✕</button></div>`).join('') : ''}
    ${lines.length ? '<div class="sh-sub">Lijnen op deze grafiek</div>' + lines.map((l, i) => `<div class="opt"><span class="dot" style="background:#2962ff"></span>Lijn op ${fmt(l)}<button class="x" data-ln="${i}">✕</button></div>`).join('') : ''}`);
  $('#al-make').onclick = () => {
    const v = parseNum($('#al-p').value);
    if (!v) return toast('Vul een prijs in');
    const cur = (Q[k] && Q[k].price) || lastKnown || price; // richting t.o.v. de echte koers, niet t.o.v. het ingevulde getal
    if (v === cur) return toast('Kies een prijs boven of onder de huidige koers');
    S.alerts.unshift({ id: Date.now(), key: k, price: v, dir: v >= cur ? 'up' : 'down', note: $('#al-n').value.trim(), on: true, created: Date.now() });
    save(); syncTickerWS(); closeSheet();
    panes.forEach(pp => pp.st && pp.st.key === k && pp.drawPriceLines());
    if (typeof drawDAlerts === 'function') drawDAlerts();
    toast(`Alarm gezet: ${displaySym(k)} ${v >= cur ? 'boven' : 'onder'} ${fmt(v)}`);
  };
  $('#sheet-body').onclick = e => {
    const a = e.target.closest('[data-al]'), l = e.target.closest('[data-ln]');
    if (a) { S.alerts = S.alerts.filter(x => x.id !== +a.dataset.al); }
    else if (l) { S.lines[k].splice(+l.dataset.ln, 1); }
    else return;
    save(); panes.forEach(pp => pp.st && pp.st.key === k && pp.drawPriceLines()); if (typeof drawDAlerts === 'function') drawDAlerts(); openAlertSheet(null, k);
  };
}
function renderAlerts() {
  const box = $('#al-list');
  if (!S.alerts.length) { box.innerHTML = '<div class="empty">Nog geen alarmen.<br>Open een aandeel of munt en tik op het klokje onder de grafiek, of tik op 🔔 Alarm in de Grafiek-tab.</div>'; return; }
  box.innerHTML = S.alerts.map(a => {
    const q = Q[a.key];
    const dist = q && q.price ? (a.price / q.price - 1) * 100 : null; // hoe ver de koers nog moet
    const d = a.on ? `Nu ${q ? fmt(q.price) : '—'}${dist != null ? ` · nog ${dist >= 0 ? '+' : ''}${fmt(dist, 2)}%` : ''} · gemaakt ${new Date(a.created).toLocaleDateString('nl-NL')}` : (a.hitAt ? `Afgegaan ${new Date(a.hitAt).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} op ${fmt(a.hitPrice)}` : 'Uit');
    return `<div class="al ${a.on ? '' : 'done'}" data-id="${a.id}"><div class="i"><div class="s">${esc(displaySym(a.key))} ${a.dir === 'up' ? '▲ boven' : '▼ onder'} ${fmt(a.price)}</div><div class="d">${d}${a.note ? ' · ' + esc(a.note) : ''}</div></div><button class="sw ${a.on ? 'on' : ''}" data-sw="1"></button><button class="x" style="width:36px;height:36px;color:var(--muted);font-size:18px" data-rm="1">✕</button></div>`;
  }).join('');
}
// lijst met alarmen live bijwerken (koers en afstand), hooguit 1× per seconde
let alRT = 0;
onQuote(k => { if (curView !== 'alerts' || alRT || !S.alerts.some(x => x.key === k)) return; alRT = setTimeout(() => { alRT = 0; if (curView === 'alerts') renderAlerts(); }, 1000); });
$('#al-list').addEventListener('click', e => {
  const row = e.target.closest('.al'); if (!row) return;
  const a = S.alerts.find(x => x.id === +row.dataset.id); if (!a) return;
  if (e.target.closest('[data-rm]')) S.alerts = S.alerts.filter(x => x !== a);
  else if (e.target.closest('[data-sw]')) {
    a.on = !a.on;
    if (a.on) { const cur = Q[a.key] && Q[a.key].price; if (cur) a.dir = a.price >= cur ? 'up' : 'down'; a.hitAt = null; }
  } else { openSymbol(a.key); showView('chart'); return; }
  save(); syncTickerWS(); renderAlerts(); panes.forEach(p => p.st && p.st.key === a.key && p.drawPriceLines());
});

/* ================================================================ werkbalk grafiek */
$('#sym-btn').onclick = () => openSearch('open');
$('#t-iv').onclick = () => {
  const st = S.panes[S.active];
  sheet(`<div class="sh-title">Interval</div><div class="grid-btns">${IVS.map(i => `<button data-iv="${i.id}" class="${i.id === st.iv ? 'sel' : ''}">${i.label}</button>`).join('')}</div>`);
  $('#sheet-body').onclick = e => {
    const b = e.target.closest('[data-iv]'); if (!b) return;
    st.iv = b.dataset.iv; save(); closeSheet(); activePane().load(); renderHeader();
  };
};
$('#t-type').onclick = () => {
  const st = S.panes[S.active];
  sheet(`<div class="sh-title">Grafiektype</div>${TYPES.map(t => `<button class="opt ${t.id === st.type ? 'sel' : ''}" data-ty="${t.id}"><span style="width:26px;text-align:center">${t.icon}</span>${t.label}</button>`).join('')}`);
  $('#sheet-body').onclick = e => {
    const b = e.target.closest('[data-ty]'); if (!b) return;
    st.type = b.dataset.ty; save(); closeSheet(); const p = activePane(); if (p.data.length) p.build(false); renderHeader();
  };
};
$('#t-ind').onclick = openIndSheet;
function openIndSheet() {
  const st = S.panes[S.active];
  const active = st.inds.map((ind, i) => {
    const def = IND[ind.t]; const p = ind.p || def.params || [];
    const inputs = p.map((v, j) => `<input class="num" type="text" inputmode="decimal" autocomplete="off" step="any" value="${v}" data-i="${i}" data-j="${j}" title="${def.labels[j]}">`).join('');
    return `<div class="opt"><span class="dot" style="background:${ind.c || '#787b86'}"></span><span style="flex:1">${def.short}</span>${inputs}<button class="x" data-rm="${i}">✕</button></div>`;
  }).join('');
  sheet(`<div class="sh-title">Indicatoren</div>
    ${st.inds.length ? '<div class="sh-sub">Op deze grafiek</div>' + active : ''}
    <div class="sh-sub">Toevoegen (zoveel als je wilt)</div>
    ${IND_ORDER.map(t => `<button class="opt" data-add="${t}">${IND[t].name}<span class="r">＋</span></button>`).join('')}`, true);
  const body = $('#sheet-body');
  body.onclick = e => {
    const a = e.target.closest('[data-add]'), r = e.target.closest('[data-rm]');
    if (a) {
      const t = a.dataset.add, def = IND[t];
      if (t === 'vol' && st.inds.some(i => i.t === 'vol')) return toast('Volume staat er al op');
      const used = st.inds.filter(i => i.c).length;
      const ind = { t }; if (def.params) ind.p = def.params.slice();
      if (t === 'sma' || t === 'ema' || t === 'vwap') ind.c = PALETTE[(used + 1) % PALETTE.length];
      // tweede MA/EMA krijgt automatisch een andere lengte
      if ((t === 'sma' || t === 'ema') && st.inds.some(i => i.t === t)) ind.p = [t === 'sma' ? 50 : 200];
      st.inds.push(ind);
    } else if (r) st.inds.splice(+r.dataset.rm, 1);
    else return;
    save(); const p = activePane(); if (p.data.length) p.build(false); openIndSheet();
  };
  body.onchange = e => {
    const inp = e.target.closest('input[data-i]'); if (!inp) return;
    const v = parseNum(inp.value); if (!(v > 0)) return;
    const ind = st.inds[+inp.dataset.i]; ind.p = (ind.p || IND[ind.t].params.slice());
    // lengtes zijn hele getallen (14,5 kaarsjes bestaat niet); alleen StdDev mag een komma hebben
    ind.p[+inp.dataset.j] = IND[ind.t].labels[+inp.dataset.j] === 'StdDev' ? v : Math.max(1, Math.round(v));
    save(); const p = activePane(); if (p.data.length) p.build(false);
  };
}
$('#t-line').onclick = () => setDraw(!drawMode);
$('#t-alert').onclick = () => openAlertSheet(); // niet de klik-gebeurtenis als prijs doorgeven
$('#t-layout').onclick = () => {
  sheet(`<div class="sh-title">Indeling</div><div class="grid-btns" style="grid-template-columns:repeat(3,1fr)">
    ${[1, 2, 4].map(n => `<button data-l="${n}" class="${S.layout === n ? 'sel' : ''}">${n === 1 ? '▢ 1' : n === 2 ? '▤ 2' : '▦ 4'}</button>`).join('')}</div>
    <div class="note">Meerdere grafieken tegelijk, elk met een eigen symbool en interval. Tik op een grafiek om hem te kiezen; de knoppen bovenin werken dan voor die grafiek.</div>`);
  $('#sheet-body').onclick = e => {
    const b = e.target.closest('[data-l]'); if (!b) return;
    S.layout = +b.dataset.l; save(); closeSheet(); buildPanes();
  };
};
$('#t-tv').onclick = () => {
  const p = activePane(); p.st.tv = !p.st.tv; save(); p.renderTV(); renderHeader();
  if (p.st.tv) toast('TradingView-grafiek: hun eigen data en tekentools');
};

/* ================================================================ views, sheet, toast */
let curView = 'watch';
function showView(v) {
  curView = v;
  ['watch', 'chart', 'cal', 'alerts'].forEach(x => $('#v-' + x).classList.toggle('hidden', x !== v));
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'watch') renderWatch();
  if (v === 'alerts') renderAlerts();
  if (v === 'cal' && typeof renderCal === 'function') { renderCal(); loadCalendar(); }
  if (v === 'chart') {
    if (!panes.length) buildPanes();
    renderHeader();
  }
  else setDraw(false);
}
document.querySelectorAll('#nav button').forEach(b => b.onclick = () => showView(b.dataset.v));

function sheet(html, tall) {
  $('#sheet-body').innerHTML = html; $('#sheet-body').onclick = null; $('#sheet-body').onchange = null;
  $('#sheet').classList.toggle('tall', !!tall);
  $('#sheet').classList.remove('hidden'); $('#shade').classList.remove('hidden');
}
function closeSheet() { $('#sheet').classList.add('hidden'); $('#shade').classList.add('hidden'); $('#sheet-body').innerHTML = ''; }
$('#shade').onclick = closeSheet;

let toastT = null;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 3200); }

window.onBack = () => {
  if (!$('#sheet').classList.contains('hidden')) { closeSheet(); return true; }
  if (drawMode) { setDraw(false); return true; }
  if (wlEdit) { wlEdit = false; $('#wl-edit').classList.remove('on'); renderWatch(); return true; }
  if (curView !== 'watch') { showView('watch'); return true; }
  return false;
};

/* ================================================================ start */
onQuote((k, q) => {
  updateWatchRow(k, q);
  const st = S.panes[S.active];
  if (st && st.key === k && curView === 'chart') renderHeader();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { syncTickerWS(); pollYahoo(); panes.forEach(p => p.st && src(p.st.key) === 'B' && p.backfill()); } });

renderWatch();
syncTickerWS();
yahooLoop();
// grafieken alvast op de achtergrond klaarzetten
buildPanes();

function avatar(key, website) {
  if (website === undefined) website = S.sites[key];
  const s = displaySym(key).split('/')[0].replace('^', '');
  let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  const letter = `<span style="background:hsl(${h},55%,42%)">${esc(s.slice(0, 1))}</span>`;
  if (src(key) === 'B') return `<div class="logo">${letter}<img class="ci" src="https://cdn.jsdelivr.net/npm/cryptocurrency-icons@0.18.1/svg/color/${s.toLowerCase()}.svg" onerror="this.remove()"></div>`;
  if (!website) return `<div class="logo">${letter}</div>`;
  const dom = website.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return `<div class="logo">${letter}<img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(dom)}&sz=128" onerror="this.remove()" onload="if(this.naturalWidth<32)this.remove()"></div>`;
}


// zomer-/wintertijd gewisseld terwijl de app openstond: grafiektijden zouden 1 uur verschuiven → app even opnieuw laden
// (alleen als je hem net weer opent of hij op de achtergrond staat, nooit midden in het gebruik)
(() => {
  const changed = () => -new Date().getTimezoneOffset() * 60 !== TZ;
  document.addEventListener('visibilitychange', () => { if (!document.hidden && changed()) location.reload(); });
  setInterval(() => { if (document.hidden && changed()) location.reload(); }, 5 * 60000);
})();
