#!/usr/bin/env bash
# Build the Node-API host of the paired Core into the given directory.
set -euo pipefail
src=$(realpath "$(dirname "$0")")
out=$(realpath "$1")
blood=$(command -v "${BLOOD:-blood}")
clang=$(realpath "$(command -v clang)")
[[ ! -e $out/core.node ]]
dir=$(mktemp -d /tmp/opencode/core-native.XXXXXXXX)
trap 'rm -rf -- "$dir"' EXIT
mkdir "$dir/src"
cp -R "$src/native/." "$src/../darwin-channel/local.h" "$dir/src/"
if [[ $(uname -s) == Darwin ]]; then
  digest=$(shasum -a 256 "$out/live-noexec.dylib" | cut -d' ' -f1)
  [[ $digest =~ ^[0-9a-f]{64}$ ]]
  printf '"%s"\n' "$digest" > "$dir/src/filter.inc"
fi
# The process that loads the host provides the napi_* symbols.
if [[ $(uname -s) == Darwin ]]; then
  # Blood links an Apple cdylib with /usr/bin/clang instead of BLOOD_CC, and its
  # manifest refuses -U. The clang driver reads this variable in either case.
  # Each -U opens one symbol, so any other unresolved name still fails the link.
  open='#'
  while IFS= read -r name; do
    [[ $name =~ ^_(napi|node_api)_[a-z0-9_]+$ ]] || { echo "Not a Node-API name: $name" >&2; exit 1; }
    open+="^-Wl,-U,$name "
  done < "$src/darwin-imports.txt"
  open=${open% }
  cat > "$dir/cc" <<EOF
#!/bin/sh
for a in "\$@"; do
  case "\$a" in -c|-E) unset CCC_OVERRIDE_OPTIONS ;; esac
done
exec "$clang" "\$@"
EOF
  # The same options must refuse a name outside the list.
  echo 'int napi_throw(void), oc_stray(void); int oc_both(void) { return napi_throw() + oc_stray(); }' > "$dir/stray.c"
  clang -c "$dir/stray.c" -o "$dir/stray.o"
  if CCC_OVERRIDE_OPTIONS=$open /usr/bin/clang -dynamiclib "$dir/stray.o" -o "$dir/stray" 2> "$dir/stray.log" ||
    ! grep -q '"_oc_stray"' "$dir/stray.log" || grep -q '"_napi_throw"' "$dir/stray.log"; then
    cat "$dir/stray.log" >&2
    echo 'The linker does not tell listed symbols from others' >&2
    exit 1
  fi
else
  cat > "$dir/cc" <<EOF
#!/bin/sh
for a in "\$@"; do
  if [ "\$a" = -shared ]; then exec "$clang" "\$@" -Wl,-z,undefs; fi
done
exec "$clang" "\$@"
EOF
fi
chmod 700 "$dir/cc"
cd "$dir/src"
export BLOOD_CC="$dir/cc" BLOOD_STD_SNAPSHOT=0 BLOOD_DB="$dir/store"
export BLOOD_THREADS="${BLOOD_THREADS:-1}" BLOOD_JOBS="${BLOOD_JOBS:-1}" BLOOD_WORKERS="${BLOOD_WORKERS:-1}"
"$blood" check
"$blood" lint
if [[ $(uname -s) == Darwin ]]; then
  CCC_OVERRIDE_OPTIONS=$open "$blood" build core --release --emit cdylib -o "$out/core.node"
  bash "$src/darwin-imports.sh" "$out/core.node"
  xcrun lipo "$out/core.node" -verify_arch arm64
  # Bun must provide every open symbol. Outside Core's entry point the addon
  # only exports beginStep.
  loaded=$("${BUN:-bun}" --no-env-file --no-install -e 'process.stdout.write(typeof require(process.argv[1]).beginStep)' "$out/core.node")
  [[ $loaded == function ]] || { echo "Bun loaded core.node without beginStep: $loaded" >&2; exit 1; }
  echo 'core.node loads in Bun'
  exit 0
fi
"$blood" build core --release --emit cdylib -o "$out/core.node"
missing=$(nm -D --undefined-only --format=posix "$out/core.node" | cut -d' ' -f1 |
    sed -E '/^(napi_|node_api_)|@|^(__cxa_finalize|__gmon_start__|_ITM_)/d')
[[ -z $missing ]] || { echo "Unresolved: $missing" >&2; exit 1; }
