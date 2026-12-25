#!/bin/sh
# Prints the program to run in place of PROGRAM, one with NSH's JSX compiler
# in it, for the compiler patches of this checkout (patches/nsh-compiler).
#
#   packages/nsh/scripts/nsh-compiler.sh PROGRAM
#   packages/nsh/scripts/nsh-compiler.sh --revision
#
# Without patches that is PROGRAM. With them it lies beside it: DIR/NAME is in
# DIR/compiler-<revision>/NAME, and the CLI, which finds its runtime next to
# itself, in <its home>-<revision>/bin/nsh. A machine without that CLI gets
# the released one and a warning, unless NSH_COMPILER_REQUIRED is 1.
set -eu

patches="$(cd "$(dirname "$0")/../patches/nsh-compiler" && pwd)"
revision=
if grep -q '[^[:space:]]' "$patches/series"; then
  revision="$(
    {
      cat "$patches/series"
      while read -r patch only || [ -n "$patch" ]; do
        [ -n "$patch" ] || continue
        [ -f "$patches/$patch" ] || { echo "nsh-compiler.sh: patches/nsh-compiler/$patch is missing" >&2; exit 1; }
        shasum -a 256 < "$patches/$patch"
      done < "$patches/series"
    } > "${TMPDIR:-/tmp}/nsh-compiler.$$" && shasum -a 256 < "${TMPDIR:-/tmp}/nsh-compiler.$$" | cut -c1-16
  )" || { rm -f "${TMPDIR:-/tmp}/nsh-compiler.$$"; exit 1; }
  rm -f "${TMPDIR:-/tmp}/nsh-compiler.$$"
fi

if [ "$1" = --revision ]; then
  echo "$revision"
  exit 0
fi
program="$1"
[ -n "$revision" ] || { echo "$program"; exit 0; }
case "$program" in
  # A build place links to the CLI of its machine, and the others lie beside that one.
  */bin/nsh) own="$(cd "${program%/bin/nsh}" && pwd -P)-$revision/bin/nsh" ;;
  *) own="$(dirname "$program")/compiler-$revision/$(basename "$program")" ;;
esac
if [ -x "$own" ]; then
  echo "$own"
elif [ "${program%/bin/nsh}" != "$program" ] && [ "${NSH_COMPILER_REQUIRED:-}" != 1 ]; then
  echo "nsh-compiler.sh: this machine has no nsh with the compiler patches of this checkout ($revision); the released one builds the same app, only slower to run" >&2
  echo "$program"
else
  echo "nsh-compiler.sh: $own is missing: the programs of this checkout's compiler patches are not built. See packages/nsh/patches/nsh-compiler/README.md" >&2
  exit 1
fi
