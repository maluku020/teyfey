/* CHARTMAN × STAX: Malukus eigen analyse (score, intrinsieke waarde, betrouwbaarheid) in de app.
 * Zones = percentage van de intrinsieke waarde (IW): Z1 90%, Z2 80%, Z3 70%, Z4 60%.
 * ⚠ "Eerst controleren" = koers meer dan een derde onder de IW (< 2/3 × IW).
 * "Dichtbij" = minder dan 5% boven Z1.
 * Bijwerken: in de bewerkmodus van de watchlist → "STAX-lijst plakken".
 */
'use strict';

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
  rows.forEach(([t, score, iw, rel, star], i) => { items['Y:' + t] = { rank: i + 1, score, iw, rel, star: !!star }; });
  return { updated, items };
}
S.stax = store.get('stax', null) || staxFromRows(STAX_DEFAULT.rows, STAX_DEFAULT.updated);
// extra aandelen buiten de top 30 (zelf ingevuld; blijven bewaard bij een nieuwe lijst)
if (!S.stax.items['Y:FRSH'] && !store.get('stax_frsh', 0)) {
  S.stax.items['Y:FRSH'] = { rank: 0, score: 2.7, iw: 9.96, rel: '—', star: false, extra: true, note: 'waardering 7 nov' };
  store.set('stax_frsh', 1);
}
store.set('stax', S.stax);
S.staxZone = store.get('stax_zone', {}); // laatst gemelde zone per aandeel

/* ---------------- rekenen ---------------- */
function staxInfo(key, price) {
  const it = S.stax.items[key]; if (!it) return null;
  const z = ZONE_PCT.map(p => +(it.iw * p).toFixed(2));
  const out = { ...it, z, zone: 0, near: false, warn: false, dist: null };
  if (price == null || !(price > 0)) return out;
  for (let i = 3; i >= 0; i--) if (price <= z[i]) { out.zone = i + 1; break; }
  out.dist = (price / z[0] - 1) * 100;
  out.near = out.zone === 0 && out.dist < 5;
  out.warn = price < it.iw * 2 / 3;
  return out;
}
const priceOf = k => (Q[k] && Q[k].price) || null;
function zoneBadge(info) {
  if (!info) return '';
  if (info.warn) return `<span class="zb warn" title="Meer dan een derde onder de IW: eerst controleren">Z${info.zone} ⚠</span>`;
  if (info.zone) return `<span class="zb z${info.zone}">Z${info.zone}</span>`;
  if (info.near) return `<span class="zb near">dichtbij</span>`;
  return '';
}
function staxLine(k) {
  const info = staxInfo(k, priceOf(k)); if (!info) return '';
  const d = info.dist == null ? '' : info.zone ? '' : ` · ${info.dist >= 0 ? '+' : ''}${fmt(info.dist, 0)}% tot Z1`;
  return `<span class="sx-score">STAX ${fmt(info.score, 1)}</span> · Z1 $${fmt(info.z[0])}${d}`;
}
/* in de watchlist-rij: badge naast de ticker en een regeltje onder de naam */
function staxRowExtras(k) {
  if (!S.stax.items[k]) return { badge: '', line: '' };
  const info = staxInfo(k, priceOf(k));
  return { badge: `<span id="zb-${cssId(k)}">${zoneBadge(info)}</span>`, line: `<div class="sx" id="sx-${cssId(k)}">${staxLine(k)}</div>` };
}
function staxUpdateRow(k) {
  const b = document.getElementById('zb-' + cssId(k)), l = document.getElementById('sx-' + cssId(k));
  if (!b && !l) return;
  const info = staxInfo(k, priceOf(k));
  if (b) b.innerHTML = zoneBadge(info);
  if (l) l.innerHTML = staxLine(k);
}

