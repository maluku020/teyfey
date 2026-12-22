/* BOODSCHAPMAN – kaart: winkels dichtbij en winkels onderweg.
   Winkels: OpenStreetMap (Overpass). Adres zoeken: Nominatim. Route: OSRM (routing.openstreetmap.de). */
(function () {
  'use strict';
  var A = window.APP;
  var OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  var ROUTER = 'https://routing.openstreetmap.de/routed-';
  var SPEED = { foot: 4.5, bike: 15, car: 28 };          // km/u om omrijden te schatten
  var NEAR = { foot: 250, bike: 400, car: 800 };          // zo ver van de route mag een winkel liggen (m)
  var DEFAULT_CENTER = [52.3105, 4.9750];                 // Amsterdam Zuidoost, tot je locatie bekend is

  var map = null, layer = null, me = null, mode = 'near', travel = 'bike';
  var lastNear = null;   // {lat, lon, stores}
  var nearBusy = false;

  function $(id) { return document.getElementById(id); }
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function info(html) { $('mapinfo').innerHTML = html; }
  function busy(msg) { info('<div class="note"><span class="spin"></span> ' + msg + '</div>'); }

  /* ---------- afstand ---------- */
  function dist(a, b) {           // meters, a/b = [lat, lon]
    var R = 6371000, toR = Math.PI / 180;
    var dLat = (b[0] - a[0]) * toR, dLon = (b[1] - a[1]) * toR;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function fmtDist(m) { return m < 950 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km'; }
  function walkMin(m) { return Math.max(1, Math.round(m / 1000 / SPEED.foot * 60)); }
  // afstand van punt p tot de route + hoe ver langs de route (meters)
  function toRoute(p, line, cum) {
    var best = { d: Infinity, along: 0 };
    var kx = Math.cos(p[0] * Math.PI / 180) * 111320, ky = 110540;
    for (var i = 0; i < line.length - 1; i++) {
      var ax = (line[i][1] - p[1]) * kx, ay = (line[i][0] - p[0]) * ky;
      var bx = (line[i + 1][1] - p[1]) * kx, by = (line[i + 1][0] - p[0]) * ky;
      var dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      var t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
      var cx = ax + t * dx, cy = ay + t * dy, d = Math.sqrt(cx * cx + cy * cy);
      if (d < best.d) best = { d: d, along: cum[i] + t * Math.sqrt(L) };
    }
    return best;
  }

  /* ---------- kaart ---------- */
  function ensureMap() {
    if (map) return;
    map = L.map('map', { zoomControl: false, attributionControl: true }).setView(DEFAULT_CENTER, 14);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      subdomains: 'abcd', maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/">CARTO</a>'
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  function pinIcon(chain) {
    var m = A.meta(chain);
    return L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13],
      html: '<div class="pin" style="background:' + m.color + '">' + A.esc(m.short) + '</div>' });
  }
  function meIcon() { return L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9], html: '<div class="me"></div>' }); }

  /* ---------- waar ben ik? GPS, anders "Mijn plek" uit instellingen ---------- */
  function geocode(q) {
    var url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=nl&accept-language=nl&q=' + encodeURIComponent(q);
    return A.fetchT(url, {}, 15000).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.length) throw new Error('Plek "' + q + '" niet gevonden');
      return { lat: +j[0].lat, lon: +j[0].lon, label: j[0].display_name };
    });
  }
  function whereAmI() {
    return new Promise(function (ok, fail) {
      function fallback(why) {
        var home = A.cfg().home;
        if (home) geocode(home).then(function (p) { p.home = true; ok(p); }, fail);
        else fail(new Error(why || 'Locatie staat uit. Zet je GPS aan, of vul "Mijn plek" in bij Instellingen.'));
      }
      if (!navigator.geolocation) { fallback(); return; }
      navigator.geolocation.getCurrentPosition(function (pos) {
        var p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        save('bm_lastpos', p);
        ok(p);
      }, function () { fallback(); }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * 60 * 1000 });
    });
  }

  /* ---------- supermarkten uit OpenStreetMap ---------- */
  // eerst het merk, dan de naam; niet de uitbater (een Spar van "Dirk Jansen" is geen Dirk)
  function chainOf(tags) {
    var C = A.CHAINS, fields = [tags.brand, tags.name, tags['brand:nl']];
    for (var f = 0; f < fields.length; f++) {
      var txt = String(fields[f] || '').toLowerCase().trim();
      if (!txt) continue;
      for (var k in C) if (C.hasOwnProperty(k) && C[k].osm.test(txt)) return k;
    }
    return null;
  }
  function overpass(query, i) {
    i = i || 0;
    return A.fetchT(OVERPASS[i], {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(query)
    }, 30000).then(function (r) { return r.json(); }).catch(function (e) {
      if (i + 1 < OVERPASS.length) return overpass(query, i + 1);
      throw e;
    });
  }
  function storesFrom(json) {
    var out = [], seen = {};
    (json.elements || []).forEach(function (el) {
      var t = el.tags || {}, lat = el.lat || (el.center && el.center.lat), lon = el.lon || (el.center && el.center.lon);
      if (!lat || !lon) return;
      var ch = chainOf(t);
      if (!ch) return;
      var key = ch + Math.round(lat * 2000) + ',' + Math.round(lon * 2000);
      if (seen[key]) return; seen[key] = 1;
      var name = t.name || A.meta(ch).name;
      var street = t['addr:street'] ? t['addr:street'] + (t['addr:housenumber'] ? ' ' + t['addr:housenumber'] : '') : '';
      out.push({ chain: ch, lat: lat, lon: lon, name: name, street: street, city: t['addr:city'] || '',
        togo: /to go/i.test(name), hours: t.opening_hours || '' });
    });
    return out;
  }

  function routeLink(s) {
    var m = travel === 'car' ? 'driving' : travel === 'bike' ? 'bicycling' : 'walking';
    return 'https://www.google.com/maps/dir/?api=1&destination=' + s.lat + ',' + s.lon + '&travelmode=' + m;
  }

  /* ---------- 📍 Dichtbij ---------- */
  function near(force) {
    ensureMap();
    mode = 'near'; setSeg();
    if (nearBusy) return;
    nearBusy = true;
    busy('Je plek zoeken…');
    whereAmI().then(function (p) {
      busy('Supermarkten in de buurt zoeken…');
      var q = '[out:json][timeout:25];nwr["shop"="supermarket"](around:3000,' + p.lat + ',' + p.lon + ');out center tags;';
      return overpass(q).then(function (j) {
        lastNear = { lat: p.lat, lon: p.lon, stores: storesFrom(j), home: p.home, at: Date.now() };
        nearBusy = false;
        if (mode === 'near') drawNear();
      });
    }).catch(function (e) { nearBusy = false; info('<div class="note">' + A.esc(A.nlErr(e)) + '</div>'); });
  }
  function drawNear() {
    if (!lastNear) return;
    layer.clearLayers();
    var p = [lastNear.lat, lastNear.lon];
    L.marker(p, { icon: meIcon(), interactive: false }).addTo(layer);
    var want = A.planChains(), wantSet = {};
    want.forEach(function (c) { wantSet[c] = 1; });
    var on = {}; A.activeNames().forEach(function (c) { on[c] = 1; });
    var list = lastNear.stores.filter(function (s) { return on[s.chain] || !A.res(); })
      .map(function (s) { s.d = dist(p, [s.lat, s.lon]); return s; })
      .sort(function (a, b) { return a.d - b.d; });
    // per keten de dichtstbijzijnde
    var nearest = {};
    list.forEach(function (s) { if (!nearest[s.chain] || (nearest[s.chain].togo && !s.togo)) nearest[s.chain] = s; });
    var bounds = [p];
    list.forEach(function (s) {
      var mk = L.marker([s.lat, s.lon], { icon: pinIcon(s.chain), opacity: wantSet[s.chain] ? 1 : 0.45 }).addTo(layer);
      mk.bindPopup('<b>' + A.esc(s.name) + '</b><br>' + A.esc(s.street) + '<br>' + fmtDist(s.d));
      if (nearest[s.chain] === s && wantSet[s.chain]) bounds.push([s.lat, s.lon]);
    });
    if (bounds.length > 1) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 }); else map.setView(p, 15);

    var res = A.res(), html = '';
    if (lastNear.home) html += '<div class="note">Vanaf "Mijn plek" (GPS staat uit of gaf geen antwoord).</div>';
    var planNames = res && res.rec ? res.rec.stores : null;
    if (planNames) {
      html += '<div class="note" style="margin-bottom:4px">Voor jouw slimste plan (' +
        planNames.map(function (c) { return A.esc(A.meta(c).name); }).join(' + ') + '):</div>';
      planNames.forEach(function (c) {
        var s = nearest[c];
        html += s ? storeRow(s, fmtDist(s.d) + ' · ± ' + walkMin(s.d) + ' min lopen')
          : '<div class="store">' + A.dot(c) + '<div class="info"><b>' + A.esc(A.meta(c).name) + '</b><small>Geen binnen 3 km gevonden</small></div></div>';
      });
      var others = Object.keys(nearest).filter(function (c) { return planNames.indexOf(c) < 0; })
        .sort(function (a, b) { return nearest[a].d - nearest[b].d; });
      if (others.length) {
        html += '<div class="note" style="margin:10px 0 4px">Andere supermarkten in de buurt:</div>';
        others.slice(0, 6).forEach(function (c) { html += storeRow(nearest[c], fmtDist(nearest[c].d)); });
      }
    } else {
      var ks = Object.keys(nearest).sort(function (a, b) { return nearest[a].d - nearest[b].d; });
      html += ks.length ? ks.map(function (c) { return storeRow(nearest[c], fmtDist(nearest[c].d)); }).join('')
        : '<div class="note">Geen supermarkten gevonden binnen 3 km.</div>';
    }
    info(html);
  }
  function storeRow(s, sub) {
    return '<div class="store">' + A.dot(s.chain) + '<div class="info"><b>' + A.esc(s.name) + (s.togo ? ' (to go, duurder)' : '') + '</b><small>' +
      A.esc(s.street ? s.street + ' · ' : '') + sub + '</small></div>' +
      '<button class="go" data-url="' + A.esc(routeLink(s)) + '">Route ›</button></div>';
  }

  /* ---------- 🧭 Onderweg ---------- */
  function routeTo(dest) {
    ensureMap();
    if (!dest) { A.toast('Typ eerst waar je heen gaat'); return; }
    save('bm_dest', dest);
    busy('Je plek en de bestemming zoeken…');
    Promise.all([whereAmI(), geocode(dest)]).then(function (pp) {
      var from = pp[0], to = pp[1];
      busy('Route berekenen…');
      var prof = travel === 'car' ? 'car' : travel === 'bike' ? 'bike' : 'foot';
      var url = ROUTER + prof + '/route/v1/driving/' + from.lon + ',' + from.lat + ';' + to.lon + ',' + to.lat +
        '?overview=full&geometries=geojson';
      return A.fetchT(url, {}, 25000).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.routes || !j.routes.length) throw new Error('Geen route gevonden');
        var rt = j.routes[0];
        var line = rt.geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
        var cum = [0];
        for (var i = 1; i < line.length; i++) cum.push(cum[i - 1] + dist(line[i - 1], line[i]));
        busy('Supermarkten langs de route zoeken…');
        // route vereenvoudigen voor Overpass: een punt per ~stuk, maximaal 150 punten
        var total = cum[cum.length - 1], step = Math.max(150, total / 150), pts = [line[0]], lastA = 0;
        for (var k = 1; k < line.length; k++) if (cum[k] - lastA >= step) { pts.push(line[k]); lastA = cum[k]; }
        pts.push(line[line.length - 1]);
        var R = NEAR[travel];
        var q = '[out:json][timeout:40];nwr["shop"="supermarket"](around:' + R + ',' +
          pts.map(function (p) { return p[0].toFixed(5) + ',' + p[1].toFixed(5); }).join(',') + ');out center tags;';
        return overpass(q).then(function (oj) {
          drawRoute(from, to, line, cum, rt, storesFrom(oj));
        });
      });
    }).catch(function (e) { info('<div class="note">' + A.esc(A.nlErr(e)) + '</div>'); });
  }
  function drawRoute(from, to, line, cum, rt, stores) {
    layer.clearLayers();
    L.polyline(line, { color: '#12A150', weight: 6, opacity: 0.85 }).addTo(layer);
    L.marker([from.lat, from.lon], { icon: meIcon(), interactive: false }).addTo(layer);
    L.marker([to.lat, to.lon], { icon: L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [6, 26],
      html: '<div style="font-size:26px;line-height:1">🏁</div>' }) }).addTo(layer).bindPopup(A.esc(to.label || 'Bestemming'));
    map.fitBounds(L.latLngBounds(line), { padding: [30, 30] });

    var on = {}; A.activeNames().forEach(function (c) { on[c] = 1; });
    var R = NEAR[travel];
    var list = stores.filter(function (s) { return on[s.chain] && !s.togo; }).map(function (s) {
      var tr = toRoute([s.lat, s.lon], line, cum);
      s.off = tr.d; s.along = tr.along;
      // heen en terug naar de winkel + even binnen (parkeren met de auto)
      s.extra = Math.round(2 * tr.d / 1000 / SPEED[travel] * 60) + (travel === 'car' ? 3 : 0);
      return s;
    }).filter(function (s) { return s.off <= R; });

    // per keten de winkel waarvoor je het minst hoeft om te rijden
    var best = {};
    list.forEach(function (s) { if (!best[s.chain] || s.extra < best[s.chain].extra) best[s.chain] = s; });
    list.forEach(function (s) {
      L.marker([s.lat, s.lon], { icon: pinIcon(s.chain), opacity: best[s.chain] === s ? 1 : 0.5 }).addTo(layer)
        .bindPopup('<b>' + A.esc(s.name) + '</b><br>± ' + s.extra + ' min om');
    });

    var mins = Math.round(rt.duration / 60), km = (rt.distance / 1000).toFixed(1).replace('.', ',');
    var how = { foot: 'lopen', bike: 'fietsen', car: 'rijden' }[travel];
    var html = '<div class="note">Route: ' + km + ' km · ± ' + mins + ' min ' + how + '. ' +
      (Object.keys(best).length === 1 ? '1 soort supermarkt' : Object.keys(best).length + ' soorten supermarkten') + ' onderweg.</div>';
    var chains = Object.keys(best);
    var res = A.res();
    if (res && res.found && res.found.length && chains.length) {
      var plan = A.planFor(chains);
      if (plan) {
        var byStore = {};
        plan.assign.forEach(function (a) { (byStore[a[1]] = byStore[a[1]] || []).push(a[0]); });
        html += '<div class="card plan" style="margin:10px 0 6px;padding:12px"><h3>🧭 PLAN VOOR ONDERWEG</h3>';
        plan.stores.filter(function (c) { return byStore[c]; })
          .sort(function (a, b) { return best[a].along - best[b].along; })
          .forEach(function (c) {
            var s = best[c], sum = 0;
            var what = byStore[c].map(function (i) { sum += A.itemPrice(i, c); return A.esc(A.itemName(i)); }).join(', ');
            html += '<div class="store">' + A.dot(c) + '<div class="info"><b>' + A.esc(s.name) + '</b><small>' +
              (s.street ? A.esc(s.street) + ' · ' : '') + '± ' + s.extra + ' min om · na ' + fmtDist(s.along) +
              '</small><small>Haal hier: ' + what + ' (' + A.eur(sum) + ')</small></div>' +
              '<button class="go" data-url="' + A.esc(routeLink(s)) + '">Route ›</button></div>';
          });
        var homePlan = res.rec;
        html += '<div class="note" style="margin-top:6px">Totaal onderweg: <b>' + A.eur(plan.total) + '</b>';
        if (homePlan) {
          var diff = plan.total - homePlan.total;
          html += Math.abs(diff) < 0.01 ? ' (net zo goedkoop als je slimste plan)'
            : diff > 0 ? ' (' + A.eur(diff) + ' duurder dan je slimste plan, maar het ligt op je weg)'
            : ' (' + A.eur(-diff) + ' goedkoper dan je slimste plan!)';
        }
        if (plan.missing.length) html += '<br>Niet te krijgen onderweg: ' + plan.missing.map(function (i) { return A.esc(A.itemName(i)); }).join(', ');
        html += '</div></div>';
      }
    } else if (!chains.length) {
      html += '<div class="note">Geen supermarkten van jouw ketens langs deze route.</div>';
    } else {
      html += '<div class="note">Zet eerst iets op je lijstje, dan zie je wat je waar kunt halen.</div>';
    }
    var rest = chains.sort(function (a, b) { return best[a].along - best[b].along; });
    if (rest.length) {
      html += '<div class="note" style="margin:8px 0 2px">Alle supermarkten onderweg:</div>' + rest.map(function (c) {
        var s = best[c];
        return '<div class="store">' + A.dot(c) + '<div class="info"><b>' + A.esc(s.name) + '</b><small>' +
          (s.street ? A.esc(s.street) + ' · ' : '') + '± ' + s.extra + ' min om</small></div>' +
          '<button class="go" data-url="' + A.esc(routeLink(s)) + '">Route ›</button></div>';
      }).join('');
    }
    info(html);
  }

  /* ---------- knoppen ---------- */
  function setSeg() {
    $('m-near').classList.toggle('on', mode === 'near');
    $('m-route').classList.toggle('on', mode === 'route');
    $('routeform').hidden = mode !== 'route';
    setTimeout(function () { if (map) map.invalidateSize(); }, 50);
  }
  $('m-near').onclick = function () { window.MAP.near(); };
  $('m-route').onclick = function () {
    mode = 'route'; setSeg(); info('');
    if (map) layer.clearLayers();
    var d = load('bm_dest', ''); if (d && !$('dest').value) $('dest').value = d;
    $('dest').focus();
  };
  var mb = document.querySelectorAll('.modes [data-mode]');
  for (var i = 0; i < mb.length; i++) mb[i].onclick = function () {
    travel = this.getAttribute('data-mode'); save('bm_travel', travel);
    for (var j = 0; j < mb.length; j++) mb[j].classList.toggle('on', mb[j] === this);
  };
  travel = load('bm_travel', 'bike');
  for (var t = 0; t < mb.length; t++) mb[t].classList.toggle('on', mb[t].getAttribute('data-mode') === travel);
  $('go').onclick = function () { $('dest').blur(); routeTo($('dest').value.trim()); };
  $('dest').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('dest').blur(); routeTo($('dest').value.trim()); } });
  $('mapinfo').onclick = function (e) { var b = e.target.closest('[data-url]'); if (b) A.openUrl(b.getAttribute('data-url')); };

  var firstShow = true;
  window.MAP = {
    shown: function () {
      ensureMap();
      setTimeout(function () { map.invalidateSize(); }, 60);
      if (firstShow) { firstShow = false; if (mode === 'near' && !lastNear) near(); }
    },
    near: function () {
      mode = 'near'; setSeg();
      // al opgehaald en nog vers (10 min)? dan alleen opnieuw tekenen
      if (lastNear && Date.now() - lastNear.at < 600000) { ensureMap(); drawNear(); } else near();
    },
    planChanged: function () { if (map && mode === 'near' && lastNear) drawNear(); },
    homeChanged: function () { lastNear = null; }
  };
})();
