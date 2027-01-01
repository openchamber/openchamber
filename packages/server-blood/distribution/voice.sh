#!/usr/bin/env bash
set -euo pipefail
work=$(realpath "$1")
if [[ -n ${OC_VOICE_SDK:-} ]]; then
  sdk=$(realpath "$OC_VOICE_SDK")
else
  sdk="$work/voice-sdk"
  bash distribution/prepare-voice.sh "${OC_VOICE_SOURCE:?Set OC_VOICE_SOURCE or OC_VOICE_SDK}" "$sdk"
fi
mkdir -p "$work/lib" "$work/include/sherpa-onnx/c-api" "$work/include/phon/src"
cp "$sdk"/lib/{liboc_espeak,liboc_piper,libonnxruntime,libsherpa-onnx-c-api}.so "$work/lib/"
cp "$sdk/include/sherpa-onnx/c-api/c-api.h" "$work/include/sherpa-onnx/c-api/"
cp "$sdk/include/phon/src/c-api.h" "$work/include/phon/src/"
bash distribution/verify-voice.sh "$work"
cp integration/kokoro-ffi/native/frontend.hpp "$work/include/"
mkdir "$work/data"
cp -R "$sdk"/data/{SHA256SUMS,espeak-ng-data} "$work/data/"
(
  cd "$work/data"
  echo 'ac9faac0cfdb1234d78d794cda532c0293920f6828038fd257b66417b9ab3875  SHA256SUMS' | sha256sum -c -
  [[ -z $(find . ! -type d ! -type f -print -quit) ]]
  [[ $(find . -type f | wc -l) == $(($(wc -l < SHA256SUMS)+1)) ]]
  sha256sum --strict --quiet -c SHA256SUMS
)
g++ -std=c++17 -Wall -Wextra -Werror -O2 -fPIC -shared -pthread -Wl,-z,defs \
  -I"$work/include" integration/kokoro-ffi/native/sherpa.cpp -L"$work/lib" \
  -loc_piper -lsherpa-onnx-c-api -licuuc -ldl -Wl,-rpath,'$ORIGIN' -o "$work/lib/liboc_kokoro.so"