/* ---------------- symboolpagina: STAX-kaart ---------------- */
function staxCard(k) {
  if (src(k) !== 'Y' || k.startsWith('Y:^')) return '';
  const p = priceOf(k), info = staxInfo(k, p);
  if (!info) return `<div class="card stax-card"><div class="card-t">STAX</div>
    <div class="note" style="padding:0 0 10px">Dit aandeel staat niet in je STAX top 30. Vul zelf de cijfers in, dan rekent de app de koopzones Z1–Z4 uit.</div>
    <button class="btn" data-stax-edit="${esc(k)}" style="width:100%;margin:0">STAX-cijfers invullen</button></div>`;
  const relCls = info.rel === 'Hoog' ? 'up' : info.rel === 'Laag' ? 'down' : '';
  const rowsHtml = info.z.map((v, i) => {
    const here = info.zone === i + 1, d = p ? (p / v - 1) * 100 : null;
    return `<div class="zr ${here ? 'here' : ''}"><span class="zb z${i + 1}">Z${i + 1}</span><span class="muted">${Math.round(ZONE_PCT[i] * 100)}% IW</span><b>$${fmt(v)}</b><span class="zd">${d == null ? '' : (d >= 0 ? '+' : '') + fmt(d, 1) + '%'}</span></div>`;
  }).join('');
  let state = 'Boven zone 1';
  if (info.zone) state = `In zone ${info.zone}`;
  else if (info.near) state = 'Dichtbij zone 1';
  return `<div class="card stax-card">
    <div class="card-t">STAX ${info.star ? '<span class="muted" style="font-size:14px">★ nieuw</span>' : ''}<span class="grow"></span><span class="stax-state ${info.zone ? 'up' : info.near ? 'near' : 'muted'}">${state}</span></div>
    <div class="kv">
      <div><span>Positie in top 30</span><b>${info.extra ? 'Extra' : '#' + info.rank}</b></div>
      <div><span>Score</span><b>${fmt(info.score, 1)}</b></div>
      <div><span>Intrinsieke waarde</span><b>$${fmt(info.iw)}</b></div>
      <div><span>Betrouwbaarheid</span><b class="${relCls}">${esc(info.rel)}</b></div>
    </div>
    <div class="zones">${rowsHtml}</div>
    ${info.warn ? '<div class="sx-warn">⚠ Koers ligt meer dan een derde onder de intrinsieke waarde. Volgens STAX: eerst controleren.</div>' : ''}
    <div class="note" style="padding:8px 0 0">Bron: ${info.extra ? 'zelf ingevuld' : 'jouw STAX-lijst van ' + esc(S.stax.updated)}. Percentages = afstand van de koers nu tot elke zone.</div>
    <button class="btn ghost" data-stax-edit="${esc(k)}" style="width:100%;margin:10px 0 0">Cijfers aanpassen</button>
  </div>`;
}
/* zone-lijntjes in de grafiek van de symboolpagina */
function drawDZones() {
  if (typeof DET === 'undefined' || !DET.series || !DET.key) return;
  (DET.zoneLines || []).forEach(l => { try { DET.series.removePriceLine(l); } catch (e) {} });
  const info = staxInfo(DET.key, priceOf(DET.key));
  DET.zoneLines = info ? info.z.map((v, i) => DET.series.createPriceLine({ price: v, color: ['#26a69a', '#1e8c7e', '#16705f', '#0e5444'][i], lineWidth: 1, lineStyle: LW.LineStyle.SparseDotted, axisLabelVisible: false })) : [];
}

/* ---------------- meldingen: een zone dieper ---------------- */
onQuote((k, q) => {
  if (!S.stax.items[k]) return;
  staxUpdateRow(k);
  const info = staxInfo(k, q.price); if (!info) return;
  const prev = S.staxZone[k] || 0;
  if (info.zone !== prev) {
    S.staxZone[k] = info.zone; store.set('stax_zone', S.staxZone);
    if (info.zone > prev && info.zone > 0) {
      const name = displaySym(k), title = `🟢 ${name} in zone ${info.zone}${info.warn ? ' ⚠' : ''}`;
      const text = `Koers $${fmt(q.price)} · Z${info.zone} = $${fmt(info.z[info.zone - 1])} · STAX ${fmt(info.score, 1)}${info.warn ? ' · eerst controleren' : ''}`;
      try { Native.notify(title, text); Native.vibrate(300); } catch (e) {}
      toast(title + ' · ' + text);
    }
  }
});

