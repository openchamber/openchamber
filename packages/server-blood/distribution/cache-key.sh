#!/usr/bin/env bash
# Print one key for everything the reused Go and C objects depend on outside
# the sources. Go doesn't notice changed system headers or C libraries, so
# their size and change time are part of the key.
set -euo pipefail
export LC_ALL=C
blood=$(realpath -e "$(command -v "${1:?Blood executable}")")
dirs=()
for dir in /usr/include /usr/local/include /usr/local/go /usr/lib/gcc /usr/lib/clang /usr/lib/llvm-*; do
  if [[ -d $dir ]]; then dirs+=("$dir"); fi
done
{
  echo 'cache v1'
  uname -sm
  if [[ -n ${OC_BUILD_INPUTS:-} ]]; then sha256sum < "$OC_BUILD_INPUTS"; fi
  for tool in "$blood" go cc gcc g++ clang ld as ar; do
    file=$(realpath -e "$(command -v "$tool")")
    echo "$file"
    sha256sum < "$file"
  done
  env | { grep -E '^(BLOOD_|CGO_|GO|CC=|CXX=|AR=|CPATH=|C_INCLUDE_PATH=|LIBRARY_PATH=)' || true; } |
    { grep -vE '^(BLOOD_(DB|CC|THREADS|JOBS|WORKERS)|GOMAXPROCS|GOFLAGS|GOCACHE)=' || true; } | sort
  # Compiler runs touch the files in std-store, so only their content counts.
  std=$(dirname "$blood")/std-store
  if [[ -d $std ]]; then (cd "$std" && find . -type f -print0 | sort -z | xargs -0 sha256sum); fi
  find "${dirs[@]}" -printf '%p %y %s %C@ %l\n' | sort
  find "/usr/lib/$(uname -m)-linux-gnu" -maxdepth 1 -printf '%p %y %s %C@ %l\n' | sort
} | sha256sum | cut -c1-16
