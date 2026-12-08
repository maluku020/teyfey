#!/bin/bash
# CHARTMAN: zet de STAX-lijst van deze Mac in GitHub (maluku020/stax-data),
# zodat de app op je telefoon hem kan ophalen.
# Het STAX-bestand zelf wordt alleen GELEZEN, nooit veranderd.
SRC="$HOME/STAXMAN/uitvoer/chartman/stax_chartman.json"
REPO="$HOME/stax-data"
if [ ! -f "$SRC" ]; then echo "Geen STAX-bestand gevonden: $SRC"; exit 1; fi
if [ ! -d "$REPO/.git" ]; then
  git clone https://github.com/maluku020/stax-data.git "$REPO" || { echo "Ophalen van stax-data mislukt"; exit 1; }
fi
cd "$REPO" || exit 1
git pull -q --rebase origin main 2>/dev/null
cp "$SRC" stax_chartman.json
git add stax_chartman.json
if git diff --cached --quiet; then echo "Niets nieuws, de lijst staat er al."; exit 0; fi
git commit -q -m "STAX-lijst $(date '+%Y-%m-%d %H:%M')" && git push -q origin HEAD:main && echo "Klaar: STAX-lijst staat in GitHub."
