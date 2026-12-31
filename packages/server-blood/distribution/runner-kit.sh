#!/usr/bin/env bash
set -euo pipefail
arch=${1:?Expected x64 or arm64}
case "$arch:$(uname -sm)" in
  'x64:Linux x86_64') machine='Advanced Micro Devices X86-64' ;;
  'arm64:Linux aarch64')
    machine=AArch64
    [[ ${OC_VOICE_ARM64_SHA256:-} =~ ^[0-9a-f]{64}$ ]] || {
      echo 'Pin OPENCHAMBER_LINUX_ARM64_VOICE_SHA256 before building arm64' >&2
      exit 1
    }
    ;;
  *) echo "Expected a native Linux $arch runner" >&2; exit 1 ;;
esac
kit=${OC_BLOOD_KIT:-$HOME/.local/share/openchamber-build/linux-$arch-v2}
[[ $kit == /* && -s $kit/SHA256SUMS && -d $kit/blood/pkgs && -d $kit/sysroot/usr/lib/$(uname -m)-linux-gnu ]] || {
  echo "Provision $kit or configure the $arch kit URL and digest" >&2
  exit 1
}
(cd "$kit" && sha256sum --strict --quiet -c SHA256SUMS)
bash "$(dirname "$0")/verify-voice.sh" "$kit/sdk"
if [[ $arch == x64 ]]; then
  for file in lib/libtranscribe.so lib/glibc-hwcaps/x86-64-v3/libtranscribe.so include/transcribe/transcribe.h; do
    [[ -s ${OC_TRANSCRIBE_SDK:-$kit/sdk}/$file ]] || { echo "Missing decoder SDK file: $file" >&2; exit 1; }
  done
fi
for file in "$kit"/sdk/lib/{liboc_espeak,liboc_piper,libonnxruntime,libsherpa-onnx-c-api}.so; do
  LC_ALL=C readelf -h "$file" | grep -E "Machine: +$machine$"
done
[[ $(blood --version) == 'blood 0.0.23 '* ]]
[[ $(go env GOVERSION) == go1.27* && $(go env GOARCH) == "$(dpkg --print-architecture)" ]]
[[ $(bun --version) == 1.4.5 && $(bun -e 'console.log(process.arch)') == "$arch" ]]
[[ $(/usr/bin/node -p 'process.versions.node.split(".")[0]+":"+process.arch') == "24:$arch" ]]
{
  echo "OC_BLOOD_KIT=$kit"
  echo "OC_BLOOD_PACKAGES=$kit/blood/pkgs"
  echo "OC_VOICE_SDK=$kit/sdk"
  echo "OC_NATIVE_PREFIX=$kit/sysroot/usr"
} >> "${GITHUB_ENV:?Expected GitHub Actions environment file}"
