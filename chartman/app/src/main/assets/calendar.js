/* CHARTMAN: economische kalender (bron: de gratis Forex Factory-feed van Fair Economy).
 * Feed: deze week (+ volgende week als die er is). Bevat titel, munt, tijd, impact, verwachting en vorige waarde.
 * Het echte cijfer zit niet in de gratis feed.
 * Zuinig ophalen: hooguit elke 30 minuten (de feed blokkeert wie te vaak vraagt).
 */
'use strict';

/* Twee bronnen van hetzelfde bedrijf (Fair Economy): Forex Factory en Crypto Craft (impact voor crypto). */
const SOURCES = {
  ff: { name: 'Forex Factory', site: 'https://www.forexfactory.com', ev: 'cal_events', at: 'cal_at',
        urls: ['https://nfs.faireconomy.media/ff_calendar_thisweek.json', 'https://nfs.faireconomy.media/ff_calendar_nextweek.json'] },
  cc: { name: 'Crypto Craft', site: 'https://www.cryptocraft.com', ev: 'cal_events_cc', at: 'cal_at_cc',
        urls: ['https://nfs.faireconomy.media/cc_calendar_thisweek.json'] },
};
const CAL = {
  src: store.get('cal_src', 'ff'),
  data: {
    ff: { events: store.get('cal_events', []), at: store.get('cal_at', 0), loading: false, err: '' },
    cc: { events: store.get('cal_events_cc', []), at: store.get('cal_at_cc', 0), loading: false, err: '' },
  },
  get events() { return this.data[this.src].events; },
  get fetchedAt() { return this.data[this.src].at; },
  get loading() { return this.data[this.src].loading; },
  get err() { return this.data[this.src].err; },
  filt: store.get('cal_filt', { imp: ['High', 'Medium', 'Low', 'Holiday'], cur: [] }),
  notify: store.get('cal_notify', { on: true, imp: ['High'], min: 15 }),
  done: store.get('cal_done', {}),
  day: null, // gekozen dag (YYYY-MM-DD, lokale tijd); null = vandaag
};
const dayKey = d => new Date(d).toLocaleDateString('sv-SE'); // 2026-12-03
const todayKey = () => dayKey(Date.now());
function calDays() {
  const set = new Set(CAL.events.map(e => dayKey(e.date))); set.add(todayKey());
  return [...set].sort();
}
const IMP = { High: { c: '#f23645', t: 'Hoog' }, Medium: { c: '#ff9800', t: 'Middel' }, Low: { c: '#f7d038', t: 'Laag' }, Holiday: { c: '#787b86', t: 'Feestdag' } };
const CURS = ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'CAD', 'AUD', 'NZD', 'CHF'];
const FLAG = { USD: '🇺🇸', EUR: '🇪🇺', GBP: '🇬🇧', JPY: '🇯🇵', CNY: '🇨🇳', CAD: '🇨🇦', AUD: '🇦🇺', NZD: '🇳🇿', CHF: '🇨🇭', ALL: '🌍' };
const evId = e => e.country + '|' + e.date + '|' + e.title;

async function loadCalendar(force, srcKey) {
  const sk = srcKey || CAL.src, S_ = SOURCES[sk], D = CAL.data[sk];
  if (D.loading) return;
  if (!force && Date.now() - D.at < 30 * 60000 && D.events.length) return;
  if (force && Date.now() - D.at < 2 * 60000 && D.events.length) { toast('Net ververst; de bron staat maar een paar keer per uur toe.'); return; }
  D.loading = true; D.err = ''; if (curView === 'cal' && sk === CAL.src) renderCal();
  const all = []; let ok = false;
  for (const url of S_.urls) {
    try {
      const arr = await getJSON(url);
      if (Array.isArray(arr)) { all.push(...arr); ok = true; }
    } catch (e) { if (url === S_.urls[0]) D.err = nlErr(e); }
  }
  D.loading = false;
  if (ok) {
    // nieuwe lijst samenvoegen met wat we al hadden: zo blijven vorige weken bewaard
    // (de feed geeft alleen de lopende week; die springt op zondag om)
    const fresh = all.filter(e => e && e.date).map(e => ({ title: e.title, country: e.country, date: e.date, impact: e.impact, forecast: e.forecast || '', previous: e.previous || '', actual: e.actual || '' }));
    const byId = new Map(D.events.map(e => [evId(e), e]));
    fresh.forEach(e => byId.set(evId(e), e));
    const cutoff = Date.now() - 62 * 86400000; // ± 2 maanden bewaren
    D.events = [...byId.values()].filter(e => new Date(e.date).getTime() >= cutoff)
      .sort((a, b) => new Date(a.date) - new Date(b.date));
    D.at = Date.now();
    store.set(S_.ev, D.events); store.set(S_.at, D.at);
  }
  if (curView === 'cal' && sk === CAL.src) renderCal();
}
function loadAllCalendars() { loadCalendar(false, 'ff'); loadCalendar(false, 'cc'); }

