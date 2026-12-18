#!/bin/sh
set -eu
tools=$(cygpath -u "$VCToolsInstallDir")
msvc="${tools%/}/bin/Hostx64/x64"
export PATH="$(cygpath -u "$NSH_BIN"):$msvc:$PATH"
echo "MSVC linker: $(command -v link.exe)"
exec ./scripts/nsh "$@"
