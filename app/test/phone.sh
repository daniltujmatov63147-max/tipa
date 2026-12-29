#!/bin/bash
# Запускается внутри виртуального телефона в GitHub Actions.
set -e
adb install -r "$1"
adb logcat -c
set +e
node test/phone.mjs music shots; code=$?
adb exec-out screencap -p > shots/last.png
adb logcat -d > shots/logcat.txt
exit $code
