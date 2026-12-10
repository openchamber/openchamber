#!/bin/sh
# Run inside a heavy ticket with a shutdown simulator's UDID as the argument.
set -eu
cd "$(dirname "$0")/../.."
device=${1:?Pass the dedicated simulator UDID}
app=.nsh/out/OpenChamber.app
out=units/mobile
private=$(mktemp -d)
fixture=
cleanup() {
  if [ -n "$fixture" ]; then kill "$fixture" 2>/dev/null || true; wait "$fixture" || true; fi
  xcrun simctl shutdown "$device" || true
  rm -rf "$private"
}
test -x "$app/OpenChamber"
xcrun simctl boot "$device"
trap cleanup EXIT
trap 'exit 130' INT TERM
run() {
  node tools/mobile-sim/run.mjs --device "$device" --app "$app" --out "$out/$1" --runs 3 --only "$2"
}
if [ "${2:-}" != lan ]; then
run capture start,idle,recording,stream,sheets
run input drawer,keyboard,scroll || echo "Simulator input failed; see completed phases"
fi
# The incremental package reuses the simulator target from the cold build.
./scripts/nsh package App.tsx --target ios-simulator
node tools/mobile-sim/lan-server.mjs "$private/info" >"$private/server.log" 2>&1 &
fixture=$!
for i in $(seq 1 90); do
  [ ! -f "$private/info" ] || break
  kill -0 "$fixture" 2>/dev/null || break
  sleep 1
done
if [ ! -f "$private/info" ]; then
  grep -E '^Error:|^TypeError:|^SyntaxError:' "$private/server.log" || true
  exit 1
fi
node tools/mobile-sim/run.mjs --device "$device" --app "$app" --out "$out/network" --only lan,scroll --pairing-info "$private/info"
