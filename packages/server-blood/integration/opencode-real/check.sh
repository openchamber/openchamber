#!/usr/bin/env bash
# One server with the real OpenCode through crash, restart, update and stop, see real_test.go.
#   check.sh <unpacked @openchamber/web package> <libexec of the build> [go test flags]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
PACKAGE=$(realpath -e "${1:?unpacked @openchamber/web package}") LIBEXEC=$(realpath -e "${2:?libexec folder of the build}")
# Without an installed one only the bundled one is played.
OPENCODE=$(realpath -e "${PARITY_OPENCODE:-$HOME/.opencode/bin/opencode}" 2>/dev/null) || OPENCODE=
export PACKAGE LIBEXEC OPENCODE
shift 2
cd "$here"
GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off go test -count=1 -timeout 600s "$@" .
