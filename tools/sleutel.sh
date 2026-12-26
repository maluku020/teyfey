#!/usr/bin/env bash
# De installatiesleutel van de Android-app Teyfey.
# De sleutel zelf staat alleen in GitHub Secrets en op de Mac van Maluku, nooit in deze code.
#   sleutel.sh controle             past de sleutel uit de kluis? (laat niets achter)
#   sleutel.sh klaarzetten BESTAND  hetzelfde, en zet hem klaar voor de bouw
#   sleutel.sh apk APP.apk          is deze app met de goede sleutel gemaakt?
set -euo pipefail
umask 077
export LC_ALL=C

# SHA-256 van het certificaat. Niet geheim: hij zit ook in elke app.
AFDRUK=${TEYFEY_PROEF_AFDRUK:-871b311844acad4d45951a9e284562baef36971bff822fed3987c64280b9567a}
NAAM=teyfey

stop() { echo "SLEUTEL FOUT: $1" >&2; exit 1; }
plat() { tr -d ':[:space:]' | tr 'A-F' 'a-f'; }

klaarzetten() {
  local uit=$1 gezien
  [ -n "${TEYFEY_KEYSTORE_B64:-}" ] || stop "TEYFEY_KEYSTORE_B64 is leeg of bestaat niet in GitHub Secrets."
  [ -n "${TEYFEY_KEYSTORE_PASSWORD:-}" ] || stop "TEYFEY_KEYSTORE_PASSWORD is leeg of bestaat niet in GitHub Secrets."
  case "$TEYFEY_KEYSTORE_PASSWORD" in *[[:space:]]*) stop "In TEYFEY_KEYSTORE_PASSWORD zit een spatie of nieuwe regel." ;; esac
  printf %s "$TEYFEY_KEYSTORE_B64" | base64 -d > "$uit" 2>/dev/null || { rm -f "$uit"; stop "TEYFEY_KEYSTORE_B64 is niet goed geplakt."; }
  gezien=$(keytool -J-Duser.language=en -list -v -keystore "$uit" -storetype PKCS12 -alias "$NAAM" \
    -storepass:env TEYFEY_KEYSTORE_PASSWORD 2>/dev/null | sed -n 's/^[[:space:]]*SHA256:[[:space:]]*//p' | head -1 | plat) || true
  [ -n "$gezien" ] || { rm -f "$uit"; stop "De sleutel gaat niet open. Sleutel en wachtwoord passen niet bij elkaar, of een van de twee is half geplakt."; }
  [ "$gezien" = "$AFDRUK" ] || { rm -f "$uit"; stop "Dit is een andere sleutel dan afgesproken."; }
  echo "Sleutel en wachtwoord passen, en het is de goede sleutel."
}

apk() {
  local app=$1 tool lijst
  [ -s "$app" ] || stop "De app $app bestaat niet."
  tool=${APKSIGNER:-$(ls -d "${ANDROID_HOME:-/geen}"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -1)}
  [ -n "$tool" ] || stop "apksigner is niet gevonden, dus de app is niet nagekeken."
  lijst=$("$tool" verify --print-certs "$app" 2>/dev/null) || stop "De handtekening van de app klopt niet."
  # Alle ondertekenaars moeten de goede sleutel zijn, niet alleen de eerste.
  lijst=$(printf '%s\n' "$lijst" | sed -n 's/.*certificate SHA-256 digest:[[:space:]]*//p' | sort -u)
  [ "$lijst" = "$AFDRUK" ] || stop "Deze app is met een andere sleutel gemaakt."
  echo "De app is met de goede sleutel gemaakt."
}

case "${1:-}" in
  controle) map=$(mktemp -d); trap 'rm -rf "$map"' EXIT; klaarzetten "$map/s.keystore" ;;
  klaarzetten) klaarzetten "${2:?bestand ontbreekt}" ;;
  apk) apk "${2:?app ontbreekt}" ;;
  *) stop "gebruik: controle | klaarzetten BESTAND | apk APP.apk" ;;
esac
