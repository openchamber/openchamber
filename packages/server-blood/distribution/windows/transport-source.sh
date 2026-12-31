#!/bin/bash
# Stage the same offline module for the Windows producer and adapter checks.
set -euo pipefail
umask 077
[[ $# == 1 ]] || { echo 'transport-source.sh OUTPUT' >&2; exit 2; }
here=$(realpath -e "$(dirname "$0")")
root=$(realpath -e "$here/../..")
export GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off
mkdir "$1"
cd "$1"
mkdir plat sys
ln -s "$(go env GOROOT)/src/cmd/vendor/golang.org/x/sys/windows" sys/windows
printf 'module golang.org/x/sys\n\ngo 1.27\n' > sys/go.mod
printf 'module ocplace\n\ngo 1.27\n\nrequire golang.org/x/sys v0.0.0\nreplace golang.org/x/sys => ./sys\n' > go.mod
cp "$here"/overlay/domains/ocdirlock/{nt.c,windows.c,rename.c,winfs.c,machine.c,winfs.h} plat/
cp "$here"/git-transport/plat/*_windows.go plat/
cp -R "$root/integration/place-transfer" transfer
cp "$root/integration/git-live-sdk/transport.go" "$here"/git-transport/*_windows.go \
  "$root"/server/{external_core,git_fetch,git_ssh,git_tools_windows,theme_http,project_context}.go \
  "$root"/server/{space_io,place,place_vectors,journey,resources,docker_setup,grants,setup_journal,space_notes}.go \
  "$root"/server/{archive,archive_store,archive_bridge}.go "$root"/server/push_*.go .
