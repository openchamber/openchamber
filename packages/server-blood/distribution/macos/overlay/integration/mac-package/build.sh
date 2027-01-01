#!/bin/bash
# Build the macOS OFF package from a prepared source tree.
#   build.sh KIT CORE_SHA256 NATIVE_SHA256 PREFIX
# Run from a private copy of packages/server-blood. KIT is the output of
# mac-deps collect. PREFIX is where the package will live: the paired
# images name each other by absolute path. The package appears in $PWD/install.
set -euo pipefail
umask 077
[[ $(uname -sm) == 'Darwin arm64' && $(id -u) != 0 && $# == 4 ]]
tree=$(pwd -P) kit=$(cd "$1" && pwd -P) core_sha=$2 native_sha=$3 prefix=$4
here=$tree/integration/mac-package
[[ $tree =~ ^/private/tmp/opencode/[A-Za-z0-9._/-]+/packages/server-blood$ && $prefix =~ ^/[A-Za-z0-9._/-]+$ ]]
[[ ! -e install && ! -e lib && ! -e managed && ! -e core.node && ! -e oc-workflow-vm && ! -e npm-owner ]]
blood=$(command -v "${BLOOD:-blood}") bun=$(realpath "$(command -v "${BUN:-bun}")")
server=$prefix/packages/server-blood
export BLOOD="$blood" LC_ALL=C CC=clang CGO_ENABLED=1 BLOOD_STD_SNAPSHOT=0
export GOENV=off GOWORK=off GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOFLAGS='-buildvcs=false -trimpath -tags=netgo'
source "$here/limits.sh"
step() { printf '\n== %s\n' "$*"; }

step inputs
go -C integration/mac-deps build -o "$tree/mac-deps" .
MACOSX_DEPLOYMENT_TARGET=$(./mac-deps accept "$kit/native" "$kit/native.json" "$native_sha")
export MACOSX_DEPLOYMENT_TARGET
cp -R "$kit/native/lib" lib
cp -R "$kit/native/include/." include/
lipo "$bun" -verify_arch arm64
[[ $("$bun" --version) == 1.4.5 ]]
"$blood" --version
oc_blood "$blood"
[[ $(go env GOVERSION GOOS GOARCH | tr '\n' ' ') == 'go1.27.0 darwin arm64 ' ]]

step execution filter
clang -std=gnu11 -O2 -Wall -Wextra -Werror -dynamiclib integration/darwin-process/noexec.c \
  -install_name @rpath/live-noexec.dylib -o live-noexec.dylib

step Go libraries
vendor=$(go env GOROOT)/src/cmd/vendor/golang.org/x/sys
mkdir git/sys
cp -R "$vendor/LICENSE" "$vendor/PATENTS" "$vendor/unix" git/sys/
printf 'module golang.org/x/sys\n\ngo 1.22\n' > git/sys/go.mod
cp integration/darwin-channel/local.h git/
cp integration/darwin-process/process.h git/plat/
cp integration/darwin-channel/local.h integration/native-delivery/delivery.go integration/core-independent/
rm -f include/libocgittransport.h
(cd git && go build -buildmode=c-archive -o ../lib/libocgittransport.a .)
mv lib/libocgittransport.h include/
(cd integration/core-independent && go build -buildmode=c-shared \
  -ldflags '-extldflags=-Wl,-install_name,@rpath/registration.dylib' \
  -o "$tree/registration.dylib" registration.go delivery.go)
lipo registration.dylib -verify_arch arm64

step workflow host
bash integration/darwin-image/build.sh "$tree"

step npm owner
cp integration/darwin-channel/local.h integration/darwin-process/process.h integration/native-npm-owner/owner/
bash integration/native-npm-owner/build.sh "$tree"
lipo npm-owner -verify_arch arm64

step Core
./mac-deps install "$tree/node_modules" "$kit" "$core_sha"
(cd node_modules/@opencode/core/dist/chunks && shasum -a 256 -c "$tree/integration/core-native/core-chunks.sha256")
install -m 444 integration/core-native/load.cjs load.cjs
bash integration/core-native/build.sh "$tree"
LOAD="$server/load.cjs" BUN="$prefix/libexec/owner-bun" bash integration/profile-handoff/build-guard.sh "$tree/owner-bun"

step supervisor
flags=(-std=gnu11 -O2 -Wall -Wextra -Werror -Idomains/ocruntimebinding -Iintegration
  -DOC_MANAGED_OWNER -DOC_TRUSTED_LAUNCH -DOC_LAUNCH_PROOF -DOC_MANAGED_UNLOCK -DOC_MANAGED_DELIVERY
  -DOC_PAIRED_CORE -DOC_PROMPT_OWNER "-DOC_BUN=\"$server/owner-bun\""
  "-DOC_RUNTIME=\"$server/node_modules/@opencode/core/dist/instance.js\"" "-DOC_NATIVE=\"$prefix/libexec/server\"")
clang "${flags[@]}" -include integration/darwin-process/registry.h -c domains/ocruntimebinding/registry.c -o registry.o
clang "${flags[@]}" integration/profile-handoff/{supervisor,policy-writer,policy-channel}.c \
  integration/policy-owner/policy-owner.c registry.o -lsqlite3 -o managed
rm registry.o
# Pin after signing. Nothing may sign this file again.
codesign -s - -f -o runtime,hard,kill managed
chmod 500 managed
./mac-deps owner "$tree/managed" > managed.pin
[[ $(wc -l < managed.pin) -eq 3 && $(head -1 managed.pin) == "-DOC_OWNER_IMAGE=\"$tree/managed\"" ]]

step server
# Go's certificate and resolver code needs the last three system libraries.
{
  printf '#!/bin/bash\nexec clang '
  printf '%q ' "-DOC_OWNER_IMAGE=\"$server/managed\"" "$(sed -n 2p managed.pin)" "$(sed -n 3p managed.pin)" \
    -D_DARWIN_C_SOURCE -ffp-contract=off -isystem "$tree/include" "-I$tree/integration" "-L$tree/lib" '-Wl,-rpath,@executable_path/../lib' \
    -framework CoreFoundation -framework Security -lresolv -Qunused-arguments
  printf '"$@"\n'
} > managed-cc
chmod 500 managed-cc
"$blood" check
BLOOD_CC="$tree/managed-cc" "$blood" build server.main --release -o "$tree/main-server"
lipo main-server -verify_arch arm64

step package
./mac-deps assemble "$tree" "$tree/install" "$bun"
