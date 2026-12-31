#!/usr/bin/env bash
# Assemble on Ubuntu x64. Only runner-kit.sh on native ARM can admit a release.
set -euo pipefail
umask 077
export LC_ALL=C
[[ $(uname -sm) == 'Linux x86_64' ]]
here=$(realpath "$(dirname "$0")")
inputs=$(realpath "${1:?Pass the verified offline Blood and voice inputs}")
out=$(realpath -ms "${2:?Pass a new kit directory}")
[[ ! -e $out && ! -L $out ]]
work=$(mktemp -d "${out}.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir -p kit/bin voice
mkdir kit/blood
cp -R "$inputs/blood/pkgs" kit/blood/
(
  cd kit
  [[ -z $(find blood ! -type d ! -type f -print -quit) ]]
  find blood/pkgs -type f -print0 | sort -z | xargs -0 sha256sum > ../packages
  echo '500e32a3cf8055af9638278d92639d1e9c11950e61b609ab974a78c2df01aa90  ../packages' | sha256sum -c -
)
cp -R "$inputs/voice"/{espeak-ng-*,phon,sherpa} voice/
while read -r kind hash url; do
  file=${url##*/}
  case "$kind" in
    blood) limit=132000000 ;;
    go|node|bun) limit=68000000 ;;
    sherpa) limit=30000000 ;;
    *) limit=4000000 ;;
  esac
  curl --proto '=https' --proto-redir '=https' --max-filesize "$limit" \
    --max-time 180 -fsSL "$url" -o "$file"
  echo "$hash  $file" | sha256sum --strict -c -
  case "$kind" in
    binutils|cross) dpkg-deb -x "$file" "$kind" ;;
    sysroot) dpkg-deb -x "$file" kit/sysroot ;;
    sherpa) tar -xzf "$file" --strip-components=1 -C voice package/{libonnxruntime,libsherpa-onnx-c-api}.so ;;
    blood) tar -xzf "$file" -C kit/bin ;;
    go) tar -xzf "$file" -C kit ;;
    node) tar -xJf "$file" --strip-components=1 -C kit ;;
    bun) unzip -qj "$file" bun-linux-aarch64/bun -d kit/bin ;;
    *) exit 1 ;;
  esac
  rm "$file"
done < "$here/arm64-kit.lock"
ln -s usr/lib cross/lib
PATH="$PWD/binutils/usr/bin:$PATH" LD_LIBRARY_PATH="$PWD/binutils/usr/lib/x86_64-linux-gnu" \
  OC_VOICE_ARM64_SHA256=b03ab37779b3f76860915b6cb948f50916c06feba3512eb1cd67fdd4f184dc74 \
  bash "$here/prepare-voice.sh" "$PWD/voice" "$PWD/kit/sdk" "$PWD/cross"
(
  cd kit
  [[ -s bin/std-store/sysroot.k2 && -x bin/npm ]]
  for file in bin/{blood,bun,node} go/bin/go sdk/lib/*.so sysroot/usr/lib/aarch64-linux-gnu/lib{git2,sodium,http_parser,ssh2}.so.*; do
    readelf -h "$file" | grep -Eq 'Machine: +AArch64$'
  done
  find . -type f -print0 | sort -z | xargs -0 sha256sum > ../SHA256SUMS
  mv ../SHA256SUMS .
)
mv -T --no-clobber kit "$out"
[[ ! -e kit ]]
