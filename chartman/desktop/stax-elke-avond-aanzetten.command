#!/bin/bash
# CHARTMAN: zet "elke avond om 23:00 de STAX-lijst naar GitHub" aan op deze Mac.
# Uitzetten: launchctl unload ~/Library/LaunchAgents/nl.maluku.stax-upload.plist
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HOME/.chartman" "$HOME/Library/LaunchAgents"
cp "$HERE/stax-naar-github.command" "$HOME/.chartman/stax-naar-github.sh"
chmod +x "$HOME/.chartman/stax-naar-github.sh"
PLIST="$HOME/Library/LaunchAgents/nl.maluku.stax-upload.plist"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>nl.maluku.stax-upload</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$HOME/.chartman/stax-naar-github.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>23</integer><key>Minute</key><integer>0</integer></dict>
  <key>StandardOutPath</key><string>$HOME/.chartman/stax-upload.log</string>
  <key>StandardErrorPath</key><string>$HOME/.chartman/stax-upload.log</string>
</dict></plist>
PL
launchctl unload "$PLIST" 2>/dev/null
launchctl load "$PLIST" && echo "Aan! Elke avond om 23:00 gaat de STAX-lijst naar GitHub. Verslag: ~/.chartman/stax-upload.log"
