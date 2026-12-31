cp integration/git-live-sdk/server-signals.h "$work/include/"
# Keep cgo's random TMPDIR children outside the source directory. Otherwise
# -trimpath records ./go-build<random>/... in the server's Go line table.
mkdir "$work/git"
cp server/external_core.go server/git_ssh.go "$work/git/"
cp -R integration/place-transfer "$work/git/transfer"
cp -R integration/transport/plat "$work/git/plat"
printf 'module ocplace\n\ngo 1.27\n\nrequire golang.org/x/sys v0.0.0\nreplace golang.org/x/sys => ./sys\n' > "$work/git/go.mod"
cp integration/git-live-sdk/transport.go server/git_fetch.go server/theme_http.go server/push_*.go server/space_io.go server/place.go server/place_vectors.go server/journey.go server/resources.go server/docker_setup.go server/grants.go server/setup_journal.go server/space_notes.go server/archive.go server/archive_store.go server/archive_bridge.go server/project_context.go "$work/git/"
if [[ -n $account ]]; then cp integration/native-account-runtime/account_lease.go "$work/git/"; fi
if [[ -n $account ]]; then cp integration/native-client-registry/registry.go "$work/git/"; fi
if [[ -n $account ]]; then cp integration/native-account-pages/*.go "$work/git/"; fi
if [[ -n $account ]]; then cp integration/native-account-sync/*.go "$work/git/"; fi
if [[ -n $account ]]; then cp integration/native-login/*.go integration/account-activation/*.go "$work/git/"; fi
(
  cd "$work/git"
  if [[ -n $account ]]; then
    text=/usr/local/go/src/vendor/golang.org/x/text
    mkdir -p text/unicode
    cp -R "$text/transform" text/
    cp -R "$text/unicode/norm" text/unicode/
    printf 'module golang.org/x/text\n\ngo 1.22\n' > text/go.mod
    printf '\nrequire golang.org/x/text v0.0.0\nreplace golang.org/x/text => ./text\n' >> go.mod
  fi
  if [[ ${OC_GO_SOURCES_ONLY:-} == 1 ]]; then exit 0; fi
  export GOENV=off GOWORK=off GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off CGO_ENABLED=1
  mkdir sys
  ln -s "$(go env GOROOT)/src/cmd/vendor/golang.org/x/sys/unix" sys/
  printf 'module golang.org/x/sys\n\ngo 1.27\n' > sys/go.mod
  go build -trimpath -buildvcs=false -tags netgo -buildmode=c-archive \
    -o ../lib/libocgittransport.a .
  mv ../lib/libocgittransport.h ../include/
)
