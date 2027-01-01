#!/usr/bin/env bash
# Runs the Go tests beside the server's Go sources, in the same folder layout a release builds its archive from.
#   check.sh [go test flags]
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'chmod -R u+w -- "${work:?}"; rm -rf -- "${work:?}"' EXIT
mkdir "$work/include" "$work/lib"
account=
OC_GO_SOURCES_ONLY=1 source distribution/go.sh
# The tests of other folders have runners of their own.
rm -f -- "$work"/git/*_test.go
cp server/*_test.go "$work/git/"
cd "$work/git"
mkdir sys
ln -s "$(go env GOROOT)/src/cmd/vendor/golang.org/x/sys/unix" sys/
printf 'module golang.org/x/sys\n\ngo 1.27\n' > sys/go.mod
GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off CGO_ENABLED=1 GOFLAGS=-mod=mod \
  go test -count=1 -tags netgo -buildvcs=false -timeout 60s "$@" .
