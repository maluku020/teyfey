/* BOODSCHAPMAN – slim producten zoeken en de goedkoopste verdeling berekenen.
   Geen ?. / ?? / .at(), zodat oudere WebViews het ook kunnen. */
(function (root) {
  'use strict';

  /* ---------- tekst gelijk maken ---------- */
  function norm(s) {
    s = String(s || '').toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.replace(/[^a-z0-9%.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function words(s) {
    return norm(s).replace(/[.,%]/g, ' ').split(' ').filter(function (w) { return w; });
  }

  /* ---------- maten: "1 l", "0,75 l", "500 gram", "2 x 35g", "10 stuks", "per tros" ---------- */
  var UNIT = {
    kg: ['g', 1000], kilo: ['g', 1000], g: ['g', 1], gr: ['g', 1], gram: ['g', 1],
    l: ['ml', 1000], lt: ['ml', 1000], liter: ['ml', 1000], ltr: ['ml', 1000], cl: ['ml', 10], ml: ['ml', 1],
    st: ['st', 1], stk: ['st', 1], stuk: ['st', 1], stuks: ['st', 1],
    rol: ['st', 1], rollen: ['st', 1], tabletten: ['st', 1], wasbeurten: ['wb', 1], wasbeurt: ['wb', 1], sc: ['wb', 1]
  };
  function num(t) { return parseFloat(String(t).replace(',', '.')); }
  // eerst zonder wat tussen haakjes staat ("1 kg (ca. 5 stuks)" = 1 kg); lukt dat niet, dan mét ("6-pack (6 x 0,33 l)")
  function parseSize(text) {
    var t = String(text || '').toLowerCase();
    return parseSize0(t.replace(/\(.*?\)/g, ' ')) || parseSize0(t.replace(/[()]/g, ' '));
  }
  function parseSize0(s) {
    var m = s.match(/(\d+)\s*x\s*(\d+(?:[.,]\d+)?)\s*(kg|kilo|gram|gr|g|liter|ltr|lt|l|cl|ml|stuks|stuk|st|rollen|wasbeurten)\b/);
    if (m) { var u = UNIT[m[3]]; return { u: u[0], v: num(m[1]) * num(m[2]) * u[1] }; }
    m = s.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilo|gram|gr|g|liter|ltr|lt|l|cl|ml|stuks|stuk|stk|st|rollen|rol|tabletten|wasbeurten|wasbeurt|sc)\b/);
    if (m) { var u2 = UNIT[m[2]]; return { u: u2[0], v: num(m[1]) * u2[1] }; }
    if (/\b(per stuk|stuk|tros|per tros|bos|per bos)\b/.test(s)) return { u: 'st', v: 1 };
    return null;
  }
  function sizeLabel(z) {
    if (!z) return '';
    if (z.u === 'g') return z.v >= 1000 ? (z.v / 1000).toString().replace('.', ',') + ' kg' : Math.round(z.v) + ' g';
    if (z.u === 'ml') return z.v >= 1000 ? (z.v / 1000).toString().replace('.', ',') + ' l' : Math.round(z.v) + ' ml';
    if (z.u === 'wb') return z.v + ' wasbeurten';
    return z.v + (z.v === 1 ? ' stuk' : ' stuks');
  }

  /* ---------- wat de gebruiker typt: "2x melk 1l", "eieren 10", "koffie 500 gram" ---------- */
  // hele woordgroepen die anders heten in de winkel
  var PHRASE = [[/jus\s*d['’ ]?\s*orange/g, 'sinaasappelsap'], [/\bwc[\s-]*papier\b/g, 'toiletpapier'],
    [/\bspa\s+blauw\b/g, 'spa reine'], [/\bspa\s+rood\b/g, 'spa intense'], [/\bspa\s+groen\b/g, 'spa'], [/\bkoffie\s*pads\b/g, 'koffiepads'], [/\bthee\s*zakjes\b/g, 'thee'],
    [/\bpinda\s*kaas\b/g, 'pindakaas'], [/\bdiepvries\s*/g, ''], [/\bfrikandel(len)?\b/g, 'frikandellen'], [/\bpatat\b/g, 'friet']];
  function parseQuery(q) {
    var raw = String(q || '').trim();
    var low = raw.toLowerCase().replace(/½/g, '0,5').replace(/¼/g, '0,25').replace(/¾/g, '0,75');
    PHRASE.forEach(function (p) { low = low.replace(p[0], p[1]); });
    var qty = 1, size = null, s = ' ' + low + ' ';
    var m = s.match(/\s(\d+)\s*x\s/) || s.match(/\sx\s*(\d+)\s/);
    if (m) { qty = parseInt(m[1], 10) || 1; s = s.replace(m[0], ' '); }
    m = s.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilo|gram|gr|g|liter|ltr|lt|l|cl|ml|stuks|stuk|st|rollen|rol|wasbeurten)\b/);
    if (m) { var u = UNIT[m[2]]; size = { u: u[0], v: num(m[1]) * u[1] }; s = s.replace(m[0], ' '); }
    // los getal: vooraan = aantal ("2 melk"), achteraan = stuks ("eieren 10")
    m = s.match(/^\s*(\d+)\s+(?=\D)/);
    if (m && !size) { qty = parseInt(m[1], 10) || 1; s = s.replace(m[0], ' '); }
    m = s.match(/\s(\d+)\s*$/);
    if (m && !size) { size = { u: 'st', v: parseInt(m[1], 10) }; s = s.replace(m[0], ' '); }
    if (size && !(size.v > 0)) size = null;          // "melk 0l" → geen maat
    var toks = words(s).filter(function (w) { return !STOP[w] && !SIZEW[w] && (w.length > 1 || /\d/.test(w)); });
    toks = toks.map(function (w) { return ALIAS[w] || w; });
    // "verse melk": vers is geen woord in de naam, maar houdbaar wil je dan juist niet
    var avoid = [];
    if (toks.indexOf('vers') >= 0 || toks.indexOf('verse') >= 0) {
      toks = toks.filter(function (w) { return w !== 'vers' && w !== 'verse'; });
      avoid = ['houdbare', 'houdbaar', 'hb', 'uht', 'diepvries'];
    }
    return { raw: raw, qty: Math.max(1, Math.min(qty, 50)), size: size, toks: toks, avoid: avoid, key: toks.join(' ') + (size ? ' |' + size.u + size.v : '') + (avoid.length ? ' |vers' : '') };
  }
  // spreektaal → zoals het in de winkel heet
  var ALIAS = { pindakaasje: 'pindakaas', colaatje: 'cola', biertje: 'bier', wcpapier: 'wcpapier', wasmidel: 'wasmiddel',
    afwas: 'afwasmiddel', melkje: 'melk', eitje: 'ei', eieren: 'eieren', ah: 'ah', calve: 'calve' };
  var STOP = { de: 1, het: 1, een: 1, van: 1, met: 1, en: 1, voor: 1, pak: 1, pakje: 1, fles: 1, zak: 1, doos: 1, potje: 1, pot: 1 };

  /* Woordvormen die niet vanzelf kloppen. Fruit/groente in enkelvoud = meestal een smaakje
     ("yoghurt banaan"), dus enkelvoud zoekt het meervoud (de echte bananen). */
  var SYN = {
    banaan: ['bananen'], ei: ['eieren'], eitjes: ['eieren', 'eitjes'], appel: ['appels', 'appelen'], peer: ['peren'],
    aardappel: ['aardappelen', 'aardappels'], aardappels: ['aardappelen', 'aardappels'], tomaat: ['tomaten'], ui: ['uien'],
    wortel: ['wortels', 'wortelen', 'winterpeen'], wortels: ['wortels', 'wortelen'], peen: ['winterpeen', 'wortelen', 'peen'],
    citroen: ['citroenen'], sinaasappel: ['sinaasappels', 'sinaasappelen'], druif: ['druiven'], aardbei: ['aardbeien'],
    champignon: ['champignons'], paprika: ['paprika', 'paprikas'], komkommer: ['komkommer', 'komkommers'],
    mandarijn: ['mandarijnen'], avocado: ['avocado', 'avocados'], kiwi: ['kiwi', 'kiwis'], meloen: ['meloen'],
    wcpapier: ['toiletpapier', 'wcpapier'], wc: ['toiletpapier', 'wc'],
    bloem: ['bloem', 'tarwebloem', 'patentbloem'],
    kipdijen: ['kipdijen', 'kippendijen', 'kipdijfilet', 'kippendijfilet', 'dijfilet'], kippendijen: ['kipdijen', 'kippendijen', 'kipdijfilet', 'kippendijfilet'],
    keukenrol: ['keukenrol', 'keukenrollen', 'keukenpapier'], keukenpapier: ['keukenrol', 'keukenrollen', 'keukenpapier'],
    spekjes: ['spekjes', 'spekblokjes', 'spekreepjes'], spek: ['spek', 'spekblokjes', 'spekreepjes', 'ontbijtspek', 'buikspek'],
    afwastabletten: ['vaatwastabletten', 'vaatwastabs', 'afwastabletten'], zout: ['zout', 'zeezout', 'keukenzout', 'jodiumzout', 'tafelzout'],
    peper: ['peper', 'zwarte peper', 'peperkorrels'], theezakjes: ['thee'], water: ['water', 'mineraalwater', 'bronwater'],
    pasta: ['penne', 'fusilli', 'macaroni', 'spaghetti', 'farfalle', 'tagliatelle', 'pasta'], pinda: ['pindas', 'pinda'], noot: ['noten'], koekje: ['koekjes'], broodje: ['broodjes', 'bolletjes', 'bollen', 'broodje'],
    kip: ['kip', 'kipfilet', 'kippendijen', 'kippenpoten'], yoghurt: ['yoghurt', 'yogurt'], boter: ['boter', 'roomboter'],
    vaatwastabletten: ['vaatwastabletten', 'vaatwasmiddel', 'vaatwastabs', 'vaatwas'], luier: ['luiers'], zalm: ['zalm', 'zalmfilet']
  };

  function makeSet(a) { var o = {}; a.forEach(function (w) { o[w] = 1; }); return o; }

  /* Dingen die je bijna nooit bedoelt, tenzij je ze zelf noemt (kattenvoer bij "brood"!) */
  var BADSET = makeSet(['kat', 'katten', 'kattenvoer', 'kattensnack', 'kattenbrokken', 'kitten', 'hond', 'honden', 'hondenvoer',
    'hondensnack', 'puppy', 'dier', 'dieren', 'purina', 'whiskas', 'felix', 'sheba', 'pedigree', 'brokjes', 'brokken',
    'kattenbak', 'vogel', 'vogelvoer', 'konijn', 'knaagdier', 'cat', 'dog', 'opvolgmelk', 'zuigelingenvoeding', 'babyvoeding',
    'baby', 'maanden', 'olvarit', 'bonbebe', 'nutrilon', 'hero baby', 'reinigingsmelk', 'bodymilk', 'bodymelk', 'zonnebrand',
    'aftersun', 'shampoo', 'douchegel', 'deodorant', 'lippenbalsem', 'gevulde', 'kaars', 'kaarsen', 'geurkaars', 'speelgoed',
    'puzzel', 'servet', 'servetten', 'verspilmijniet', 'display', 'cadeau', 'cadeaubox', 'giftbox', 'mok',
    'gourmet', 'katreepjes', 'pets', 'delisticks', 'catisfactions', 'dreamies', 'kattenmelk', 'hondensnacks', 'torentje',
    'kattensnoepjes', 'hondenkoekjes', 'kauwstaaf', 'kauwsnack', 'vitakraft', 'pedigree', 'cesar', 'frolic', 'friskies',
    'ella', 'olvarit', 'hipp', 'kruidvat', 'conditioner', 'lotion', 'creme', 'bodylotion', 'handzeep', 'zeep', 'haarolie',
    'bodyolie', 'massage', 'parfum', 'wasverzachter', 'allesreiniger', 'allesreinigersdoekjes', 'luchtverfrisser',
    'reinigingsdoekjes', 'vaatwasmiddel', 'toiletreiniger', 'wc-eend', 'bleek', 'gedemineraliseerd', 'strijkwater',
    'bindtouw', 'touw', 'vlas', 'adventuros', 'treats', 'training', 'whimzees', 'dentastix', 'kaarsjes', 'waxinelichtjes', 'batterij', 'batterijen', 'lamp', 'led']);

  /* Andere soort product: "koffie wafels", "mix voor gehakt", "kaas chips". Telt ook aan het eind
     van een samenstelling (kruidenmix, appelsap). Mag wel als je het zelf typt. */
  var HEADS = ['chips', 'wafel', 'wafels', 'koek', 'koeken', 'koekjes', 'smaak', 'creamer', 'kwark', 'soep', 'saus', 'mix',
    'drink', 'sap', 'siroop', 'snoep', 'reep', 'repen', 'muesli', 'granola', 'knijpfruit', 'fruithapje', 'hapje', 'schotel',
    'maaltijd', 'pizza', 'choco', 'chocolade', 'toetje', 'dessert', 'tandpasta', 'spray', 'vlekverwijderaar', 'taart', 'cake',
    'salade', 'spread', 'pistache', 'bonen', 'poffertjes', 'bakmix', 'meel', 'cracker', 'crackers', 'beschuit', 'toast',
    'popcorn', 'lolly', 'kauwgom', 'olijven', 'bonbons', 'likeur', 'ijsje', 'roomijs', 'smoothie', 'milkshake', 'thee',
    'dressing', 'marinade', 'kruiden', 'kruidenmix', 'bouillon', 'jam', 'pasta', 'noodles', 'rijstwafels', 'bar', 'bars',
    'gebak', 'tompouce', 'muffin', 'muffins', 'donut', 'chocomel', 'zuivelspread', 'tapenade', 'hummus', 'pesto', 'mousse',
    'pudding', 'vla', 'ijs', 'sorbet', 'snack', 'snacks', 'krokantje', 'stroopwafels', 'soepgroente', 'roerbakgroente',
    'shuttles', 'shuttels', 'biscuits', 'biscuit', 'zoutjes', 'stengels', 'custardcakes', 'cakes', 'spritsen', 'sprits',
    'bladerdeeg', 'deeg', 'speculaas', 'speculoos', 'stoof', 'stoofpot', 'stoofpotje', 'carbonara', 'bolognese',
    'pomodoro', 'boursin', 'eats', 'spinazie', 'cordon', 'nuggets', 'kroket', 'kroketten', 'loempia', 'wraps', 'tosti',
    'cordonbleu', 'cordonbleus', 'kano', 'kanos', 'carrees', 'carre', 'cakejes', 'croissant', 'croissants', 'grillworst', 'worst',
    'crunchers', 'kaasrolletjes', 'rolletjes', 'yoghurt', 'roomyoghurt', 'tortelini', 'tortellini', 'ravioli', 'croqui',
    'salami', 'picco', 'cornets', 'cornet', 'soesjes', 'taartjes', 'gebakjes', 'smeerkaas', 'filet', 'americain', 'pate',
    'fuet', 'jubes', 'salmiak', 'zwartwitjes', 'pepsels', 'rondos', 'partjes', 'venco', 'klene', 'katjes', 'haribo', 'tony',
    'sticks', 'tonic', 'reepjes', 'visreepjes', 'pretzels', 'pretzel', 'karamel', 'dropmix', 'roerbak', 'kokosbrood',
    'scrocchi', 'goudkuipje', 'doritos', 'lays', 'lay', 'croky', 'tuc', 'pringles', 'cheetos', 'smiths', 'bolletje',
    'verkade', 'handgebrand', 'kettle', 'epixs', 'kronkels', 'hamka', 'tyrrells', 'croutons', 'confiture', 'vlaaifruit', 'vlaai',
    'spa', 'o2', 'sint', 'shot', 'shots', 'waterijsjes', 'ijsjes', 'naanbrood', 'naan', 'zuurkool', 'tonight', 'topping',
    'groentetopping', 'stamppot', 'ice', 'icecream', 'cream', 'sangria', 'wijn', 'sal', 'nougatine', 'stem', 'crushed', 'baguette', 'baguettes', 'focaccia', 'ciabatta', 'pepernoten', 'kruidnoten', 'chocoladeletter', 'poeder', 'kindly', 'poke', 'bowl', 'airwick', 'navul', 'toiletblok', 'ambi', 'sandwich', 'sandwiches', 'tosti', 'nootjes', 'krakelingen', 'krakeling', 'toffee', 'toffees', 'stroop', 'chocolonely', 'bonbon', 'koekje', 'drop', 'spaghetti', 'macaroni', 'penne', 'fusilli', 'farfalle', 'tagliatelle', 'lasagne'];
  var HEADSET = makeSet(HEADS);
  /* Varianten die je niet bedoelt als je ze niet noemt (vallen terug als er niets anders is) */
  var VARIANT = makeSet(['light', 'zero', 'cherry', 'lactosevrij', 'lactose', 'glutenvrij', 'suikervrij', 'decaf', 'cafeinevrij',
    'plantaardig', 'plantaardige', 'vega', 'vegan', 'vegetarisch', 'vegetarische', 'vochtig', 'vochtige', 'junior', 'kinder',
    'kids', 'mini', 'minis', 'proteine', 'protein', 'keto', 'navulling', 'navul', 'reisverpakking', 'sample', 'proefverpakking',
    'gekookte', 'gekleurde', 'cappuccino', 'latte', 'instant', 'aardbei', 'vanille', 'perzik', 'framboos', 'bosvruchten',
    'stracciatella', 'kers', 'mango', 'turkse', 'actie', 'gesuikerde', 'gedroogde', 'gekonfijte', 'koolhydraatarm', 'eiwitrijk', 'glutenvrije', 'alcoholvrij', 'alcoholvrije',
    '0', 'decafe', 'vivera', 'plant', 'eiwit', 'electrolyte', 'vitamin', 'sugarfree', 'suikervrije', 'edition', 'twist']);
  /* "zonder suiker", "0% vet", "geen zout": dan is het juist NIET het product */
  var NEG = makeSet(['zonder', 'geen', 'minder', 'weinig', 'min', '0', 'nul']);
  /* Na deze woorden komt een bijzaak: "mix voor gehakt", "kipfilet in olijfolie", "pasta met kaas" */
  var PREP = makeSet(['voor', 'met', 'in', 'op', 'uit', 'zonder', 'geen', 'met', 'en', 'of', 'a', 'la', 'al']);

  // samenstellingen die op een gewoon woord eindigen maar iets heel anders zijn
  var FALSE_HEAD = makeSet(['knackebrood', 'paasbrood', 'kerstbrood', 'suikerbrood', 'bananenbrood', 'reinigingsmelk',
    'bodymelk', 'zonnemelk', 'kokosmelk', 'amandelmelk', 'havermelk', 'sojamelk', 'rijstmelk', 'chocolademelk',
    'karnemelk', 'koffiemelk', 'koffiecreamer', 'tandpasta', 'kindertandpasta', 'sinaasappel', 'sinaasappels',
    'sinaasappelen', 'theelichtjes', 'kokosolie', 'babyolie', 'massageolie', 'lijnzaadolie', 'kipkerrie', 'kaasstengels',
    'eierkoeken', 'paaseieren', 'chocolade-eieren', 'boterkoek', 'pindakaas', 'kruidenboter', 'knoflookboter',
    'cacaoboter', 'sheaboter', 'kokosboter', 'rijstwafels', 'rijstazijn', 'sinaasappelsap', 'sinaasappelsappen', 'kruidnootjes']);
  // woorden die je niet in het meervoud wilt vinden (bloemen = bloemetjes, vlas ≠ vla)
  // en niet als einde van een samenstelling (zonnebloem, kersenbloem, toiletwater)
  var NOCOMPOUND = makeSet(['bloem', 'zout', 'peper', 'water', 'olie', 'ham', 'jam', 'thee', 'vla']);
  var NOPLURAL = makeSet(['bloem', 'vla', 'ham', 'jam', 'ei', 'ui', 'thee', 'olie', 'zout', 'peper', 'rum', 'gin', 'wijn']);

  /* hoe goed past één zoekwoord: 2 = precies het woord, 1 = einde van een samenstelling, 0 = niet.
     Geeft ook de positie terug, zodat we zien wat ervoor staat. */
  function tokenHit(tok, ws) {
    var forms = SYN[tok] || [tok], best = null;
    for (var f = 0; f < forms.length; f++) {
      var t = forms[f];
      if (t.indexOf(' ') > 0) {   // woordgroep, bv. "zwarte peper"
        var tw = t.split(' ');
        for (var g = 0; g + tw.length <= ws.length; g++) {
          var okg = true;
          for (var h = 0; h < tw.length; h++) if (ws[g + h] !== tw[h]) { okg = false; break; }
          if (okg && (!best || best.sc < 2)) best = { sc: 2, i: g + tw.length - 1 };
        }
        continue;
      }
      for (var i = 0; i < ws.length; i++) {
        var w = ws[i], sc = 0;
        if (w === t || (!NOPLURAL[t] && t.length >= 3 && (w === t + 's' || w === t + 'en' || w === t + 'n'))) sc = 2;
        else if (t.length >= 4 && !NOCOMPOUND[t] && w.length > t.length + 2 && !FALSE_HEAD[w] &&
            (w.slice(-t.length) === t || w.slice(-t.length - 2) === t + 'en' || w.slice(-t.length - 1) === t + 's')) sc = 1;
        else if (t.length >= 7 && i + 1 < ws.length && (w + ws[i + 1] === t || w + ws[i + 1] === t + 'en')) sc = 2; // "volkoren brood"
        if (sc && (!best || sc > best.sc)) best = { sc: sc, i: i };
      }
    }
    return best;
  }

  /* 0 = past niet; anders een score (hoger = beter). variant = er staat een variant in die je niet noemde. */
  function productMatches(q, p) {
    var ws = p._w || (p._w = words(p.n));
    var qset = q._set;
    if (!qset) {   // de zoekwoorden plus hun vormen (pasta → spaghetti, macaroni …) mogen altijd
      var all = q.toks.slice();
      q.toks.forEach(function (t) { if (SYN[t]) all = all.concat(SYN[t]); });
      qset = q._set = makeSet(all);
    }
    var score = 0, first = 99;
    for (var i = 0; i < q.toks.length; i++) {
      var h = tokenHit(q.toks[i], ws);
      if (!h) return 0;
      // "zonder suiker", "0% vet": juist niet
      if (h.i > 0 && NEG[ws[h.i - 1]] && !qset[ws[h.i - 1]]) return 0;
      if (h.i < first) first = h.i;
      score += h.sc;
    }
    // zoekwoord pas ná "voor/met/in…": bijzaak ("mix voor gehakt", "pasta met kaas")
    for (var k = 0; k < first; k++) if (PREP[ws[k]] && !qset[ws[k]]) return 0;
    var variant = 0;
    for (var j = 0; j < ws.length; j++) {
      var w = ws[j];
      if (qset[w]) continue;
      if (BADSET[w]) return 0;
      if (/^\d{1,2}m$/.test(w) || w.indexOf('katten') === 0 || w.indexOf('honden') === 0) return 0;  // babyvoeding "7m+", dierenvoer
      if (HEADSET[w]) return 0;
      if (w.length >= 7) {
        for (var hh = 0; hh < HEADS.length; hh++) {
          var hd = HEADS[hh];
          if (hd.length >= 4 && w.length > hd.length && w.slice(-hd.length) === hd && !qset[hd]) {
            // het zoekwoord zelf mag de samenstelling zijn (zoek "appelsap" → appelsap)
            var own = false;
            for (var t2 = 0; t2 < q.toks.length; t2++) if (w.indexOf(q.toks[t2]) >= 0 && q.toks[t2].length > hd.length) own = true;
            if (!own) return 0;
          }
        }
      }
      if (VARIANT[w]) variant = 1;
      if (q.avoid && q.avoid.indexOf(w) >= 0) variant = 1;
    }
    // "doperwten en wortelen", "rijst met groente": een mengsel, liever het pure product
    for (var t3 = 0; t3 < q.toks.length; t3++) {
      var h3 = tokenHit(q.toks[t3], ws);
      if (h3 && h3.i + 1 < ws.length && (ws[h3.i + 1] === 'en' || ws[h3.i + 1] === 'met') && !qset[ws[h3.i + 1]]) variant = 1;
    }
    // korte namen zijn meestal het "gewone" product
    return { sc: score, v: variant, extra: ws.length - q.toks.length };
  }

  function sizeOf(p) {
    if (p._z === undefined) p._z = parseSize(p.s) || parseSize(p.n);
    return p._z;
  }

  /* Woorden die in heel veel producten van één keten staan zijn merknamen (ah, jumbo, g'woon, 1 de beste…) */
  function houseWords(chain) {
    if (chain._house) return chain._house;
    var cnt = {}, n = chain.d.length || 1;
    chain.d.forEach(function (p) {
      var ws = p._w || (p._w = words(p.n)), seen = {};
      ws.forEach(function (w) { if (!seen[w]) { seen[w] = 1; cnt[w] = (cnt[w] || 0) + 1; } });
    });
    var h = {};
    Object.keys(cnt).forEach(function (w) { if (cnt[w] / n > 0.02) h[w] = 1; });
    chain._house = h;
    return h;
  }
  var SIZEW = makeSet(['g', 'gr', 'gram', 'kg', 'kilo', 'l', 'liter', 'ml', 'cl', 'st', 'stuk', 'stuks', 'per', 'x', 'ca', 'pak', 'zak',
    'fles', 'pot', 'blik', 'doos', 'rol', 'rollen', 'los', 'verpakt', 'stk', 'lt']);

  /* Alle passende producten per keten, gesorteerd op prijs per kilo/liter/stuk */
  function candidates(q, chain) {
    var out = [];
    if (!q.toks.length) return out;
    var list = chain.d;
    // snelle voorselectie: elk zoekwoord (of een vorm ervan) moet ergens in de naam staan
    var need = q.toks.map(function (t) { return (SYN[t] || [t]).map(function (f) { return f.replace(/ /g, ''); }); });
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!(p.p > 0)) continue;
      var j = p._j;
      if (j === undefined) { if (!p._w) p._w = words(p.n); j = p._j = p._w.join(''); }
      var ok = true;
      for (var a = 0; a < need.length && ok; a++) {
        var any = false;
        for (var b = 0; b < need[a].length; b++) if (j.indexOf(need[a][b]) >= 0) { any = true; break; }
        ok = any;
      }
      if (!ok) continue;
      var m = productMatches(q, p);
      if (m) out.push({ p: p, sc: m.sc, v: m.v, x: m.extra, z: sizeOf(p), ch: chain });
    }
    return out;
  }

  // De "normale" verpakking: de maat die het vaakst voorkomt (melk → 1 liter, koffie → 500 g)
  function typicalSize(all) {
    var cnt = {};
    all.forEach(function (c) {
      if (!c.z) return;
      var k = c.z.u + ':' + (Math.round(c.z.v * 100) / 100);
      cnt[k] = (cnt[k] || 0) + 1;
    });
    var best = null, bn = 0;
    Object.keys(cnt).forEach(function (k) { if (cnt[k] > bn) { bn = cnt[k]; best = k; } });
    if (!best) return null;
    var parts = best.split(':');
    return { u: parts[0], v: parseFloat(parts[1]) };
  }

  function unitPrice(c) { return c.z && c.z.v > 0 ? c.p.p / c.z.v : null; }

  /* Prijs om eerlijk te vergelijken: bij een andere verpakking omgerekend naar de normale maat */
  function cmpPrice(c, target) {
    if (target && c.z && c.z.u === target.u && c.z.v > 0) {
      var r = c.z.v / target.v;
      if (r < 0.85 || r > 1.15) return c.p.p / r;
    }
    return c.p.p;
  }

  /* Kies per winkel: eerst de normale maat (±15%), anders een maat in de buurt (½× tot 2×), omgerekend. */
  function pick(cands, target, strict) {
    var plain = cands.filter(function (c) { return !c.v; });
    var pool = plain.length ? plain : cands;     // varianten (light, lactosevrij…) alleen als er niets anders is
    var maxSc = 0; pool.forEach(function (c) { if (c.sc > maxSc) maxSc = c.sc; });
    pool = pool.filter(function (c) { return c.sc === maxSc; }); // precies het woord gaat voor een samenstelling
    function within(c, lo, hi) {
      if (!target) return true;
      if (!c.z || c.z.u !== target.u) return false;
      var r = c.z.v / target.v; return r >= lo && r <= hi;
    }
    // aparte dingen eruit als er genoeg gewone keuze is
    var maxTyp = 0; pool.forEach(function (c) { if ((c.typ || 0) > maxTyp) maxTyp = c.typ || 0; });
    if (maxTyp >= 0.3) pool = pool.filter(function (c) { return (c.typ || 0) >= Math.min(0.3, maxTyp); });
    var tier = pool.filter(function (c) { return within(c, 0.85, 1.15); }), other = false;
    if (!tier.length && !strict) { tier = pool.filter(function (c) { return within(c, 0.5, 2.01); }); other = true; }
    if (!tier.length && !strict) {
      // geen vergelijkbare maat in deze winkel: dan het goedkoopste dat past, met een vlaggetje.
      // Wel binnen 3× groter/kleiner (een zakje kerrie van 40 g is geen pot saus van 520 g);
      // een te klein pakje wordt verderop weggefilterd ("brood 135 g" naast "1 heel brood" is oneerlijk).
      tier = pool.filter(function (c) {
        if (!target || !c.z || c.z.u !== target.u) return true;
        var r = c.z.v / target.v; return r >= 0.33 && r <= 3.01;
      }); other = true;
      if (!tier.length) return [];
      tier.forEach(function (c) { c.cmp = cmpPrice(c, target); c.other = !!target; });
      tier.sort(function (a, b) { return (a.cmp - b.cmp) || (a.x - b.x); });
      return tier;
    }
    if (!tier.length) return [];
    tier.forEach(function (c) { c.cmp = cmpPrice(c, target); c.other = other && !!target; });
    tier.sort(function (a, b) {
      if (Math.abs(a.cmp - b.cmp) > 0.005) return a.cmp - b.cmp;
      return a.x - b.x;
    });
    return tier;
  }

  // Alles wat past, voor "kies zelf": goedkoopste (omgerekend) eerst, alle maten
  function allAlts(cands, target) {
    var list = cands.slice();
    list.forEach(function (c) { c.cmp = cmpPrice(c, target); });
    list.sort(function (a, b) { return (a.v - b.v) || (b.sc - a.sc) || (a.cmp - b.cmp); });
    return list.slice(0, 25);
  }

  /* Eén boodschap zoeken bij alle ketens.
     chains = [{n,c,d,u}], chosen = {chainName: productNaam} (zelf gekozen product) */
  // Niets gevonden met álle woorden ("kipfilet beleg")? Dan één woord weglaten: de keuze die
  // in de meeste winkels iets oplevert wint (bij gelijkspel het laatst getypte woord weg).
  function findItem(q, chains, chosen) {
    var r = findItem0(q, chains, chosen);
    if (Object.keys(r.stores).length || q.toks.length < 2) return r;
    var best = null;
    for (var i = q.toks.length - 1; i >= 0; i--) {
      var q2 = {}; for (var k in q) if (q.hasOwnProperty(k) && k !== '_set') q2[k] = q[k];
      q2.toks = q.toks.filter(function (t, j) { return j !== i; });
      var r2 = findItem0(q2, chains, chosen);
      var n = Object.keys(r2.stores).length;
      if (n && (!best || n > best.n)) best = { n: n, r: r2, drop: q.toks[i] };
    }
    if (!best) return r;
    best.r.q = q;
    best.r.dropped = [best.drop];
    return best.r;
  }
  function findItem0(q, chains, chosen) {
    var per = {}, all = [];
    chains.forEach(function (ch) { var c = candidates(q, ch); per[ch.n] = c; all = all.concat(c); });
    // Hoe "gewoon" is een product? Een woord dat bij veel ketens in de treffers staat is normaal
    // (roomboter, ongezouten); een woord dat maar bij één keten voorkomt is iets aparts (krakelingen, chipito).
    var df = {}, nCh = 0;
    chains.forEach(function (ch) {
      if (!per[ch.n].length) return;
      nCh++;
      var seen = {}, house = houseWords(ch);
      per[ch.n].forEach(function (c) { c.p._w.forEach(function (w) { if (!house[w]) seen[w] = 1; }); });
      Object.keys(seen).forEach(function (w) { df[w] = (df[w] || 0) + 1; });
    });
    // Alleen de woorden NA het zoekwoord tellen: daarvoor staat meestal het merk (De Zaanse Hoeve, Kanis & Gunnink),
    // daarna staat wat voor soort het is ("roomboter krakelingen", "kipfilet sweet chili").
    all.forEach(function (c) {
      var house = houseWords(c.ch), qs = q._set || {}, mn = 1, last = -1;
      c.p._w.forEach(function (w, i) {
        for (var t = 0; t < q.toks.length; t++) {
          var tk = q.toks[t];
          if (qs[w] || w.slice(-tk.length) === tk || w === tk + 's' || w === tk + 'en') { last = i; break; }
        }
      });
      c.p._w.forEach(function (w, i) {
        if (i <= last) return;
        if (qs[w] || house[w] || SIZEW[w] || /\d/.test(w) || w.length < 3) return;
        var f = nCh ? (df[w] || 0) / nCh : 1;
        if (f < mn) mn = f;
      });
      c.typ = mn;
    });
    var plainAll = all.filter(function (c) { return !c.v; });
    var target = q.size || typicalSize(plainAll.length ? plainAll : all);
    var res = { q: q, target: target, stores: {} };
    var lists = {}, normal = [];
    chains.forEach(function (ch) {
      if (!per[ch.n].length) return;
      var l = pick(per[ch.n], target, !!q.size);
      if (l.length) { lists[ch.n] = l; if (!l[0].other) normal.push(l[0].cmp); }
    });
    normal.sort(function (a, b) { return a - b; });
    var median = normal.length ? normal[Math.floor(normal.length / 2)] : 0;
    chains.forEach(function (ch) {
      var cands = per[ch.n];
      if (!cands.length) return;
      var mine = chosen && chosen[ch.n];
      var sel = null, own = false;
      if (mine) {
        for (var i = 0; i < cands.length; i++) if (cands[i].p.n === mine) { sel = cands[i]; own = true; break; }
        if (sel) { sel.cmp = cmpPrice(sel, target); sel.other = !!(target && (!sel.z || sel.z.u !== target.u || Math.abs(sel.z.v / target.v - 1) > 0.15)); }
      }
      if (!sel) {
        var list = lists[ch.n];
        if (!list) return;
        sel = list[0];
        // andere soort verpakking: niet een piepklein pakje laten "winnen"
        if (sel.other && median) {
          sel = null;
          for (var k = 0; k < list.length; k++) if (list[k].cmp >= median * 0.35) { sel = list[k]; break; }
          if (!sel) return;
        }
      }
      res.stores[ch.n] = {
        sel: sel, alts: allAlts(cands, target), own: own,
        price: sel.p.p * q.qty,        // wat je betaalt
        cmp: sel.cmp * q.qty,          // om te vergelijken (omgerekend als de maat anders is)
        other: !!sel.other
      };
    });
    return res;
  }

  /* ---------- goedkoopste plan: 1, 2 of 3 winkels ---------- */
  function combos(arr, k) {
    var out = [];
    (function go(start, cur) {
      if (cur.length === k) { out.push(cur.slice()); return; }
      for (var i = start; i < arr.length; i++) { cur.push(arr[i]); go(i + 1, cur); cur.pop(); }
    })(0, []);
    return out;
  }
  function planFor(items, set) {
    var total = 0, missing = [], assign = [];
    items.forEach(function (it, idx) {
      var best = null;
      set.forEach(function (s) {
        var st = it.stores[s];
        if (st && (best === null || st.cmp < it.stores[best].cmp)) best = s;
      });
      if (best === null) missing.push(idx); else { total += it.stores[best].cmp; assign.push([idx, best]); }
    });
    return { stores: set, total: total, missing: missing, assign: assign };
  }
  function bestPlans(items, chainNames, maxStores) {
    var plans = {};
    for (var k = 1; k <= Math.min(maxStores || 3, chainNames.length); k++) {
      var best = null;
      combos(chainNames, k).forEach(function (set) {
        var p = planFor(items, set);
        // een winkel die niets bijdraagt telt niet mee
        var used = {}; p.assign.forEach(function (a) { used[a[1]] = 1; });
        if (Object.keys(used).length < k) return;
        if (!best || p.missing.length < best.missing.length ||
            (p.missing.length === best.missing.length && p.total < best.total - 0.001)) best = p;
      });
      if (best) plans[k] = best;
    }
    return plans;
  }
  function perStore(items, chainNames) {
    return chainNames.map(function (n) {
      var p = planFor(items, [n]);
      return { n: n, total: p.total, missing: p.missing.length };
    }).sort(function (a, b) { return a.missing - b.missing || a.total - b.total; });
  }

  // dierenvoer, verzorging, schoonmaak, babyvoeding… (voor de actielijst)
  function isBad(name) {
    var ws = words(name);
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      if (BADSET[w] || /^\d{1,2}m$/.test(w) || w.indexOf('katten') === 0 || w.indexOf('honden') === 0) return true;
    }
    return false;
  }

  root.BM = {
    isBad: isBad,
    norm: norm, words: words, parseSize: parseSize, sizeLabel: sizeLabel, parseQuery: parseQuery,
    findItem: findItem, bestPlans: bestPlans, perStore: perStore, unitPrice: unitPrice
  };
  if (typeof module !== 'undefined') module.exports = root.BM;
})(typeof window !== 'undefined' ? window : globalThis);