/* ---------------- STAX-lijst plakken (nieuwe top 30) ---------------- */
function parseStax(text) {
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
function openStaxImport() {
  sheet(`<div class="sh-title">STAX-lijst plakken</div>
    <div class="note" style="padding:0 16px 8px">Plak je nieuwe top 30 (zoals: <i>1 Nvidia (NVDA) 8,0 $268,13 $241,32 Hoog</i>). De app pakt per regel de ticker, score, intrinsieke waarde en betrouwbaarheid. Zones worden 90/80/70/60% van de IW.</div>
    <div class="pad"><textarea id="sx-in" rows="10" placeholder="Plak hier je lijst…"></textarea></div>
    <button class="opt" id="sx-order"><span style="flex:1">STOX-lijst ook in deze volgorde zetten</span><span class="sw on"></span></button>
    <button class="btn" id="sx-go">Bijwerken</button>
    <div class="note" id="sx-msg"></div>`, true);
  let order = true;
  $('#sx-order').onclick = () => { order = !order; $('#sx-order .sw').classList.toggle('on', order); };
  $('#sx-go').onclick = () => {
    const rows = parseStax($('#sx-in').value);
    if (rows.length < 3) { $('#sx-msg').textContent = 'Ik vond maar ' + rows.length + ' aandelen. Staan de tickers tussen haakjes, zoals (NVDA)?'; return; }
    const extras = Object.fromEntries(Object.entries(S.stax.items).filter(([key, v]) => v.extra && !rows.some(r => 'Y:' + r[0] === key)));
    S.stax = staxFromRows(rows, new Date().toISOString().slice(0, 10)); Object.assign(S.stax.items, extras); store.set('stax', S.stax);
    S.staxZone = {}; store.set('stax_zone', S.staxZone);
    if (order) {
      const keys = rows.map(r => 'Y:' + r[0]); const out = []; let inStox = false;
      for (const k of S.watch) {
        if (isSec(k)) { inStox = k === '#STOX'; out.push(k); if (inStox) out.push(...keys); continue; }
        if (inStox || keys.includes(k)) continue;
        out.push(k);
      }
      if (!out.includes('#STOX')) out.push('#STOX', ...keys);
      S.watch = out; save(); syncTickerWS(); pollYahoo();
    }
    closeSheet(); renderWatch();
    toast(`STAX bijgewerkt: ${rows.length} aandelen${order ? ', STOX in nieuwe volgorde' : ''}`);
  };
}

renderWatch();

/* ---------------- cijfers zelf invullen (extra aandelen) ---------------- */
function openStaxEdit(k) {
  const it = S.stax.items[k] || {};
  sheet(`<div class="sh-title">STAX-cijfers · ${esc(displaySym(k))}</div>
    <div class="pad"><label class="lbl">Score (0–10)</label><input id="se-score" type="number" inputmode="decimal" step="0.1" value="${it.score != null ? it.score : ''}" placeholder="bijv. 6,7"></div>
    <div class="pad" style="margin-top:10px"><label class="lbl">Intrinsieke waarde ($)</label><input id="se-iw" type="number" inputmode="decimal" step="any" value="${it.iw != null ? it.iw : ''}" placeholder="bijv. 18,50"></div>
    <div class="sh-sub">Betrouwbaarheid</div>
    <div class="grid-btns" style="grid-template-columns:repeat(3,1fr)">${['Hoog', 'Middel', 'Laag'].map(r => `<button data-rel="${r}" class="${(it.rel || 'Middel') === r ? 'sel' : ''}">${r}</button>`).join('')}</div>
    <div class="note" id="se-prev"></div>
    <button class="btn" id="se-save">Opslaan</button>
    ${S.stax.items[k] ? '<button class="btn ghost" id="se-del">STAX-cijfers weghalen</button>' : ''}`);
  let rel = it.rel || 'Middel';
  const num = v => parseFloat(String(v).replace(',', '.'));
  const prev = () => { const iw = num($('#se-iw').value); $('#se-prev').textContent = iw > 0 ? 'Zones: ' + ZONE_PCT.map((p, i) => `Z${i + 1} $${fmt(iw * p)}`).join(' · ') : ''; };
  $('#se-iw').oninput = prev; prev();
  $('#sheet-body').onclick = e => {
    const r = e.target.closest('[data-rel]');
    if (r) { rel = r.dataset.rel; document.querySelectorAll('[data-rel]').forEach(b => b.classList.toggle('sel', b === r)); return; }
    if (e.target.closest('#se-del')) { delete S.stax.items[k]; store.set('stax', S.stax); closeSheet(); afterStaxChange(k); return; }
    if (!e.target.closest('#se-save')) return;
    const score = num($('#se-score').value), iw = num($('#se-iw').value);
    if (!(iw > 0)) { toast('Vul de intrinsieke waarde in'); return; }
    const old = S.stax.items[k];
    S.stax.items[k] = { rank: old && !old.extra ? old.rank : 0, score: score >= 0 ? score : 0, iw, rel, star: false, extra: !old || !!old.extra };
    store.set('stax', S.stax); delete S.staxZone[k]; store.set('stax_zone', S.staxZone);
    closeSheet(); afterStaxChange(k); toast('STAX-cijfers opgeslagen');
  };
}
function afterStaxChange(k) {
  renderWatch();
  if (typeof DET !== 'undefined' && DET.key === k) { renderTabs(); if (typeof drawDZones === 'function') { drawDZones(); drawDAxis(); } }
}
document.addEventListener('click', e => { const b = e.target.closest('[data-stax-edit]'); if (b) openStaxEdit(b.dataset.staxEdit); });
