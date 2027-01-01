#!/usr/bin/env bash
# modules.sh WORK: freeze this checkout in WORK/tree, build the native addon and lay out an installed package for compare.sh.
# Needs lab/setup.sh first. Files Git ignores are left out.
set -euo pipefail
umask 022
repo=$(cd "$(dirname "$0")/../../../.." && pwd -P)
mkdir -p "${1:?work directory}"; work=$(cd "$1" && pwd -P)
npm=packages/server-blood/distribution/npm
export BLOOD=${BLOOD:-$HOME/.local/opt/blood-0.0.29/blood} PATH="$HOME/.local/opt/bun-1.4.5:$PATH"
rm -rf "$work/tree" "$work/inst"; mkdir -p "$work"/{tree,home,tmp}
cd "$repo"
list=$(mktemp); trap 'rm -f "$list"' EXIT
git ls-files -co --exclude-standard -z package.json bun.lock scripts packages/{host-shared,ui,account-core,sdk,extensions,server-blood} |
  while IFS= read -r -d '' f; do if [[ -e $f || -L $f ]]; then printf '%s\0' "$f"; fi; done > "$list"
tar --null -T "$list" -cf - | tar -xf - -C "$work/tree"
git rev-parse HEAD > "$work/revision"
# Relative workspace links inside node_modules then point into the frozen tree.
for d in node_modules packages/{host-shared,ui,account-core,sdk}/node_modules; do
  if [[ -d $d ]]; then cp -a "$d" "$work/tree/$d"; fi
done
cd "$work/tree"
export HOME=$work/home TMPDIR=$work/tmp
[[ -s $work/openchamber.node && ${OC_KEEP_ADDON:-} == 1 ]] || {
  rm -f "$work/openchamber.node"
  /usr/bin/node $npm/build-native.mjs "$work/openchamber.node" > "$work/native.log" 2>&1 || { tail -30 "$work/native.log"; exit 1; }
}
# The tests replace @opencode/client. The release bundles it, so only this layout keeps it outside.
cp $npm/runtime-dependencies.mjs "$work/dependencies.saved"
trap 'rm -f "$list"; cp "$work/dependencies.saved" "$work/tree/'$npm'/runtime-dependencies.mjs"' EXIT
sed -i "s#, 'vitest'\]#, 'vitest', '@opencode/client', '@opencode/client/*']#" $npm/runtime-dependencies.mjs
grep -q "'@opencode/client/\*'" $npm/runtime-dependencies.mjs
web=$work/inst/node_modules/@openchamber/web; component=$work/inst/node_modules/@openchamber/web-linux-x64
mkdir -p "$web" "$component/bin"
for step in subpaths api; do
  bun --no-env-file --no-install $npm/build-$step.mjs "$web" > "$work/$step.log" 2>&1 || { tail -30 "$work/$step.log"; exit 1; }
done
version=$(/usr/bin/node -p 'require("./package.json").version')
cp $npm/select.mjs "$web/"; echo "export * from '../select.mjs';" > "$web/build/select.mjs"
cat > "$web/package.json" <<J
{"name":"@openchamber/web","version":"$version","type":"module","main":"./build/server/index.js","types":"./build/server/index.d.ts","bin":{"openchamber":"bin/openchamber.exe"},"exports":{".":"./build/server/index.js","./server/*":"./build/server/*","./package.json":"./package.json"},"optionalDependencies":{"@openchamber/web-linux-x64":"$version"}}
J
echo "{\"name\":\"@openchamber/web-linux-x64\",\"version\":\"$version\",\"os\":[\"linux\"],\"cpu\":[\"x64\"]}" > "$component/package.json"
cp "$work/openchamber.node" "$component/bin/"
/usr/bin/node $npm/check-inventory.mjs "$work/inst" > "$work/missing.txt" || true
echo "modules ready, missing paths: $(wc -l < "$work/missing.txt")"
