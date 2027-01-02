#!/usr/bin/env bash
# Assemble the build kit of a Linux release on Ubuntu x64, for either processor.
# What it compiles starts on glibc 2.28 and on processors without AVX2.
#
#   linux-kit.sh x64|arm64 INPUTS NEW-KIT
#
# INPUTS has blood/pkgs with receipts and the voice sources. lab/setup.sh makes
# one. The kit brings everything else, apart from Clang and binutils of the host.
set -euo pipefail
umask 077
export LC_ALL=C
[[ $(uname -sm) == 'Linux x86_64' ]]
here=$(realpath "$(dirname "$0")")
arch=${1:?Pass x64 or arm64}
case $arch in
  x64) cpu=x86_64 machine='Advanced Micro Devices X86-64' zip=bun-linux-x64-baseline ;;
  arm64) cpu=aarch64 machine=AArch64 zip=bun-linux-aarch64 ;;
  *) exit 2 ;;
esac
inputs=$(realpath "${2:?Pass the verified offline Blood and voice inputs}")
out=$(realpath -ms "${3:?Pass a new kit directory}")
[[ ! -e $out && ! -L $out ]]
work=$(mktemp -d "${out}.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir -p kit/bin kit/sysroot/usr/lib voice
mkdir kit/blood
cp -R "$inputs/blood/pkgs" kit/blood/
# The AWS-LC archive in there is for the machine of the inputs.
rm -rf kit/blood/pkgs/native
(
  cd kit
  [[ -z $(find blood ! -type d ! -type f -print -quit) ]]
  find blood/pkgs -type f -print0 | sort -z | xargs -0 sha256sum > ../packages
  echo 'ffb38e0dcd6eeed8684c488b0044132330f974819299a623daadb8acafe34534  ../packages' | sha256sum -c -
)
bash "$here/awslc.sh" "$work/kit/blood/pkgs" "linux-$arch"
bash "$here/libs.sh" "linux-$arch" "$work/libs" "$work/kit/toolchain"
mv libs/include kit/sysroot/usr/include
mv libs/lib "kit/sysroot/usr/lib/$cpu-linux-gnu"
mv libs/licenses libs/versions kit/sysroot/
mkdir kit/toolchain/bin
for name in clang clang++ cc c++ gcc g++; do install -m 755 "$here/kit-cc.sh" "kit/toolchain/bin/$name"; done
cp -R "$inputs/voice"/{espeak-ng-*,phon,sherpa} voice/
while read -r row kind hash url; do
  [[ $row == "$arch" ]] || continue
  file=${url##*/}
  case "$kind" in
    blood|go|node|bun) limit=200000000 ;;
    sherpa) limit=30000000 ;;
    *) limit=4000000 ;;
  esac
  curl --proto '=https' --proto-redir '=https' --max-filesize "$limit" \
    --max-time 180 -fsSL "$url" -o "$file"
  echo "$hash  $file" | sha256sum --strict -c -
  case "$kind" in
    binutils) dpkg-deb -x "$file" "$kind" ;;
    sherpa) tar -xzf "$file" --strip-components=1 -C voice package/{libonnxruntime,libsherpa-onnx-c-api}.so ;;
    blood) tar -xzf "$file" -C kit/bin ;;
    go) tar -xzf "$file" -C kit ;;
    node) tar -xJf "$file" --strip-components=1 -C kit ;;
    bun) unzip -qj "$file" "$zip/bun" -d kit/bin ;;
    *) exit 1 ;;
  esac
  rm "$file"
done < "$here/linux-kit.lock"
tools=$PWD/kit/toolchain/bin
if [[ $arch == arm64 ]]; then
  tools+=:$PWD/binutils/usr/bin
  export LD_LIBRARY_PATH=$PWD/binutils/usr/lib/x86_64-linux-gnu
fi
PATH="$tools:$PATH" bash "$here/prepare-voice.sh" "$PWD/voice" "$PWD/kit/sdk" "$cpu"
unset LD_LIBRARY_PATH
(
  cd kit
  # Some archives of Blood have a directory of their own.
  if [[ ! -e bin/blood ]]; then mv bin/blood-*/* bin/; rmdir bin/blood-*; fi
  [[ -s bin/std-store/sysroot.k2 && -x bin/npm ]]
  for file in bin/{blood,bun,node} go/bin/go sdk/lib/*.so "sysroot/usr/lib/$cpu-linux-gnu"/*.so.*; do
    readelf -h "$file" | grep -Eq "Machine: +$machine\$"
  done
  find . -type f -print0 | sort -z | xargs -0 sha256sum > ../SHA256SUMS
  mv ../SHA256SUMS .
)
mv -T --no-clobber kit "$out"
[[ ! -e kit ]]
