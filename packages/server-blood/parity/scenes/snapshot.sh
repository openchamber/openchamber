#!/bin/sh
# State of a scene folder. Usable inside the sandbox and on the host:
#   sh snapshot.sh <root> [virtual-root]
# <virtual-root> (/p/s/<scene>) replaces host-only paths in the output.
set -u
root=$1
virtual=${2:-$root}
export GIT_OPTIONAL_LOCKS=0
export LC_ALL=C
tmp=/tmp/parity-snap.$$
mkdir -p "$tmp" 2>/dev/null || tmp="$root/.snapshot-tmp-$$"
cleanup() { rm -rf "$tmp"; }
trap cleanup EXIT

# Print a text file without spawning a process for the common small case.
show_file() {
  [ -f "$1" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do printf '%s\n' "$line"; done < "$1"
}

gitdir_of() {
  dir=$1
  if [ -d "$dir/.git" ]; then printf '%s\n' "$dir/.git"; return 0; fi
  if [ -f "$dir/.git" ]; then
    while IFS= read -r line; do
      case "$line" in 'gitdir: '*) gd=${line#'gitdir: '} ;; esac
    done < "$dir/.git"
    case "$gd" in /*) printf '%s\n' "$gd" ;; *) printf '%s\n' "$dir/$gd" ;; esac
    return 0
  fi
  printf '%s\n' "$dir"
}
common_of() {
  gd=$1
  if [ -f "$gd/commondir" ]; then
    while IFS= read -r line; do rel=$line; break; done < "$gd/commondir"
    case "$rel" in /*) printf '%s\n' "$rel" ;; *) printf '%s\n' "$gd/$rel" ;; esac
  else
    printf '%s\n' "$gd"
  fi
}

snap_files() {
  dir=$1
  pfx=$2
  (
    cd "$dir" || exit 0
    TAB=$(printf '\t')
    # An index inside a submodule holds the times of its files.
    find . -path './.git' -prune -o -path '*/.git/index' -prune -o ! -type d -printf "%y\t%m\t%p\t%l\n" | LC_ALL=C sort > "$tmp/$pfx.entries"
    : > "$tmp/$pfx.list"; : > "$tmp/$pfx.meta"; : > "$tmp/$pfx.links"
    while IFS="$TAB" read -r typ mode path link; do
      case "$typ" in
        f) printf '%s\n' "$path" >> "$tmp/$pfx.list"; printf '%s %s\n' "$mode" "$path" >> "$tmp/$pfx.meta" ;;
        l) printf 'link %s %s -> %s\n' "$mode" "$path" "$link" >> "$tmp/$pfx.links" ;;
      esac
    done < "$tmp/$pfx.entries"
    : > "$tmp/$pfx.hash"
    if [ -s "$tmp/$pfx.list" ]; then
      xargs -d '\n' -r sha256sum < "$tmp/$pfx.list" > "$tmp/$pfx.hash" 2>/dev/null || true
    fi
    exec 3< "$tmp/$pfx.meta" 4< "$tmp/$pfx.hash"
    while IFS= read -r m <&3; do
      IFS= read -r h <&4 || h=''
      printf '%s %s\n' "$m" "$h"
    done
    exec 3<&- 4<&-
    cat "$tmp/$pfx.links"
  )
}
snap_repo() {
  dir=$1
  label=$2
  pfx=$3
  display=$4
  if [ ! -d "$dir" ]; then
    printf '\n@@ missing %s\n' "$label"
    return 0
  fi
  bare=false
  if [ -f "$dir/HEAD" ] && [ -d "$dir/objects" ] && [ -f "$dir/config" ] && [ ! -d "$dir/.git" ]; then bare=true; fi
  if [ "$bare" = false ] && [ ! -d "$dir/.git" ] && [ ! -f "$dir/.git" ]; then
    if ! git -C "$dir" rev-parse --git-dir >/dev/null 2>&1; then printf '\n@@ not-repository %s\n' "$label"; return 0; fi
  fi
  printf '\n@@ repo %s\n' "$label"
  if [ "$bare" = true ]; then
    git -C "$dir" for-each-ref --format='%(objectname) %(objecttype) %(refname) %(upstream) %(upstream:track)' > "$tmp/$pfx.refs" 2>&1 &
    pR=$!
    wait "$pR"
    headfile=$(cat "$dir/HEAD" 2>/dev/null || true)
    case "$headfile" in
      'ref: '*)
        ref=${headfile#'ref: '}
        oid=$(awk -v r="$ref" '$3 == r { print $1; exit }' "$tmp/$pfx.refs")
        printf 'HEAD-ref %s\n' "$ref"
        printf 'HEAD %s\n' "${oid:-unborn}"
        ;;
      *)
        printf 'HEAD-ref detached\n'
        printf 'HEAD %s\n' "${headfile:-unborn}"
        ;;
    esac
    printf '\n@@ refs %s\n' "$label"; cat "$tmp/$pfx.refs"
    printf '\n@@ config %s\n' "$label"; show_file "$dir/config"
    return 0
  fi
  gd=$(gitdir_of "$dir")
  common=$(common_of "$gd")
  linked=false
  for wtDir in "$common"/worktrees/*; do [ -d "$wtDir" ] && linked=true && break; done
  { git -C "$dir" status --porcelain=v2 --branch -z 2>&1 | tr '\0' '\n' > "$tmp/$pfx.status"; } &
  pS=$!
  git -C "$dir" for-each-ref --format='%(objectname) %(objecttype) %(refname) %(upstream) %(upstream:track)' 2>&1 | LC_ALL=C sort > "$tmp/$pfx.refs" &
  pR=$!
  git -C "$dir" ls-files -s 2>&1 > "$tmp/$pfx.index" &
  pI=$!
  if [ -f "$common/logs/refs/stash" ]; then
    git -C "$dir" stash list --format='%gd %H %s' 2>&1 > "$tmp/$pfx.stash" &
    pT=$!
  else
    : > "$tmp/$pfx.stash"; pT=''
  fi
  if [ "$label" = repo ] && [ "$linked" = true ]; then
    git -C "$dir" worktree list --porcelain > "$tmp/node.wt" 2>&1 &
    pW=$!
  else pW=''; fi
  snap_files "$dir" "$pfx" > "$tmp/$pfx.files" &
  pF=$!
  wait "$pS" "$pR" "$pI" "$pF" ${pT:-} ${pW:-}
  head_ref=unborn; head_oid=unborn
  while IFS= read -r line; do
    case "$line" in
      '# branch.oid '*) head_oid=${line#'# branch.oid '} ;;
      '# branch.head '*) head_ref=${line#'# branch.head '} ;;
    esac
  done < "$tmp/$pfx.status"
  printf 'HEAD-ref %s\n' "${head_ref:-unborn}"
  printf 'HEAD %s\n' "${head_oid:-unborn}"
  # An archive commit names the time it was made, so its own hash says nothing. Show what it holds.
  printf '\n@@ refs %s\n' "$label"; grep -v ' refs/openchamber/archive/' "$tmp/$pfx.refs"
  for ref in $(awk '$3 ~ /^refs\/openchamber\/archive\// { print $3 }' "$tmp/$pfx.refs" | LC_ALL=C sort); do
    printf '%s\n' "$ref"
    git -C "$dir" cat-file commit "$ref" | sed -E 's/("archivedAt": ?)[0-9]+/\1<time>/'
  done
  printf '\n@@ config %s\n' "$label"; show_file "$common/config"
  if [ "$label" = repo ]; then
    printf '\n@@ worktrees %s\n' "$label"
    if [ "$linked" = true ]; then
      sed "s|$root|$virtual|g" "$tmp/node.wt" 2>/dev/null || true
    else
      printf 'worktree %s\nHEAD %s\n' "$display" "${head_oid:-unborn}"
      case "${head_ref:-unborn}" in
        '(detached)'|unborn) printf 'detached\n' ;;
        *) printf 'branch refs/heads/%s\n' "$head_ref" ;;
      esac
    fi
  fi
  printf '\n@@ status %s\n' "$label"; cat "$tmp/$pfx.status"
  printf '\n@@ index %s\n' "$label"; cat "$tmp/$pfx.index"
  printf '\n@@ stash %s\n' "$label"; cat "$tmp/$pfx.stash"
  printf '\n@@ state %s\n' "$label"
  if [ -n "$gd" ]; then
    for f in MERGE_HEAD MERGE_MSG MERGE_MODE MERGE_AUTOSTASH CHERRY_PICK_HEAD REVERT_HEAD REBASE_HEAD AUTO_MERGE BISECT_LOG sequencer/todo; do
      if [ -f "$gd/$f" ]; then printf '%s: ' "$f"; cat "$gd/$f"; printf '\n'; fi
    done
    for d in rebase-merge rebase-apply sequencer; do
      if [ -d "$gd/$d" ]; then
        find "$gd/$d" -type f | LC_ALL=C sort | while IFS= read -r f; do printf '%s: ' "${f#$gd/$d/}"; cat "$f"; printf '\n'; done
      fi
    done
  fi
  printf '\n@@ files %s\n' "$label"; cat "$tmp/$pfx.files"
}

snap_repo "$root/repo" repo r1 "$virtual/repo" > "$tmp/out1" &
p1=$!
if [ -d "$root/remote.git" ]; then
  snap_repo "$root/remote.git" remote.git r2 "$virtual/remote.git" > "$tmp/out2" &
  p2=$!
else p2=''; fi
wait "$p1" ${p2:-}
cat "$tmp/out1"
[ -f "$tmp/out2" ] && cat "$tmp/out2"
if [ -f "$tmp/node.wt" ]; then
  i=0
  pids=''
  sed -n 's/^worktree //p' "$tmp/node.wt" | LC_ALL=C sort > "$tmp/wtlist"
  while IFS= read -r wtPath; do
    [ "$wtPath" != "$root/repo" ] || continue
    i=$((i + 1))
    local_wt=$wtPath
    case "$wtPath" in "$virtual"*) local_wt="$root${wtPath#$virtual}" ;; esac
    snap_repo "$local_wt" "worktree $wtPath" "w$i" "$wtPath" > "$tmp/outw$i" &
    pids="$pids $!"
  done < "$tmp/wtlist"
  [ -z "$pids" ] || wait $pids
  j=0
  while [ "$j" -lt "$i" ]; do
    j=$((j + 1))
    cat "$tmp/outw$j"
  done
fi
printf '\n@@ root %s\n' "$virtual"
find "$root" -mindepth 1 -maxdepth 1 -printf '%f\n' 2>/dev/null | LC_ALL=C sort
