/* CHARTMAN: extra bedrijfscijfers op het tabblad Overzicht (zoals TradingView):
 * Winst per aandeel per jaar, Waardering, Schattingen, Balans, Kasstroom en Dividendgeschiedenis.
 * Bronnen (gratis, dezelfde als de rest van de app): Yahoo fundamentals-timeseries, quoteSummary (earningsTrend)
 * en v8/chart met dividenden. Alleen tonen, geen advies.
 */
'use strict';

const FUND = {}; // cache per symbool
const TS_TYPES = ['TotalAssets', 'TotalLiabilitiesNetMinorityInterest', 'StockholdersEquity', 'CashAndCashEquivalents', 'TotalDebt',
  'OperatingCashFlow', 'CapitalExpenditure', 'FreeCashFlow', 'DilutedEPS', 'TotalRevenue', 'NetIncome'];

async function fundLoad(k) {
  const c = FUND[k];
  if (c && Date.now() - c.at < 6 * 3600e3) return c;
  const s = sym(k), out = { at: Date.now(), annual: {}, quarterly: {}, divs: [] };
  const types = TS_TYPES.flatMap(t => ['annual' + t, 'quarterly' + t]).join(',');
  const now = Math.floor(Date.now() / 1000);
  try {
    const j = await getJSON(`${YH}/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(s)}?symbol=${encodeURIComponent(s)}&type=${types}&period1=1420070400&period2=${now}`);
    for (const r of (j.timeseries && j.timeseries.result) || []) {
      const name = r.meta && r.meta.type && r.meta.type[0]; if (!name || !r[name]) continue;
      const per = name.startsWith('annual') ? 'annual' : 'quarterly', t = name.replace(/^(annual|quarterly)/, '');
      out[per][t] = r[name].filter(Boolean).map(x => ({ d: x.asOfDate, v: x.reportedValue && x.reportedValue.raw })).filter(x => x.v != null);
    }
  } catch (e) {}
  try {
    const j = await getJSON(`${YH}/v8/finance/chart/${encodeURIComponent(s)}?interval=1mo&range=10y&events=div`);
    const dv = (j.chart.result[0].events || {}).dividends || {};
    out.divs = Object.values(dv).map(x => ({ t: x.date * 1000, a: x.amount })).sort((a, b) => b.t - a.t);
  } catch (e) {}
  return (FUND[k] = out);
}

