#!/bin/bash
set -euo pipefail
work=$(realpath -e "$1")
[[ $work == /tmp/opencode/oc-dist.*/packages/server-blood && ! -e $work/managed ]]
cp ../../package.json "$work/../../package.json"
cp isolated.sh profile-guard.mjs live-noexec.c.in "$work/"
cp -R --reflink=auto "$2" "$work/node_modules"
bash isolated.sh bun --no-install integration/core-independent/launch.mjs "$work" "${3:-off}"
cd "$work"
clang -x c -fPIC -shared live-noexec.c.in -o live-noexec.so
cp integration/native-delivery/delivery.go integration/darwin-channel/local.h integration/core-independent/
GOENV=off GOWORK=off GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local CGO_ENABLED=1 \
  go build -buildvcs=false -trimpath -buildmode=c-shared -o registration.so integration/core-independent/{registration,delivery}.go
