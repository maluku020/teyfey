/* BOODSCHAPMAN – tabblad Acties: alles wat nu duidelijk goedkoper is dan normaal.
   "Normaal" komt uit de prijsgeschiedenis die de GitHub-taak elke ochtend bijhoudt. */
(function () {
  'use strict';
  var A = window.APP;
  var LIST = null, chain = 'all', query = '', shownN = 60, built = false;

  function $(id) { return document.getElementById(id); }

  // alle acties uit de aangezette winkels, grootste korting eerst
  function collect() {
    var data = A.data() || [], on = {};
    A.activeNames().forEach(function (n) { on[n] = 1; });
    var out = [];
    data.forEach(function (ch) {
      if (!on[ch.n]) return;
      ch.d.forEach(function (p) {
        var d = A.dealPct(p);
        if (d >= 8 && !BM.isBad(p.n)) out.push({ ch: ch, p: p, d: d });
      });
    });
    out.sort(function (a, b) { return (b.d - a.d) || (a.p.p - b.p.p); });
    return out;
  }

  function render() {
    if (!A.data()) { $('dlist').innerHTML = '<div class="empty"><span class="spin"></span> Prijzen worden geladen…</div>'; return; }
    if (!LIST) LIST = collect();
    var m = A.meta0();
    if (m.src !== 'github') {
      $('dlist').innerHTML = '<div class="empty">Acties komen uit je GitHub-bestand, maar dat was niet bereikbaar. ' +
        'Probeer het later nog eens (Instellingen → Prijzen nu verversen).</div>';
      $('dchips').innerHTML = ''; $('dstatus').textContent = '';
      return;
    }
    // knopjes per winkel (alleen winkels met acties)
    var per = {};
    LIST.forEach(function (x) { per[x.ch.n] = (per[x.ch.n] || 0) + 1; });
    $('dchips').innerHTML = '<button data-c="all" class="' + (chain === 'all' ? 'on' : '') + '">Alle (' + LIST.length + ')</button>' +
      Object.keys(per).sort(function (a, b) { return per[b] - per[a]; }).map(function (n) {
        return '<button data-c="' + n + '" class="' + (chain === n ? 'on' : '') + '">' + A.dot(n) + A.esc(A.meta(n).name) + ' (' + per[n] + ')</button>';
      }).join('');
    var qn = BM.norm(query), toks = qn ? qn.split(' ') : [];
    var rows = LIST.filter(function (x) {
      if (chain !== 'all' && x.ch.n !== chain) return false;
      if (!toks.length) return true;
      var n = BM.norm(x.p.n);
      return toks.every(function (t) { return n.indexOf(t) >= 0; });
    });
    $('dstatus').textContent = rows.length + ' acties';
    if (!rows.length) {
      $('dlist').innerHTML = '<div class="empty">' + (LIST.length ? 'Geen acties gevonden.' :
        'Nog geen acties bij de winkels die aan staan. (Acties zie je pas als een winkel nieuwe prijzen heeft.)') + '</div>';
      return;
    }
    var html = rows.slice(0, shownN).map(function (x, i) {
      return '<div class="dl">' + A.dot(x.ch.n) + '<div class="what">' + A.esc(x.p.n) + ' <span class="deal">−' + x.d + '%</span>' +
        '<small>' + A.esc(A.meta(x.ch.n).name) + (x.p.s ? ' · ' + A.esc(x.p.s) : '') + (x.p.lo ? ' · laagste prijs in weken' : '') + '</small></div>' +
        '<div class="pr">' + A.eur(x.p.p) + '<s>' + A.eur(x.p.w) + '</s></div>' +
        '<button class="addd" data-add="' + A.esc(x.p.n) + '" aria-label="Op mijn lijst">＋</button></div>';
    }).join('');
    if (rows.length > shownN) html += '<button class="btn full" id="dmore">Meer laten zien (' + (rows.length - shownN) + ')</button>';
    html += '<div class="note" style="margin:12px 0">Actie = nu minstens 8% goedkoper dan de normale prijs van de afgelopen weken. ' +
      'Officiële bonussen (zoals de AH-bonus) zitten hier niet apart in.</div>';
    $('dlist').innerHTML = html;
  }

  function wire() {
    if (built) return; built = true;
    $('dchips').onclick = function (e) {
      var b = e.target.closest('[data-c]'); if (!b) return;
      chain = b.getAttribute('data-c'); shownN = 60; render();
    };
    var t = null;
    $('dq').addEventListener('input', function () {
      clearTimeout(t); t = setTimeout(function () { query = $('dq').value; shownN = 60; render(); }, 200);
    });
    $('dlist').onclick = function (e) {
      if (e.target.id === 'dmore') { shownN += 60; render(); return; }
      var a = e.target.closest('[data-add]');
      if (a) { A.addItem(a.getAttribute('data-add')); A.toast('Op je lijst gezet ✔'); }
    };
  }

  window.DEALS = {
    shown: function () { wire(); render(); },
    dataChanged: function () { LIST = null; if (document.getElementById('v-deals').classList.contains('on')) render(); }
  };
})();
