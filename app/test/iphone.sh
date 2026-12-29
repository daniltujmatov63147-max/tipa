#!/bin/bash
# Проверка в симуляторе: iphone.sh App.app
set -e
shot() { # снимок в симуляторе иногда зависает навсегда, поэтому со сроком и запасным снимком всего экрана
  perl -e 'alarm 12; exec @ARGV' xcrun simctl io "$ID" screenshot "shots/$1.png" 2>&1 | tail -1 || true
  [ -s "shots/$1.png" ] || { say "снимок $1 не вышел, снимаю весь экран"; perl -e 'alarm 15; exec @ARGV' screencapture -x "shots/$1.png" || true; }
}
say() { echo "[$(date +%T)] $*"; }
APP=app.hollow.music
../node_modules/.bin/esbuild test/iphone.js --bundle --minify --format=esm --outfile="$1/public/test.js"
sed -i '' 's#</body>#<script type="module" src="test.js"></script></body>#' "$1/public/index.html"
ID=$(xcrun simctl list devices available -j | python3 -c "import json,sys;print([d['udid'] for v in json.load(sys.stdin)['devices'].values() for d in v if d['name'].startswith('iPhone')][-1])")
say "телефон $ID"; xcrun simctl boot "$ID" || true
xcrun simctl bootstatus "$ID" -b | tail -2
say "включился"
open -a Simulator --args -CurrentDeviceUDID "$ID" || true
sleep 5
xcrun simctl install "$ID" "$1"
say "приложение установлено"
LOG="$(xcrun simctl get_app_container "$ID" $APP data)/Documents/log.txt"
xcrun simctl launch "$ID" $APP
seen=0
say "приложение запущено"
for _ in $(seq 1 220); do
  sleep 1
  [ -f "$LOG" ] || continue
  total=$(wc -l < "$LOG")
  while [ "$seen" -lt "$total" ]; do
    seen=$((seen+1)); line=$(sed -n "${seen}p" "$LOG"); echo "$line"
    case "$line" in
      SHOT*) shot "${line#SHOT }" ;;
      HIDE) xcrun simctl launch "$ID" com.apple.Preferences >/dev/null; say "свернул"; sleep 25; shot 4-hidden; sleep 20
        xcrun simctl launch "$ID" $APP >/dev/null; say "открыл снова" ;;
      BACK) break 3 ;;
    esac
  done
done
grep -q '^BACK' "$LOG" || { echo "FAIL проверка не дошла до конца"; xcrun simctl spawn "$ID" log show --last 3m --predicate 'process == "App"' --style compact | tail -60; exit 1; }
xcrun simctl terminate "$ID" $APP
xcrun simctl launch "$ID" $APP; sleep 12
shot 5-again
tail -3 "$LOG"
grep -q 'после перезапуска' "$LOG" && ! grep -q '^FAIL' "$LOG"
