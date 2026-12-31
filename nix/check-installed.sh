#!/usr/bin/env bash
# Run outside the build sandbox: the server needs a real loopback socket.
set -euo pipefail
umask 077
work=$(mktemp -d "$HOME/oc-nix.XXXXXXXX")
profile="$work/packages"
pid=
cleanup() {
  if [[ -n $pid ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

version=$(node -p 'require("./package.json").version')
nix profile add --profile "$profile" "${1:-.#openchamber}"
nix profile add --profile "$profile" "${2:-.#openchamber-desktop}"
test -x "$profile/bin/openchamber-desktop"
mkdir "$work/home"
(
  export HOME="$work/home"
  cd "$HOME"
  unset XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_STATE_HOME
  cli="$profile/bin/openchamber"
  test "$("$cli" --version)" = "$version"
  "$cli" start --json > start.json || { cat start.json >&2; exit 1; }
  trap '"$cli" stop --json' EXIT
  "$cli" restart --json > restart.json || { cat restart.json >&2; exit 1; }
  "$cli" status --json > status.json
  node --input-type=commonjs <<'JS'
const assert = require('node:assert/strict');
const start = require('./start.json');
const [current] = require('./status.json').instances;
assert.equal(require('./restart.json').restartedCount, 1);
assert.equal(current.port, start.port);
assert.notEqual(current.pid, start.pid);
JS
  port=$(node -p 'require("./start.json").port')
  curl -fsS "http://127.0.0.1:$port/health" >/dev/null
  curl -fsS "http://127.0.0.1:$port/" > index.html
  grep -qi '<!doctype html' index.html
)

# Roll back the desktop installation. The remaining CLI must still start
# under the same home with the exact command and credential used by NixOS.
nix profile rollback --profile "$profile"
test ! -e "$profile/bin/openchamber-desktop"
export HOME="$work/home"
cd "$HOME"
unset XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_STATE_HOME
port=$(node -p 'require("./start.json").port')
node -p 'require("node:crypto").randomBytes(32).toString("hex")' > ui-password
OPENCHAMBER_UI_PASSWORD_FILE="$PWD/ui-password" "$profile/bin/openchamber" \
  serve --host 127.0.0.1 --port "$port" --foreground &
pid=$!
for ((i=0; i<90; i++)); do
  kill -0 "$pid"
  if curl -fs "http://127.0.0.1:$port/health" >/dev/null; then
    test "$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/api/config")" = 401
    origin="http://127.0.0.1:$port"
    node -p 'JSON.stringify({password: require("node:fs").readFileSync("ui-password", "utf8").trim()})' |
      curl -fsS -o /dev/null -c cookie -H "Origin: $origin" -H 'Sec-Fetch-Site: same-origin' \
        -H 'Content-Type: application/json' --data-binary @- "$origin/auth/session"
    curl -fsS -o /dev/null -b cookie -H "Origin: $origin" -H 'Sec-Fetch-Site: same-origin' \
      "$origin/api/config/settings"
    exit 0
  fi
  sleep 1
done
exit 1
