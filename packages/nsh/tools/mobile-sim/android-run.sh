#!/bin/sh
# Run under a separate heavy ticket. The disposable emulator writes no AVD snapshot.
set -eu
cd "$(dirname "$0")/../.."
: "${ANDROID_HOME:?Set ANDROID_HOME to the SDK}"
: "${ANDROID_NDK_HOME:?Set ANDROID_NDK_HOME to the NDK}"
out=units/mobile/android
mkdir -p "$out"
./scripts/nsh package App.tsx --target android --abi arm64-v8a --out .nsh/android-out >"$out/build.log" 2>&1 || { tail -25 "$out/build.log"; exit 1; }
port=${MOBILE_GATE_EMULATOR_PORT:-5590}
serial=emulator-$port
adb="$ANDROID_HOME/platform-tools/adb"
if "$adb" devices | grep -q "^$serial[[:space:]]"; then echo "Emulator port already occupied"; exit 1; fi
"$ANDROID_HOME/emulator/emulator" "@${MOBILE_GATE_AVD:-ocpush}" -port "$port" -read-only -no-window -no-audio -no-snapshot >"$out/emulator.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
trap 'exit 130' TERM INT
timeout 120 "$adb" -s "$serial" wait-for-device
for i in $(seq 1 120); do
  [ "$("$adb" -s "$serial" shell getprop sys.boot_completed | tr -d '\r')" != 1 ] || break
  sleep 1
done
"$adb" -s "$serial" install -r .nsh/android-out/*.apk
component=$("$adb" -s "$serial" shell cmd package resolve-activity --brief dev.openchamber.nsh | tail -1 | tr -d '\r')
"$adb" -s "$serial" shell am start -W -n "$component" >"$out/start.txt"
sleep 3
"$adb" -s "$serial" exec-out screencap -p >"$out/chat.png"
"$adb" -s "$serial" shell pidof dev.openchamber.nsh