/* ---------------------------------------------------------------- grafiek: staafjes (+ lijn), ook negatief */
function barSvg(labels, series, opts = {}) {
  const n = labels.length; if (!n) return '<div class="empty">Geen data</div>';
  const W = 320, H = 190, L = 8, Rr = 48, T = 10, B = 40, cw = W - L - Rr, ch = H - T - B;
  const all = series.flatMap(s => s.values).filter(v => v != null);
  if (!all.length) return '<div class="empty">Geen data</div>';
  let mx = Math.max(0, ...all), mn = Math.min(0, ...all); if (mx === mn) mx = mn + 1;
  // mooie ronde stappen op de as (zoals 0 / 50 / 100 in plaats van 162,50)
  const raw = (mx - mn) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
  const tick = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
  mx = Math.ceil(mx / tick - 1e-9) * tick; mn = Math.floor(mn / tick + 1e-9) * tick;
  const nT = Math.round((mx - mn) / tick);
  const y = v => T + (mx - v) / (mx - mn) * ch, step = cw / n;
  const bars = series.filter(s => s.type !== 'line' && s.type !== 'dot'), bw = Math.min(14, step / (bars.length + 1.2));
  const lab = v => opts.money === false ? fmt(v, 2) : big(v).replace(/<[^>]+>/g, '');
  let s = `<svg viewBox="0 0 ${W} ${H}" class="fin">`;
  for (let i = 0; i <= nT; i++) { const v = mx - tick * i, yy = y(v); s += `<line x1="${L}" x2="${L + cw}" y1="${yy}" y2="${yy}" stroke="#2a2e39"/><text x="${W - 2}" y="${yy + 4}" text-anchor="end" class="ax">${lab(v)}</text>`; }
  if (mn < 0) s += `<line x1="${L}" x2="${L + cw}" y1="${y(0)}" y2="${y(0)}" stroke="#787b86"/>`;
  labels.forEach((lb, i) => {
    const cx = L + step * i + step / 2;
    bars.forEach((se, j) => {
      const v = se.values[i]; if (v == null) return;
      const x = cx - (bars.length * bw) / 2 + j * bw + 0.5, y0 = y(Math.max(0, v)), hh = Math.abs(y(v) - y(0));
      s += `<rect x="${x}" y="${y0}" width="${bw - 1}" height="${Math.max(1, hh)}" fill="${se.color}" rx="1"/>`;
    });
    s += `<text x="${cx}" y="${H - 22}" text-anchor="middle" class="ax">${esc(lb)}</text>`;
  });
  series.filter(se => se.type === 'line').forEach(se => {
    const pts = labels.map((_, i) => se.values[i] == null ? null : [L + step * i + step / 2, y(se.values[i])]).filter(Boolean);
    if (pts.length > 1) s += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${se.color}" stroke-width="2"/>`;
    pts.forEach(p => s += `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="#131722" stroke="${se.color}" stroke-width="2"/>`);
  });
  series.filter(se => se.type === 'dot').forEach(se => labels.forEach((_, i) => {
    const v = se.values[i]; if (v == null) return;
    const cx = L + step * i + step / 2;
    s += se.hollow ? `<circle cx="${cx}" cy="${y(v)}" r="9" fill="none" stroke="${se.color}" stroke-width="1.5"/>` : `<circle cx="${cx}" cy="${y(v)}" r="${se.r || 9}" fill="${se.color}"/>`;
  }));
  let lx = 10; series.forEach(se => { s += `<rect x="${lx}" y="${H - 11}" width="9" height="9" rx="${se.type === 'dot' ? 5 : 2}" fill="${se.hollow ? 'none' : se.color}" stroke="${se.color}"/><text x="${lx + 13}" y="${H - 3}" class="ax">${esc(se.name)}</text>`; lx += 22 + se.name.length * 6.2; });
  return s + '</svg>';
}
const yr = d => String(d).slice(0, 4);
const qlab = d => { const m = +String(d).slice(5, 7); return 'Q' + Math.ceil(m / 3) + " '" + String(d).slice(2, 4); };
function pick(F, per, types, max) { // gezamenlijke datums, laatste `max`
  const dates = [...new Set(types.flatMap(t => (F[per][t] || []).map(x => x.d)))].sort().slice(-max);
  return { dates, get: t => dates.map(d => { const x = (F[per][t] || []).find(z => z.d === d); return x ? x.v : null; }) };
}
function segCard(id, title, render, note) {
  return `<div class="card"><div class="card-t">${title}</div><div class="seg" data-fseg="${id}"><button data-p="annual" class="on">Jaarlijks</button><button data-p="quarterly">Per kwartaal</button></div><div id="f-${id}">${render('annual')}</div>${note ? `<div class="note" style="padding:4px 0 0">${note}</div>` : ''}</div>`;
}

