#!/usr/bin/env bash
# Run in a clean source export, with only loopback available.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../../.."
options=()
if [[ ${1:-} == --account || ${1:-} == --account-loopback ]]; then
  options=("$1" "$(realpath "${2:?Pass the private unpacked Core node_modules directory}")")
  shift 2
fi
out=$(realpath -m "${1:?Pass a new archive path under /tmp/opencode}")
shift
for guest in "$@"; do [[ $guest == /* && -d $guest ]] || exit 2; done
[[ $out == /tmp/opencode/* && ! -e $out && -d $(dirname "$out") ]]
if (( $# )) || [[ -v OC_GUEST_CATALOG_SHA256 ]]; then
  OC_GUEST_CATALOG_SHA256=$(go run packages/server-blood/integration/guest-launch/package.go --check "$@")
  export OC_GUEST_CATALOG_SHA256
fi
for path in node_modules packages/{web,ui,account-core}/node_modules packages/account-core/dist dist ui-dist.sha256; do
  if [[ -e $path || -L $path ]]; then
    echo "Expected a clean source export. Found $path" >&2
    exit 1
  fi
done
export BUN_INSTALL_CACHE_DIR="${BUN_INSTALL_CACHE_DIR:-$HOME/.bun/install/cache}"
source packages/server-blood/distribution/blood-inputs.sh
oc_blood_inputs "$PWD/packages/server-blood" "${BLOOD:-blood}"
export OC_BLOOD_PACKAGES="$receipts"
[[ -d $BUN_INSTALL_CACHE_DIR && -d $OC_BLOOD_PACKAGES ]]
# Check the offline kit before installing or compiling the UI. A standalone
# Blood cache has no kit manifest, but must contain every locked directory.
pkgs=$(realpath -e "$OC_BLOOD_PACKAGES")
kit=$(dirname "$(dirname "$pkgs")")
while read -r hash; do
  [[ -d $pkgs/$hash ]] || { echo "Missing offline Blood package: $hash" >&2; exit 1; }
  if [[ $pkgs == "$kit/blood/pkgs" && -f $kit/SHA256SUMS ]]; then
    (cd "$kit" && grep -F "  ./blood/pkgs/$hash/" SHA256SUMS | sha256sum --strict --quiet -c -)
  fi
done < <(sed -n 's/.*hash: "blake3:\([0-9a-f]*\)".*/\1/p' "$blood_lock" | sort -u)
source packages/server-blood/distribution/scratch.sh
oc_scratch oc-source
work=$oc_root
[[ $work != "$PWD/"* && ! -e .git ]]
cp -R --reflink=auto . "$work/source"
cd "$work/source"
export HOME="$work/home" TMPDIR="$work" XDG_CACHE_HOME="$work/cache" XDG_CONFIG_HOME="$work/config"
export XDG_DATA_HOME="$work/data" XDG_STATE_HOME="$work/state" XDG_RUNTIME_DIR="$work/runtime"
mkdir "$HOME" "$XDG_CACHE_HOME" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$XDG_STATE_HOME" "$XDG_RUNTIME_DIR"
bun --no-env-file install --frozen-lockfile --ignore-scripts --offline --backend copyfile
bash packages/server-blood/distribution/build-ui.sh
bash packages/server-blood/distribution/build.sh "${options[@]}" "$out" "$PWD/dist" "$@"
