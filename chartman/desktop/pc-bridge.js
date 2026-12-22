/* CHARTMAN op de PC: vervangt de "Native"-brug van de Android-app.
 * Ophalen gaat via het servertje (/proxy), de Yahoo-live-stream via /ystream (Server-Sent Events). */
(function () {
  let es = null, last = '';
  window.Native = {
    fetch(id, url) {
      fetch('/proxy?url=' + encodeURIComponent(url))
        .then(async r => window.__native(id, r.ok, r.status, await r.text()))
        .catch(e => window.__native(id, false, 0, String(e)));
    },
    yahooStream(json) {
      let list = []; try { list = JSON.parse(json); } catch (e) {}
      const sig = list.slice().sort().join(',');
      if (sig === last && es) return;
      last = sig;
      if (es) { es.close(); es = null; }
      if (!list.length) return;
      es = new EventSource('/ystream?symbols=' + encodeURIComponent(sig));
      es.onopen = () => window.__ystate && window.__ystate(true);
      es.onmessage = e => window.__yq && window.__yq(e.data);
      es.onerror = () => window.__ystate && window.__ystate(false); // EventSource verbindt zelf opnieuw
    },
    openUrl(u) { window.open(u, '_blank', 'noopener'); },
    notify(title, text) {
      if (!('Notification' in window)) return;
      if (Notification.permission === 'granted') new Notification(title, { body: text });
      // nog geen toestemming: eerst vragen en daarna deze melding alsnog tonen (anders ging de eerste alarm-melding verloren)
      else if (Notification.permission !== 'denied') Promise.resolve(Notification.requestPermission()).then(p => { if (p === 'granted') new Notification(title, { body: text }); }).catch(() => {});
    },
    vibrate() {},
    version() { return 'pc'; },
  };
  // toestemming voor meldingen alvast vragen bij de eerste klik
  document.addEventListener('click', function ask() {
    document.removeEventListener('click', ask);
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  });
})();
