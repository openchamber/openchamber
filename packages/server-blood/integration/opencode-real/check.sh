#!/usr/bin/env bash
# One server with the real OpenCode through crash, restart, update and stop, see real_test.go.
#   check.sh <unpacked @openchamber/web package> [libexec of a build] [go test flags]
# Linux and macOS. The package holds node_modules/@openchamber/web-<system>-<processor> and has run
# `node select.mjs --installed`. Without a build its own programs are played. A signed macOS command
# refuses any other server, so there leave the build out.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
PACKAGE=$(cd "${1:?unpacked @openchamber/web package}" && pwd -P)
shift
LIBEXEC=
if [[ $# -gt 0 && $1 != -* ]]; then
  LIBEXEC=$(cd "$1" && pwd -P)
  shift
fi
# Without an installed one only the bundled one is played.
OPENCODE=${PARITY_OPENCODE:-$HOME/.opencode/bin/opencode}
[[ -x $OPENCODE ]] || OPENCODE=
export PACKAGE LIBEXEC OPENCODE
cd "$here"
GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off go test -count=1 -timeout 900s "$@" .
