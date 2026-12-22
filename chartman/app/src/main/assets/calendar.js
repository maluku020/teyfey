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
    } catch (e) { if (url === S_.urls[0]) D.err = e.message; }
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

function visibleEvents() {
  return CAL.events.filter(e => CAL.filt.imp.includes(e.impact) && (!CAL.filt.cur.length || CAL.filt.cur.includes(e.country)));
}
function untilTxt(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'nu';
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 24) return h + 'u ' + (r ? r + 'm' : '');
  const d = Math.floor(h / 24); return d + 'd ' + (h % 24) + 'u';
}
// hele-dag-bericht: middernacht in de tijd van de bron (New York: -04:00 in de zomer, -05:00 in de winter; vroeger alleen zomer)
function isAllDay(e) { return e.impact === 'Holiday' || (/T00:00(:00)?/.test(String(e.date)) && /Day|Holiday/i.test(e.title)); }

function renderCal() {
  const box = $('#cal-list'); if (!box) return;
  // filters
  $('#cal-imp').innerHTML = ['High', 'Medium', 'Low', 'Holiday'].map(i =>
    `<button class="chip ${CAL.filt.imp.includes(i) ? 'on' : ''}" data-imp="${i}"><span class="fold" style="background:${IMP[i].c}"></span>${IMP[i].t}</button>`).join('');
  const curList = [...new Set(CURS.concat(CAL.events.map(e => e.country).filter(Boolean)))];
  $('#cal-src').innerHTML = Object.entries(SOURCES).map(([key, s]) => `<button class="${CAL.src === key ? 'on' : ''}" data-src="${key}">${key === 'ff' ? 'Forex' : 'Crypto'}</button>`).join('');
  $('#cal-cur').innerHTML = `<button class="chip ${!CAL.filt.cur.length ? 'on' : ''}" data-cur="">Alle</button>` +
    curList.map(c => `<button class="chip ${CAL.filt.cur.includes(c) ? 'on' : ''}" data-cur="${c}">${FLAG[c] || ''} ${c}</button>`).join('');
  $('#cal-bell').classList.toggle('on', CAL.notify.on);

  if (CAL.loading && !CAL.events.length) { box.innerHTML = '<div class="empty">Kalender laden…</div>'; return; }
  if (!CAL.events.length) { box.innerHTML = `<div class="empty">Kon de kalender niet laden.${CAL.err ? '<br><small>' + esc(CAL.err) + '</small>' : ''}<br><br><button class="btn ghost" id="cal-retry" style="width:auto;display:inline-block;padding:10px 20px">Opnieuw proberen</button></div>`; return; }

  const now = Date.now(), all = visibleEvents();
  const days = calDays().concat('later'), cur = CAL.day && days.includes(CAL.day) ? CAL.day : todayKey();
  const list = cur === 'later' ? [] : all.filter(e => dayKey(e.date) === cur);
  // dagenrij + pijltjes
  const di = days.indexOf(cur);
  $('#cal-days').innerHTML = `<button class="dnav" data-dstep="-1" ${di <= 0 ? 'disabled' : ''}>◀</button><div class="dstrip scroll-x" id="cal-dstrip">` +
    days.map(dk => {
      if (dk === 'later') return `<button class="dchip later ${cur === 'later' ? 'on' : ''}" data-day="later"><span class="dw">Later</span><span class="dd">weken ▸</span></button>`;
      const d = new Date(dk + 'T12:00:00'), isT = dk === todayKey();
      const hasHigh = CAL.events.some(e => dayKey(e.date) === dk && e.impact === 'High');
      return `<button class="dchip ${dk === cur ? 'on' : ''} ${isT ? 'today' : ''}" data-day="${dk}"><span class="dw">${isT ? 'Vandaag' : d.toLocaleDateString('nl-NL', { weekday: 'short' })}</span><span class="dd">${d.getDate()} ${d.toLocaleDateString('nl-NL', { month: 'short' })}</span>${hasHigh ? '<i></i>' : ''}</button>`;
    }).join('') + `</div><button class="dnav" data-dstep="1" ${di >= days.length - 1 ? 'disabled' : ''}>▶</button>`;
  requestAnimationFrame(() => { const on = document.querySelector('#cal-dstrip .dchip.on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' }); });
  if (cur === 'later') { $('#cal-next').innerHTML = ''; renderLater(box); return; }
  // volgende belangrijke gebeurtenis
  const next = all.find(e => new Date(e.date).getTime() > now && (e.impact === 'High' || e.impact === 'Medium'));
  let h = '', nx = '';
  if (next) {
    const t = new Date(next.date).getTime();
    nx = `<div class="cal-next" style="border-color:${IMP[next.impact].c};cursor:pointer" data-ev="${esc(evId(next))}">
      <div class="muted">Volgende ${next.impact === 'High' ? 'groot' : 'belangrijk'} nieuws</div>
      <div class="cn-t"><span class="fold" style="background:${IMP[next.impact].c}"></span>${FLAG[next.country] || ''} ${esc(next.country)} · ${esc(next.title)}</div>
      <div class="cn-c">over <b id="cal-count" data-t="${t}">${untilTxt(t - now)}</b> · ${new Date(t).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</div></div>`;
  }
  // per dag
  let day = '', firstUpcoming = true;
  for (const e of list) {
    const d = new Date(e.date), t = d.getTime();
    const dk = d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
    if (dk !== day) { day = dk; const today = d.toDateString() === new Date().toDateString(); h += `<div class="cal-day ${today ? 'today' : ''}">${today ? 'Vandaag · ' : ''}${dk}</div>`; }
    const past = t < now - 60000;
    const anchor = !past && firstUpcoming ? ' id="cal-now"' : ''; if (!past) firstUpcoming = false;
    const time = isAllDay(e) ? 'Hele dag' : d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
    h += `<div class="cal-row ${past ? 'past' : ''}"${anchor} data-ev="${esc(evId(e))}">
      <div class="cr-time">${time}</div>
      <div class="cr-cur">${FLAG[e.country] || ''}<span>${esc(e.country)}</span></div>
      <span class="fold" style="background:${IMP[e.impact] ? IMP[e.impact].c : '#787b86'}" title="${IMP[e.impact] ? IMP[e.impact].t : ''}"></span>
      <div class="cr-main"><div class="cr-title">${esc(e.title)}</div>
        ${e.forecast || e.previous || e.actual ? `<div class="cr-nums">${e.actual ? `<span>Echt <b>${esc(e.actual)}</b></span>` : ''}${e.forecast ? `<span>Verw. <b>${esc(e.forecast)}</b></span>` : ''}${e.previous ? `<span>Vorige <b>${esc(e.previous)}</b></span>` : ''}</div>` : ''}
      </div></div>`;
  }
  if (!list.length) h += `<div class="empty">Geen nieuws op deze dag${CAL.filt.cur.length || CAL.filt.imp.length < 4 ? ' met deze filters' : ''}.</div>`;
  h += `<div class="note" style="padding:16px">Bron: ${SOURCES[CAL.src].name}-kalender (gratis feed van Fair Economy)${CAL.src === 'cc' ? ', impact beoordeeld voor crypto' : ''}. Tijden in Nederlandse tijd. Het echte cijfer staat niet in de gratis feed; bekijk het op ${SOURCES[CAL.src].site.replace('https://www.', '')}.${CAL.fetchedAt ? ' Bijgewerkt ' + new Date(CAL.fetchedAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) + '.' : ''}</div>`;
  $('#cal-next').innerHTML = nx;
  const keep = box.scrollTop, first = box.dataset.day !== cur;
  box.innerHTML = h;
  if (first) {
    box.dataset.day = cur; box.scrollTop = 0;
    const a = cur === todayKey() ? $('#cal-now') : null; if (a) box.scrollTop = Math.max(0, a.offsetTop - box.offsetTop - 40);
  } else box.scrollTop = keep;
}

