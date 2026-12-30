#!/bin/sh
set -e

DEVICE="${ANDROID_DEVICE:-redroid:5555}"

adb start-server

# Chờ Redroid boot xong và nhận kết nối adb
until adb connect "$DEVICE" 2>/dev/null | grep -q "connected"; do
  echo "Waiting for $DEVICE ..."
  sleep 3
done
adb -s "$DEVICE" wait-for-device
until [ "$(adb -s "$DEVICE" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do
  echo "Waiting for Android boot ..."
  sleep 3
done
echo "Device ready: $DEVICE"

exec appium --address 0.0.0.0 --port 4723 --allow-insecure=uiautomator2:adb_shell
