#!/bin/bash
# Проверка в симуляторе: iphone.sh App.app
set -e
say() { echo "[$(date +%T)] $*"; }
APP=app.hollow.music
../node_modules/.bin/esbuild test/iphone.js --bundle --minify --format=esm --outfile="$1/public/test.js"
sed -i '' 's#</body>#<script type="module" src="test.js"></script></body>#' "$1/public/index.html"
ID=$(xcrun simctl list devices available -j | python3 -c "import json,sys;print([d['udid'] for v in json.load(sys.stdin)['devices'].values() for d in v if d['name'].startswith('iPhone')][-1])")
say "телефон $ID"; xcrun simctl boot "$ID" || true
xcrun simctl bootstatus "$ID" -b | tail -2
say "включился"
xcrun simctl install "$ID" "$1"
say "приложение установлено"
LOG="$(xcrun simctl get_app_container "$ID" $APP data)/Documents/log.txt"
xcrun simctl launch "$ID" $APP
seen=0
say "приложение запущено"
for _ in $(seq 1 180); do
  sleep 1
  [ -f "$LOG" ] || continue
  total=$(wc -l < "$LOG")
  while [ "$seen" -lt "$total" ]; do
    seen=$((seen+1)); line=$(sed -n "${seen}p" "$LOG"); echo "$line"
    case "$line" in
      SHOT*) xcrun simctl io "$ID" screenshot "shots/${line#SHOT }.png" >/dev/null 2>&1 ;;
      HIDE) xcrun simctl launch "$ID" com.apple.Preferences >/dev/null ;;
      BACK) break 3 ;;
    esac
  done
done
xcrun simctl io "$ID" screenshot shots/4-hidden.png >/dev/null 2>&1 || true
grep -q '^BACK' "$LOG" || { echo "FAIL проверка не дошла до конца"; xcrun simctl spawn "$ID" log show --last 3m --predicate 'process == "App"' --style compact | tail -60; exit 1; }
xcrun simctl terminate "$ID" $APP
xcrun simctl launch "$ID" $APP; sleep 12
xcrun simctl io "$ID" screenshot shots/5-again.png >/dev/null 2>&1
tail -3 "$LOG"
grep -q 'после перезапуска' "$LOG" && ! grep -q '^FAIL' "$LOG"