/* Verder vooruit: de officiële gratis economische kalender van TradingView (widget) */
function renderLater(box) {
  const cmap = { USD: 'us', EUR: 'eu', GBP: 'gb', JPY: 'jp', CNY: 'cn', CAD: 'ca', AUD: 'au', NZD: 'nz', CHF: 'ch' };
  const imap = { High: '1', Medium: '0', Low: '-1' };
  const countries = (CAL.filt.cur.length ? CAL.filt.cur : CURS).map(c => cmap[c]).filter(Boolean).join(',');
  const imp = CAL.filt.imp.map(i => imap[i]).filter(v => v != null).join(',') || '-1,0,1';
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
  const c = $('#cal-count'); if (c && curView === 'cal') c.textContent = untilTxt(+c.dataset.t - Date.now());
  const both = new Map(); CAL.data.ff.events.concat(CAL.data.cc.events).forEach(e => { if (!both.has(evId(e)) || CAL.notify.imp.includes(e.impact)) both.set(evId(e), e); });
  if (!both.size) return;
  const now = Date.now(), win = CAL.notify.min * 60000;
  for (const e of both.values()) {
    const id = evId(e), mine = !!CAL.remind[id];
    if (!mine) {
      if (!CAL.notify.on || !CAL.notify.imp.includes(e.impact)) continue;
      if (CAL.filt.cur.length && !CAL.filt.cur.includes(e.country)) continue;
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
  const im = e.target.closest('[data-imp]'), cu = e.target.closest('[data-cur]');
  if (im) { const i = im.dataset.imp; CAL.filt.imp = CAL.filt.imp.includes(i) ? CAL.filt.imp.filter(x => x !== i) : CAL.filt.imp.concat(i); }
  else if (cu) {
    const c = cu.dataset.cur;
    if (!c) CAL.filt.cur = [];
    else CAL.filt.cur = CAL.filt.cur.includes(c) ? CAL.filt.cur.filter(x => x !== c) : CAL.filt.cur.concat(c);
  }
  else if (e.target.closest('[data-pm]')) { pickMonth = new Date(pickMonth.getFullYear(), pickMonth.getMonth() + +e.target.closest('[data-pm]').dataset.pm, 1); renderPicker(); return; }
  else if (e.target.closest('[data-pick]')) {
    const dk = e.target.closest('[data-pick]').dataset.pick;
    if (calDays().includes(dk)) { CAL.day = dk; renderCal(); }
    else { const u = ffDayUrl(dk); if (window.Native && Native.openUrl) Native.openUrl(u); else window.open(u, '_blank'); }
    return;
  }
  else if (e.target.closest('[data-src]')) {
    CAL.src = e.target.closest('[data-src]').dataset.src; store.set('cal_src', CAL.src);
    const b = $('#cal-list'); b.dataset.day = ''; b.dataset.sig = '';
    renderCal(); loadCalendar(); return;
  }
  else if (e.target.closest('[data-day]')) { CAL.day = e.target.closest('[data-day]').dataset.day; renderCal(); return; }
  else if (e.target.closest('[data-dstep]')) {
    const days = calDays().concat('later'), cur = CAL.day && days.includes(CAL.day) ? CAL.day : todayKey();
    const i = days.indexOf(cur) + +e.target.closest('[data-dstep]').dataset.dstep;
    if (i >= 0 && i < days.length) { CAL.day = days[i]; renderCal(); }
    return;
  }
  else if (e.target.closest('#cal-retry') || e.target.closest('#cal-reload')) { loadCalendar(true); return; }
  else if (e.target.closest('#cal-bell')) { openCalSettings(); return; }
  else return;
  store.set('cal_filt', CAL.filt); renderCal();
});
loadAllCalendars();
setInterval(calTick, 20000);
setInterval(loadAllCalendars, 30 * 60000 + 5000);
setTimeout(calTick, 3000);
