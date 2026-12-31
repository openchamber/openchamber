#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
server=$(realpath -e "${1:?Pass the ordinary Blood binary}")
core=''
if [[ -n ${2:-} ]]; then core=$(realpath -e "$2"); fi
exec unshare -Urnm bash -eu -c '
  umask 077
  ip link set lo up
  mount -t tmpfs -o mode=700 tmpfs /tmp/opencode
  ip addr add 11.0.0.1/32 dev lo
  tmp=$(mktemp -d "${TMPDIR:-/tmp}/guest-account.XXXXXXXX")
  trap "rm -rf -- \"$tmp\"" EXIT
  export HOME=$tmp
  printf "127.0.0.1 localhost\n11.0.0.1 api.test login.test\n" > "$tmp/hosts"
  mount --bind "$tmp/hosts" /etc/hosts
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout "$tmp/root-key" -out "$tmp/root" \
    -subj /CN=Issuer -addext "basicConstraints=critical,CA:TRUE" 2>/dev/null
  openssl req -new -newkey rsa:2048 -nodes -keyout "$tmp/key" -out "$tmp/csr" -subj /CN=api.test 2>/dev/null
  printf "subjectAltName=DNS:api.test,DNS:login.test\nextendedKeyUsage=serverAuth\n" > "$tmp/ext"
  openssl x509 -req -days 1 -in "$tmp/csr" -CA "$tmp/root" -CAkey "$tmp/root-key" -CAcreateserial \
    -extfile "$tmp/ext" -out "$tmp/cert" 2>/dev/null
  mount --bind "$tmp/root" /etc/ssl/certs/ca-certificates.crt
  if [[ -n $2 ]]; then
    node ../guest-waits-host/live.mjs "$1" "$2"
  else
    node live.mjs "$1"
  fi
' _ "$server" "$core"
