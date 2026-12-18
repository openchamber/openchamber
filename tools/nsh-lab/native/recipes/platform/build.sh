#!/usr/bin/env bash
set -euo pipefail
umask 077

kind=${1:?diff, balance, retirement, scrollbar, table, icons, or allocation}
case "$kind" in
  diff) engine_patch=diff-phone-soft-wrap.patch; app_patch=phone-diff-app.patch ;;
  balance) engine_patch=web-text-balanced-breaks.patch; app_patch= ;;
  retirement) engine_patch=web-dom-owner-retirement.patch; app_patch= ;;
  scrollbar) engine_patch=web-browser-scrollbar.patch; app_patch= ;;
  table) engine_patch=text-view-expand-table.patch; app_patch= ;;
  icons) engine_patch=web-shared-icon-sprite.patch; app_patch= ;;
  allocation) engine_patch=web-bridge-allocation.patch; app_patch=stable-row-actions.patch ;;
  *) exit 64 ;;
esac
inputs=$(cd "$(dirname "$0")" && pwd)
state=$(python3 -EsB "$inputs/../../paths.py")
proof=$(python3 -EsB "$inputs/../../../integration/machine.py" local proof)
root="$proof/inputs/platform-native"
mkdir -p "$state"
exec 8>"$state/.lock"
flock -n 8
base_tree=3c8a322140e03cfc2e49813dedeacb695a030ef4
green="$root/minute-loop/greens/${base_tree:0:8}"
if [[ "$kind" == scrollbar || "$kind" == table ]]; then
  base_tree=e900687e1f3a9f7bf3c7164c6652e0c6c8f4a477
  green="$root/minute-loop/greens/c013-e900687e"
  printf '%s  %s\n' a0c889ce042ebcfab23d00501b50dde0e38ec462e30081a9c62728be6fff3062 "$green/delta.patch" |
    sha256sum --check --strict --quiet -
fi
if [[ "$kind" == icons ]]; then
  base_tree=ef1c21f3b187fa1d09eda760b16480bfd0abb3f3
  green="$root/minute-loop/greens/c021-ef1c21f3"
  printf '%s  %s\n' 9ad130212743bb8d42bd4c49f60309489e3cae2b60ab446df93e036eb514e221 "$green/delta.patch" |
    sha256sum --check --strict --quiet -
fi
if [[ "$kind" == allocation ]]; then
  retirement_patch=web-dom-owner-retirement.patch
  printf '%s  %s\n' \
    d6563fdf1d1375e0b0c9574011a9835baa9185fd00a705b7cb9ac767633c12a3 "$inputs/$retirement_patch" \
    4109899b71b4e47ae8b9f86b61583644c69f360c43116302806cee150b8a2f07 "$inputs/$app_patch" |
    sha256sum --check --strict --quiet -
fi
job="$state/platform-native-$kind"
scratch=$(mktemp -d "$state/platform.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
source="$scratch/source"
app="$source/packages/nsh"
test -s "$green/COMPLETE"
test -s "$green/site/OpenChamber NSH Test/index.html"
test ! -e "$job"
git -C "$green/src" apply --reverse --check "$green/delta.patch"
mkdir -p "$job/logs"
cp -a --reflink=auto "$green/src" "$source"
if [[ -n "$app_patch" ]]; then git -C "$source" apply "$inputs/$app_patch"; fi
if [[ "$kind" == allocation ]]; then
  install -m 600 "$inputs/$retirement_patch" "$app/patches/nsh/$retirement_patch"
  printf '%s\n' "$retirement_patch" >> "$app/patches/nsh/series"
fi
if [[ "$kind" == scrollbar || "$kind" == table || "$kind" == icons ]]; then
  git -C "$source" apply --include='packages/nsh/*' "$inputs/$engine_patch"
  awk '/^diff --git / { engine = $3 ~ /^a\/crates\// } engine' "$inputs/$engine_patch" \
    >"$app/patches/nsh/$engine_patch"
else
  install -m 600 "$inputs/$engine_patch" "$app/patches/nsh/$engine_patch"
fi
printf '%s\n' "$engine_patch" >> "$app/patches/nsh/series"

export PATH="$proof/tools/bin:$proof/tools/.bun/bin:$proof/tools/.rustup/toolchains/1.100.1-x86_64-unknown-linux-gnu/bin:/usr/local/bin:/usr/bin:/bin"
export CARGO_HOME="$scratch/cargo"
export HOME="$scratch" TMPDIR="$scratch" BUN_INSTALL_CACHE_DIR="$scratch/bun-cache"
cp -a --reflink=auto "$root/cargo" "$CARGO_HOME"
export RUSTUP_HOME="$proof/tools/.rustup" RUSTUP_TOOLCHAIN=1.100.1-x86_64-unknown-linux-gnu
export OPENCHAMBER_NSH_TEST_BUILD=1 CARGO_NET_OFFLINE=true CARGO_INCREMENTAL=0
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-1}"
export CARGO_TARGET_DIR="$scratch/target" CARGO_BUILD_BUILD_DIR="$scratch/target"
export CC_wasm32_unknown_unknown=clang AR_wasm32_unknown_unknown="$root/bin/llvm-ar"
export OPENCHAMBER_NSH_HOME="$scratch/nsh"
mkdir "$OPENCHAMBER_NSH_HOME"
for dependency in nsh-0.9.0 ghostty opencode-rune-patched; do
  cp -a --reflink=auto "$root/dependencies/$dependency" "$OPENCHAMBER_NSH_HOME/$dependency"
done

cd "$app"
./scripts/nsh check >"$job/logs/check.log" 2>&1 || { tail -30 "$job/logs/check.log"; exit 1; }
./scripts/nsh package --target web --out "$job/web" >"$job/logs/package.log" 2>&1 ||
  { tail -30 "$job/logs/package.log"; exit 1; }
site="$job/web/OpenChamber NSH Test"
test -s "$site/index.html"
(cd "$site" && find . -type f -print0 | sort -z | xargs -0 sha256sum) >"$job/logs/web-files.sha256"
(cd "$site" && sha256sum --check --strict --quiet "$job/logs/web-files.sha256")
{
  printf 'base=%s\nkind=%s\nsite=%s\n' "$base_tree" "$kind" "$site"
  printf 'manifest=%s\n' "$(sha256sum "$job/logs/web-files.sha256" | cut -d ' ' -f1)"
  printf 'engine_patch=%s\n' "$(sha256sum "$inputs/$engine_patch" | cut -d ' ' -f1)"
  if [[ "$kind" == allocation ]]; then
    printf 'control_manifest=%s\n' 4a483da5666ed2a4b6a8b12fde3c0e43fea8ee3d41d4bd737a6a991271ee5b42
    printf 'retirement_patch=%s\n' "$(sha256sum "$inputs/$retirement_patch" | cut -d ' ' -f1)"
  fi
  if [[ -n "$app_patch" ]]; then printf 'app_patch=%s\n' "$(sha256sum "$inputs/$app_patch" | cut -d ' ' -f1)"; fi
} >"$job/logs/stage.receipt"
cat "$job/logs/stage.receipt"
