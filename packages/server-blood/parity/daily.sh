#!/usr/bin/env bash
# The daily check: recorded requests against the whole Blood server in memory.
#   daily.sh [--accept] settings
# --accept writes the differences it found into cases/<group>.accepted.tsv. Read them before you commit.
set -euo pipefail
cd "$(dirname "$0")"
accept=
if [[ ${1:-} == --accept ]]; then accept=1; shift; fi
group=${1:-settings}
[[ -s cases/$group.jsonl ]] || { echo "No recorded requests for $group" >&2; exit 2; }
log=$(mktemp)
trap 'rm -f "$log"' EXIT
rc=0
# Blood 0.0.23 checks the whole server again on every start, which takes longer
# than the requests. The test leaves a copy of its program, and it runs again as
# long as no source changed. The requests are data and are read each time.
kept=${XDG_CACHE_HOME:-$HOME/.cache}/openchamber-parity
mkdir -p "$kept"; chmod 700 "$kept"
code=$(cd .. && find server domains integration distribution dev.sh package.lock workspace.blood -type f ! -path '*/.blood/*' -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16)
program=$kept/$group-$code
if [[ ! -s $program.args ]]; then
  rm -f "$kept/$group-"*
  OC_PARITY_KEEP=$program bash ../dev.sh test --show-output server/parity_tests.blood -k "parity $group" > "$log" 2>&1 || rc=$?
else
  mapfile -d '' -t args < "$program.args"
  chmod 700 "$program"
  (cd .. && env LD_LIBRARY_PATH= TMPDIR="$kept" "$program" "${args[@]:1}") > "$log" 2>&1 || rc=$?
fi
grep -vE '^ok: |^ *DIFFERENT' "$log" | tail -12 || :
# One line per difference, the most frequent first.
grep -E '^ *DIFFERENT' "$log" | sort -u | cut -f3 | sort | uniq -c | sort -rn | head -40 || :
grep -qE "parity $group: [1-9][0-9]* requests" "$log" || { echo 'Nothing was compared' >&2; exit 2; }
if [[ -n $accept ]]; then bun accept.ts "cases/$group.accepted.tsv" < "$log"; exit 0; fi
exit "$rc"
