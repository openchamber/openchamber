#!/usr/bin/env bash
set -euo pipefail
server=$(realpath -e "${1:?Pass the Blood server}")
core=$(realpath -e "${2:?Pass opencode-server/serve.mjs}")
scenario=$(realpath -e "$(dirname "$0")/core.mjs")
exec timeout 150 unshare -Urnmpf --kill-child bash -eu -s -- "$server" "$core" "$scenario" <<'PRIVATE'
umask 077
mount -t tmpfs -o mode=700 tmpfs /tmp/opencode
if [[ -d /etc/opencode ]]; then mount -t tmpfs tmpfs /etc/opencode; fi
cd /tmp/opencode
ip link set lo up
# Linear requires public DNS answers. Only loopback exists in this namespace.
ip addr add 11.0.0.1/32 dev lo
printf '127.0.0.1 localhost\n11.0.0.1 api.linear.app\n' > hosts
mount --bind hosts /etc/hosts
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 \
  -keyout ca.key -out ca.pem -subj /CN=Fixture
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -keyout server.key -out server.csr -subj /CN=api.linear.app
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out server.pem -days 1 \
  -extfile <(echo 'subjectAltName=DNS:api.linear.app')
mount --bind ca.pem /etc/ssl/certs/ca-certificates.crt
exec env -i HOME=/tmp/opencode PATH=/usr/bin:/bin node "$3" "$1" "$2"
PRIVATE
