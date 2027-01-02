#!/usr/bin/env bash
# Runs a command in a private network with loopback and a DNS trap, so no stand reaches the internet.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
log=${PARITY_DENY_LOG:-}
[[ -n $log ]] || log=$(mktemp "${TMPDIR:-/tmp}/parity-deny.XXXXXX")
export PARITY_DENY_LOG=$log
before=0
[[ -f $log ]] && before=$(wc -c < "$log")
exec env PARITY_NET_ISOLATED=1 PARITY_NETGUARD="$here/netguard.mjs" PARITY_DENY_FROM=$before unshare -rn bash -c '
  ip link set lo up
  # The server listens for previews on this port. Without this the system could lend it to a connection of a neighbour.
  echo 49642 > /proc/sys/net/ipv4/ip_local_reserved_ports
  /usr/bin/node "$PARITY_NETGUARD" "$PARITY_DENY_LOG" 127.53.0.1 &
  ng=$!
  cleanup() { kill "$ng" 2>/dev/null || true; }
  trap cleanup EXIT
  sleep 0.05
  "$@"
  rc=$?
  cleanup
  after=$(wc -c < "$PARITY_DENY_LOG" 2>/dev/null || echo 0)
  if (( after > PARITY_DENY_FROM )); then
    names=$(tail -c +$((PARITY_DENY_FROM + 1)) "$PARITY_DENY_LOG" | sort -u | grep -vxF -- "${PARITY_ABSENT_NAME:-}" | tr "\n" " ")
    if [[ -n $names ]]; then
      echo "unknown address $names is not in the stand world" >&2
      (( rc == 0 )) && rc=1
    fi
  fi
  exit "$rc"
' bash "$@"
