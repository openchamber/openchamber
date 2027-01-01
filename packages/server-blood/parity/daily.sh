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
target=server/parity_tests.blood
run=()
if [[ $group == git ]]; then
  target=server/parity_git_tests.blood
  kept=${XDG_CACHE_HOME:-$HOME/.cache}/openchamber-parity
  mkdir -p "$kept"; chmod 700 "$kept"
  gitroot=$(mktemp -d "$kept/.git-root.XXXXXX"); gitwrap=$(mktemp -d "$kept/.git-wrap.XXXXXX"); server=$(cd .. && pwd -P)
  printf '%s\n' '#!/bin/sh' '[ -n "${GIT_AUTHOR_DATE:-}" ] || export GIT_AUTHOR_DATE=2026-01-02T03:04:05Z' \
    '[ -n "${GIT_COMMITTER_DATE:-}" ] || export GIT_COMMITTER_DATE=2026-01-02T03:04:05Z' 'exec /usr/lib/git-core/git "$@"' > "$gitwrap/git"
  chmod 755 "$gitwrap/git"
  run=(bwrap --die-with-parent --tmpfs / --ro-bind /usr /usr --ro-bind "$gitwrap/git" /usr/bin/git --ro-bind /etc /etc
    --symlink usr/bin /bin --symlink usr/sbin /sbin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --dev /dev --proc /proc --dir /tmp
    --bind "$HOME" "$HOME" --bind "$gitroot" /p --chdir "$server" --setenv PARITY_GIT_ROOT /p)
fi
# Blood 0.0.23 checks the whole server again on every start, which takes longer
# than the requests. The test leaves a copy of its program, and it runs again as
# long as no source changed. The requests are data and are read each time.
kept=${XDG_CACHE_HOME:-$HOME/.cache}/openchamber-parity
mkdir -p "$kept"; chmod 700 "$kept"
code=$(cd .. && find server domains integration distribution dev.sh package.lock workspace.blood -type f ! -path '*/.blood/*' -print0 | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16)
program=$kept/$group-$code
if [[ ! -s $program.args ]]; then
  rm -f "$kept/$group-"*
  if [[ $group == git ]]; then
    "${run[@]}" env OC_PARITY_KEEP="$program" bash ./dev.sh test --show-output "$target" -k "parity $group" > "$log" 2>&1 || rc=$?
  else
    OC_PARITY_KEEP=$program bash ../dev.sh test --show-output "$target" -k "parity $group" > "$log" 2>&1 || rc=$?
  fi
else
  mapfile -d '' -t args < "$program.args"
  chmod 700 "$program"
  if [[ $group == git ]]; then
    "${run[@]}" env LD_LIBRARY_PATH= TMPDIR="$kept" "$program" "${args[@]:1}" > "$log" 2>&1 || rc=$?
  else
    (cd .. && env LD_LIBRARY_PATH= TMPDIR="$kept" "$program" "${args[@]:1}") > "$log" 2>&1 || rc=$?
  fi
fi
grep -vE '^ok: |^ *DIFFERENT' "$log" | tail -12 || :
# One line per difference, the most frequent first.
grep -E '^ *DIFFERENT' "$log" | sort -u | cut -f3 | sort | uniq -c | sort -rn | head -40 || :
grep -qE "parity $group: [1-9][0-9]* requests" "$log" || { echo 'Nothing was compared' >&2; exit 2; }
if [[ -n $accept ]]; then bun accept.ts "cases/$group.accepted.tsv" < "$log"; exit 0; fi
exit "$rc"
