#!/usr/bin/env bash
set -euo pipefail
umask 077
unset OC_DEV oc_native_key
here=$(cd "$(dirname "$0")" && pwd -P)
server=$(dirname "$here")
install_store=false
if [[ ${1:-} == --nix-install ]]; then
  [[ $# == 3 && $2 =~ ^/nix/store/[a-z0-9]{32}-openchamber-native-[A-Za-z0-9.+-]+$ &&
     $2 == "${out:-}" && -d ${NIX_BUILD_TOP:-} ]]
  install_store=true
  shift
fi
archive=
if [[ ${1:-} == --from-off ]]; then
  [[ $# == 4 && $3 =~ ^[0-9a-f]{64}$ ]] || {
    echo 'Usage: pack:blood --from-off trusted.tar.gz SHA256 output.tar.gz' >&2
    exit 2
  }
  archive=$(realpath -e "$2")
  digest=$3
  shift 3
fi
resources_only=false
if [[ ${1:-} == --resources-only ]]; then resources_only=true; shift; fi
account=
account_mode=off
if [[ ${1:-} == --account || ${1:-} == --account-loopback ]]; then
  if [[ $1 == --account-loopback ]]; then account_mode=loopback; fi
  account=$(realpath "${2:?Pass the private unpacked Core node_modules directory}")
  shift 2
fi
out=$(realpath -m "${1:?Pass an archive path in a private directory under /tmp/opencode}")
ui=$(realpath "${2:-$server/../../dist}")
if (( $# >= 2 )); then shift 2; else shift; fi
for package in "$@"; do [[ $package == /* ]] || exit 2; done
[[ ! -e $out && -d $(dirname "$out") && ( $out == /tmp/opencode/* || $install_store == true ) ]] || {
  echo 'Expected a new archive path under /tmp/opencode and an optional UI directory' >&2
  exit 2
}
[[ $(uname -s) == Linux && $(uname -m) =~ ^(x86_64|aarch64)$ ]]
multiarch=$(uname -m)-linux-gnu
# Account ships this Bun as libexec/owner-bun.
bun_version=$(bun --version) || bun_version=missing
[[ $bun_version == 1.4.5 ]] || {
  echo "Expected Bun 1.4.5 on PATH, found $bun_version ($(command -v bun || true))" >&2
  exit 1
}
source "$here/scratch.sh"
# Stage marks go to stderr.
oc_mark() { printf 'oc-time\t%s\t%s\n' "$EPOCHREALTIME" "$1" >&2; }
export -f oc_mark
export LC_ALL=C
# The compiler's own choice needs AVX2, or a Raspberry Pi 5 on arm64. Node, which
# ran the server before, starts on any 64-bit processor.
export BLOOD_CPU=generic
# A kit brings the compiler that keeps programs working on glibc 2.28.
kit=$(realpath -m "${OC_NATIVE_PREFIX:-/}/../..")
if [[ -n ${OC_NATIVE_PREFIX:-} && -x $kit/toolchain/bin/clang ]]; then
  export PATH="$kit/toolchain/bin:$PATH" OC_KIT_TOOLCHAIN="$kit/toolchain"
  export OC_OPENSSL_INCLUDE="$OC_NATIVE_PREFIX/include"
  # Packed relocations need glibc 2.36.
  export BLOOD_NO_RELR=1
fi
pack_install() {
  # Nix brings its own C library.
  if [[ ${install_store:-false} != true ]]; then
    oc_mark "system floor"
    bash "$here/floor.sh" "$work/install"
  fi
  oc_mark archive
  TIMEFORMAT='Archive creation and reproducibility check: %3R seconds'
  local flags=(-C "$work/install" --sort=name --format=gnu --mtime=@0 --owner=0 --group=0 --numeric-owner --mode=u=rwX,go=rX)
  # Stream the second pass straight to cmp, even on a nearly full volume.
  time {
    (set -C; tar "${flags[@]}" -cf - . | gzip -n > "$work/first")
    tar "${flags[@]}" -cf - . | gzip -n | cmp "$work/first" -
  }
  oc_mark "archive check"
  rm -rf "$work/install"
  bash isolated.sh bun --no-install "$here/check.mjs" "$work/first"
  ln -T "$work/first" "$out"
  sha256sum "$work/native" "$out"
}
if [[ -n $archive ]]; then
  # Reuse the pinned server, data and UI together. Only the CLI pair changes.
  oc_scratch oc-repack
  work=$oc_root
  cd "$server"
  cp --reflink=auto -- "$archive" "$work/input"
  (cd "$work" && printf '%s  input\n' "$digest" | sha256sum --strict -c -)
  mkdir "$work/install"
  tar -xzf "$work/input" -C "$work/install"
  (
    cd "$work/install"
    [[ -x bin/openchamber-server && -x libexec/server && -s dist/index.html ]]
    sha256sum --strict --quiet -c SHA256SUMS
    if [[ -f ui-server.sha256 ]]; then sha256sum --strict --quiet -c ui-server.sha256; fi
    if [[ -f ACCOUNT.sha256 ]]; then sha256sum --strict --quiet -c ACCOUNT.sha256; fi
    ln libexec/server "$work/native"
    rm -f bin/openchamber bin/openchamber-native libexec/oc-session-cli libexec/oc-cli-commands
    sed -i -E '\#^[0-9a-f]{64}  (bin/openchamber(-native)?|libexec/oc-(session-cli|cli-commands))$#d' SHA256SUMS
  )
  bash integration/cli-native-package/add.sh "$work/install"
  pack_install
  oc_mark end
  exit 0
fi
if (( $# )) || [[ -v OC_GUEST_CATALOG_SHA256 ]]; then
  OC_GUEST_CATALOG_SHA256=$(go run "$server/integration/guest-launch/package.go" --check "$@")
  export OC_GUEST_CATALOG_SHA256
fi
oc_mark setup
blood=$(command -v "${BLOOD:-blood}") || { echo "Put the Blood compiler on PATH or pass it in BLOOD" >&2; exit 2; }
source "$here/blood-inputs.sh"
oc_blood_inputs "$server" "$blood"
db=
if $install_store; then
  oc_root=$(mktemp -d "$NIX_BUILD_TOP/oc-dist.XXXXXXXX")
elif [[ -n ${OC_BUILD_CACHE:-} ]]; then
  # Blood ties a store to one checkout path. From another path it only warns
  # and builds the sources it finds at the old one, so the stage name is fixed.
  cache=$(realpath -e "$OC_BUILD_CACHE")
  [[ -O $cache && $(stat -c %a "$cache") == 700 ]] || { echo 'The build cache must be private (0700)' >&2; exit 2; }
  exec 8> "$cache/lock"
  flock -n 8 || { echo 'Another build is using this cache' >&2; exit 1; }
  # Blood tracks sources, headers and libraries itself. The key also separates
  # compilers, the pinned dependency set and system development files.
  inputs=${OC_BUILD_INPUTS:?Pass the dependency checksum file with OC_BUILD_CACHE}
  key=$({
    sha256sum < "$(realpath "$blood")"
    sha256sum < "$(realpath "$(command -v clang)")"
    sha256sum < "$inputs"
    echo "$BLOOD_CPU"
    find -L /usr/include /usr/lib/clang "/usr/lib/gcc/$multiarch" -type f -printf '%p %s %T@\n' | sort
    find -L "/usr/lib/$multiarch" /usr/bin/ld -maxdepth 1 -type f \
      \( -name 'lib*.so*' -o -name '*.[ao]' -o -name 'ld*' \) -printf '%p %s %T@\n' | sort
  } | sha256sum | cut -c1-16)
  db=$cache/server-$key
  mkdir -p "$db"
  echo "Build cache: server-$key"
  tools=$cache/tools-$(bash "$here/cache-key.sh" "$blood")
  mkdir -p "$tools/go"
  export GOCACHE=$tools/go
  echo "Build cache: ${tools##*/}"
  oc_scratch oc-dist cached
else
  unset GOCACHE
  oc_scratch oc-dist
fi
# Blood requires the cache outside the checkout. Keep both under oc_cleanup.
work=$oc_root/packages/server-blood
export BUN_INSTALL_CACHE_DIR="${BUN_INSTALL_CACHE_DIR:-$HOME/.bun/install/cache}"
export LC_ALL=C TMPDIR=$work HOME=$work/home
export XDG_CACHE_HOME="$oc_root/cache" BLOOD_STD_SNAPSHOT=0
pkgs=$XDG_CACHE_HOME/$blood_cache
mkdir -p "$HOME" "$pkgs"
case $(uname -m) in aarch64) awslc=linux-arm64 ;; *) awslc=linux-x64 ;; esac
bash "$here/awslc.sh" "$pkgs" "$awslc" "${OC_AWSLC:-$receipts}"
for receipt in "$receipts"/.{git,tag,ws}-*; do
  if [[ -f $receipt ]]; then cp "$receipt" "$pkgs/"; fi
done
unset LD_LIBRARY_PATH LD_PRELOAD BLOOD_DB
cd "$server"
oc_mark voice
bash distribution/voice.sh "$work"
oc_mark "Go archive"
source "$here/go.sh"
oc_mark packages
source "$here/clang.sh"
cp workspace.blood "$work/"
cp "$blood_lock" "$work/package.lock"
while read -r hash; do
  source="$receipts/$hash"
  [[ -d $source ]] || { echo "Missing offline Blood package: $hash" >&2; exit 1; }
  cp -R "$source" "$pkgs/"
done < <(sed -n 's/.*hash: "blake3:\([0-9a-f]*\)".*/\1/p' "$blood_lock" | sort -u)
[[ ! -e "$work/../web" && ! -L "$work/../web" ]]
if [[ ${OC_INDEPENDENT_BUILD:-} == 1 ]]; then
  [[ ! -e /src/packages/web && ! -L /src/packages/web && ! -e ../web && ! -L ../web ]]
  echo "No packages/web before resources.sh: /src, /work/source and release tree"
fi
oc_mark resources
mode=standalone
if [[ -n $account ]]; then mode=account; fi
bash distribution/sources.sh "$work" "$mode"
if [[ -n ${OC_KIT_TOOLCHAIN:-} ]]; then
  # Blood lets C of a foreign package read only the headers of the host. So pty,
  # the one such package, joins the workspace. Its content is the locked one.
  hash=$(awk '$1 == "name:" { pty = $2 == "\"pty\"" } pty && $1 == "hash:" { gsub(/"|blake3:/, "", $2); print $2 }' "$work/package.lock")
  cp -R "$pkgs/${hash:?pty is not in package.lock}" "$work/domains/pty"
  chmod -R u+w "$work/domains/pty"
  awk '/^ *LockedDep \{$/ { block = ""; held = 1 } held { block = block $0 ORS } !held { print }
    held && /^    \}$/ { if (block !~ /name: "pty"/) printf "%s", block; held = 0 }' "$work/package.lock" > "$work/package.lock.new"
  mv "$work/package.lock.new" "$work/package.lock"
  sed -i 's/Dep { name: "pty", source: .Blood, allow_ffi: true }/Dep { name: "pty", allow_ffi: true }/' "$work"/{server,domains/octerminal}/package.blood
fi
BLOOD="$blood" bash distribution/resources.sh "$work" "$@"
if [[ -n $account ]]; then
  bash distribution/account.sh "$work" "$account" "$account_mode"
fi
oc_mark "native CLI"
bash integration/cli-native-package/build.sh "$work"
(
  cd "$work"
  oc_mark "server sources"
  sha256sum package.lock
  PATH="$work" GIT_ALLOW_PROTOCOL=file "$blood" pkg fetch
  cp "$server/../../ui-dist.sha256" "$work/ui-dist.sha256"
  bun --no-install --no-env-file "$here/shell-pins.mjs" "$work" "$ui" "$work/ui-dist.sha256"
  bash "$server/isolated.sh" bun --no-install "$here/route-ids.mjs" "$work/server"
  if [[ -n $db ]]; then
    root=$db/k2-cache/checkout-root.main
    if [[ -e $root && $(< "$root") != "$work" ]]; then
      echo "Build cache belongs to $(< "$root"), expected $work" >&2
      exit 1
    fi
    export BLOOD_DB=$db
  fi
  oc_mark "server check"
  "$blood" check
  oc_mark "server lint"
  "$blood" lint server
  if $resources_only; then exit 0; fi
  if [[ -n $account ]]; then
    BLOOD="$blood" bash integration/profile-handoff/build-managed.sh --prepare-only
    [[ -s include/oc_account.inc && -s include/owner_image.h ]]
  fi
  [[ -s include/oc_shell.inc && -s include/oc_builtin.inc && -s include/oc_page.inc ]]
  if (( $# )); then [[ -s include/oc_guests.inc ]]; fi
  bash "$server/isolated.sh" bun --no-install "$here/stage.mjs" --inputs "$work" "${OC_PRIVATE_WORKFLOW:-paired}" "$mode"
  oc_native_key=$(find "$work/include" "$work/lib" integration/darwin-channel/local.h -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
  source "$here/clang.sh"
  oc_mark "server release"
  TIMEFORMAT='server.main --release: %3R seconds'
  time "$blood" build server.main --release -o "$work/native"
  if [[ -n $db ]]; then [[ $(< "$db/k2-cache/checkout-root.main") == "$work" ]]; fi
)
if ! $resources_only && ! $install_store; then
  # JS modules of the npm package call the Blood code through this file.
  oc_mark "Node addon"
  BLOOD="$blood" BLOOD_CC="$work/clang" /usr/bin/node "$here/npm/build-native.mjs" "$work/openchamber.node"
fi
oc_mark install
if $resources_only; then
  resources=("$work"/{lib/libocgittransport.a,oc-workflow-vm})
  if [[ ${OC_PRIVATE_WORKFLOW:-paired} == paired ]]; then resources+=("$work/oc-workflow-engine"); fi
  sha256sum "${resources[@]}" "$work"/{npm-owner,openchamber-native,oc-cli-commands}
  if [[ -n $account ]]; then
    cd "$work"
    sha256sum registration.so
    nm -g --defined-only lib/libocgittransport.a | grep -w 'T oclaunch_native_page_io'
  fi
  oc_mark end
  exit 0
fi
stage_tools=()
node=/usr/bin/node
if $install_store; then
  node=${OC_NIX_NODE:?}
  stage_tools=("${OC_NIX_LOADER:?}" "${OC_NIX_LIB:?}" "${OC_NIX_SHELL:?}")
fi
bash isolated.sh bun --no-install "$here/stage.mjs" "$work/native" "$ui" "$work/install" "${OC_NATIVE_PREFIX:-}" "$work/lib" "${OC_PRIVATE_WORKFLOW:-paired}" "${stage_tools[@]}"
oc_mark "OpenCode server"
core=$(OPENCHAMBER_OPENCODE_SERVER_OFFLINE=1 "$node" --input-type=module -e 'import { ensureBundledOpenCodeServer } from "../../scripts/lib/bundled-opencode-server.mjs";
  console.log(ensureBundledOpenCodeServer(process.cwd() + "/../.."));')
cp -R "$core" "$work/install/libexec/opencode-server"
if $install_store; then
  install -m755 "$node" "$work/install/libexec/opencode-server/node"
fi
(
  cd "$work/install"
  find libexec/opencode-server -type f -print0 | sort -z | xargs -0 sha256sum >> SHA256SUMS
  # Only a fresh compilation can issue this receipt. CLI repacks keep the original.
  find dist -type f -print0 | sort -z | xargs -0 sha256sum | cmp "$work/ui-dist.sha256" -
  sha256sum libexec/server > ui-server.sha256
  cat "$work/ui-dist.sha256" >> ui-server.sha256
  sha256sum ui-server.sha256 >> SHA256SUMS
  if ! $install_store; then
    install -m 755 "$work/openchamber.node" bin/openchamber.node
    sha256sum bin/openchamber.node >> SHA256SUMS
  fi
)
mv -T "$work/data" "$work/install/data"
install -m 755 distribution/voice-desktop.sh "$work/install/bin/desktop"
if [[ -n $account ]]; then
  oc_mark "Account install"
  (
    cd "$work/install"
    mkdir -p packages
    mkdir packages/server-blood
    cp -p "$(command -v bun)" libexec/owner-bun
    cp -p "$work"/{managed,owner-bun,live-noexec.so,registration.so,core.node,load.cjs} packages/server-blood/
    printf "require('./core.node');\n" | cmp - packages/server-blood/load.cjs
    modules=packages/server-blood/node_modules
    mv -T "$work/node_modules" "$modules"
    legacy=$modules/@openchamber/account-core
    if [[ -L $legacy && $(readlink "$legacy") == ../../../account-core/src ]]; then rm "$legacy"; fi
    [[ ! -e $modules/@opencode/core/dist/chunks/oc-turns.mjs ]]
    # Older offline kits included the retired owner's extra Express package.
    if [[ -e $modules/express ]]; then
      [[ $(realpath -e "$modules/express") == "$PWD/$modules/express" ]]
      core=$(realpath -e "$modules/@opencode/core")
      [[ $core/ != "$PWD/$modules/express/"* ]]
      jq -e '.name=="express" and .version=="5.2.1"' "$modules/express/package.json" >/dev/null
      find "$modules" -name package.json -print0 | xargs -0 jq \
        'if any(.dependencies,.optionalDependencies,.peerDependencies; . // {} | has("express")) then error(input_filename) else empty end'
      rm -r "$modules/express"
    fi
    find . -type l -print0 | while IFS= read -r -d '' link; do
      target=$(realpath -e "$link")
      [[ $target == "$PWD" || $target == "$PWD/"* ]]
    done
    find packages libexec/owner-bun -type f -print0 | sort -z | xargs -0 sha256sum > ACCOUNT.sha256
  )
fi
(cd "$work/install" && sha256sum --strict --quiet -c "$work/native-inputs.sha256")
if $install_store; then
  (cd "$work/install" && sha256sum --strict --quiet -c SHA256SUMS ui-server.sha256)
  # A cross-device move must unlink files in the staged read-only SDK directories.
  find -P "$work/install" -type d -exec chmod u+w -- {} +
  mv -T "$work/install" "$out"
  exit 0
fi
pack_install
if [[ -n $db ]]; then
  # This build owns the lock. Objects made with other tools are never reused.
  for old in "$cache"/tools-*; do
    if [[ $old != "$tools" ]]; then rm -rf --one-file-system -- "$old"; fi
  done
fi
oc_mark end
