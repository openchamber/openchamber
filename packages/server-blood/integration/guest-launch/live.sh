#!/usr/bin/env bash
# Only the disposable namespace sees this repository, DNS and trust root.
set -euo pipefail
cd "$(dirname "$0")"
server=$(realpath -e "${1:?Pass the ordinary Blood binary}")
export fixture_user=$(id -un) fixture_uid=$(id -u) fixture_gid=$(id -g)
exec unshare -Urnm bash -eu -c '
  umask 077
  mount -t tmpfs -o mode=700 tmpfs /tmp/opencode
  ip link set lo up
  ip addr add 11.0.0.1/32 dev lo
  tmp=$(mktemp -d /tmp/opencode/extension.XXXXXXXX)
  trap "rm -rf -- \"$tmp\"" EXIT
  export HOME=$tmp XDG_STATE_HOME=$tmp/state GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
  mkdir "$tmp/state"
  printf "127.0.0.1 localhost\n11.0.0.1 extensions.test\n" > "$tmp/hosts"
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout "$tmp/key" -out "$tmp/cert" \
    -subj /CN=extensions.test -addext "subjectAltName=DNS:extensions.test" 2>/dev/null
  mount --bind "$tmp/hosts" /etc/hosts
  mount --bind "$tmp/cert" /etc/ssl/certs/ca-certificates.crt
  if [[ ${3:-} == --sources ]]; then
    echo 0 > /proc/sys/net/ipv4/ip_unprivileged_port_start
    bash sources.sh
    unshare --map-user="$fixture_uid" --map-group="$fixture_gid" /usr/sbin/sshd -Def "$tmp/sshd.conf" &
    pid=$!
    trap "kill $pid; wait $pid || :; rm -rf -- \"$tmp\"" EXIT
  fi
  /usr/bin/node live.mjs "$1" "${2:-}" "${3:-}"
' _ "$server" "${2:-}" "${3:-}"
