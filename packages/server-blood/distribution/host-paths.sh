#!/usr/bin/env bash
# Refuses new code that only works with Linux paths.
#
#   distribution/host-paths.sh            compare with host-paths.txt
#   distribution/host-paths.sh --accept   record the present counts
#
# On Windows the server keeps every path as C:/dir/name, HOME is usually not set
# and nothing of /proc, /usr/bin or /bin exists. macOS has no /proc either. Such
# code compiles and silently turns a feature off there.
set -euo pipefail
export LC_ALL=C
cd "$(dirname "$0")/.."
list=distribution/host-paths.txt
name='(path|dir|directory|folder|root|file|home|target|place|worktree|cwd|full|real|base|dest|destination|profile|common|link|raw|asked)'
found() { # kind, pattern, lines that are fine
  { grep -rnE --include='*.blood' "$2" server domains || [[ $? == 1 ]]; } | grep -vE "_tests\.blood:|^domains/ocdirlock/|^[^:]*:[0-9]*: *//|std\.os\.target\(\)${3:+|$3}" |
    sed "s/^/$1 /" || [[ $? == 1 ]]
}
all() {
  found absolute "\b$name\.starts_with\(\"/\"\)" 'ocdirlock\.rooted'
  found resolve 'Fs\.resolve\(' '/proc/self/exe'
  found normalize 'std\.path\.normalize\('
  found home 'Env\.var\("HOME"\)'
  found linux '"[^"]*(/proc/|/dev/(fd|shm|stdin|null)|/usr/bin/|/bin/(sh|bash)|/etc/)'
}
counts() { sed -E 's/^([a-z]+) ([^:]+):.*/\1 \2/' | sort | uniq -c | awk '{print $1, $2, $3}'; }
now=$(all)
if [[ ${1:-} == --accept ]]; then counts <<<"$now" >"$list"; exit; fi
rc=0
while read -r count kind file; do
  known=$(awk -v k="$kind" -v f="$file" '$2==k && $3==f {print $1}' "$list")
  (( count > ${known:-0} )) || continue
  rc=1
  echo "$file: $count lines of kind \"$kind\", ${known:-0} known:" >&2
  grep -F "$kind $file:" <<<"$now" | cut -d' ' -f2- | cut -c1-200 >&2
done < <(counts <<<"$now")
[[ $rc == 0 ]] || cat >&2 <<'T'

These lines work on Linux only. Instead use
  absolute  ocdirlock.rooted(path), or ocdirlock.joined(base, path)
  resolve   ocdirlock.resolve(path), or resolved_path(path) in server
  normalize ocdirlock.clean(path) for a file or folder, also on a network share
  home      host_home(), and git_home() for Git
  linux     host_ready(command) for Git and other programs, ocdirlock.program() for this
            program, or a branch on std.os.target() in the same line
When the value is no path of this computer, or the code runs on Linux only, record it with
  bash distribution/host-paths.sh --accept
T
exit "$rc"
