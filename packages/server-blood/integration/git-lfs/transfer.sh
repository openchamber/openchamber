#!/usr/bin/env bash
# Usage: bash transfer.sh /path/to/server [/path/to/git-lfs]
set -euo pipefail
binary=$(realpath "$1")
client=$(realpath "${2:-$(command -v git-lfs)}")
script=$(realpath "$(dirname "$0")/transfer.mjs")
exec unshare -Urnm bash -eu -s -- "$binary" "$client" "$script" <<'PRIVATE'
umask 077
mount -t tmpfs -o mode=700 tmpfs /tmp/opencode
cd /tmp/opencode
ip link set lo up
mkdir bin
ln -s "$2" bin/git-lfs
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1 \
  -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout key -out cert
mount --bind cert /etc/ssl/certs/ca-certificates.crt
exec env -i HOME="$PWD" TMPDIR="$PWD" PATH="$PWD/bin:/usr/bin:/bin" GIT_CONFIG_NOSYSTEM=1 \
  SSL_CERT_FILE="$PWD/cert" node "$3" "$1"
PRIVATE
