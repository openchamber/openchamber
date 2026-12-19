#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
base=${NSH_LAB_SOURCE:?}
export PYTHONDONTWRITEBYTECODE=1
mkdir -p runs
dir=$(mktemp -d "$PWD/runs/check-XXXXXXXX")
echo "$dir"
store="$dir/store"
cleanup(){
  if test -d "$store";then
    find "$store" -type d -exec chmod u+w {} +
    rm -rf -- "$store"
  fi
}
trap cleanup EXIT
compose(){ ../lab --store "$store" "$@"; }
compose base e48fb08b "$base" >"$dir/base.json"
dock=packages/nsh/src/ui/form-dock.tsx
other=packages/nsh/src/ui/about-release-notes.tsx
for test in pass unchecked skipped failure;do
  file=$dock
  if [[ $test == unchecked ]];then file=$other;fi
  mkdir -p "$dir/$test/$(dirname "$file")"
  if [[ $test == failure ]];then
    perl -0pe 's|\{title\(\)\}(</Text>\n        <If)|{"REJECTED"}$1|' "$base/$file" >"$dir/$test/$file"
  elif [[ $test == pass ]];then
    perl -0pe 's|\{title\(\)\}(</Text>\n        <If)|{"Integration: " + title()}$1|' "$base/$file" >"$dir/$test/$file"
  elif [[ $test == skipped ]];then
    sed 's|field.url)|field.url.trim())|' "$base/$file" >"$dir/$test/$file"
  else
    cat "$base/$file" >"$dir/$test/$file"
    printf '\n// Unrelated candidate\n' >> "$dir/$test/$file"
  fi
  compose edit "$test" "$dir/$test" "$file" >"$dir/$test-edit.json"
  rc=0
  compose preview "$test" --check "live=$PWD/lab" --timeout 150 --minimize 1 >"$dir/$test.json" || rc=$?
  jq '{status,verified_paths,unverified_paths,checks}' "$dir/$test.json"
  if [[ $test == failure ]];then
    [[ $rc == 1 ]]
    jq -e '.checks[0].failure_id=="live-form-title"' "$dir/$test.json"
  else
    [[ $rc == 0 ]]
    expected=$test
    if [[ $test == skipped ]];then expected=unchecked;fi
    jq -e --arg t "$expected" '.status==$t' "$dir/$test.json"
  fi
  cp -R "$(dirname "$(jq -r '.checks[0].output' "$dir/$test.json")")" "$dir/$test-check"
done
export NSH_LAB_RUN="$dir/reused" NSH_LAB_SOURCE="$dir/missing" NSH_LAB_CANDIDATE=invalid
mkdir "$NSH_LAB_RUN"
cp "$dir/pass-check/coverage.json" "$NSH_LAB_RUN/"
rc=0
./lab || rc=$?
[[ $rc == 2 ]]
cmp "$dir/pass-check/coverage.json" "$NSH_LAB_RUN/coverage.json"
