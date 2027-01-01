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
gitroot=
gitwrap=
trap 'rm -f "$log"; [[ -z ${gitroot:-} ]] || rm -rf "$gitroot"; [[ -z ${gitwrap:-} ]] || rm -rf "$gitwrap"' EXIT
rc=0
ran=
# The test leaves a copy of its program, and it runs again as long as no source
# changed. The requests are data and are read each time. Runs on the same code
# wait for one build and share it.
cache=${XDG_CACHE_HOME:-$HOME/.cache}
kept=$cache/openchamber-parity
mkdir -p "$kept"; chmod 700 "$kept"
target=server/parity_tests.blood
if [[ $group == git ]]; then
  target=server/parity_git_tests.blood
  # Git scenes mostly wait for small programs, so several shares of them run at once.
  parts=$(nproc); [[ $parts -le 8 ]] || parts=8
  gitroot=$(mktemp -d "$kept/.git-root.XXXXXX"); gitwrap=$(mktemp -d "$kept/.git-wrap.XXXXXX"); server=$(cd .. && pwd -P)
  printf '%s\n' '#!/bin/sh' '[ -n "${GIT_AUTHOR_DATE:-}" ] || export GIT_AUTHOR_DATE=2026-01-02T03:04:05Z' \
    '[ -n "${GIT_COMMITTER_DATE:-}" ] || export GIT_COMMITTER_DATE=2026-01-02T03:04:05Z' 'exec /usr/lib/git-core/git "$@"' > "$gitwrap/git"
  chmod 755 "$gitwrap/git"
  boxed() { bwrap --die-with-parent --tmpfs / --ro-bind /usr /usr --ro-bind "$gitwrap/git" /usr/bin/git --ro-bind /etc /etc \
    --symlink usr/bin /bin --symlink usr/sbin /sbin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --dev /dev --proc /proc --dir /tmp \
    --bind "$HOME" "$HOME" --bind "$gitroot/$1" /p --dir /p/project --chdir /p/project --setenv OC_PARITY_SERVER "$server" --setenv PARITY_GIT_ROOT /p --setenv OC_PARITY_PART "$1/$parts" "${@:2}"; }
fi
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
  ran=1
  (cd .. && env OC_PARITY_KEEP="$new" bash dev.sh test --show-output "$target" -k "parity $group") > "$log" 2>&1 9>&- || rc=$?
  # Someone else may have edited a source meanwhile. Then this program belongs to neither version.
  if [[ -s $new.args && $(code) == "$code" ]]; then mv -f "$new" "$program"; mv -f "$new.args" "$program.args"; fi
  rm -f "$new" "$new.args"
  # Another checkout keeps its programs here too. Keep the newest 12 and whatever may still run.
  ls -t "$kept/$group-"*.args 2>/dev/null | tail -n +13 | while read -r old; do
    [[ -z $(find "$old" -mmin +10) ]] || rm -f "$old" "${old%.args}" "${old%.args}.lock"
  done
  flock -u 9
fi
# The build above already ran the other groups. Git only built its program there.
if [[ $rc == 0 && ( -z $ran || $group == git ) ]]; then
  mapfile -d '' -t args < "$program.args"
  chmod 700 "$program"
  touch "$program.args"
  if [[ $group == git ]]; then
    pids=()
    for ((i = 0; i < parts; i++)); do
      mkdir -m 700 "$gitroot/$i"
      (oc_nosync; umask 077; boxed "$i" env LD_LIBRARY_PATH= TMPDIR="$kept" "$program" "${args[@]:1}") > "$gitroot/$i.log" 2>&1 & pids+=($!)
    done
    for pid in "${pids[@]}"; do wait "$pid" || rc=$?; done
    cat "$gitroot"/*.log >> "$log"
  else
    (oc_nosync; cd .. && env LD_LIBRARY_PATH= TMPDIR="$kept" "$program" "${args[@]:1}") > "$log" 2>&1 || rc=$?
  fi
fi
# Every difference with its request stays here until the next run.
cp "$log" "$kept/$group.last.log"
grep -vE '^ok: |^ *DIFFERENT' "$log" | tail -12 || :
# One line per difference, the most frequent first.
grep -E '^ *DIFFERENT' "$log" | sort -u | cut -f3 | sort | uniq -c | sort -rn | head -40 || :
grep -qE "parity $group: [1-9][0-9]* requests" "$log" || { echo 'Nothing was compared' >&2; exit 2; }
if [[ -n $accept ]]; then bun accept.ts "cases/$group.accepted.tsv" < "$log"; exit 0; fi
exit "$rc"
