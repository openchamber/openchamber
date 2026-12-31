#!/bin/bash
# Go transport tests for this system. Needs Go 1.27.0 and a C compiler.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/oc-transport.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export GOENV=off GOWORK=off GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOFLAGS='-tags=netgo -trimpath' CGO_ENABLED=1
export GOCACHE="${GOCACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/blood/go-test}"
source integration/mac-package/limits.sh
[[ $(go env GOVERSION) == go1.27.0 ]]
mkdir -p "$work/git/plat"
ln -s "$PWD"/git/{*.go,go.mod,text,transfer} "$PWD/integration/darwin-channel/local.h" "$work/git/"
ln -s "$PWD"/git/plat/* "$PWD/integration/darwin-process/process.h" "$work/git/plat/"
vendor=$(go env GOROOT)/src/cmd/vendor/golang.org/x/sys
mkdir "$work/git/sys"
ln -s "$vendor/LICENSE" "$vendor/PATENTS" "$vendor/unix" "$work/git/sys/"
printf 'module golang.org/x/sys\n\ngo 1.22\n' > "$work/git/sys/go.mod"
# The server provides these three. Consent never calls them.
printf 'int och_has(void){return 0;}\nint och_stores_ready(void){return 0;}\nint ocrb_read(void){return 0;}\n' > "$work/host.c"
${CC:-cc} -c "$work/host.c" -o "$work/host.o"
ar -rc "$work/libhost.a" "$work/host.o"
cd "$work/git"
CGO_LDFLAGS="$work/libhost.a" go test -exec '/usr/bin/env -u GOMAXPROCS' -vet=off -count=1 -v ./plat . -run 'Root|Files|Departed|Command|Server|Guardian|Program|Environment|Consent'
echo "$(uname -sm): transport passed"
