#!/usr/bin/env bash
# The daily check: recorded requests against the whole Blood server in memory.
#   daily.sh [--accept] settings
#   daily.sh sessions [options of chat/run.ts]
# --accept writes the differences it found into cases/<group>.accepted.tsv. Read them before you commit.
set -euo pipefail
cd "$(dirname "$0")"
accept=
if [[ ${1:-} == --accept ]]; then accept=1; shift; fi
group=${1:-settings}
# This group keeps connections and time of its own, so it runs the built server.
if [[ $group == sessions ]]; then shift; exec ./chat.sh check "$@"; fi
[[ -s cases/$group.jsonl ]] || { echo "No recorded requests for $group" >&2; exit 2; }
log=$(mktemp)
trap 'rm -f "$log"' EXIT
rc=0
# The test leaves a copy of its program, and it runs again as long as no source
# changed. The requests are data and are read each time. Runs on the same code
# wait for one build and share it.
cache=${XDG_CACHE_HOME:-$HOME/.cache}
kept=$cache/openchamber-parity
mkdir -p "$kept"; chmod 700 "$kept"
source ../nosync.sh
code() { (cd .. && find server domains integration distribution dev.sh package.lock workspace.blood -type f ! -path '*/.blood/*' -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16); }
# An edit by someone else in the same checkout ends the wait: the build we wait
# for is then of no use, and waiting in line for the next one would never end.
while :; do
  code=$(code)
  program=$kept/$group-$code
  exec 9>"$program.lock"
  if [[ -s $program.args ]] || flock -w 1 9; then break; fi
done
if [[ ! -s $program.args ]]; then
  new=$program.$$
  OC_PARITY_KEEP=$new bash ../dev.sh test --show-output server/parity_tests.blood -k "parity $group" > "$log" 2>&1 9>&- || rc=$?
  # Someone else may have edited a source meanwhile. Then this program belongs to neither version.
  if [[ -s $new.args && $(code) == "$code" ]]; then mv -f "$new" "$program"; mv -f "$new.args" "$program.args"; fi
  rm -f "$new" "$new.args"
  # Another checkout keeps its programs here too. Keep the newest 12 and whatever may still run.
  ls -t "$kept/$group-"*.args 2>/dev/null | tail -n +13 | while read -r old; do
    [[ -z $(find "$old" -mmin +10) ]] || rm -f "$old" "${old%.args}" "${old%.args}.lock"
  done
  flock -u 9
else
  mapfile -d '' -t args < "$program.args"
  chmod 700 "$program"
  touch "$program.args"
  (oc_nosync; cd .. && env LD_LIBRARY_PATH= TMPDIR="$kept" "$program" "${args[@]:1}") > "$log" 2>&1 || rc=$?
fi
grep -vE '^ok: |^ *DIFFERENT' "$log" | tail -12 || :
# One line per difference, the most frequent first.
grep -E '^ *DIFFERENT' "$log" | sort -u | cut -f3 | sort | uniq -c | sort -rn | head -40 || :
grep -qE "parity $group: [1-9][0-9]* requests" "$log" || { echo 'Nothing was compared' >&2; exit 2; }
if [[ -n $accept ]]; then bun accept.ts "cases/$group.accepted.tsv" < "$log"; exit 0; fi
exit "$rc"