/* ---------------------------------------------------------------- soorten (zoals TradingView) */
// de gratis feed zegt niet welke soort nieuws het is; we lezen het af aan de naam
// volgorde telt: de eerste die past wint (huizen vóór prijzen, bedrijven vóór consumenten)
const CATS = [
  ['earn', 'Kwartaalcijfers (jouw aandelen)'],
  ['money', 'Rente & centrale bank', /rate decision|interest rate|cash rate|bank rate|federal funds|policy rate|refinancing|fomc|ecb|boe|boj|rba|rbnz|snb|boc|monetary|minutes|press conference|speaks|testifies|money supply|\bm2\b|lending|reserve/i],
  ['housing', 'Huizen', /housing|\bhomes?\b|building|mortgage|\bhouse|construction|\bpending\b|\bhpi\b|homebuilder|nahb/i],
  ['prices', 'Prijzen & inflatie', /\bcpi\b|\bppi\b|\bpce\b|inflation|price|deflator|\bhicp\b/i],
  ['labor', 'Banen', /employment|payroll|non-farm|jobless|unemployment|claimant|jolts|job|wage|hourly earnings|labor|labour/i],
  ['gdp', 'BBP (economie)', /\bgdp\b/i],
  ['business', 'Bedrijven & industrie', /pmi|\bism\b|industrial|manufacturing|durable|factory|business|production|orders|capacity|inventor|empire|philly|services|output|capital/i],
  ['consumer', 'Consumenten', /retail|consumer|spending|personal income|confidence|sentiment|\bsales\b/i],
  ['bonds', 'Obligaties', /auction|bond|\bbill\b|\bnote\b|yield|gilt|bund|\bbtp\b|\boat\b|treasury/i],
  ['trade', 'Handel', /trade|current account|import|export/i],
  ['gov', 'Overheid', /budget|government|federal|debt|election|fiscal|parliament/i],
  ['tax', 'Belastingen', /\btax/i],
  ['holiday', 'Feestdagen', /holiday/i],
];
function evCat(e) {
  if (e.kind === 'earn') return 'earn';
  if (e.impact === 'Holiday') return 'holiday';
  for (const c of CATS) if (c[2] && c[2].test(e.title || '')) return c[0];
  return 'other';
}
const catName = id => (CATS.find(c => c[0] === id) || [id, 'Overig'])[1];
const PERIODS = [['komend', 'Komend'], ['gisteren', 'Gisteren'], ['vandaag', 'Vandaag'], ['morgen', 'Morgen'], ['week', 'Deze week'], ['volgende', 'Volgende week'], ['later', 'Verder vooruit (TradingView)']];
// standaard-instellingen voor de nieuwe bovenbalk (oude bewaarde filters blijven werken)
if (CAL.filt.per == null) CAL.filt.per = 'komend';
if (CAL.filt.cat == null) CAL.filt.cat = '';
if (CAL.filt.important == null) CAL.filt.important = false;
// landenfilter apart per bron: Forex (USD, EUR…) en Crypto (andere 'landen') hebben elk hun eigen keuze;
// voorheen bleef bijv. USD aan staan na wisselen naar Crypto en zag je daar niets
if (!CAL.filt.curBy) CAL.filt.curBy = { ff: Array.isArray(CAL.filt.cur) ? CAL.filt.cur : [], cc: [] };
delete CAL.filt.cur;
Object.defineProperty(CAL.filt, 'cur', { enumerable: false, configurable: true,
  get() { return this.curBy[CAL.src] || (this.curBy[CAL.src] = []); },
  set(v) { this.curBy[CAL.src] = v; } });

