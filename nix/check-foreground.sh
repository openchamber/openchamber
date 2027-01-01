#!/usr/bin/env bash
# Linux only. Never run the wildcard case in the caller's network namespace.
set -euo pipefail
cli=$(realpath -e "${1:?path to installed openchamber}")
exec unshare -Urn env -i PATH="$PATH" HOME="$HOME" bash -eu -o pipefail -s -- "$cli" <<'CHECK'
umask 077
ip link set lo up
ip addr add 192.0.2.10/32 dev lo
ip addr add 192.0.2.11/32 dev lo
cli=$1
port=31621
work=$(mktemp -d "$HOME/oc-foreground.XXXXXXXX")
pid=
stop() {
  if [[ -n $pid ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
    pid=
  fi
}
trap 'stop; rm -rf "$work"' EXIT
export HOME="$work"
cd "$HOME"
node -p 'require("node:crypto").randomBytes(32).toString("hex")' > password
refuse() {
  local result=0
  timeout 30 "$cli" serve --host 192.0.2.10 --port "$port" --foreground > refusal 2>&1 || result=$?
  [[ $result -gt 0 && $result -lt 124 ]]
  grep -Fq "$1" refusal || { cat refusal >&2; exit 1; }
}
refuse 'OpenChamber refuses to bind to 192.0.2.10 without UI authentication'
export OPENCHAMBER_UI_PASSWORD_FILE="$PWD/password"
OPENCHAMBER_ENTERPRISE_MODE=1 refuse 'Enterprise mode keeps OpenChamber on this machine'
start() {
  origin="http://$1:$port"
  shift
  "$cli" serve "$@" --port "$port" --foreground > log 2>&1 &
  pid=$!
  for ((i=0;i<300;i++)); do
    kill -0 "$pid" 2>/dev/null || break
    if curl -fs --max-time 1 "$origin/health" >/dev/null; then return; fi
    sleep .1
  done
  cat log >&2
  exit 1
}
closed() {
  local result=0
  curl -s --max-time 2 "http://$1:$port/health" >/dev/null || result=$?
  [[ $result == 7 ]]
}
expect() {
  local code=$1
  shift
  [[ $(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "$@" "$origin/api/config/settings") == "$code" ]]
}
login() {
  expect 401
  node -p 'JSON.stringify({password: require("node:fs").readFileSync("password","utf8").trim()})' |
    curl -fsS -o /dev/null -c cookie -H "Origin: $origin" -H 'Content-Type: application/json' \
      --data-binary @- "$origin/auth/session"
  expect 200 -b cookie -H "Referer: $origin/"
  expect 401 -H 'Origin: https://example.invalid'
  expect 401 -H 'Origin: openchamber-ui://app'
  expect 401 -H 'Authorization: Bearer fixture'
}
start 127.0.0.1
closed 192.0.2.10
stop
start 192.0.2.10 --host 192.0.2.10
closed 127.0.0.1
closed 192.0.2.11
expect 401 -H "Host: 192.0.2.11:$port"
login
stop
start 192.0.2.11 --host=0.0.0.0
curl -fsS "http://192.0.2.10:$port/health" >/dev/null
login
echo 'Foreground loopback, exact IPv4, wildcard, policy and browser login passed'
CHECK
