/* BOODSCHAPMAN – lijstje, prijzen ophalen, vergelijken, instellingen.
   Geen ?. / ?? / .at() (oudere WebViews). */
(function () {
  'use strict';

  var PRICE_URL = 'https://raw.githubusercontent.com/supermarkt/checkjebon/main/data/supermarkets.json';
  var DATE_URL = 'https://api.github.com/repos/supermarkt/checkjebon/commits?path=data/supermarkets.json&per_page=1';
  var MAX_AGE = 12 * 3600 * 1000;   // prijzen hooguit 12 uur oud, daarna opnieuw (Checkjebon ververst 1× per dag)

  /* Ketens: naam, kleur op de kaart, en hoe ze in OpenStreetMap heten */
  var CHAINS = {
    ah:        { name: 'Albert Heijn', short: 'AH', color: '#00A0E2', osm: /albert heijn|^ah\b|\bah to go\b/ },
    jumbo:     { name: 'Jumbo', short: 'J', color: '#F2B800', osm: /jumbo/ },
    lidl:      { name: 'Lidl', short: 'L', color: '#0050AA', osm: /lidl/ },
    dirk:      { name: 'Dirk', short: 'D', color: '#E30613', osm: /dirk/ },
    plus:      { name: 'PLUS', short: 'P', color: '#3AAA35', osm: /^plus\b|\bplus\b/ },
    hoogvliet: { name: 'Hoogvliet', short: 'H', color: '#F39200', osm: /hoogvliet/ },
    dekamarkt: { name: 'DekaMarkt', short: 'DK', color: '#C2185B', osm: /deka/ },
    spar:      { name: 'SPAR', short: 'S', color: '#00695C', osm: /\bspar\b/ },
    vomar:     { name: 'Vomar', short: 'V', color: '#8E24AA', osm: /vomar/ },
    poiesz:    { name: 'Poiesz', short: 'PZ', color: '#795548', osm: /poiesz/ },
    aldi:      { name: 'Aldi', short: 'A', color: '#1E3A8A', osm: /\baldi\b/ },
    ekoplaza:  { name: 'Ekoplaza', short: 'E', color: '#689F38', osm: /ekoplaza/ }
  };
  // standaard aan; Poiesz zit vooral in het noorden
  var DEFAULT_ON = { ah: 1, jumbo: 1, lidl: 1, dirk: 1, plus: 1, hoogvliet: 1, dekamarkt: 1, spar: 1, vomar: 1, aldi: 1, ekoplaza: 1 };
  var EXAMPLES = ['melk', 'brood', 'eieren', 'bananen', 'koffie', 'pindakaas', 'kaas jong belegen', 'kipfilet', 'rijst',
    'toiletpapier', 'wasmiddel', 'cola'];

  /* ---------- opslag (altijd met try/catch) ---------- */
  function load(k, def) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  var S = {
    list: load('bm_list', []),            // [{raw, qty}]
    chosen: load('bm_chosen', {}),        // {itemKey: {chain: productNaam}}
    cfg: load('bm_cfg', {})
  };
  if (!S.cfg.chains) S.cfg.chains = DEFAULT_ON;
  if (!S.cfg.maxStores) S.cfg.maxStores = 2;
  if (S.cfg.minSave === undefined) S.cfg.minSave = 2;
  if (!S.cfg.home) S.cfg.home = '';

  var DATA = null;          // [{n, c, u, d:[{n,l,p,s}]}] alleen ketens met producten
  var DATA_DATE = null;     // datum van de prijzen (Date)
  var LOAD_ERR = '';        // waarom de prijzen niet geladen zijn
  var RES = null;           // laatste berekening
  var CALC = {};            // onthouden zoekresultaten
  function names0(chains) { return chains.map(function (c) { return c.n; }).join(','); }

  /* ---------- hulpjes ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function eur(n) { return '€' + (Math.round(n * 100) / 100).toFixed(2).replace('.', ','); }
  function meta(n) { return CHAINS[n] || { name: n, short: n.slice(0, 2).toUpperCase(), color: '#888' }; }
  function dot(n) { return '<span class="dot" style="background:' + meta(n).color + '"></span>'; }
  var toastT = null;
  function toast(msg, ms) {
    var t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('on'); }, ms || 2600);
  }
  function nlErr(e) {
    var m = String((e && e.message) || e || '');
    if (/abort|time/i.test(m)) return 'Het duurde te lang. Probeer het zo nog eens.';
    if (/fetch|network|resolve|connect|offline/i.test(m)) return 'Geen internet? Controleer je verbinding.';
    if (/429/.test(m)) return 'Te veel verzoeken. Wacht even.';
    if (/json|unexpected/i.test(m)) return 'De bron gaf een vreemd antwoord.';
    return m || 'Onbekende fout';
  }
  function fetchT(url, opts, ms) {
    opts = opts || {};
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (ctl) opts.signal = ctl.signal;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 30000);
    return fetch(url, opts).then(function (r) { clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status); return r; },
      function (e) { clearTimeout(t); throw e; });
  }
  function niceDate(d) {
    if (!d || isNaN(d.getTime())) return 'onbekend';
    var M = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
    var today = new Date(), y = new Date(Date.now() - 864e5);
    var hm = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    if (d.toDateString() === today.toDateString()) return 'vandaag ' + hm;
    if (d.toDateString() === y.toDateString()) return 'gisteren ' + hm;
    return d.getDate() + ' ' + M[d.getMonth()] + ' ' + hm;
  }
  function unitText(c) {
    if (!c.z || !(c.z.v > 0)) return '';
    var u = c.z.u, v = c.z.v, p = c.p.p;
    if (u === 'g') return eur(p / v * 1000) + '/kg';
    if (u === 'ml') return eur(p / v * 1000) + '/l';
    if (u === 'wb') return eur(p / v) + '/wasbeurt';
    if (v > 1) return eur(p / v) + '/stuk';
    return '';
  }

  /* ---------- prijzen laden (Checkjebon, open data, 1× per dag nieuw) ---------- */
  function useData(json, when) {
    CALC = {}; LOAD_ERR = '';
    DATA = json.filter(function (c) { return c && c.d && c.d.length; });
    DATA_DATE = when;
    renderStatus();
    renderSettings();
    recompute();
  }
  function renderStatus(msg, err) {
    var el = $('status');
    if (msg) { el.innerHTML = msg; el.className = 'status' + (err ? ' err' : ''); return; }
    if (!DATA) return;
    el.className = 'status';
    var n = activeChains().length;
    el.textContent = (DATA_DATE ? niceDate(DATA_DATE) : 'prijzen geladen') + ' · ' + n + ' winkel' + (n === 1 ? '' : 's');
    el.title = 'Prijzen van ' + niceDate(DATA_DATE);
  }
  function cacheGet() {
    if (!window.caches) return Promise.resolve(null);
    return caches.open('bm-prices').then(function (c) { return c.match(PRICE_URL); })
      .then(function (r) { return r ? r.json() : null; }).catch(function () { return null; });
  }
  function cachePut(text) {
    if (!window.caches) return;
    try {
      caches.open('bm-prices').then(function (c) {
        return c.put(PRICE_URL, new Response(text, { headers: { 'Content-Type': 'application/json' } }));
      }).catch(function () {});
    } catch (e) {}
  }
  function fetchDate() {
    return fetchT(DATE_URL, {}, 10000).then(function (r) { return r.json(); }).then(function (j) {
      var d = j && j[0] && j[0].commit && j[0].commit.committer && j[0].commit.committer.date;
      return d ? new Date(d) : null;
    }).catch(function () { return null; });
  }
  function loadPrices(force) {
    var meta0 = load('bm_meta', {});
    renderStatus('<span class="spin"></span> Prijzen laden…');
    return cacheGet().then(function (cached) {
      var fresh = cached && meta0.at && (Date.now() - meta0.at < MAX_AGE);
      if (cached && !force) useData(cached, meta0.date ? new Date(meta0.date) : (meta0.at ? new Date(meta0.at) : null));
      if (fresh && !force) return;
      if (cached && !force) renderStatus('<span class="spin"></span> Nieuwe prijzen ophalen…');
      return fetchT(PRICE_URL, { cache: 'no-store' }, 60000).then(function (r) { return r.text(); }).then(function (txt) {
        var json = JSON.parse(txt);
        if (!json || !json.length) throw new Error('Leeg bestand');
        cachePut(txt);
        return fetchDate().then(function (d) {
          var m = { at: Date.now(), date: d ? d.getTime() : Date.now() };
          save('bm_meta', m);
          useData(json, new Date(m.date));
          if (force) toast('Prijzen bijgewerkt ✔');
        });
      }).catch(function (e) {
        if (DATA) { renderStatus(); toast('Nieuwe prijzen lukten niet: ' + nlErr(e)); }
        else {
          LOAD_ERR = nlErr(e);
          renderStatus('Prijzen laden lukte niet. ' + esc(LOAD_ERR) +
            ' <button class="chip" onclick="APP.reload()">Opnieuw</button>', true);
          renderResult();
        }
      });
    });
  }

  function activeChains() {
    if (!DATA) return [];
    return DATA.filter(function (c) { return S.cfg.chains[c.n]; });
  }

  /* ---------- het lijstje ---------- */
  // "2x melk" → {raw:'melk', qty:2}; "500 g koffie" blijft heel
  function splitQty(text) {
    var t = String(text).trim(), qty = 1, m;
    if ((m = t.match(/^(\d+)\s*x\s+(.+)$/i)) || (m = t.match(/^(\d+)x(\D.*)$/i))) { qty = +m[1]; t = m[2]; }
    else if ((m = t.match(/^(.+?)\s+x\s*(\d+)$/i))) { qty = +m[2]; t = m[1]; }
    else if ((m = t.match(/^(\d+)\s+([a-zà-ü].*)$/i)) && !/^(kg|kilo|g|gr|gram|l|liter|ml|cl|stuks?|st|rol|rollen)\b/i.test(m[2])) {
      // "2 melk" = 2 pakken; "10 eieren" / "6 bananen" = een pak van 10 / 6 stuks
      if (+m[1] <= 3) { qty = +m[1]; t = m[2]; } else t = m[2] + ' ' + m[1];
    }
    return { raw: t.trim(), qty: Math.max(1, Math.min(qty || 1, 50)) };
  }
  function addItems(text) {
    var parts = String(text || '').split(/[\n,;]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!parts.length) return;
    parts.forEach(function (p) {
      var it = splitQty(p);
      if (!it.raw) return;
      var same = S.list.filter(function (x) { return x.raw.toLowerCase() === it.raw.toLowerCase(); })[0];
      if (same) same.qty = Math.min(50, same.qty + it.qty); else S.list.push(it);
    });
    save('bm_list', S.list);
    recompute();
  }
  function itemQuery(it) {
    var q = BM.parseQuery(it.raw);
    q.qty = it.qty;
    return q;
  }

  /* ---------- rekenen ---------- */
  var calcT = null;
  function recompute() {
    renderItems();
    clearTimeout(calcT);
    // nieuw zoekwoord = even zoeken in 100.000 producten: laat zien dat hij bezig is
    var slow = false;
    if (DATA) {
      var sig = names0(activeChains()) + '|' + (DATA_DATE ? DATA_DATE.getTime() : 0);
      slow = S.list.some(function (it) {
        var q = BM.parseQuery(it.raw);
        return !CALC[q.key + '|' + JSON.stringify(S.chosen[q.key] || {}) + '|' + sig];
      });
    }
    if (slow && !$('calcing')) $('result').insertAdjacentHTML('afterbegin',
      '<div class="note" id="calcing" style="padding:4px 2px 10px"><span class="spin"></span> Even zoeken…</div>');
    calcT = setTimeout(calc, slow ? 60 : 10);
  }
  function calc() {
    if (!DATA || !S.list.length) { RES = null; renderItems(); renderResult(); if (window.MAP) MAP.planChanged(); return; }
    var chains = activeChains();
    var sig = names0(chains) + '|' + (DATA_DATE ? DATA_DATE.getTime() : 0);
    var items = S.list.map(function (it) {
      var q = itemQuery(it);
      // zoeken is het zware werk: onthouden per zoekwoord (aantal +/− hoeft niet opnieuw te zoeken)
      var ck = q.key + '|' + JSON.stringify(S.chosen[q.key] || {}) + '|' + sig;
      var base = CALC[ck];
      if (!base) {
        var q1 = BM.parseQuery(it.raw); q1.qty = 1;
        base = CALC[ck] = BM.findItem(q1, chains, S.chosen[q.key]);
      }
      var r = { q: q, target: base.target, stores: {}, it: it, dropped: base.dropped };
      Object.keys(base.stores).forEach(function (k) {
        var st = base.stores[k];
        r.stores[k] = { sel: st.sel, alts: st.alts, own: st.own, other: st.other, price: st.price * it.qty, cmp: st.cmp * it.qty };
      });
      return r;
    });
    var names = chains.map(function (c) { return c.n; });
    var found = items.filter(function (r) { return Object.keys(r.stores).length; });
    var plans = BM.bestPlans(found, names, S.cfg.maxStores);
    var ranking = BM.perStore(found, names);
    // aanrader: 1 winkel, tenzij meer winkels genoeg schelen (of meer producten hebben)
    var rec = plans[1] || null;
    for (var k = 2; k <= S.cfg.maxStores; k++) {
      var p = plans[k];
      if (!p || !rec) continue;
      if (p.missing.length < rec.missing.length || rec.total - p.total >= S.cfg.minSave) rec = p;
    }
    RES = { items: items, found: found, plans: plans, rec: rec, ranking: ranking, names: names };
    renderItems();
    renderResult();
    if (window.MAP) MAP.planChanged();
  }

  /* ---------- tekenen: lijstje ---------- */
  function renderItems() {
    var box = $('items');
    if (!S.list.length) {
      box.innerHTML = '';
      $('examples').innerHTML = '<div class="lbl">Tik om toe te voegen:</div>' + EXAMPLES.map(function (e) {
        return '<button class="chip" data-ex="' + esc(e) + '">＋ ' + esc(e) + '</button>'; }).join('');
      return;
    }
    $('examples').innerHTML = '';
    var html = S.list.map(function (it, i) {
      var r = RES && RES.items[i] && RES.items[i].it === it ? RES.items[i] : null;
      var sub = '', miss = false;
      if (r) {
        var n = Object.keys(r.stores).length;
        if (!n) { sub = activeChains().length ? 'Niet gevonden — probeer een ander woord' : 'Geen winkels aan (zie Instellingen)'; miss = true; }
        else sub = 'Gevonden bij ' + n + ' winkel' + (n === 1 ? '' : 's') + (r.target ? ' · ' + BM.sizeLabel(r.target) : '') +
          (r.dropped && r.dropped.length ? ' · zonder "' + r.dropped.join(' ') + '"' : '');
      } else if (!DATA) sub = '…';
      return '<div class="item' + (miss ? ' missing' : '') + '" data-i="' + i + '">' +
        '<div class="name">' + esc(it.raw) + '<small>' + esc(sub) + '</small></div>' +
        '<div class="qty"><button data-q="-1">−</button><span>' + it.qty + '</span><button data-q="1">＋</button></div>' +
        '<button class="del" data-del="1" aria-label="Weg">✕</button></div>';
    }).join('');
    box.innerHTML = html + '<button class="clear" id="clearall">Lijst leegmaken</button>';
  }

  /* ---------- tekenen: uitkomst ---------- */
  function planInner(plan) {
    var byStore = {};
    plan.assign.forEach(function (a) { (byStore[a[1]] = byStore[a[1]] || []).push(a[0]); });
    var order = plan.stores.filter(function (s) { return byStore[s]; });
    var stops = order.map(function (s) {
      var sum = 0;
      var lines = byStore[s].map(function (idx) {
        var r = RES.found[idx], st = r.stores[s];
        sum += st.cmp;
        return '<div class="line"><div class="what">' + (r.it.qty > 1 ? r.it.qty + '× ' : '') + esc(r.it.raw) +
          '<small>' + esc(st.sel.p.n) + (st.sel.p.s ? ' · ' + esc(st.sel.p.s) : '') + '</small></div>' +
          '<div class="pr">' + (st.other ? '<span class="approx">≈ </span>' : '') + eur(st.cmp) + '</div></div>';
      }).join('');
      return '<div class="stop"><div class="stop-h">' + dot(s) + esc(meta(s).name) + '<span class="sum">' + eur(sum) + '</span></div>' + lines + '</div>';
    }).join('');
    var miss = plan.missing.length ? '<div class="note" style="margin-top:8px">Niet gevonden in deze winkels: ' +
      plan.missing.map(function (i) { return esc(RES.found[i].it.raw); }).join(', ') + '</div>' : '';
    return stops + miss;
  }

  // Balkje bovenaan met het plan, zodat je bij een lange lijst niet hoeft te scrollen
  function renderSumbar() {
    var b = $('sumbar');
    if (!RES || !RES.rec || S.list.length < 4) { b.hidden = true; return; }
    var names = RES.rec.stores.map(function (s) { return meta(s).name; });
    b.innerHTML = '<span>💡</span><span class="s-what">' + esc(names.length === 1 ? 'Alles bij ' + names[0] : names.join(' + ')) +
      '</span><span class="s-eur">' + eur(RES.rec.total) + '</span><span class="s-go">bekijk ↓</span>';
    b.hidden = false;
  }
  function renderResult() {
    renderSumbar();
    var box = $('result');
    if (!S.list.length) { box.innerHTML = ''; return; }
    if (!DATA) {
      box.innerHTML = LOAD_ERR ? '<div class="empty">Nog geen prijzen: ' + esc(LOAD_ERR) + '<br><br><button class="btn primary" onclick="APP.reload()">↻ Opnieuw proberen</button></div>'
        : '<div class="empty"><span class="spin"></span> Prijzen worden geladen…</div>';
      return;
    }
    if (!activeChains().length) {
      box.innerHTML = '<div class="empty">Alle winkels staan uit. Zet er een paar aan bij <b>Instellingen</b>.</div>';
      return;
    }
    if (!RES) { box.innerHTML = '<div class="empty"><span class="spin"></span> Even rekenen…</div>'; return; }
    if (!RES.rec) {
      box.innerHTML = '<div class="empty">Nog niets gevonden. Probeer een ander woord (bv. <b>halfvolle melk</b>).</div>';
      return;
    }
    var rec = RES.rec, one = RES.plans[1];
    var worst = RES.ranking.filter(function (r) { return r.missing === rec.missing.length; })
      .sort(function (a, b) { return b.total - a.total; })[0];
    var names = rec.stores.map(function (s) { return esc(meta(s).name); });
    var head = rec.stores.length === 1 ? 'Alles bij ' + names[0] : names.join(' + ');
    var save1 = one && rec !== one && one.missing.length === rec.missing.length ? one.total - rec.total : 0;
    var saveW = worst ? worst.total - rec.total : 0;

    var html = '<div class="card plan"><h3>💡 SLIMSTE PLAN</h3>' +
      '<div class="big">' + head + ': <span class="eur">' + eur(rec.total) + '</span></div>';
    if (save1 > 0.005) html += '<div class="save">€' + save1.toFixed(2).replace('.', ',') + ' goedkoper dan alles bij ' + esc(meta(one.stores[0]).name) + '</div>';
    else if (saveW > 0.005) html += '<div class="save">€' + saveW.toFixed(2).replace('.', ',') + ' goedkoper dan bij ' + esc(meta(worst.n).name) + '</div>';
    if (rec !== one && one) html += '<div class="alt">Liever 1 winkel? Alles bij ' + esc(meta(one.stores[0]).name) + ': ' + eur(one.total) +
      (one.missing.length > rec.missing.length ? ' (maar daar mis je ' + (one.missing.length - rec.missing.length) + ' product' +
        (one.missing.length - rec.missing.length === 1 ? '' : 'en') + ')' : '') + '</div>';
    else if (RES.plans[2] && RES.plans[2] !== rec && one && one.total - RES.plans[2].total > 0.005 && S.cfg.maxStores >= 2)
      html += '<div class="alt">Met 2 winkels (' + RES.plans[2].stores.map(function (s) { return esc(meta(s).name); }).join(' + ') +
        ') bespaar je maar ' + eur(one.total - RES.plans[2].total) + '. Niet de moeite.</div>';
    html += planInner(rec);
    html += '<button class="btn primary full" id="tomap">🗺️ Waar is de dichtstbijzijnde?</button></div>';

    // alle winkels
    html += '<div class="card"><h3>ALLE WINKELS (ALLES BIJ ÉÉN)</h3>' + RES.ranking.map(function (r, i) {
      return '<div class="rank' + (i === 0 ? ' best' : '') + '">' + dot(r.n) + '<span class="n">' + esc(meta(r.n).name) +
        (r.missing ? ' <span class="m">mist ' + r.missing + '</span>' : '') + '</span><span class="t">' + (r.total > 0 ? eur(r.total) : '—') + '</span></div>';
    }).join('') + '</div>';

    // per product
    html += '<div class="card"><h3>PER PRODUCT · tik om te kiezen</h3>' + RES.items.map(function (r, i) {
      var keys = Object.keys(r.stores).sort(function (a, b) { return r.stores[a].cmp - r.stores[b].cmp; });
      if (!keys.length) return '<div class="cmp-item"><button disabled>' + esc(r.it.raw) + '<span class="arrow" style="color:var(--red)">niet gevonden</span></button></div>';
      var rows = keys.map(function (k, j) {
        var st = r.stores[k];
        return '<button class="cmp-row' + (j === 0 ? ' cheap' : '') + '" data-pick="' + i + '|' + k + '">' + dot(k) +
          '<div class="what">' + esc(meta(k).name) + (st.own ? '<span class="own">★ zelf gekozen</span>' : '') +
          '<small>' + esc(st.sel.p.n) + (st.sel.p.s ? ' · ' + esc(st.sel.p.s) : '') + '</small></div>' +
          '<div class="pr">' + (st.other ? '<span class="approx">≈ </span>' : '') + eur(st.cmp) + '</div></button>';
      }).join('');
      return '<div class="cmp-item" data-ci="' + i + '"><button data-open="1">' + (r.it.qty > 1 ? r.it.qty + '× ' : '') + esc(r.it.raw) +
        ' <span style="color:var(--dim);font-weight:400">vanaf ' + eur(r.stores[keys[0]].cmp) + '</span><span class="arrow">›</span></button>' +
        '<div class="cmp-rows">' + rows + '</div></div>';
    }).join('') + '<div class="note" style="margin-top:10px"><span class="approx">≈</span> = andere verpakking, omgerekend naar dezelfde hoeveelheid. ' +
      'Prijzen komen van de webwinkels (via Checkjebon) en kunnen in de winkel net anders zijn. Aanbiedingen zitten er deels in.</div></div>';
    box.innerHTML = html;
  }

  /* ---------- onderblad: zelf een product kiezen ---------- */
  function openSheet(html) { $('sheet-body').innerHTML = html; $('sheet').hidden = false; }
  function closeSheet() { $('sheet').hidden = true; }
  function pickSheet(i, chain) {
    var r = RES.items[i], st = r.stores[chain];
    if (!st) return;
    var ch = DATA.filter(function (c) { return c.n === chain; })[0];
    var html = '<h2>' + dot(chain) + ' ' + esc(r.it.raw) + ' bij ' + esc(meta(chain).name) + '</h2>' +
      '<div class="note">Kies wat jij echt koopt. De app onthoudt het.</div>';
    html += st.alts.map(function (c, j) {
      var sel = c.p.n === st.sel.p.n;
      return '<button class="alt-row' + (sel ? ' sel' : '') + '" data-alt="' + j + '"><div class="what">' + (sel ? '✓ ' : '') + esc(c.p.n) +
        '<small>' + esc(c.p.s || '') + (unitText(c) ? ' · ' + unitText(c) : '') + '</small></div><div class="pr">' + eur(c.p.p) + '</div></button>';
    }).join('');
    html += '<div style="display:flex;gap:8px;margin-top:12px">' +
      (st.own ? '<button class="btn" id="alt-auto" style="flex:1">↺ Automatisch</button>' : '') +
      (ch && st.sel.p.l ? '<button class="btn" id="alt-web" style="flex:1">🌐 Bekijk in webwinkel</button>' : '') + '</div>';
    openSheet(html);
    var body = $('sheet-body');
    body.onclick = function (e) {
      var b = e.target.closest('[data-alt]');
      var key = r.q.key;
      if (b) {
        var c = st.alts[+b.getAttribute('data-alt')];
        S.chosen[key] = S.chosen[key] || {};
        S.chosen[key][chain] = c.p.n;
        save('bm_chosen', S.chosen); closeSheet(); recompute(); toast('Onthouden ✔');
        return;
      }
      if (e.target.id === 'alt-auto') {
        if (S.chosen[key]) { delete S.chosen[key][chain]; save('bm_chosen', S.chosen); }
        closeSheet(); recompute();
      }
      if (e.target.id === 'alt-web') openUrl(ch.u + st.sel.p.l);
    };
  }
  function openUrl(u) {
    try { if (window.Native && Native.openUrl) { Native.openUrl(u); return; } } catch (e) {}
    window.open(u, '_blank');
  }

  /* ---------- instellingen ---------- */
  function renderSettings() {
    var box = $('settings');
    var counts = {};
    (DATA || []).forEach(function (c) { counts[c.n] = c.d.length; });
    var html = '<div class="card"><h3>WINKELS DIE JIJ WILT</h3>';
    Object.keys(CHAINS).forEach(function (k) {
      var n = counts[k] || 0;
      html += '<div class="set-row">' + dot(k) + '<div class="lbl">' + esc(CHAINS[k].name) +
        '<small>' + (DATA ? (n ? n.toLocaleString('nl-NL') + ' producten' : 'nog geen prijzen beschikbaar') : '…') + '</small></div>' +
        (DATA && !n ? '<span class="note">—</span>' :
        '<button class="toggle' + (S.cfg.chains[k] ? ' on' : '') + '" data-chain="' + k + '" aria-label="' + esc(CHAINS[k].name) + '"></button>') + '</div>';
    });
    html += '</div>';
    html += '<div class="card"><h3>HOEVEEL WINKELS MAG HET ZIJN?</h3><div class="set-row"><div class="lbl">Maximaal<small>Meer winkels = soms goedkoper, maar meer lopen</small></div>' +
      '<div class="pills" id="maxs">' + [1, 2, 3].map(function (n) {
        return '<button data-n="' + n + '" class="' + (S.cfg.maxStores === n ? 'on' : '') + '">' + n + '</button>'; }).join('') + '</div></div>' +
      '<div class="set-row"><div class="lbl">Extra winkel pas als je minstens…<small>…zoveel bespaart</small></div>' +
      '<div class="pills" id="mins">' + [1, 2, 5].map(function (n) {
        return '<button data-n="' + n + '" class="' + (S.cfg.minSave === n ? 'on' : '') + '">€' + n + '</button>'; }).join('') + '</div></div></div>';
    html += '<div class="card"><h3>MIJN PLEK</h3><div class="note">Voor als je locatie (GPS) uit staat. Bijvoorbeeld: <b>Kraaiennest, Amsterdam</b></div>' +
      '<input id="home" class="set-input" type="text" placeholder="Straat of buurt, plaats" value="' + esc(S.cfg.home) + '"></div>';
    html += '<div class="card"><h3>PRIJZEN</h3><div class="note">Laatst: ' + (DATA_DATE ? niceDate(DATA_DATE) : '—') +
      '. Prijzen komen uit de open data van <b>Checkjebon.nl</b> en worden 1× per dag ververst. Aldi en Ekoplaza staan daar nu nog leeg.</div>' +
      '<button class="btn full" id="reload">↻ Prijzen nu verversen</button></div>';
    html += '<div class="card"><h3>OVER</h3><div class="note">BOODSCHAPMAN · alleen voor eigen gebruik. Kaart: © OpenStreetMap-bijdragers, © CARTO. ' +
      'Routes: OSRM / FOSSGIS. Prijzen kunnen afwijken van de kassa.</div>' +
      '<button class="btn full" id="forget">Gekozen producten vergeten</button></div>';
    box.innerHTML = html;
  }

  /* ---------- schermen wisselen ---------- */
  function show(id) {
    var vs = document.querySelectorAll('.view');
    for (var i = 0; i < vs.length; i++) vs[i].classList.toggle('on', vs[i].id === id);
    var bs = document.querySelectorAll('.tabs button');
    for (var j = 0; j < bs.length; j++) bs[j].classList.toggle('on', bs[j].getAttribute('data-v') === id);
    if (id === 'v-map' && window.MAP) MAP.shown();
  }
  window.onBack = function () {
    if (!$('sheet').hidden) { closeSheet(); return true; }
    if (!$('v-list').classList.contains('on')) { show('v-list'); return true; }
    return false;
  };

  /* ---------- knoppen ---------- */
  function wire() {
    var inp = $('add');
    function doAdd() { addItems(inp.value); inp.value = ''; inp.focus(); }
    $('addbtn').onclick = doAdd;
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
    // een heel lijstje plakken (uit WhatsApp of Notities): elke regel wordt een product
    inp.addEventListener('paste', function (e) {
      var txt = '';
      try { txt = (e.clipboardData || window.clipboardData).getData('text'); } catch (x) {}
      if (txt && /[\n,;]/.test(txt)) {
        e.preventDefault();
        addItems(txt.replace(/^[\s•\-*·☐✓✔]+/gm, ''));   // opsommingstekens weg
        inp.value = '';
        toast('Lijstje geplakt ✔');
      }
    });
    $('examples').onclick = function (e) { var b = e.target.closest('[data-ex]'); if (b) addItems(b.getAttribute('data-ex')); };
    $('items').onclick = function (e) {
      if (e.target.id === 'clearall') {
        // eerst vragen: per ongeluk tikken mag niet je hele lijst wissen
        if (!e.target.classList.contains('sure')) {
          e.target.classList.add('sure'); e.target.textContent = 'Zeker weten? Tik nog een keer';
          setTimeout(function () { if (e.target.isConnected) { e.target.classList.remove('sure'); e.target.textContent = 'Lijst leegmaken'; } }, 3500);
          return;
        }
        S.list = []; save('bm_list', S.list); recompute(); toast('Lijst is leeg'); return;
      }
      var row = e.target.closest('.item'); if (!row) return;
      var i = +row.getAttribute('data-i'), it = S.list[i]; if (!it) return;
      var q = e.target.closest('[data-q]');
      if (q) { it.qty = Math.max(1, Math.min(50, it.qty + (+q.getAttribute('data-q')))); save('bm_list', S.list); recompute(); return; }
      if (e.target.closest('[data-del]')) { S.list.splice(i, 1); save('bm_list', S.list); recompute(); }
    };
    $('result').onclick = function (e) {
      if (e.target.id === 'tomap') { show('v-map'); if (window.MAP) MAP.near(); return; }
      var op = e.target.closest('[data-open]');
      if (op) { op.parentNode.classList.toggle('open'); return; }
      var pk = e.target.closest('[data-pick]');
      if (pk) { var a = pk.getAttribute('data-pick').split('|'); pickSheet(+a[0], a[1]); }
    };
    $('sheet').onclick = function (e) { if (e.target.id === 'sheet') closeSheet(); };
    $('sumbar').onclick = function () { var p = document.querySelector('.plan'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    var tabs = document.querySelectorAll('.tabs button');
    for (var i = 0; i < tabs.length; i++) tabs[i].onclick = function () { show(this.getAttribute('data-v')); };
    $('settings').onclick = function (e) {
      var t = e.target.closest('[data-chain]');
      if (t) { var k = t.getAttribute('data-chain'); S.cfg.chains[k] = !S.cfg.chains[k] ? 1 : 0; save('bm_cfg', S.cfg);
        t.classList.toggle('on', !!S.cfg.chains[k]); renderStatus(); recompute(); return; }
      var mx = e.target.closest('#maxs [data-n]');
      if (mx) { S.cfg.maxStores = +mx.getAttribute('data-n'); save('bm_cfg', S.cfg); renderSettings(); recompute(); return; }
      var mn = e.target.closest('#mins [data-n]');
      if (mn) { S.cfg.minSave = +mn.getAttribute('data-n'); save('bm_cfg', S.cfg); renderSettings(); recompute(); return; }
      if (e.target.id === 'reload') { loadPrices(true); return; }
      if (e.target.id === 'forget') { S.chosen = {}; save('bm_chosen', S.chosen); recompute(); toast('Vergeten ✔'); }
    };
    $('settings').addEventListener('change', function (e) {
      if (e.target.id === 'home') { S.cfg.home = e.target.value.trim(); save('bm_cfg', S.cfg); toast('Opgeslagen ✔'); if (window.MAP) MAP.homeChanged(); }
    });
  }

  /* ---------- voor de kaart (map.js) ---------- */
  window.APP = {
    CHAINS: CHAINS, meta: meta, esc: esc, eur: eur, toast: toast, nlErr: nlErr, fetchT: fetchT, openUrl: openUrl, dot: dot,
    cfg: function () { return S.cfg; },
    reload: function () { LOAD_ERR = ''; renderResult(); loadPrices(true); },
    res: function () { return RES; },
    // ketens uit het aangeraden plan; zonder lijstje alle aangezette ketens
    planChains: function () {
      if (RES && RES.rec) return RES.rec.stores.slice();
      return activeChains().map(function (c) { return c.n; });
    },
    activeNames: function () { return activeChains().map(function (c) { return c.n; }); },
    // beste plan als je alleen bij deze ketens kunt komen (onderweg)
    planFor: function (names) {
      if (!RES || !RES.found.length || !names.length) return null;
      var plans = BM.bestPlans(RES.found, names, Math.min(S.cfg.maxStores, names.length));
      var best = plans[1] || null;
      for (var k = 2; k <= S.cfg.maxStores; k++) {
        var p = plans[k]; if (!p || !best) continue;
        if (p.missing.length < best.missing.length || best.total - p.total >= S.cfg.minSave) best = p;
      }
      return best;
    },
    itemName: function (idx) { var r = RES.found[idx]; return (r.it.qty > 1 ? r.it.qty + '× ' : '') + r.it.raw; },
    itemPrice: function (idx, chain) { return RES.found[idx].stores[chain].cmp; },
    show: show
  };

  wire();
  renderItems();
  renderSettings();
  loadPrices(false);
})();
