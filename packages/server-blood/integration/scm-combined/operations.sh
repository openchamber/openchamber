#!/usr/bin/env bash
# Run all five APIs in an isolated namespace with an ephemeral trust root.
set -euo pipefail
binary=$(realpath "$1")
script=$(realpath "$(dirname "$0")/operations.mjs")
exec unshare -Urnm bash -eu -s -- "$binary" "$script" "${@:2}" <<'PRIVATE'
umask 077
mount -t tmpfs -o mode=700 tmpfs /tmp/opencode
cd /tmp/opencode
ip link set lo up
ip addr add 11.0.0.1/32 dev lo
printf '127.0.0.1 localhost\n11.0.0.1 github.com api.github.com\n' > hosts
mount --bind hosts /etc/hosts
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 \
  -keyout ca.key -out ca.pem -subj /CN=Fixture
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout fixture.key -out fixture.csr -subj /CN=github.com
openssl x509 -req -in fixture.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out fixture.pem -days 1 \
  -extfile <(echo 'subjectAltName=DNS:api.github.com,DNS:github.com')
mount --bind ca.pem /etc/ssl/certs/ca-certificates.crt
exec node "$2" "$1" --github "${@:3}"
PRIVATE
