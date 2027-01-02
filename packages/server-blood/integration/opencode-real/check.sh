#!/usr/bin/env bash
# One server with the real OpenCode through crash, restart, update and stop, see real_test.go.
#   check.sh <unpacked @openchamber/web package> <server binary> [go test flags]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
PACKAGE=$(realpath -e "${1:?unpacked @openchamber/web package}") SERVER=$(realpath -e "${2:?server binary}")
OPENCODE=$(realpath -e "${PARITY_OPENCODE:-$HOME/.opencode/bin/opencode}")
export PACKAGE SERVER OPENCODE
shift 2
cd "$here"
GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off go test -count=1 -timeout 600s "$@" .
