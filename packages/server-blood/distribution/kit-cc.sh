#!/bin/bash
# The compiler of a Linux kit, installed there as clang, clang++, cc, c++, gcc
# and g++. Clang of the build host, but with the headers, the C library and the
# libraries of the kit, so that programs start on systems older than the host.
set -euo pipefail
here=$(dirname "$(realpath "${BASH_SOURCE[0]}")")
kit=$(realpath "$here/../..")
gcc=$kit/toolchain
arch=$(< "$gcc/arch")
mode=clang
case ${0##*/} in clang++|c++|g++) mode=clang++ ;; esac
host=
for candidate in "${OC_HOST_CLANG_DIR:-/usr/bin}"/{$mode-18,$mode,$mode-19,$mode-20}; do
  if [[ -x $candidate ]]; then host=$candidate; break; fi
done
[[ -n $host ]] || { echo "No $mode on this host. Install Clang 18 or newer." >&2; exit 127; }
flags=("--target=$arch-linux-gnu" "--sysroot=$gcc/sysroot" "--gcc-install-dir=$gcc/gcc/$arch-linux-gnu/14")
if [[ $mode == clang++ ]]; then
  flags+=("-stdlib++-isystem$gcc/gcc/$arch-linux-gnu/14/include/c++" "-cxx-isystem$gcc/gcc/$arch-linux-gnu/14/include/c++/$arch-conda-linux-gnu")
fi
prefix=$kit/sysroot/usr
flags+=(-idirafter "$prefix/include" "-L$prefix/lib/$arch-linux-gnu" "-Wl,-rpath-link,$prefix/lib/$arch-linux-gnu")
# Before the arguments, because Blood ends its own with --.
exec "$host" --start-no-unused-arguments "${flags[@]}" --end-no-unused-arguments "$@"
