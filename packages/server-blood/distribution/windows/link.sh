#!/bin/bash
# Link a prepared tree with the offline Windows SDK and real import libraries.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd -P)
[[ $# == 4 ]] || { echo 'link.sh STAGE KIT x64|arm64 NEW-OUTPUT-DIR' >&2; exit 2; }
stage=$(realpath -e "$1")
kit=$(realpath -e "$2")
case "$3" in
  x64) target=x86_64-pc-windows-msvc; arch=amd64; machine=COFF-x86-64 ;;
  arm64) target=aarch64-pc-windows-msvc; arch=arm64; machine=COFF-ARM64 ;;
  *) exit 2 ;;
esac
out=$(realpath -m "$4")
[[ ! -e $out && ! -L $4 && ! -e $kit/allow-unbacked && ! -L $kit/allow-unbacked ]]
cmp "$kit/include/winfs.h" "$stage/domains/ocdirlock/winfs.h"
# An old one links only by luck, and this step may have no network to build another.
bash "$here/awslc.sh" "${BLOOD_CACHE_DIR:-$HOME/.cache/blood}/v1/pkgs" "$3" --check
tmp=$(mktemp -d "$(dirname "$out")/.link.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
if [[ -d $kit/mingw ]]; then
  ln -s "$(<"$kit/rust-lld.path")" "$tmp/lld-link"
  "$tmp/lld-link" --version
  export OC_LINK_ROOT=$kit OC_LINK_TEMP=$tmp OC_STAGE_INCLUDE=$stage/include OC_WINDOWS_TARGET=$target
fi
(
  cd "$(dirname "$0")/launcher"
  GOOS=windows GOARCH=$arch CGO_ENABLED=0 GOPROXY=off GOWORK=off \
    go build -mod=readonly -trimpath -buildvcs=false -o "$tmp/bin/openchamber-server.exe" .
)
# The objects of AWS-LC name the Microsoft libraries in capitals, and the C++ one
# although they use nothing of it.
mkdir "$tmp/lib"
for name in MSVCRT OLDNAMES; do
  lower=${name,,}
  [[ -e $kit/lib/$name.lib ]] || ln -s "$kit/lib/$lower.lib" "$tmp/lib/$name.lib"
done
# The UCRT is a part of Windows, VCRUNTIME140.dll is not. So each program gets the static form of everything but
# the UCRT. Blood names the shared ones itself, and this directory comes first.
if [[ -e $kit/lib/libvcruntime.lib ]]; then
  for pair in msvcrt:libcmt MSVCRT:libcmt vcruntime:libvcruntime libucrt:ucrt; do
    ln -sfn "$kit/lib/${pair#*:}.lib" "$tmp/lib/${pair%:*}.lib"
  done
fi
export OC_LINK_FLAGS="-Wl,-libpath:$tmp/lib -Wl,-nodefaultlib:msvcprt.lib"
# C built with the MinGW headers probes its stack through this name. Microsoft's probe takes the same size in
# the same register and keeps the others too.
if [[ $arch == amd64 ]]; then OC_LINK_FLAGS+=" -Wl,-alternatename:___chkstk_ms=__chkstk"; fi
# A kit without the Windows SDK keeps all of stdio in one object, which then
# meets the same inline functions of the UCRT in AWS-LC.
if grep -aq 'stdio\.obj/' "$kit/lib/legacy_stdio_definitions.lib" 2>/dev/null; then OC_LINK_FLAGS+=" -Wl,-force:multiple"; fi
# The MinGW UCRT headers rely on inline definitions for e.g. SecureZeroMemory.
# Keep the fast Blood dev link while optimizing only the C compilation steps.
{
  echo '#!/bin/bash'
  cat <<'CC'
for arg in "$@"; do
  if [[ $arg == *.c ]]; then
    args=(-O1)
    for flag in "$@"; do
      [[ $flag == -O0 ]] || args+=("$flag")
    done
    set -- "${args[@]}"
    break
  fi
done
CC
  if [[ -d $kit/mingw ]]; then
    cat <<'CC'
if [[ " $* " != *" --target=$OC_WINDOWS_TARGET "* ]]; then exec clang-18 "$@"; fi
if [[ " $* " == *".c "* ]]; then
  # The kit has the headers of OpenSSL too: those of a package go first.
  args=() files=()
  for flag in "$@"; do
    if [[ ${#files[@]} != 0 || $flag == -- ]]; then files+=("$flag"); continue; fi
    case "$flag" in
      --target=*) args+=("--target=${OC_WINDOWS_TARGET%%-*}-w64-windows-gnu") ;;
      -fms-runtime-lib=*) ;;
      *) args+=("$flag") ;;
    esac
  done
  exec clang-18 -D_WIN32_WINNT=0x0A00 -D_UCRT -D__USE_MINGW_ANSI_STDIO=0 \
    -DU_DISABLE_RENAMING=1 -fno-emulated-tls -Werror=implicit-function-declaration \
    -I"$OC_LINK_TEMP" -I"$OC_STAGE_INCLUDE" "${args[@]}" \
    -isystem "$OC_LINK_ROOT/include" -isystem "$OC_LINK_ROOT/mingw" "${files[@]}"
fi
if [[ " $* " != *" -c "* ]]; then set -- "$@" ${OC_LINK_PDB-}; fi
exec clang-18 "-B$OC_LINK_TEMP" $OC_LINK_FLAGS "-Wl,-libpath:$OC_LINK_ROOT/lib" "$@"
CC
  else
    cat <<'CC'
# A frozen kit puts its OpenSSL headers first. occrypt needs those of AWS-LC.
if [[ " $* " == *"/occrypt/"*.c" "* ]]; then
  for flag in "$@"; do
    if [[ $flag == -I*/native/*/include ]]; then export CCC_OVERRIDE_OPTIONS="#^$flag"; fi
  done
fi
CC
    printf 'if [[ " $* " != *" -c "* ]]; then set -- %s "$@"; fi\n' "$OC_LINK_FLAGS"
    printf 'exec %q -I%q -I%q "$@"\n' "$kit/bin/cc" "$tmp" "$stage/include"
  fi
} > "$tmp/cc"
chmod 700 "$tmp/cc"
cd "$stage"
export BLOOD_STD_STORE=0 BLOOD_CC="$tmp/cc"
blood build wfhost.main --target "$target" --dev -o "$tmp/bin/oc-workflow-vm.exe"
blood build occli.main --target "$target" --dev -o "$tmp/bin/oc-cli-commands.exe"
digest=$(sha256sum < "$tmp/bin/oc-workflow-vm.exe" | cut -d' ' -f1)
bytes=$(printf '%s' "$digest" | xxd -r -p | od -An -tu1 -v | xargs | tr ' ' ',')
printf 'static const unsigned char automation_digest[32] = {%s};\n' "$bytes" > "$tmp/automation_digest.h"
blood build server.main --target "$target" --dev -o "$tmp/bin/server.exe"
grep -aq '>UTF-8</activeCodePage>' "$tmp/bin/server.exe"
# JS modules of the npm package call the Blood code through this file.
# floor.sh names its functions by the PDB, which stays out of the package. Blood leaves it out of a release build.
export OC_LINK_PDB="-Wl,-debug -Wl,-opt:ref -Wl,-opt:icf -Wl,-pdb:$tmp/openchamber.node.pdb -Wl,-pdbaltpath:openchamber.node.pdb"
node "$here/../npm/build-native.mjs" "$tmp/bin/openchamber.node" --target "win32-$3" --std "$stage/std"
if [[ -d $kit/mingw ]]; then mv "$tmp/openchamber.node.pdb" "$tmp/bin/"; fi
for file in "$tmp"/bin/*.{exe,node}; do
  llvm-readobj-18 --file-headers "$file" | grep -Fx "Format: $machine"
  llvm-readobj-18 --coff-imports "$file" > "$tmp/imports"
  if grep -Ei '^  Name: (vcruntime|msvcp)[0-9_]+\.dll$' "$tmp/imports"; then
    echo "$file needs a library that Windows does not have" >&2
    exit 1
  fi
done
mv -T "$tmp/bin" "$out"
