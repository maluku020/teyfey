#!/bin/bash
# CHARTMAN op de Mac: dubbelklik op dit bestand.
cd "$(dirname "$0")"
if command -v python3 >/dev/null 2>&1; then
  python3 server.py
else
  echo "Python 3 ontbreekt. Je Mac vraagt zo om 'Command Line Tools' te installeren: klik op Installeren en start daarna opnieuw."
  xcode-select --install 2>/dev/null
  read -p "Druk op Enter om te sluiten."
fi
