#!/bin/bash
# Prepare the standalone server in a fresh directory inside an offline namespace.
set -euo pipefail
umask 077
if [[ $# != 5 ]]; then
  echo 'prepare.sh SERVER-BLOOD UI-ROOT BLOOD-PKGS STD-STORE OUTPUT' >&2
  exit 2
fi
here=$(cd "$(dirname "$0")" && pwd -P)
server=$(realpath -e "$1")
ui=$(realpath -e "$2")
pkgs=$(realpath -e "$3")
std=$(realpath -e "$4")
out=$(realpath -m "$5")
[[ ! -e $out && ! -L $5 && ! -e $server/../web && ! -L $server/../web ]]
tmp=$(mktemp -d "$(dirname "$out")/.windows.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
work=$tmp/server
mkdir -p "$work"
cd "$server"
cp workspace.blood package.lock "$work/"
bash distribution/sources.sh "$work" standalone
cp -R integration/native-workflow-host/src "$work/wfhost"
# The patched standard library reaches ntdll through these functions. The server
# has them from ocdirlock, and the workflow host is a program of its own.
cp "$here/overlay/domains/ocdirlock/nt.c" "$work/wfhost/nt.c"
sed -i 's/^\( *\)common: Link.*/&\n\1windows: Link { c_sources: ["nt.c"] }/' "$work/wfhost/package.blood"
grep -Fq '"nt.c"' "$work/wfhost/package.blood"
cp -R integration/cli-commands "$work/occli"
rm "$work/occli/build.sh" "$work"/occli/{workspace,package,calls_posix}.blood "$work"/occli/*_tests.blood "$work/occli/package.lock"
cp "$here/overlay/domains/ocdirlock/nt.c" "$work/occli/nt.c"
printf 'namespace occli\n\npub fn version() -> str { "%s" }\n' "$(node -p "require(process.argv[1]).version" "$server/../../package.json")" > "$work/occli/version.blood"
while read -r hash; do
  [[ -d $pkgs/$hash && ! -L $pkgs/$hash ]]
done < <(sed -n 's/.*hash: "blake3:\([0-9a-f]*\)".*/\1/p' package.lock | sort -u)
[[ $pkgs == "$(realpath -e "${BLOOD_CACHE_DIR:-$HOME/.cache/blood}/v1/pkgs")" ]] ||
  { echo 'Mount BLOOD-PKGS with receipts at the private compiler cache path' >&2; exit 1; }

cd "$work"
bun --no-install --no-env-file "$server/distribution/shell-pins.mjs" "$work" "$ui/dist" "$ui/ui-dist.sha256"
rm domains/{ocdirlock,ocprojects}/paths_posix.blood workspace.blood \
  domains/{ocprocess/adopt_posix,ocdirlock/package,ocschedule/ocprojectstore/reap_posix}.blood \
  server/{file_clone,tunnel_io,guest_release,preview_io,automation_vm}.c \
  server/{path_rules,embedded_posix}.blood
cp "$server/domains/occapabilities/fixture_tests.blood" domains/occapabilities/
while IFS= read -r name; do
  [[ ! -e $name ]] || { echo "Windows source collision: $name" >&2; exit 1; }
done < <(cd "$here/overlay" && find . -type f)
cp -R "$here/overlay/." .
bun --no-install --no-env-file "$server/distribution/route-ids.mjs" "$work/server"
go run "$here/std.go" "$std" "$work"
patch --batch --fuzz=0 -p0 < "$here/nt.patch"
mv -T "$work" "$out"
