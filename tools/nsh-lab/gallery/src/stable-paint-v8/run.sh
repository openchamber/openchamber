#!/usr/bin/env bash
set -euo pipefail
umask 077

kit=$(cd "$(dirname "$0")" && pwd)
gallery=$(cd "$kit/../.." && pwd)
cd "$gallery"
source src/machine.sh
chrome=$(gallery_setting chrome)

for tool in node sha256sum flock systemd-run; do
  command -v "$tool" >/dev/null
done
[[ -x $chrome ]]
export GALLERY_CHROME="$chrome"
[[ $(sha256sum < "$chrome" | cut -d' ' -f1) == 4d7a44aee38b1a1aa1f8d52b13b76208c6230098dc9a29b47a65d3f3a9c42998 ]]
(cd "$kit" && sha256sum -c --quiet VERIFIED.sha256)
sha256sum -c --quiet "$kit/DEPENDENCIES.sha256"
(cd 'web/OpenChamber NSH Test' && sha256sum -c --quiet "$gallery/logs/web-files.sha256")
node --check "$kit/driver-v8.mjs"
node --check "$kit/src/graphic.mjs"

if [[ $# -eq 0 ]]; then
  echo 'Usage: bash src/stable-paint-v8/run.sh --check | --controls | PLAN OUTPUT [VERIFIED_BUILD]' >&2
  exit 2
fi

if [[ $# -le 2 ]]; then
  gallery_build
  baseline=$GALLERY_BUILD
  compiled="$gallery/$baseline/compiled"
  key=$(node --input-type=module - "$baseline" <<'JS'
import { check } from './src/binding.mjs';
import { snapshot } from './src/identity.mjs';
const key = check(process.argv[2], snapshot());
if (!key) throw Error('Unverified sealed gallery build');
console.log(key);
JS
)
else
  compiled=$(realpath "$3")
  key=$(python3 -B src/verified_build.py "$compiled")
fi
[[ -d "$compiled/bundle" && -d "$compiled/react" && -f "$compiled/selection.json" ]]

if [[ $1 == --check && $# -eq 1 ]]; then
  printf 'Verified v8 code, Chrome, gallery inputs, and compiled build %s\n' "$key"
  exit 0
fi

box=$(mktemp -d "$gallery/stable-paint-v8-XXXXXXXX")
trap 'rm -rf -- "$box"' EXIT
cp -r src "$box/"
cp "$kit"/src/*.mjs "$box/src/"
cp "$kit"/{driver-v8,runtime-diagnostics,prove-stable}.mjs "$box/"
ln -s "$gallery"/{web,work} "$compiled"/{bundle,react,selection.json} "$box/"

scope=(systemd-run --user --scope -p MemorySwapMax=0 -p MemoryMax=5G -p CPUWeight=50)
if [[ $1 == --controls && $# -eq 1 ]]; then
  cd "$box"
  "${scope[@]}" node prove-stable.mjs
  exit
fi
[[ $# -eq 2 || $# -eq 3 ]]
plan=$(realpath "$1")
out=$(realpath -m "$2")
case "$out/" in
  "$gallery/evidence/"*) ;;
  *) echo 'Choose a fresh output directory under gallery/evidence.' >&2; exit 2 ;;
esac
node --input-type=module - "$plan" "$compiled/selection.json" <<'JS'
import { readFileSync } from 'node:fs';
const [planFile, selectionFile] = process.argv.slice(2);
const { vm1: keys } = JSON.parse(readFileSync(planFile));
const groups = JSON.parse(readFileSync(selectionFile));
const available = new Set(groups.flatMap(g => Object.keys(g.recipes).map(id => `${g.unit}:${id}`)));
if (!Array.isArray(keys) || !keys.length || new Set(keys).size !== keys.length || keys.some(key => !available.has(key))) {
  throw Error('Plan must list unique compiled recipe keys under vm1');
}
JS
mkdir "$out"
cp "$plan" "$box/plan.json"
cd "$box"
sha256sum plan.json selection.json driver-v8.mjs src/graphic.mjs > "$out/inputs.sha256"
printf '%s\n' "$key" > "$out/build-key"
"${scope[@]}" flock -n "$out/lock" node driver-v8.mjs "$out" "$key" vm1
