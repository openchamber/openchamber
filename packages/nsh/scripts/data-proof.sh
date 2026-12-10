#!/bin/sh
# Drives the app against a running data stand (scripts/data-stand.mjs) and
# shows a turn streaming into it: opens the project's newest session, sends a
# prompt to it through the OpenChamber server from outside the app
# (OPENCHAMBER_NSH_PROMPT_DELAY seconds after the app starts, 8), waits for
# the reply to grow in the transcript, prints the update path timing, and
# takes a screenshot.
#
#   OPENCHAMBER_NSH_SERVER=... OPENCHAMBER_NSH_PROJECT=... \
#     packages/nsh/scripts/data-proof.sh [--target macos] [--trace] [out.png]
#
# Headless by default (QuickJS and the headless runner, no window); with
# `--target macos` it runs in an AppKit window and the screenshot is real.
set -u

: "${OPENCHAMBER_NSH_SERVER:?set OPENCHAMBER_NSH_SERVER (scripts/data-stand.mjs prints it)}"
: "${OPENCHAMBER_NSH_PROJECT:?set OPENCHAMBER_NSH_PROJECT}"
package="$(cd "$(dirname "$0")/.." && pwd)"
target=""
trace=""
shot=""
while [ $# -gt 0 ]; do
  case "$1" in
    --target) target="--target $2"; shift 2 ;;
    --trace) trace="--trace"; shift ;;
    *) shot="$1"; shift ;;
  esac
done
[ -n "$shot" ] || shot="$package/units/session/screen.png"
mkdir -p "$(dirname "$shot")"

prompt="Write five short numbered paragraphs about streams, about 40 words each. No tools."
session=$(curl -sf "$OPENCHAMBER_NSH_SERVER/api/session?limit=1&order=desc&directory=$(node -e 'console.log(encodeURIComponent(process.argv[1]))' "$OPENCHAMBER_NSH_PROJECT")" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s);const l=v.data??v;console.log(l[0]?.id??"")})')
[ -n "$session" ] || { echo "the stand has no session in $OPENCHAMBER_NSH_PROJECT; start one first" >&2; exit 1; }

steps=$(cat <<EOF
await app.waitFor("id:session-$session", { timeout: 20000 });
await app.press("id:session-$session");
await app.waitUntil(() => app.texts().some((t) => /^[1-9]\\d* messages/.test(t)), { timeout: 20000 });
const before = app.texts().join("\\n").length;
console.log("app ready; waiting for the reply to stream");
await app.waitUntil(() => app.texts().join("\\n").length > before + 600, { timeout: 120000 });
await app.wait(1500);
await app.press("id:timing-read");
console.log(app.texts().find((t) => t.startsWith("wakes ")));
EOF
)
# Headless runs have no pixels: only a window takes the screenshot.
[ -z "$target" ] || steps="$steps
await app.screenshot(\"$shot\");
console.log(\"screenshot\", \"$shot\");"
# The test's host has no network of its own: the prompt goes from here, once
# the app has had time to open the session (a few seconds after it starts).
body=$(node -e 'console.log(JSON.stringify({ text: process.argv[1] }))' "$prompt")
(sleep "${OPENCHAMBER_NSH_PROMPT_DELAY:-8}"; curl -sf -X POST "$OPENCHAMBER_NSH_SERVER/api/session/$session/prompt" -H 'content-type: application/json' -d "$body" -o /dev/null -w "prompt sent: %{http_code}\n") &
sender=$!
cd "$package"
printf '%s\n' "$steps" | ./scripts/nsh test App.tsx $target $trace
status=$?
kill "$sender" 2>/dev/null
exit $status
