#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
p=${NSH_PROOF:-$(python3 ../integration/machine.py local proof)}
base=${NSH_LAB_SOURCE:-$(python3 ../integration/machine.py local base)}
ref=$p/inputs/seal-chat/proofs/ref-e48fb08b
fixed=$p/inputs/seal-final/archive/e48fb08b
check() { test "$(sha256sum "$1" | cut -d' ' -f1)" = "$2" || { echo "identity mismatch: $1" >&2; exit 1; }; }
check "$fixed/logs/web-files.sha256" 0cb202f5a060d9f592b271ce840ea976c34296bd534d31c169f1e874a7e05afe
(cd "$fixed/web/OpenChamber NSH Test" && sha256sum --strict --quiet -c "$fixed/logs/web-files.sha256")
check "$p/inputs/minute-loop/live_bundle" 9cb95400102bbc701d96dbdf673928b668940a9f1dde2d27bac1b72c49107f61
check "$ref/packages/nsh/.nsh/rust-describe/description.json" b98de36a6505e1390df1891bd0b7b33ac69f44013b64a4fbc70c1da80196cd84
dest=${1:?private scratch directory}
mkdir -m700 "$dest"
dest=$(realpath "$dest")
mkdir -p "$dest/packages/nsh/.nsh/rust-describe" "$dest/packages/ui"
cp "$ref/packages/nsh/.nsh/rust-describe/description.json" "$dest/packages/nsh/.nsh/rust-describe/"
ln -s "$ref/node_modules" "$dest/node_modules"
ln -s "$ref/packages/ui/node_modules" "$dest/packages/ui/node_modules"
# The offline Bun store contains these pinned NSH dependencies without
# workspace links. Resolve them in scratch, keeping the reference read-only.
lezer=$dest/packages/nsh/node_modules/@lezer
mkdir -p "$lezer"
for package in common@1.5.1 markdown@1.6.3; do
  name=${package%@*}
  module="$ref/node_modules/.bun/@lezer+$package/node_modules/@lezer/$name"
  jq -e --arg name "@lezer/$name" --arg version "${package#*@}" \
    '.name == $name and .version == $version' "$module/package.json" >/dev/null
  ln -s "$module" "$lezer/$name"
done
cd "$base/packages"
cp -R nsh/{App.tsx,AppContent.tsx,bundle.tsx,nsh.json,nsh.lock,tsconfig.json,src,theme,tools,ext} "$dest/packages/nsh/"
cp -R ui/src ui/package.json "$dest/packages/ui/"
cp -R sdk account-core "$dest/packages/"
mkdir "$dest/packages/web"
cp -R web/src web/server "$dest/packages/web/"
chmod -R u+w "$dest/packages/nsh" "$dest/packages/ui/src" "$dest/packages/sdk" "$dest/packages/web" "$dest/packages/account-core"
cd "$dest/packages/nsh"
mkdir -p "$dest/home"
export HOME="$dest/home" TMPDIR="$dest/home" BUN_INSTALL_CACHE_DIR="$dest/home/cache"
"$p/tools/.bun/bin/bun" tools/i18n/codegen.mjs --write
