#!/usr/bin/env bash
# Linux only. One writable build tree and a separate output directory.
set -euo pipefail
umask 077
source "$(dirname "$0")/scratch.sh"
keep=false
if [[ ${1:-} == --keep ]]; then keep=true; shift; fi
cache=()
if [[ ${1:-} == --cache ]]; then
  # A private directory kept between builds. Only one build can use it.
  dir=$(realpath -e "${2:?private cache directory}")
  cache=(--bind "$dir" /cache --setenv OC_BUILD_CACHE /cache
    --setenv OC_BUILD_INPUTS /inputs/SHA256SUMS)
  shift 2
fi
transcribe=()
workflow=()
case ${OC_PRIVATE_WORKFLOW:-paired} in
  native|paired) workflow=(--setenv OC_PRIVATE_WORKFLOW "${OC_PRIVATE_WORKFLOW:-paired}") ;;
  *) echo 'Expected OC_PRIVATE_WORKFLOW=native or paired' >&2; exit 2 ;;
esac
if [[ -n ${OC_TRANSCRIBE_SDK:-} ]]; then
  for file in lib/libtranscribe.so lib/glibc-hwcaps/x86-64-v3/libtranscribe.so include/transcribe/transcribe.h; do
    transcribe+=(--ro-bind "$OC_TRANSCRIBE_SDK/$file" "/transcribe/$file")
  done
  transcribe+=(--setenv OC_TRANSCRIBE_SDK /transcribe)
fi
tools=()
path=/inputs/bin:/usr/bin:/bin
if [[ ${1:-} == --toolchain ]]; then
  compiler=$(realpath -e "${2:?Blood installation directory}")
  bun=$(realpath -e "${3:?Bun executable}")
  [[ -x $compiler/blood && -d $compiler/std-store && -f $bun && -x $bun ]]
  tools+=(--ro-bind "$compiler" /compiler --ro-bind "$bun" /tools/bun)
  path=/tools:/compiler:/usr/local/go/bin:/usr/local/bin:$path
  shift 3
fi
src=$(realpath -e "${1:?clean source directory}")
inputs=$(realpath -e "${2:?immutable dependency directory}")
shift 2
[[ -d $src && -d $inputs && $# -gt 0 ]]
if (( ${#tools[@]} )); then
  [[ -d $inputs/blood/pkgs && -d $inputs/sdk && -d $inputs/sysroot/usr ]]
  tools+=(--setenv OC_BLOOD_PACKAGES /inputs/blood/pkgs --setenv OC_VOICE_SDK /inputs/sdk
    --setenv OC_NATIVE_PREFIX /inputs/sysroot/usr --setenv BLOOD_STD_SNAPSHOT 0)
  if [[ ! -f /usr/include/openssl/ssl.h ]]; then
    tools+=(--setenv OC_OPENSSL_INCLUDE /usr/include/node)
  fi
fi
oc_scratch oc-wave
mkdir "$oc_root"/{home,tmp,work}
if [[ -d $inputs/blood/pkgs ]]; then
  # Older kits have no AWS-LC. The build below has no network, so get it here.
  case $(uname -m) in aarch64) awslc=linux-arm64 ;; *) awslc=linux-x64 ;; esac
  bash "$(dirname "$0")/awslc.sh" "$oc_root/awslc" "$awslc" "$inputs/blood/pkgs"
  tools+=(--ro-bind "$oc_root/awslc" /awslc --setenv OC_AWSLC /awslc)
fi
out=$(mktemp -d /tmp/opencode/oc-output.XXXXXXXX)
echo "Output: $out" >&2
if $keep; then
  echo "Kept stage: $oc_root" >&2
  trap - EXIT
else
  # Failed commands can leave useful proof in /output. Drop only an empty directory.
  out_id=$(stat -c '%d:%i' "$out")
  trap 'oc_cleanup "$out" "$out_id"' EXIT
fi
bwrap --die-with-parent --unshare-net --unshare-pid --clearenv \
  --ro-bind /usr /usr --ro-bind /etc /etc --symlink usr/lib /lib \
  --symlink usr/lib64 /lib64 --symlink usr/bin /bin --proc /proc --dev /dev \
  --ro-bind "$src" /src --ro-bind "$inputs" /inputs \
  --bind "$oc_root/home" /home/build --bind "$oc_root/tmp" /tmp/opencode \
  --bind "$oc_root/work" /work --bind "$out" /output \
  --setenv HOME /home/build --setenv TMPDIR /tmp/opencode \
  --setenv XDG_CACHE_HOME /home/build/.cache --setenv XDG_CONFIG_HOME /home/build/.config \
  --setenv XDG_DATA_HOME /home/build/.local/share --setenv XDG_STATE_HOME /home/build/.local/state \
  "${tools[@]}" "${transcribe[@]}" "${workflow[@]}" "${cache[@]}" --setenv PATH "$path" --chdir /work -- "$@"