/* ---------------------------------------------------------------- kaarten */
async function renderFund(k, s) {
  const box = document.getElementById('d-fund'); if (!box) return;
  const F = await fundLoad(k).catch(() => null);
  if (typeof DET === 'undefined' || DET.key !== k || !document.getElementById('d-fund')) return;
  s = s || {};
  const sd = s.summaryDetail || {}, ks = s.defaultKeyStatistics || {}, fd = s.financialData || {}, pr = s.price || {}, et = (s.earningsTrend || {}).trend || [], ce = s.calendarEvents || {};
  const cur = rv(pr.currency) || pr.currency || 'USD';
  const trend = p => et.find(t => t.period === p) || null;
  let h = '';
  const renders = {};

  // Winst per aandeel (EPS) per jaar + verwachting dit jaar
  if (F && (F.annual.DilutedEPS || []).length) {
    renders.eps = per => {
      const { dates, get } = pick(F, per, ['DilutedEPS'], per === 'annual' ? 4 : 6);
      const labels = dates.map(per === 'annual' ? yr : qlab), act = get('DilutedEPS'), est = act.map(() => null);
      const t0 = trend(per === 'annual' ? '0y' : '0q'), ev = t0 && rv(t0.earningsEstimate && t0.earningsEstimate.avg);
      if (ev != null) { labels.push((per === 'annual' ? yr(t0.endDate) : qlab(t0.endDate)) + ' V'); act.push(null); est.push(ev); }
      return barSvg(labels, [{ name: 'Werkelijk', color: '#26a69a', values: act, type: 'dot' }, { name: 'Verwachting', color: '#787b86', values: est, type: 'dot', hollow: true }], { money: false });
    };
    const nd = ce.earnings && ce.earnings.earningsDate && ce.earnings.earningsDate[0] ? rv(ce.earnings.earningsDate[0]) : null;
    h += segCard('eps', 'Winst per aandeel (EPS)', renders.eps, `In ${cur} per aandeel.${nd ? ' Volgende cijfers: ' + dateTxt(nd) + '.' : ''} V = verwachting van analisten.`);
  }

  // Waardering
  const mc = rv(sd.marketCap) || rv(pr.marketCap), rev = rv(fd.totalRevenue), ni = rv(ks.netIncomeToCommon);
  if (mc) {
    const r = (a, b) => a > 0 && b > 0 ? a / b : null;
    const x = v => v == null || !isFinite(v) ? '—' : fmt(v, 2) + 'x';
    const W = 300, R = 52, C = 2 * Math.PI * R, revR = rev ? Math.min(1, rev / mc) : 0, niR = ni > 0 ? Math.min(1, ni / mc) : 0;
    const ring = `<svg viewBox="0 0 ${W} 170" class="donut"><circle cx="150" cy="80" r="${R}" stroke="#2a2e39" stroke-width="22" fill="none"/>
      <circle cx="150" cy="80" r="${R}" stroke="#2962ff" stroke-width="22" fill="none" stroke-dasharray="${(revR * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 150 80)"/>
      <circle cx="150" cy="80" r="${R}" stroke="#4dd0e1" stroke-width="22" fill="none" stroke-dasharray="${(niR * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 150 80)"/>
      <text x="150" y="87" text-anchor="middle" class="dv">${big(mc).replace(/<[^>]+>/g, '')}</text>
      <rect x="30" y="152" width="9" height="9" rx="5" fill="#2a2e39"/><text x="43" y="161" class="gl">Beurswaarde</text>
      <rect x="125" y="152" width="9" height="9" rx="5" fill="#4dd0e1"/><text x="138" y="161" class="gl">Nettowinst</text>
      <rect x="213" y="152" width="9" height="9" rx="5" fill="#2962ff"/><text x="226" y="161" class="gl">Omzet</text></svg>`;
    h += card('Waardering', ring + rows([
      ['Koers/winst (K/W, TTM)', x(rv(sd.trailingPE))],
      ['Verwachte K/W', x(rv(sd.forwardPE) || rv(ks.forwardPE))],
      ['Koers/omzet (K/O)', x(rv(sd.priceToSalesTrailing12Months) || r(mc, rev))],
      ['Koers/boekwaarde (K/B)', x(rv(ks.priceToBook))],
      ['Bedrijfswaarde/EBITDA', x(rv(ks.enterpriseToEbitda))],
      ['PEG', x(rv(ks.pegRatio))],
    ]));
  }

  // Schattingen omzet (analisten): werkelijk + gemiddeld/hoog/laag
  const y0 = trend('0y'), y1 = trend('+1y');
  if (F && (y0 || y1) && (F.annual.TotalRevenue || []).length) {
    const { dates, get } = pick(F, 'annual', ['TotalRevenue'], 3);
    const labels = dates.map(yr), act = get('TotalRevenue'), avg = act.map(() => null), hi = act.map(() => null), lo = act.map(() => null);
    if (act.length) avg[act.length - 1] = act[act.length - 1];
    [y0, y1].filter(Boolean).forEach(t => { const re = t.revenueEstimate || {}; if (rv(re.avg) == null) return; labels.push(yr(t.endDate) + ' V'); act.push(null); avg.push(rv(re.avg)); hi.push(rv(re.high)); lo.push(rv(re.low)); });
    h += card('Schattingen omzet', barSvg(labels, [
      { name: 'Werkelijk', color: '#2962ff', values: act, type: 'line' }, { name: 'Gemiddeld', color: '#ff9800', values: avg, type: 'line' },
      { name: 'Hoog', color: '#26a69a', values: hi, type: 'dot', r: 4 }, { name: 'Laag', color: '#f23645', values: lo, type: 'dot', r: 4 },
    ]) + `<div class="note" style="padding:4px 0 0">V = verwachting van analisten (${cur}). Geen advies.</div>`);
  }

  // Balans
  if (F && (F.annual.TotalAssets || []).length) {
    renders.bal = per => { const { dates, get } = pick(F, per, ['TotalAssets', 'TotalLiabilitiesNetMinorityInterest'], 5);
      return barSvg(dates.map(per === 'annual' ? yr : qlab), [{ name: 'Bezittingen', color: '#9575cd', values: get('TotalAssets') }, { name: 'Schulden', color: '#ffa726', values: get('TotalLiabilitiesNetMinorityInterest') }]); };
    const last = t => { const a = F.quarterly[t] && F.quarterly[t].length ? F.quarterly[t] : F.annual[t] || []; return a.length ? a[a.length - 1].v : null; };
    h += segCard('bal', 'Balans', renders.bal, '') .replace(/<\/div>$/, rows([
      ['Eigen vermogen', big(last('StockholdersEquity'), cur)], ['Kas', big(last('CashAndCashEquivalents'), cur)], ['Totale schuld', big(last('TotalDebt'), cur)],
    ]) + '</div>');
  }

  // Kasstroom
  if (F && (F.annual.OperatingCashFlow || []).length) {
    renders.cf = per => { const { dates, get } = pick(F, per, ['OperatingCashFlow', 'CapitalExpenditure', 'FreeCashFlow'], 5);
      return barSvg(dates.map(per === 'annual' ? yr : qlab), [{ name: 'Operationeel', color: '#2962ff', values: get('OperatingCashFlow') }, { name: 'Investering', color: '#ff4081', values: get('CapitalExpenditure') }, { name: 'Vrije kasstroom', color: '#ff9800', values: get('FreeCashFlow'), type: 'line' }]); };
    h += segCard('cf', 'Kasstroom', renders.cf, `Vrije kasstroom = geld dat overblijft na investeringen (${cur}).`);
  }

  // Dividendgeschiedenis
  if (F && F.divs.length) {
    const li = (list) => list.map(d => `<div class="div-row"><span>${new Date(d.t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' })}</span><b>${fmt(d.a, 3)} <small>${cur}</small></b></div>`).join('');
    h += `<div class="card"><div class="card-t">Dividendgeschiedenis</div><div id="div-list">${li(F.divs.slice(0, 5))}</div>${F.divs.length > 5 ? `<button class="btn ghost" id="div-more" style="width:100%;margin:10px 0 0">Alles tonen (${F.divs.length})</button>` : ''}<div class="note" style="padding:4px 0 0">Ex-dividenddata, bedrag per aandeel.</div></div>`;
    renders.divAll = () => li(F.divs);
  }

  if (!h) { box.innerHTML = ''; return; }
  box.innerHTML = h;
  box.querySelectorAll('[data-fseg]').forEach(seg => seg.onclick = e => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    const id = seg.dataset.fseg; document.getElementById('f-' + id).innerHTML = renders[id](b.dataset.p);
  });
  const dm = document.getElementById('div-more'); if (dm) dm.onclick = () => { document.getElementById('div-list').innerHTML = renders.divAll(); dm.remove(); };
}
