#!/usr/bin/env bash
# Linux dev.sh prepares this Go module next to the executable. Interrupt
# the live socket check once, before the test closes the other end.
set -euo pipefail
umask 077
cd "$(dirname "$(realpath "${1:?Pass the server path printed by dev.sh}")")/git"
trace=$(mktemp)
trap 'rm -f "$trace"' EXIT
GOMAXPROCS=1 GOPROXY=off GOTOOLCHAIN=local go test -count=1 -buildvcs=false \
  -exec "strace -qq -f -o $trace -e trace=ppoll -e inject=ppoll:error=EINTR:when=1" \
  -run '^TestDepartedBehindUnreadData$' ./plat
grep -q 'POLLRDHUP.*EINTR.*INJECTED' "$trace"
