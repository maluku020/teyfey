# CHARTMAN

Maluku's eigen TradingView-achtige app voor Android.

- Grafieken: TradingView Lightweight Charts™ (Apache 2.0). Het TradingView-logo in de grafiek is de verplichte naamsvermelding.
- Crypto: Binance (realtime via websocket, `data-api.binance.vision` / `data-stream.binance.vision`).
- Aandelen en indexen: Yahoo Finance (onofficieel, elke 5–10 s ververst; Europese beurzen ±15 min vertraagd).
- Knop **TV**: de officiële gratis TradingView-widget (hun data en tekentools).

Code: `app/src/main/assets/` (index.html, style.css, app.js) is de hele app; `MainActivity.kt` is alleen de WebView plus netwerk, meldingen en trillen.

Bouwen: elke push naar `chartman/**` → GitHub Actions → release `chartman`.
Download: https://github.com/maluku020/teyfey/releases/download/chartman/Chartman.apk
