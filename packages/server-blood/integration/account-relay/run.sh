#!/usr/bin/env bash
set -euo pipefail
umask 077
dir=$(mktemp -d /tmp/oc-relay-XXXXXXXX)
trap 'rm -rf -- "$dir"' EXIT
mkdir "$dir"/{work,certs}
printf '127.0.0.1 localhost relay.test\n' > "$dir/hosts"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
  -subj /CN=relay.test -addext subjectAltName=DNS:relay.test -days 1 \
  -keyout "$dir/key" -out "$dir/certs/ca-certificates.crt" 2>/dev/null
bwrap --die-with-parent --unshare-net --cap-add CAP_NET_BIND_SERVICE \
  --bind / / --dev-bind /dev /dev --bind "$dir/work" /tmp/opencode \
  --ro-bind "$dir/hosts" /etc/hosts --ro-bind "$dir/certs" /etc/ssl/certs \
  --tmpfs /mnt --ro-bind "$dir/key" /tmp/opencode/relay-key \
  bash isolated.sh bun "$@"
