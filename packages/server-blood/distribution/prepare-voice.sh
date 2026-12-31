#!/usr/bin/env bash
set -euo pipefail
umask 077
export LC_ALL=C
here=$(realpath "$(dirname "$0")")
source=$(realpath "${1:?Pass the offline voice source directory}")
out=$(realpath -m "${2:?Pass a new SDK path}")
[[ ! -e $out && ! -L $out ]]
work=$(mktemp -d "${out}.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
es=espeak-ng-ed530aa113046142eb5115cf2fc9157854d0ffe1
mkdir -p "$es" phon sdk/{lib,include/phon/src,include/sherpa-onnx/c-api,data}
cp -R "$source/$es/src" "$es/"
cp -R "$source/phon/src" phon/
cp -R "$source/espeak-ng-data" sdk/data/
cp "$source/sherpa/sherpa-onnx/c-api/c-api.h" sdk/include/sherpa-onnx/c-api/
cp phon/src/c-api.h sdk/include/phon/src/
cp "$source"/{libonnxruntime,libsherpa-onnx-c-api}.so sdk/lib/
[[ -z $(find . ! -type d ! -type f -print -quit) ]]
manifest() { find "$1" -type f -print0 | sort -z | xargs -0 sha256sum; }
manifest "$es/src" > espeak.sha256
manifest phon/src > phon.sha256
(cd sdk/data && manifest espeak-ng-data > SHA256SUMS)
sha256sum --strict -c - <<'SUM'
1d4c83967a7c5054e84446360a21d5a33fc3feef05b9f2e9f4c857cbc30911e8  espeak.sha256
94af108efdf70695bb666f4d04d1d5b3670fe2c7f4cdd1091e6c2a237230d70a  phon.sha256
ac9faac0cfdb1234d78d794cda532c0293920f6828038fd257b66417b9ab3875  sdk/data/SHA256SUMS
SUM
target=$(uname -m)
if [[ -n ${3:-} ]]; then
  [[ $3 == /* && -d $3/usr/lib/aarch64-linux-gnu ]]
  target=aarch64
fi
bash "$here/phonemizer.sh" sdk/lib "${3:-}"
cd sdk
bash "$here/verify-voice.sh" "$PWD" "$target"
mv -T --no-clobber "$work/sdk" "$out"
[[ ! -e $work/sdk ]]
