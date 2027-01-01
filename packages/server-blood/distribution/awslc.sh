#!/usr/bin/env bash
# Put the pinned AWS-LC archive of domains/occrypt where Blood looks for it, so
# that a build without network finds it. Blood checks the same hash.
#
#   awslc.sh PACKAGE-CACHE linux-x64|linux-arm64|macos-arm64|macos-x64|windows-x64|windows-arm64 [PACKAGE-CACHE-TO-COPY-FROM]
#
# The Windows ones are built from source, see windows/awslc.sh.
# Without a copy the archive is downloaded once to the user's cache.
set -euo pipefail
umask 077
pkgs=${1:?package cache} target=${2:?target} from=${3:-}
if [[ $target == windows-* ]]; then exec bash "$(dirname "$(realpath "$0")")/windows/awslc.sh" "$pkgs" "${target#*-}"; fi
manifest=$(dirname "$(realpath "$0")")/../domains/occrypt/package.blood
url=$(sed -n "/target: \"$target\"/,/}/s/.*url: \"\([^\"]*\)\".*/\1/p" "$manifest")
hash=$(sed -n "/target: \"$target\"/,/}/s/.*sha256: \"\([0-9a-f]*\)\".*/\1/p" "$manifest")
[[ $url == https://* && ${#hash} == 64 ]] || { echo "No AWS-LC archive for $target in $manifest" >&2; exit 1; }
[[ ! -e $pkgs/native/$hash ]] || exit 0
mkdir -p "$pkgs/native"
part=$(mktemp -d "$pkgs/native/.part.XXXXXXXX")
trap 'rm -rf -- "$part"' EXIT
if [[ -n $from && -s $from/native/$hash/.archive-sha256 ]]; then
  cp -R "$from/native/$hash" "$part/awslc"
else
  file=${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/awslc/${url##*/}
  if [[ ! -s $file ]]; then
    mkdir -p "${file%/*}"
    curl --fail --silent --show-error --location --retry 3 --proto =https --max-filesize 30000000 -o "$part/file" "$url" ||
      { echo "AWS-LC is neither in $from nor downloadable" >&2; exit 1; }
    mv "$part/file" "$file"
  fi
  sum=$(openssl dgst -sha256 -r "$file")
  [[ ${sum%% *} == "$hash" ]] || { echo "Unexpected contents: $file" >&2; exit 1; }
  mkdir "$part/open"
  tar -xzf "$file" --no-same-owner -C "$part/open"
  mv "$part/open"/awslc-* "$part/awslc"
  printf '%s\n' "$hash" > "$part/awslc/.archive-sha256"
fi
chmod -R u+w "$part/awslc"
# Another build may have been faster.
mv -n "$part/awslc" "$pkgs/native/$hash" && [[ -s $pkgs/native/$hash/.archive-sha256 ]]
