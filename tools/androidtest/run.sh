#!/bin/bash
# Runs inside the emulator step of test.yml: every screen + thousands of random taps, on a phone and a TV-size screen.
P=com.maluku.teyfey; S=/tmp/s; mkdir -p $S; n=0
shot() { n=$((n+1)); adb exec-out screencap -p > $S/$(printf %02d $n)-android-$1.png; }
tap() { # tap on a text/description, found in the screen tree
  for i in 1 2 3 4 5 6; do
    [ -n "$PRE" ] && adb shell $PRE
    adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull -q /sdcard/u.xml /tmp/u.xml >/dev/null 2>&1
    xy=$(python3 - "$1" <<'Y'
import re,sys
s=open('/tmp/u.xml',encoding='utf8').read()
for m in re.finditer(r'<node [^>]*>',s):
    g=lambda k: (re.search(k+r'="([^"]*)"',m[0]) or [0,''])[1]
    if sys.argv[1] in (g(' text'),g('content-desc')) or (sys.argv[1].endswith('*') and g(' text').startswith(sys.argv[1][:-1])):
        a=list(map(int,re.findall(r'\d+',g('bounds')))); print((a[0]+a[2])//2,(a[1]+a[3])//2); break
Y
)
    [ -n "$xy" ] && { adb shell input tap $xy; sleep 2; return 0; }
    sleep 2
  done
  [ -n "$OPT" ] && { echo "overgeslagen: $1"; return 1; }
  echo "NIET GEVONDEN: $1"; MISS="$MISS [$1]"; return 1
}
seen() { adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull -q /sdcard/u.xml /tmp/u.xml >/dev/null 2>&1; grep -qF "\"$1" /tmp/u.xml; }
back() { for i in 1 2 3 4; do seen "$1" && return 0; adb shell input keyevent BACK; sleep 2; done; seen "$1" || { echo "NIET TERUG BIJ: $1"; MISS="$MISS [terug $1]"; }; }
adb root; sleep 3; adb wait-for-device
adb install -r Teyfey-test.apk
adb shell settings put global hide_error_dialogs 1
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null; sleep 20
adb shell settings put secure immersive_mode_confirmations confirmed
adb logcat -G 16M; adb logcat -c
D=/data/data/$P/shared_prefs; U=$(adb shell stat -c %u /data/data/$P)
cat > /tmp/teyfey.xml <<'X'
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map><string name="config">{&quot;type&quot;:&quot;XTREAM&quot;,&quot;server&quot;:&quot;http://10.0.2.2:8099&quot;,&quot;user&quot;:&quot;jan&quot;,&quot;pass&quot;:&quot;x&quot;,&quot;xtreamFormat&quot;:&quot;ts&quot;}</string></map>
X
adb shell mkdir -p $D; adb push /tmp/teyfey.xml $D/teyfey.xml; adb shell "chown -R $U:$U $D; chmod 771 $D; chmod 660 $D/teyfey.xml; restorecon -R /data/data/$P"
start() { adb shell am start -W -n $P/.ui.MainActivity | grep -E "TotalTime|Error"; sleep 8; }
start; shot live
tap "Volledig scherm"; sleep 4; shot groot; back "Live TV"
tap "TV-gids"; sleep 3; shot gids; back "Live TV"
tap "Instellingen"; for k in 1 2 3 4; do adb shell input swipe 500 1800 500 700 200; sleep 1; seen "Test alles" && break; done; tap "Test alles"; sleep 12; adb shell input swipe 500 1500 500 900 200; sleep 2; shot testalles; adb shell input swipe 500 1800 500 700 200; sleep 1; tap "Toon als QR-code"; shot qr; tap "Sluiten"; back "Live TV"
tap "Gemist"; shot gemist; tap "NL | Zender 1"; sleep 2; shot terugkijken; tap "Gemist 1"; sleep 5; shot gemist-speelt; back "Gemist 1"; back "Live TV"
tap "Films"; sleep 6; shot films; tap "Zoeken"; adb shell input text "vin%sdiesel"; sleep 5; shot acteur
tap "NL | Fast X (2023)"; sleep 2; tap "Afspelen"; sleep 7; shot film-speelt
# the app must survive going away and coming back, and stay silent meanwhile
adb shell input keyevent HOME; sleep 6; echo "geluid op achtergrond: $(adb shell dumpsys audio | grep -A40 'players:' | grep -c 'u/pid:'$U'.*state:started')"
start; shot film-terug; back "Een film"; back "vin diesel"; shot terug-in-zoeken
tap "Series"; sleep 4; shot series; tap "Serie 1"; sleep 2; tap "Afspelen*"; OPT=1 PRE="input keyevent DPAD_UP" tap "Volgende aflevering"; sleep 3; shot serie-speelt; sleep 6; back "Verder kijken"; shot serie-info; back "Live TV"
BOOK=/data/data/$P/files/foutenboekje.txt
echo "=== foutenboekje na de route"; adb shell cat $BOOK; echo
adb shell cat $BOOK | grep -q "geen geluid" && { echo "VALS ALARM: geen geluid"; MISS="$MISS [vals alarm stilte]"; }
tap "Live TV"; sleep 3; tap "NL | Zender 2"; sleep 80
echo "=== foutenboekje na 80 s stille zender"; adb shell cat $BOOK; echo
adb shell cat $BOOK | grep -q "geen geluid" || { echo "STILTE NIET GEMERKT"; MISS="$MISS [stilte]"; }
echo "=== aapje op telefoon"
adb shell monkey -p $P --pct-syskeys 0 --pct-anyevent 0 --throttle 40 -s 11 -v 4000 | tail -4; shot aap1
echo "=== aapje op tv-formaat (pijltjes)"
adb shell am force-stop $P; adb shell wm size 1920x1080; adb shell wm density 320; start; shot tv
adb shell monkey -p $P --pct-syskeys 0 --pct-anyevent 0 --pct-nav 45 --pct-majornav 25 --throttle 40 -s 22 -v 4000 | tail -4; shot aap2
adb shell wm size reset; adb shell wm density reset
cp /tmp/server.log $S/server.txt; curl -s -m 5 -o /dev/null -w "server leeft: %{http_code}\n" http://127.0.0.1:8099/player_api.php; adb shell settings get global airplane_mode_on; adb logcat -d > $S/logcat.txt
echo "=== crashes"; grep -E -A25 "FATAL EXCEPTION|ANR in $P|Fatal signal" $S/logcat.txt | head -120
echo "=== geheugen"; adb shell dumpsys meminfo $P | grep -E "TOTAL|Java Heap" | head -3
gzip -f $S/logcat.txt
grep -qE "FATAL EXCEPTION|ANR in $P" <(zcat $S/logcat.txt.gz) && { echo "ER WAS EEN CRASH"; exit 1; }
[ -n "$MISS" ] && { echo "GEMIST: $MISS"; exit 1; }
exit 0
