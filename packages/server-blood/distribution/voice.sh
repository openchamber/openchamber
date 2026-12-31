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
transcribe=${OC_TRANSCRIBE_SDK:-}
if [[ $(uname -m) == x86_64 && -z $transcribe ]]; then
  if [[ -f $sdk/lib/libtranscribe.so ]]; then
    transcribe=$sdk
  elif [[ ${OC_DEV:-} != 1 ]]; then
    echo 'Linux x64 packaging requires OC_TRANSCRIBE_SDK or a voice SDK with libtranscribe.so. Run distribution/prepare-transcribe.sh first.' >&2
    exit 1
  fi
fi
if [[ -n $transcribe ]]; then
  optimized=lib/glibc-hwcaps/x86-64-v3/libtranscribe.so
  mkdir -p "$work/${optimized%/*}"
  cp "$transcribe/lib/libtranscribe.so" "$work/lib/"
  cp "$transcribe/$optimized" "$work/$optimized"
  cp "$transcribe/include/transcribe/transcribe.h" "$work/include/"
  (
    cd "$work"
    echo '5b4594321e6cca7f14a83e02fce29d821670ed9f7ec4a1a1aac84d5c209516a3  include/transcribe.h' | sha256sum --strict -c -
    if [[ -n ${NIX_BUILD_TOP:-} && -n ${OC_NIX_TRANSCRIBE_MANIFEST:-} ]]; then
      grep -Ex '[0-9a-f]{64}  lib/libtranscribe\.so' "$OC_NIX_TRANSCRIBE_MANIFEST" | sha256sum --strict -c -
      grep -Ex '[0-9a-f]{64}  lib/glibc-hwcaps/x86-64-v3/libtranscribe\.so' "$OC_NIX_TRANSCRIBE_MANIFEST" | sha256sum --strict -c -
    else
      echo 'f7f6fdd2a477b240032a3286129f4c13d89f5dea0090d8e01528bdaa8c04d5bd  lib/libtranscribe.so' | sha256sum --strict -c -
      echo "878cc722878639981d6ec18497d4cbbb6a2358af1510458159d08d6d99bccf5a  $optimized" | sha256sum --strict -c -
    fi
  )
  cc -std=c11 -O2 -Wall -Wextra -Werror -fPIC -shared -I"$work/include" \
    integration/managed-voice/transcribe.c -L"$work/lib" -ltranscribe \
    -Wl,-z,defs,-rpath,'$ORIGIN' -o "$work/lib/liboc_asr.so"
fi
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