function dayStartMs(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
function periodRange(per) {
  const now = Date.now(), d0 = dayStartMs(now), D = 86400000;
  const wk = d0 - ((new Date(d0).getDay() + 6) % 7) * D; // maandag van deze week
  switch (per) {
    case 'gisteren': return [d0 - D, d0];
    case 'vandaag': return [d0, d0 + D];
    case 'morgen': return [d0 + D, d0 + 2 * D];
    case 'week': return [wk, wk + 7 * D];
    case 'volgende': return [wk + 7 * D, wk + 14 * D];
    default: return [now - 60 * 60000, Infinity]; // komend: vanaf een uur geleden (net uitgekomen blijft even staan)
  }
}
/* kwartaalcijfers van jouw eigen aandelen als regels in de kalender */
function earnEvents() {
  if (CAL.src !== 'ff' || typeof earnMs !== 'function') return [];
  const keys = new Set(S.watch.filter(w => !isSec(w) && src(w) === 'Y'));
  if (S.stax && S.stax.items) Object.keys(S.stax.items).forEach(k => keys.add(k));
  const out = [];
  keys.forEach(k => {
    const t = earnMs(k); if (!t) return;
    out.push({ kind: 'earn', key: k, date: new Date(t).toISOString(), t, title: displaySym(k) + ' kwartaalcijfers', name: (nameOf(k) || '').split(' · ')[0], country: typeof curCode === 'function' ? curCode(k) : 'USD', impact: 'High' });
  });
  return out;
}
function visibleEvents() {
  const f = CAL.filt, [a, b] = periodRange(f.per);
  return CAL.events.concat(earnEvents()).filter(e => {
    const t = e.t || new Date(e.date).getTime();
    if (!(t >= a && t < b)) return false;
    if (f.important && e.kind !== 'earn' && e.impact !== 'High') return false;
    if (!f.important && e.kind !== 'earn' && !f.imp.includes(e.impact)) return false;
    if (f.cur.length && !f.cur.includes(e.country)) return false;
    if (f.cat && evCat(e) !== f.cat) return false;
    return true;
  }).sort((x, y) => (x.t || new Date(x.date).getTime()) - (y.t || new Date(y.date).getTime()));
}
function untilTxt(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'nu';
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return h + 'u ' + (r ? r + 'm' : '');
  const d = Math.floor(h / 24); return d + 'd ' + (h % 24) + 'u';
}
// aftellen zoals TradingView: binnen het uur "over 26:28", anders "over 3u 10m"
function countTxt(ms) {
  if (ms <= 0) return 'nu';
  if (ms < 3600000) { const s = Math.floor(ms / 1000); return 'over ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  const h = Math.floor(ms / 3600000); // kort houden, zodat het op één regel past
  return h < 48 ? 'over ' + h + ' uur' : 'over ' + Math.floor(h / 24) + ' dagen';
}
// hele-dag-bericht: middernacht in de tijd van de bron (New York: -04:00 in de zomer, -05:00 in de winter)
function isAllDay(e) { return e.impact === 'Holiday' || (/T00:00(:00)?/.test(String(e.date)) && /Day|Holiday/i.test(e.title)); }
const bars = imp => { const n = { High: 3, Medium: 2, Low: 1 }[imp] || 0; return `<span class="ev-bars" title="${IMP[imp] ? IMP[imp].t : ''}">${[1, 2, 3].map(i => `<i class="${i <= n ? 'f' : ''}"></i>`).join('')}</span>`; };

function renderCal() {
  const box = $('#cal-list'); if (!box) return;
  const f = CAL.filt;
  $('#cal-src').innerHTML = Object.entries(SOURCES).map(([key]) => `<button class="${CAL.src === key ? 'on' : ''}" data-src="${key}">${key === 'ff' ? 'Forex' : 'Crypto'}</button>`).join('');
  $('#cal-bell').classList.toggle('on', CAL.notify.on);
  const perName = (PERIODS.find(p => p[0] === f.per) || PERIODS[0])[1].replace(' (TradingView)', '');
  const curLbl = !f.cur.length ? '🌍 Alle landen' : f.cur.length === 1 ? `${FLAG[f.cur[0]] || ''} ${f.cur[0]}` : `${f.cur.length} landen`;
  $('#cal-bar').innerHTML =
    `<button class="pill2 ${f.important ? 'on' : ''}" data-f="imp">${bars('High')} Belangrijk</button>` +
    `<button class="pill2 ${f.per !== 'komend' ? 'on' : ''}" data-f="per">${perName} ▾</button>` +
    `<button class="pill2 ${f.cat ? 'on' : ''}" data-f="cat">${f.cat ? esc(catName(f.cat)) : 'Alle soorten'} ▾</button>` +
    `<button class="pill2 ${f.cur.length ? 'on' : ''}" data-f="cur">${curLbl} ▾</button>`;

  if (f.per === 'later') { renderLater(box); return; }
  if (CAL.loading && !CAL.events.length) { box.innerHTML = '<div class="empty">Kalender laden…</div>'; return; }
  if (!CAL.events.length) { box.innerHTML = `<div class="empty">Kon de kalender niet laden.${CAL.err ? '<br><small>' + esc(CAL.err) + '</small>' : ''}<br><br><button class="btn ghost" id="cal-retry" style="width:auto;display:inline-block;padding:10px 20px">Opnieuw proberen</button></div>`; return; }

  const now = Date.now(), list = visibleEvents();
  let h = '', day = '', firstUpcoming = true;
  for (const e of list) {
    const t = e.t || new Date(e.date).getTime(), d = new Date(t);
    const dk = d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
    if (dk !== day) { day = dk; const today = d.toDateString() === new Date().toDateString(); h += `<div class="cal-day ${today ? 'today' : ''}">${today ? 'Vandaag · ' : ''}${dk}</div>`; }
    const past = t < now - 60000;
    const anchor = !past && firstUpcoming ? ' id="cal-now"' : ''; if (!past) firstUpcoming = false;
    if (e.kind === 'earn') {
      h += `<div class="ev-row"${anchor} data-earn="${esc(e.key)}">
        <div class="ev-tm earn">📊</div>
        <div class="ev-body"><div class="ev-title">${esc(e.title)}</div>
          <div class="ev-sub"><span class="ev-flag">${FLAG[e.country] || ''}</span><span class="muted ev-name">${esc(e.name || '')}</span>
          <span class="ev-col wide"><small>Wanneer</small><b class="${past ? '' : 'cd'}" ${past ? '' : `data-cd="${t}"`}>${past ? 'geweest' : countTxt(t - now)}</b></span></div></div>
        <div class="ev-chev">›</div></div>`;
      continue;
    }
    const time = isAllDay(e) ? 'Hele dag' : d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
    const tmCls = past ? 'past' : e.impact === 'High' ? 'high' : e.impact === 'Medium' ? 'mid' : '';
    const actual = e.actual ? `<b>${esc(e.actual)}</b>` : past ? '<b class="muted">—</b>' : `<b class="cd" data-cd="${t}">${countTxt(t - now)}</b>`;
    h += `<div class="ev-row ${past ? 'past' : ''}"${anchor} data-ev="${esc(evId(e))}">
      <div class="ev-tm ${tmCls}">${time}</div>
      <div class="ev-body"><div class="ev-title">${esc(e.title)}</div>
        <div class="ev-sub"><span class="ev-flag" title="${esc(e.country)}">${FLAG[e.country] || esc(e.country)}</span>${bars(e.impact)}
          <span class="ev-col"><small>Echt</small>${actual}</span>
          <span class="ev-col"><small>Verwacht</small><b>${e.forecast ? esc(e.forecast) : ''}</b></span>
          <span class="ev-col"><small>Vorige</small><b>${e.previous ? esc(e.previous) : ''}</b></span></div></div>
      <div class="ev-chev">›</div></div>`;
  }
  const filtered = f.important || f.cat || f.cur.length || f.imp.length < 4;
  if (!list.length) h += `<div class="empty">Geen nieuws in deze periode${filtered ? ' met deze filters' : ''}.${f.per === 'volgende' ? '<br><small>Volgende week staat er pas in als de bron hem heeft (meestal vanaf het weekend). Kies anders "Verder vooruit".</small>' : ''}</div>`;
  h += `<div class="note" style="padding:16px">Bron: ${SOURCES[CAL.src].name}-kalender (gratis feed van Fair Economy)${CAL.src === 'cc' ? ', impact beoordeeld voor crypto' : ', plus de kwartaalcijfers van jouw aandelen'}. Tijden in Nederlandse tijd. De soort lezen we af aan de naam. Het echte cijfer staat niet altijd meteen in de gratis feed; tik op een bericht om het op ${SOURCES[CAL.src].site.replace('https://www.', '')} te bekijken.${CAL.fetchedAt ? ' Bijgewerkt ' + new Date(CAL.fetchedAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) + '.' : ''}</div>`;
  const sig = CAL.src + '|' + f.per + '|' + f.cat + '|' + f.important + '|' + f.cur.join(',');
  const keep = box.scrollTop, first = box.dataset.day !== sig;
  box.innerHTML = h;
  if (first) {
    box.dataset.day = sig; box.dataset.sig = ''; box.scrollTop = 0;
    const a = (f.per === 'vandaag' || f.per === 'week') ? $('#cal-now') : null; if (a) box.scrollTop = Math.max(0, a.offsetTop - box.offsetTop - 50);
  } else box.scrollTop = keep;
}
// aftellen elke seconde bijwerken (alleen als de kalender in beeld is)
setInterval(() => {
  if (curView !== 'cal' || document.hidden) return;
  const now = Date.now();
  document.querySelectorAll('#cal-list [data-cd]').forEach(el => { el.textContent = countTxt(+el.dataset.cd - now); });
}, 1000);
/* keuzelijstjes zoals bij TradingView (rondje = gekozen) */
function calPick(kind) {
  const f = CAL.filt;
  const radio = (on, label, attr) => `<button class="opt radio" ${attr}><span style="flex:1">${label}</span><span class="rd ${on ? 'on' : ''}"></span></button>`;
  if (kind === 'per') sheet(`<div class="sh-title">Periode</div>` + PERIODS.map(([id, n]) => radio(f.per === id, n, `data-set-per="${id}"`)).join(''));
  if (kind === 'cat') {
    const counts = {}; CAL.events.concat(earnEvents()).forEach(e => { const c = evCat(e); counts[c] = (counts[c] || 0) + 1; });
    const ids = CATS.map(c => c[0]).concat('other').filter(id => counts[id] || id === f.cat);
    sheet(`<div class="sh-title">Soort nieuws</div>` + radio(!f.cat, 'Alle soorten', 'data-set-cat=""') + ids.map(id => radio(f.cat === id, esc(catName(id)), `data-set-cat="${id}"`)).join(''), true);
  }
  if (kind === 'cur') {
    const curList = [...new Set((CAL.src === 'ff' ? CURS : []).concat(CAL.events.map(e => e.country).filter(Boolean)))];
    sheet(`<div class="sh-title">Landen / munten</div><div class="note" style="padding:0 16px 6px">Je kunt er meer kiezen.</div>` + radio(!f.cur.length, '🌍 Alle landen', 'data-set-cur=""') +
      curList.map(c => `<button class="opt radio" data-set-cur="${c}"><span style="flex:1">${FLAG[c] || ''} ${c}</span><span class="rd sq ${f.cur.includes(c) ? 'on' : ''}"></span></button>`).join(''), true);
  }
  $('#sheet-body').onclick = ev => {
    const p = ev.target.closest('[data-set-per]'), c = ev.target.closest('[data-set-cat]'), u = ev.target.closest('[data-set-cur]');
    if (p) { f.per = p.dataset.setPer; closeSheet(); }
    else if (c) { f.cat = c.dataset.setCat; closeSheet(); }
    else if (u) {
      const v = u.dataset.setCur;
      f.cur = !v ? [] : f.cur.includes(v) ? f.cur.filter(x => x !== v) : f.cur.concat(v);
      store.set('cal_filt', f); renderCal(); calPick('cur'); return;
    } else return;
    store.set('cal_filt', f); renderCal();
  };
}

/* Verder vooruit: de officiële gratis economische kalender van TradingView (widget) */
function renderLater(box) {
  const cmap = { USD: 'us', EUR: 'eu', GBP: 'gb', JPY: 'jp', CNY: 'cn', CAD: 'ca', AUD: 'au', NZD: 'nz', CHF: 'ch' };
  const imap = { High: '1', Medium: '0', Low: '-1' };
  const countries = (CAL.filt.cur.length ? CAL.filt.cur : CURS).map(c => cmap[c]).filter(Boolean).join(',');
  const imp = CAL.filt.important ? '1' : (CAL.filt.imp.map(i => imap[i]).filter(v => v != null).join(',') || '-1,0,1');
  const sig = countries + '|' + imp + '|' + CAL.src;
  if (box.dataset.day === 'later' && box.dataset.sig === sig) return;
  box.dataset.day = 'later'; box.dataset.sig = sig; box.scrollTop = 0;
  box.innerHTML = `<div id="cal-pick"></div>
    <div class="note" style="padding:14px 16px 6px">Wat er de komende weken aankomt (economische kalender van TradingView):</div>
    <div class="tv-ev"><div class="tradingview-widget-container" style="height:100%"><div class="tradingview-widget-container__widget" style="height:100%"></div></div></div>`;
  const s = document.createElement('script');
  s.src = 'https://s3.tradingview.com/external-embedding/embed-widget-events.js';
  s.async = true;
  s.textContent = JSON.stringify({ colorTheme: 'dark', isTransparent: true, width: '100%', height: '100%', locale: 'nl_NL', importanceFilter: imp, countryFilter: countries });
  box.querySelector('.tradingview-widget-container').appendChild(s);
  renderPicker();
}
/* maandkalender om zelf een dag te kiezen (zoals op forexfactory.com) */
let pickMonth = null; // eerste dag van de getoonde maand
function renderPicker() {
  const el = $('#cal-pick'); if (!el) return;
  const now = new Date();
  if (!pickMonth) pickMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const y = pickMonth.getFullYear(), m = pickMonth.getMonth();
  const first = new Date(y, m, 1), startDow = (first.getDay() + 6) % 7; // maandag = 0
  const nDays = new Date(y, m + 1, 0).getDate();
  const feedDays = new Set(calDays());
  let cells = '';
  for (let i = 0; i < startDow; i++) cells += '<span></span>';
  for (let d = 1; d <= nDays; d++) {
    const dk = new Date(y, m, d).toLocaleDateString('sv-SE');
    const cls = [dk === todayKey() ? 'today' : '', feedDays.has(dk) ? 'inapp' : ''].join(' ');
    cells += `<button class="pd ${cls}" data-pick="${dk}">${d}</button>`;
  }
  el.innerHTML = `<div class="picker">
    <div class="pk-head"><button data-pm="-1">‹</button><b>${first.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })}</b><button data-pm="1">›</button></div>
    <div class="pk-grid pk-dow">${['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map(x => `<span>${x}</span>`).join('')}</div>
    <div class="pk-grid">${cells}</div>
    <div class="pk-legend"><span class="pd inapp mini"></span> in de app &nbsp;·&nbsp; andere dagen openen op ${SOURCES[CAL.src].site.replace('https://www.', '')}</div>
  </div>`;
}
function ffDayUrl(dk) {
  const [yy, mm, dd] = dk.split('-').map(Number);
  const mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'][mm - 1];
  return `${SOURCES[CAL.src].site}/calendar?day=${mon}${dd}.${yy}`;
}

/* meldingen: X minuten voor nieuws met de gekozen impact */
function calTick() {
  const both = new Map(); CAL.data.ff.events.concat(CAL.data.cc.events).forEach(e => { if (!both.has(evId(e)) || CAL.notify.imp.includes(e.impact)) both.set(evId(e), e); });
  if (!both.size) return;
  const now = Date.now(), win = CAL.notify.min * 60000;
  for (const e of both.values()) {
    const id = evId(e), mine = !!CAL.remind[id];
    if (!mine) {
      if (!CAL.notify.on || !CAL.notify.imp.includes(e.impact)) continue;
      const cf = CAL.data.cc.events.includes(e) ? CAL.filt.curBy.cc : CAL.filt.curBy.ff; // filter van de bron waar dit bericht vandaan komt
      if (cf.length && !cf.includes(e.country)) continue;
    }
    const t = new Date(e.date).getTime();
    if (t - now <= win && t - now > -60000 && !CAL.done[id]) {
      CAL.done[id] = 1; store.set('cal_done', CAL.done);
      const title = `${mine ? '🔔' : IMP[e.impact] && IMP[e.impact].t === 'Hoog' ? '🔴' : '🟠'} ${e.country}: ${e.title}`;
      const text = `Over ${untilTxt(t - now)} (${new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })})${e.forecast ? ' · verw. ' + e.forecast : ''}${e.previous ? ' · vorige ' + e.previous : ''}`;
      try { Native.notify(title, text); Native.vibrate(300); } catch (er) {}
      toast(title + ' · ' + text);
    }
  }
}
function openCalSettings() {
  const n = CAL.notify;
  sheet(`<div class="sh-title">Meldingen voor nieuws</div>
    <button class="opt" id="cn-on"><span style="flex:1">Melding vóór nieuws</span><span class="sw ${n.on ? 'on' : ''}"></span></button>
    <div class="sh-sub">Bij welke impact</div>
    ${['High', 'Medium', 'Low'].map(i => `<button class="opt ${n.imp.includes(i) ? 'sel' : ''}" data-ni="${i}"><span class="fold" style="background:${IMP[i].c}"></span>${IMP[i].t}<span class="r">${n.imp.includes(i) ? '✓' : ''}</span></button>`).join('')}
    <div class="sh-sub">Hoeveel minuten van tevoren</div>
    <div class="grid-btns">${[5, 15, 30, 60].map(m => `<button data-nm="${m}" class="${n.min === m ? 'sel' : ''}">${m} min</button>`).join('')}</div>
    <div class="note">Je krijgt alleen meldingen voor munten die in je filter staan (staat het filter op "Alle", dan voor alles). Werkt zolang CHARTMAN open is of op de achtergrond draait.</div>`);
  $('#sheet-body').onclick = e => {
    if (e.target.closest('#cn-on')) n.on = !n.on;
    else if (e.target.closest('[data-ni]')) { const i = e.target.closest('[data-ni]').dataset.ni; n.imp = n.imp.includes(i) ? n.imp.filter(x => x !== i) : n.imp.concat(i); }
    else if (e.target.closest('[data-nm]')) n.min = +e.target.closest('[data-nm]').dataset.nm;
    else return;
    store.set('cal_notify', n); openCalSettings(); renderCal();
  };
}

/* ---------- koppelen ---------- */
/* ---------------------------------------------------------------- een nieuwsbericht aantikken */
CAL.remind = store.get('cal_remind', {}); // eigen herinneringen per bericht
// oude berichten (ouder dan 2 weken) opruimen, zodat het geheugen niet blijft groeien
(() => {
  const old = Date.now() - 14 * 86400000;
  const prune = (o, name) => { let ch = false; Object.keys(o).forEach(id => { const t = new Date(id.split('|')[1]).getTime(); if (isFinite(t) && t < old) { delete o[id]; ch = true; } }); if (ch) store.set(name, o); };
  prune(CAL.done, 'cal_done'); prune(CAL.remind, 'cal_remind');
})();
const EV_UITLEG = [
  [/non-farm|nfp/i, 'Hoeveel banen er in Amerika bij kwamen (zonder boeren). Een van de grootste cijfers van de maand: de dollar en aandelen kunnen hard bewegen.'],
  [/unemployment|claimant|jobless/i, 'Hoeveel mensen geen werk hebben of een uitkering aanvragen. Zegt iets over hoe goed het met de economie gaat.'],
  [/\bcpi\b|consumer price|inflation/i, 'Inflatie: hoeveel duurder de boodschappen en spullen werden. Hoger dan verwacht = rente blijft vaak langer hoog.'],
  [/\bppi\b|producer price/i, 'Hoeveel duurder het voor bedrijven werd om spullen te maken. Komt vaak later terug in de winkelprijzen (CPI).'],
  [/\bpce\b/i, 'De inflatiemaat waar de Amerikaanse centrale bank (Fed) zelf het meest naar kijkt.'],
  [/cash rate|rate decision|interest rate|bank rate|refinancing|federal funds|policy rate|main refinancing/i, 'Rentebesluit van de centrale bank. Hogere rente = lenen wordt duurder; de munt van dat land beweegt hier vaak flink op.'],
  [/fomc|press conference|speaks|testifies|minutes/i, 'Een bankbaas praat of er komen notulen uit. Hun woorden kunnen markten laten schrikken of juist geruststellen.'],
  [/\bgdp\b/i, 'Bbp: hoe hard de hele economie van een land groeide. Lager dan verwacht = economie gaat minder goed.'],
  [/retail sales/i, 'Hoeveel mensen in winkels kochten. Mensen die veel kopen = economie draait goed.'],
  [/\bpmi\b|ism/i, 'Enquête onder inkopers van bedrijven. Boven de 50 = het gaat beter, onder de 50 = het gaat slechter.'],
  [/trade balance|current account/i, 'Verschil tussen wat een land verkoopt aan het buitenland en wat het koopt.'],
  [/earnings|wage|average hourly/i, 'Hoeveel lonen stegen. Snel stijgende lonen kunnen de inflatie omhoog duwen.'],
  [/confidence|sentiment/i, 'Hoe positief mensen of bedrijven zich voelen over de economie.'],
  [/housing|home sales|building permits|housing starts/i, 'Cijfers over de huizenmarkt: hoeveel huizen gebouwd of verkocht worden.'],
  [/bank holiday|holiday/i, 'Feestdag: de beurzen in dat land zijn dicht of rustiger.'],
];
function openEvent(id) {
  const e = CAL.events.find(x => evId(x) === id); if (!e) return;
  const t = new Date(e.date).getTime(), now = Date.now(), past = t < now - 60000;
  const imp = IMP[e.impact] || { t: e.impact || '—', c: '#787b86' };
  const uitleg = (EV_UITLEG.find(([re]) => re.test(e.title)) || [])[1];
  const dk = new Date(t).toLocaleDateString('sv-SE');
  const when = new Date(t).toLocaleString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', hour: isAllDay(e) ? undefined : '2-digit', minute: isAllDay(e) ? undefined : '2-digit' });
  const site = SOURCES[CAL.src].site.replace('https://www.', '');
  sheet(`<div class="sh-title">${FLAG[e.country] || ''} ${esc(e.country)} · ${esc(e.title)}</div>
    <div class="ev-imp"><span class="fold" style="background:${imp.c}"></span>${esc(imp.t)}${past ? ' · <span class="muted">geweest</span>' : ` · <b>over ${untilTxt(t - now)}</b>`}</div>
    <div class="kv" style="padding:0 16px">
      <div><span>Wanneer</span><b>${isAllDay(e) ? 'Hele dag · ' : ''}${when}</b></div>
      <div><span>Echt</span><b>${e.actual ? esc(e.actual) : '—'}</b></div>
      <div><span>Verwacht</span><b>${e.forecast ? esc(e.forecast) : '—'}</b></div>
      <div><span>Vorige keer</span><b>${e.previous ? esc(e.previous) : '—'}</b></div>
    </div>
    ${uitleg ? `<div class="sh-sub">Wat is dit?</div><div class="note" style="padding:0 16px 6px">${uitleg}</div>` : ''}
    ${!past ? `<button class="opt" id="ev-rem"><span style="flex:1">🔔 Herinner mij ${CAL.notify.min} min van tevoren</span><span class="sw ${CAL.remind[id] ? 'on' : ''}"></span></button>` : ''}
    <button class="btn" id="ev-open">Bekijk op ${site}</button>
    <div class="note">Het echte cijfer staat niet altijd in de gratis feed; op ${site} zie je het meteen na de bekendmaking.</div>`);
  $('#sheet-body').onclick = ev => {
    if (ev.target.closest('#ev-rem')) {
      if (CAL.remind[id]) delete CAL.remind[id]; else { CAL.remind[id] = 1; delete CAL.done[id]; store.set('cal_done', CAL.done); }
      store.set('cal_remind', CAL.remind); $('#ev-rem .sw').classList.toggle('on', !!CAL.remind[id]);
      toast(CAL.remind[id] ? 'Herinnering aan' : 'Herinnering uit'); return;
    }
    if (ev.target.closest('#ev-open')) { const u = ffDayUrl(dk); if (window.Native && Native.openUrl) Native.openUrl(u); else window.open(u, '_blank'); }
  };
}

$('#v-cal').addEventListener('click', e => {
  const evEl = e.target.closest('[data-ev]'); if (evEl) { openEvent(evEl.dataset.ev); return; }
  const er = e.target.closest('[data-earn]'); if (er) { openDetail(er.dataset.earn); return; }
  const fb = e.target.closest('[data-f]');
  if (fb) {
    const k = fb.dataset.f;
    if (k === 'imp') { CAL.filt.important = !CAL.filt.important; store.set('cal_filt', CAL.filt); renderCal(); }
    else calPick(k);
    return;
  }
  if (e.target.closest('[data-pm]')) { pickMonth = new Date(pickMonth.getFullYear(), pickMonth.getMonth() + +e.target.closest('[data-pm]').dataset.pm, 1); renderPicker(); return; }
  if (e.target.closest('[data-pick]')) {
    const dk = e.target.closest('[data-pick]').dataset.pick;
    const t = new Date(dk + 'T12:00:00').getTime();
    if (calDays().includes(dk)) {
      // de periode kiezen waar die dag in valt
      CAL.filt.per = ['vandaag', 'morgen', 'gisteren', 'week', 'volgende'].find(p => { const r = periodRange(p); return t >= r[0] && t < r[1]; }) || 'komend';
      store.set('cal_filt', CAL.filt); renderCal();
    }
    else { const u = ffDayUrl(dk); if (window.Native && Native.openUrl) Native.openUrl(u); else window.open(u, '_blank'); }
    return;
  }
  if (e.target.closest('[data-src]')) {
    CAL.src = e.target.closest('[data-src]').dataset.src; store.set('cal_src', CAL.src);
    const b = $('#cal-list'); b.dataset.day = ''; b.dataset.sig = '';
    renderCal(); loadCalendar(); return;
  }
  if (e.target.closest('#cal-retry') || e.target.closest('#cal-reload')) { loadCalendar(true); return; }
  if (e.target.closest('#cal-bell')) { openCalSettings(); return; }
});
loadAllCalendars();
setInterval(calTick, 20000);
setInterval(loadAllCalendars, 30 * 60000 + 5000);
setTimeout(calTick, 3000);
