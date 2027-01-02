#!/usr/bin/env bash
# Keep the checkout as Blood's source root. Only native build products and
# compiler state live in the per-checkout, per-author directory.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
server=$(pwd -P)
[[ $# == 0 || $1 == test || ( $# == 1 && $1 == --account-loopback ) || ( $# -gt 1 && $1 == --guest-packages ) ]] ||
  { echo 'Usage: dev.sh [--account-loopback | --guest-packages DIR ... | test TARGET...]' >&2; exit 2; }
slot=${OC_BLOOD_SLOT:-}
[[ ${slot:-default} =~ ^[a-zA-Z0-9][a-zA-Z0-9_-]*$ ]] || { echo 'Invalid OC_BLOOD_SLOT' >&2; exit 2; }
arch=x64
if [[ $(uname -m) == aarch64 ]]; then arch=arm64; fi
kit=${OC_BLOOD_KIT:-$HOME/.local/share/openchamber-build/linux-$arch-$([[ $arch == arm64 ]] && echo v5 || echo v4)}
if [[ -z ${BLOOD:-} && -x $HOME/.local/opt/blood-0.0.30/blood ]]; then
  BLOOD=$HOME/.local/opt/blood-0.0.30/blood
fi
BLOOD=$(command -v "${BLOOD:-blood}") || { echo 'Install Blood 0.0.30 or set BLOOD' >&2; exit 1; }
export BLOOD
export XDG_CACHE_HOME=${XDG_CACHE_HOME:-$HOME/.cache}
if [[ -d $kit ]]; then
  export OC_BLOOD_PACKAGES=${OC_BLOOD_PACKAGES:-$kit/blood/pkgs}
  export OC_NATIVE_PREFIX=${OC_NATIVE_PREFIX:-$kit/sysroot/usr}
  export OC_VOICE_SDK=${OC_VOICE_SDK:-$kit/sdk}
fi
source distribution/blood-inputs.sh
source stores.sh
oc_blood_inputs "$server" "$BLOOD"
checkout=$XDG_CACHE_HOME/openchamber/blood/$(printf '%s' "$server" | sha256sum | cut -c1-16)
oc_store_tree "$XDG_CACHE_HOME/openchamber" "${checkout##*/}" "$server"
take_slot() {
  cache=$checkout/$1
  mkdir -p "$cache"
  [[ -O $cache && $(stat -c %a "$cache") == 700 && $cache == /* && $cache != "$server/"* ]] || {
    echo "Expected a private cache outside the checkout: $cache" >&2
    exit 2
  }
  exec 8>"$cache/lock"
  # Cleanup may have moved the slot away between these two lines.
  flock -n 8 && [[ $cache/lock -ef /dev/fd/8 ]] && touch "$cache/lock"
}
if [[ -n $slot ]]; then
  take_slot "$slot" || { echo "Blood slot $slot busy. Leave OC_BLOOD_SLOT empty to get a free one." >&2; exit 1; }
else
  # Runs without a name take the first free slot, so agents need no agreement.
  until take_slot default || take_slot auto-2 || take_slot auto-3 || take_slot auto-4 ||
    take_slot auto-5 || take_slot auto-6 || take_slot auto-7 || take_slot auto-8; do sleep 1; done
fi
work=$cache/libexec
unset BLOOD_DB LD_PRELOAD LD_LIBRARY_PATH oc_native_key
# A new slot starts from a checked one, also from another checkout:
# the compiler compares content, so only what differs is done again.
# libexec is copied, while Blood store files are hardlinked on the same cache
# filesystem; Blood detaches a shared pack before writing it, so each slot
# keeps only its own difference. OC_BLOOD_LINKED_SEED=0 copies tests instead.
# Waiting for a busy donor is cheaper than a first build. Copies share its lock.
# libexec/handoff names its own slot by absolute path, so it is built anew.
# tests.checked is not copied: for other sources the whole check is due again.
kind=$(printf '%s\n' "$("$BLOOD" --version)" "$arch" | sha256sum | cut -c1-16)
if [[ ! -e $cache/libexec && ! -e $cache/tests ]]; then
  for donor in $(ls -t "$XDG_CACHE_HOME"/openchamber/blood/*/*/tests.checked 2>/dev/null); do
    from=${donor%/tests.checked}
    [[ $(<"$donor") == "$kind" && -O $donor && $from != "$cache" ]] || continue
    if (
      exec 7<"$from/lock" && flock -s -w 60 7 || exit 1
      rm -rf "$cache/.seed" && mkdir "$cache/.seed"
      tar -C "$from" --exclude=libexec/handoff --exclude=libexec/server --exclude='libexec/server[.-]*' -cf - libexec |
        tar -C "$cache/.seed" -xf - || exit 1
      if [[ ${OC_BLOOD_LINKED_SEED:-1} == 0 ]]; then
        tar -C "$from" --exclude=tests/k2-tests -cf - tests |
          tar -C "$cache/.seed" -xf - || exit 1
      else
        for store in tests server-store domains; do
          [[ -d $from/$store ]] || continue
          cp -al "$from/$store" "$cache/.seed/$store" || exit 1
          rm -rf "$cache/.seed/$store/k2-tests"
        done
        while IFS= read -r -d '' lock; do
          rm -f "$lock" && : > "$lock" && chmod 600 "$lock" || exit 1
        done < <(find "$cache/.seed" \( -name '*.lock' -o -name owner \) -type f -print0)
      fi
      mv "$cache/.seed/libexec" "$cache/"
      rm -rf "$cache/server-store" "$cache/domains"
      mv "$cache/.seed/"* "$cache/"
    ); then echo "Started slot ${cache##*/} from $from" >&2; break; fi
  done
  rm -rf "$cache/.seed"
fi
printf '%s\n' "$kind" > "$cache/kind"
oc_tidy "$XDG_CACHE_HOME/openchamber" "$kind"
export OC_DEV=1 BLOOD_THREADS=${BLOOD_THREADS:-3} BLOOD_STD_SNAPSHOT=0
export GOCACHE=${GOCACHE:-$XDG_CACHE_HOME/go-build}
if [[ ! -e /usr/include/openssl/ssl.h && -e /usr/include/node/openssl/ssl.h ]]; then
  export OC_OPENSSL_INCLUDE=${OC_OPENSSL_INCLUDE:-/usr/include/node}
fi

# Blood ignores group-writable cache roots and looks in /tmp instead.
# Seed the exact private root the compiler will use, shared across slots.
if [[ -n ${OC_BLOOD_PACKAGES:-} ]]; then
  unset BLOOD_PKG_CACHE
  export BLOOD_CACHE_DIR=$XDG_CACHE_HOME/openchamber/blood-cache
  mkdir -p "$BLOOD_CACHE_DIR"
  [[ ! -L $BLOOD_CACHE_DIR && -O $BLOOD_CACHE_DIR && $(stat -c %a "$BLOOD_CACHE_DIR") == 700 ]] || {
    echo "Expected a private Blood cache: $BLOOD_CACHE_DIR" >&2
    exit 2
  }
  pkgs=$BLOOD_CACHE_DIR/${blood_cache#blood/}
  mkdir -p "$pkgs"
  # Only cold slots contend. Publish complete entries and recheck after
  # locking: even mv -n can fail on an existing destination (coreutils 9.4).
  seed_package_entry() (
    local name=${1##*/} temp
    flock 9
    [[ ! -e $pkgs/$name ]] || exit 0
    temp=$(mktemp -d "$pkgs/.seed.XXXXXXXX")
    trap 'rm -rf -- "$temp"' EXIT
    cp "${@:2}" "$1" "$temp/"
    mv -T "$temp/$name" "$pkgs/$name"
  ) 9<"$pkgs"
  for receipt in "$receipts"/.{git,tag,ws}-*; do
    if [[ -f $receipt && ! -e $pkgs/${receipt##*/} ]]; then seed_package_entry "$receipt"; fi
  done
  while read -r hash; do
    if [[ ! -d $pkgs/$hash ]]; then
      seed_package_entry "$receipts/$hash" -R
    fi
  done < <(sed -n 's/.*hash: "blake3:\([0-9a-f]*\)".*/\1/p' package.lock)
fi

source nosync.sh
account=1
mkdir -p "$work"/{lib,include}
source distribution/clang.sh
# Blood trims its shared cache but never the slot's own stores. An empty
# cache directory keeps this prune away from builds in other slots.
# stores.sh bounds the slots themselves.
trim_store() {
  local store=$cache/$scope size pruned
  size=$(du -sm --exclude=k2-cache/build "$store" 2>/dev/null | cut -f1) || :
  if ((${size:-0} > 2000)); then
    pruned=$(BLOOD_CACHE_DIR=$cache/empty-cache "$BLOOD" --db "$store" cache prune --max-gb 1 2>&1 </dev/null) ||
      echo "Could not trim $store: $pruned" >&2
  fi
}
# Until one whole check has passed, a store accepts no new or renamed function:
# each makes the compiler check the entire server again, 45 seconds instead of 2.
settle_store() {
  local store=$cache/$1
  [[ -f $store.checked && $(<"$store.checked") == "$kind" && -d $store ]] && return
  rm -f "$store.checked"
  if "$BLOOD" --db "$store" check > "$store.check.log" 2>&1; then printf '%s\n' "$kind" > "$store.checked"; fi
}
scope=server-store
if [[ ${1:-} == test ]]; then
  # A domain edit must stay testable with unfinished server sources. Only
  # native transport consumers need Go before their domain tests.
  scope=tests
  # OpenCode runs its plugins under Node. Where Bun also answers to the name
  # `node`, their tests would fail on what only Node has.
  if [[ -z ${OC_TEST_NODE:-} ]]; then
    for node in $(type -aP node); do
      [[ $("$node" -e 'console.log(process.versions.bun ? "bun" : "node")' 2>/dev/null) == node ]] || continue
      export OC_TEST_NODE=$node
      break
    done
  fi
  for target in "${@:2}"; do
    case "$target" in
      server|server/*|integration/*) scope=tests; break ;;
      domains/*) scope=domains ;;
    esac
  done
  if [[ $scope == domains ]]; then
    cmp package.lock domains/package.lock
    set -- "${@#domains/}"
    case " $* " in
      *" ocgitlive"*|*" octhemes"*|*" ocunlockedsource"*|*" ocaccountsource"*|*" ocruntimebinding"*) ;;
      *) trim_store; cd domains; oc_nosync; exec "$BLOOD" --db "$cache/domains" "$@" ;;
    esac
  fi
fi
trim_store
if [[ -x $HOME/.local/opt/bun-1.4.5/bun ]]; then
  export PATH="$HOME/.local/opt/bun-1.4.5:$PATH"
fi
if [[ -d $XDG_CACHE_HOME/openchamber/bun ]]; then
  export BUN_INSTALL_CACHE_DIR=${BUN_INSTALL_CACHE_DIR:-$XDG_CACHE_HOME/openchamber/bun}
fi
{
  go_key=$(sha256sum distribution/go.sh server/*.go integration/{git-live-sdk,transport/plat,native-account-pages,native-account-sync,native-login,account-activation}/*.go \
    integration/{native-account-runtime/account_lease.go,native-client-registry/registry.go,git-live-sdk/server-signals.h} "$(command -v go)")
  if [[ ! -f $work/go.key || $(<"$work/go.key") != "$go_key" || ! -s $work/lib/libocgittransport.a || ! -s $work/include/libocgittransport.h ]]; then
    echo 'Building Go transport'
    rm -rf "$work/git" "$work/go.key"
    source distribution/go.sh
    printf '%s\n' "$go_key" > "$work/go.key"
  fi
  if [[ $scope == domains ]]; then
    # The server normally supplies these callbacks and SQLite. Link the
    # same implementation for the transport without compiling the server.
    handoff=integration/profile-handoff/ochandoff
    handoff_key=$(sha256sum "$handoff"/{lease.c,*.h} domains/ocruntimebinding/{client.c,wire.h} "$(command -v clang)" | sha256sum | cut -d' ' -f1)
    callbacks=$work/handoff
    if [[ ! -s $callbacks/callbacks.a || ! -s $callbacks/libocgittransport.a ||
          ! -f $callbacks/key || $(<"$callbacks/key") != "$handoff_key" ]]; then
      mkdir -p "$callbacks"
      rm -f "$callbacks/key"
      clang -c "$handoff/lease.c" -o "$callbacks/lease.o"
      clang -c domains/ocruntimebinding/client.c -o "$callbacks/client.o"
      ar rcs "$callbacks/callbacks.a" "$callbacks"/{lease,client}.o
      # Extract only missing callbacks. A test may already link the runtime
      # binding itself, and unrelated targets need none of these objects.
      printf 'GROUP ( "%s" "%s" -lsqlite3 )\n' "$work/lib/libocgittransport.a" "$callbacks/callbacks.a" > "$callbacks/libocgittransport.a"
      printf '%s\n' "$handoff_key" > "$callbacks/key"
    fi
  else
    voice=$(sha256sum distribution/{voice.sh,verify-voice.sh,voice.sha256} integration/kokoro-ffi/native/{frontend.hpp,sherpa.cpp} \
      "$(command -v g++)")
    voice+="${OC_VOICE_SDK:-} ${OC_VOICE_SOURCE:-}"
    voice+=$(sha256sum distribution/voice-release.sha256)
    if [[ ! -f $work/voice.key || $(<"$work/voice.key") != "$voice" || ! -s $work/lib/liboc_kokoro.so ||
          ! -s $work/data/espeak-ng-data/phondata || ! -s $work/include/frontend.hpp ]]; then
      echo 'Building voice libraries'
      rm -rf "$work/data" "$work/voice-sdk" "$work/voice.key"
      rm -rf "$work/lib/"{liboc_asr,libtranscribe}.so "$work/lib/glibc-hwcaps" "$work/include/transcribe.h"
      bash distribution/voice.sh "$work"
      printf '%s\n' "$voice" > "$work/voice.key"
    fi
    bash distribution/resources.sh "$work"
    # Keep the reviewed catalog out of the default server, including on a
    # warm build where resources.sh can return before staging packages.
    rm -f "$work/include/oc_guests.inc"
    if [[ ${1:-} == --guest-packages ]]; then
      [[ ! -e $work/include/oc_builtin.inc ]] || { echo 'Cannot combine built-ins and reviewed guests' >&2; exit 2; }
      OC_GUEST_CATALOG_SHA256=$(go run integration/guest-launch/package.go --check "${@:2}")
      export OC_GUEST_CATALOG_SHA256
      guest_stage=$(mktemp -d "$cache/.guests.XXXXXXXX")
      trap 'rm -rf -- "$guest_stage"' EXIT
      mkdir "$guest_stage/include"
      go run integration/guest-launch/package.go "$guest_stage" "${@:2}"
      mv "$guest_stage/include/oc_guests.inc" "$work/include/"
    fi
    # A reused slot must never inherit the test issuer from an earlier build.
    rm -f "$work/include/oc_account.inc"
    if [[ ${1:-} == --account-loopback ]]; then
      bash isolated.sh bun --no-install integration/core-independent/launch.mjs "$work" loopback
    fi
  fi
  # Blood cannot infer the includes, archives or compiler hidden behind
  # BLOOD_CC. Change the wrapper identity only when these inputs change.
  oc_native_key=$(find "$work/include" "$work/lib" integration/darwin-channel/local.h -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
  if [[ $scope == domains ]]; then oc_native_key+="_$handoff_key"; fi
  source distribution/clang.sh
} >&2
oc_nosync
if [[ $scope == domains ]]; then cd domains; fi
if [[ $scope == tests ]]; then settle_store tests; fi
if [[ $scope != domains ]]; then oc_turn "$XDG_CACHE_HOME/openchamber"; fi
if [[ ${1:-} == test ]]; then
  # Tests use fixed names below /tmp/opencode, where other people keep work.
  # Each run gets its own empty folder in that place and removes only that one.
  # There root shows up as nobody, and a whole server refuses a profile below a
  # folder of a stranger. So / and the folders above the home are made anew, with
  # everything they hold. The daily check (OC_PARITY_KEEP) runs outside.
  if [[ -z ${OC_PARITY_KEEP:-} ]] && command -v bwrap >/dev/null && bwrap --dev-bind / / true >/dev/null 2>&1 && [[ $PWD/ != /tmp/opencode/* && $cache/ != /tmp/opencode/* && $BLOOD != /tmp/opencode/* ]]; then
    mkdir -p /tmp/opencode
    own=$(mktemp -d "${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/test-tmp.XXXXXXXX")
    trap 'rm -rf -- "$own"' EXIT INT TERM
    rc=0
    box=(--tmpfs /)
    open_folder() {
      local entry
      for entry in "$1"/*; do
        if [[ -L $entry ]]; then box+=(--symlink "$(readlink "$entry")" "$entry")
        elif [[ -d $entry && $HOME/ == "$entry"/* && $HOME != "$entry" ]]; then box+=(--dir "$entry"); open_folder "$entry"
        elif [[ -d $entry ]]; then box+=(--dev-bind "$entry" "$entry"); fi
      done
    }
    open_folder ""
    bwrap "${box[@]}" --bind "$own" /tmp/opencode --setenv TMPDIR /tmp/opencode --setenv OC_TEST_OWN_TMP 1 "$BLOOD" --db "$cache/$scope" "$@" 5>&- || rc=$?
    exit "$rc"
  fi
  rc=0
  "$BLOOD" --db "$cache/$scope" "$@" 5>&- || rc=$?
  exit "$rc"
fi
"$BLOOD" --db "$cache/server-store" build server.main --dev -o "$work/server.new" >&2 5>&-
output=$work/server
if [[ ${1:-} == --account-loopback ]]; then output=$work/server-account; fi
if [[ ${1:-} == --guest-packages ]]; then
  output=$work/server-guests
  if [[ -d $work/guest-packages ]]; then mv "$work/guest-packages" "$guest_stage/previous"; fi
  mv "$guest_stage/guest-packages" "$work/"
  mv -f "$guest_stage/bun" "$work/bun"
fi
mv -f "$work/server.new" "$output"
printf '%s\n' "$output"
