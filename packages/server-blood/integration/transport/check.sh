#!/usr/bin/env bash
# Linux process boundaries owned by the Go transport. No packaged server.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
kit=${OC_BLOOD_KIT:-$HOME/.local/share/openchamber-build/linux-x64-v2}
lib=${OC_NATIVE_PREFIX:-$kit/sysroot/usr}/lib/x86_64-linux-gnu
cache=${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/blood/go-test
mkdir -p "$cache"
native=()
if [[ -n ${OC_TEST_SERVER:-} ]]; then
  # Git starts the server again as SSH_ASKPASS with a clean environment.
  # Keep the dev binary's two link-time library paths visible there too.
  server_lib=$(dirname "$(realpath "$OC_TEST_SERVER")")/lib
  native=(--ro-bind "$OC_TEST_SERVER" /native/server --ro-bind "$server_lib" /native/lib
    --ro-bind "$server_lib" "$server_lib" --ro-bind "$lib" "$lib")
fi
if [[ -n ${OC_TEST_WORKFLOW_VM:-} ]]; then
  native+=(--ro-bind "$OC_TEST_WORKFLOW_VM" /native/oc-workflow-vm)
fi
exec bwrap --unshare-all --die-with-parent --clearenv \
  "${native[@]}" \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --ro-bind "$lib" /kit --ro-bind "$(command -v bun)" /tools/bun \
  --ro-bind "$PWD/server" /server --ro-bind "$PWD/integration" /integration \
  --ro-bind "$PWD/domains/ocruntimebinding" /binding --bind "$cache" /cache \
  --dev /dev --proc /proc --tmpfs /tmp --dir /home/test --dir /etc \
  --setenv HOME /home/test --setenv PATH /tools:/usr/local/go/bin:/usr/bin:/bin \
  --setenv GOCACHE /cache --setenv GOMAXPROCS 2 --setenv GOPROXY off --setenv GOTOOLCHAIN local \
  --chdir /tmp -- bash -euo pipefail -c '
    # ssh-keygen needs a local user record. No host profiles are mounted.
    echo "test:x:$(id -u):$(id -g)::/home/test:/bin/sh" > /etc/passwd
    mkdir src
    cd src
    mkdir text
    ln -s /usr/local/go/src/vendor/golang.org/x/text/{transform,unicode} text/
    echo "module golang.org/x/text" > text/go.mod
    printf "module ocplace\n\ngo 1.27\nrequire golang.org/x/text v0.0.0\nreplace golang.org/x/text => ./text\n" > go.mod
    mkdir sys
    ln -s /usr/local/go/src/cmd/vendor/golang.org/x/sys/unix sys/
    printf "module golang.org/x/sys\n\ngo 1.27\n" > sys/go.mod
    printf "require golang.org/x/sys v0.0.0\nreplace golang.org/x/sys => ./sys\n" >> go.mod
    ln -s /integration/transport/plat plat
    ln -s /integration/place-transfer transfer
    ln -s /binding/{client.c,wire.h} /integration/profile-handoff/ochandoff/{*.h,lease.c} \
      /server/*.go /integration/{git-live-sdk/transport,native-client-registry/registry}.go \
      /integration/{native-account-pages,native-account-sync,native-login,account-activation,transport}/*.go \
      /integration/native-account-runtime/account_lease{,_test}.go .
    # libgit2 symbols are weak in cgo. Keep the library loaded across child restarts.
    exec go test -count=1 -tags netgo -buildvcs=false -timeout 45s \
      -ldflags="-extldflags=-Wl,--disable-new-dtags,-rpath,/kit,--no-as-needed,-L/kit,-lgit2,-rpath-link,/kit" . "$@"
  ' bash "$@"
