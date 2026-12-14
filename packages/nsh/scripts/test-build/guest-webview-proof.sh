#!/bin/sh
set -eu

target="${1:?usage: sh scripts/test-build/guest-webview-proof.sh macos|windows|linux [log]}"
case "$target" in macos|windows|linux) ;; *) exit 2 ;; esac
: "${OPENCHAMBER_NSH_SERVER:?Use the URL of a disposable OpenChamber test server}"
: "${OPENCHAMBER_NSH_PROJECT:?Set a project on that test server}"
case "$OPENCHAMBER_NSH_SERVER" in
  http://localhost:*|http://127.0.0.1:*) ;;
  *) echo "The guest proof requires a disposable loopback server." >&2; exit 2 ;;
esac

log="${2:-$PWD/guest-webview-proof.log}"
package="$(cd "$(dirname "$0")/../.." && pwd -P)"
fixture="$package/tests/fixtures/guest-webview"
surface_fixture="$package/tests/fixtures/guest-service-surface"
guest_dir="$(mktemp -d)"
proof="tests/desktop/guest-webview.$$.test.ts"
guest_route="$OPENCHAMBER_NSH_SERVER/api/guests"
fixture_id=guest-webview-proof
surface_id=guest-surface-proof
installed=0
surface_installed=0
cleanup() {
  if [ "$surface_installed" = 1 ]; then
    curl -fsS -X DELETE "$guest_route/$surface_id" >/dev/null || echo "Could not uninstall the guest surface proof fixture." >&2
  fi
  if [ "$installed" = 1 ]; then
    curl -fsS -X DELETE "$guest_route/$fixture_id" >/dev/null || echo "Could not uninstall the guest proof fixture." >&2
  fi
  rm -f "$guest_dir/index.html" "$guest_dir/main.js" "$guest_dir/package.json" "$guest_dir/surface/package.json" "$guest_dir/surface/service.js"
  if [ -d "$guest_dir/surface" ]; then rmdir "$guest_dir/surface"; fi
  rm -f "$package/$proof"
  rmdir "$guest_dir"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

catalog="$(curl -fsS "$guest_route")"
if printf '%s' "$catalog" | jq -e --arg id "$fixture_id" --arg surface "$surface_id" '.guests | any(.id == $id or .id == $surface)' >/dev/null; then
  echo "The server already has a guest proof fixture installed." >&2
  exit 1
fi
jq -e '.guests | type == "array"' >/dev/null <<EOF
$catalog
EOF

cp "$fixture/index.html" "$fixture/package.json" "$guest_dir/"
bun "$package/../sdk/scripts/bundle-guest.ts" "$fixture/main.js" "$guest_dir/main.js"
body="$(jq -n --arg path "$(cd "$guest_dir" && pwd -P)" '{path: $path}')"
curl -fsS -X POST "$guest_route" -H 'Content-Type: application/json' --data "$body" >/dev/null
installed=1

mkdir "$guest_dir/surface"
cp "$surface_fixture/package.json" "$surface_fixture/service.js" "$guest_dir/surface/"
surface_body="$(jq -n --arg path "$(cd "$guest_dir/surface" && pwd -P)" '{path: $path}')"
curl -fsS -X POST "$guest_route" -H 'Content-Type: application/json' --data "$surface_body" >/dev/null
surface_installed=1
curl -fsS -X PUT "$guest_route/$surface_id/capabilities" -H 'Content-Type: application/json' --data '{"granted":["service"]}' >/dev/null

cp "$package/tests/desktop/guest-webview.prove.ts" "$package/$proof"
if ! (cd "$package" && OPENCHAMBER_NSH_TEST_BUILD=1 ./scripts/nsh test "$proof" --target "$target" --release -v) >"$log" 2>&1; then
  tail -n 50 "$log" >&2
  exit 1
fi
grep -F 'NSH guest proof: SDK ready, tracker NOT_GRANTED' "$log"
grep -F 'NSH guest proof: service frame visible after opening and reopening' "$log"
