#!/usr/bin/env bash
# Put a contributor PR on top of current main, squashed, ready to finish by hand.
#
# usage: prep.sh <pr-number>
#
# Works in $TRIAGE_WT (default /tmp/triage/wt), a throwaway worktree of this
# repo, never the maintainer's checkout; $TRIAGE_STATE (default /tmp/triage)
# holds the PR's head repository, branch and tip in cur.txt. When several PRs
# are worked at once, give each its own pair, such as
#   TRIAGE_WT=/tmp/triage/wt-<N> TRIAGE_STATE=/tmp/triage/st-<N>
# A missing worktree is created detached at origin/main. Dependencies are
# installed inside it after the merge, from Bun's cache in seconds: links to the
# main checkout's node_modules would resolve the workspace packages
# (@openchamber/web and the rest) to the main checkout, so tests would run the
# PR's files against main's code. Links left by older runs are removed.
# TRIAGE_SKIP_INSTALL=1 leaves installation to the caller.
#
# An existing worktree is reset for the new PR only when nothing in it would be
# lost: no uncommitted change and no commit that finish.sh has not pushed.
# TRIAGE_DISCARD=1 resets it anyway.
#
# Leaves branch pr<N> on origin/main with the whole PR staged as one change
# (conflicts resolved once, not per commit) and pr<N>-head at the PR's tip.
# Prints CLEAN or CONFLICTS plus the conflicted files.
set -u
fingerprint() {
  local index files
  index=$(git ls-files -s | git hash-object --stdin) || return 1
  files=$(git diff --binary --no-ext-diff | git hash-object --stdin) || return 1
  [ -z "$(git ls-files --others --exclude-standard)" ] || return 1
  echo "$index $files"
}
if [ "$1" = --fingerprint ]; then
  set -eo pipefail
  fingerprint
  exit
fi
WT=${TRIAGE_WT:-/tmp/triage/wt}
STATE=${TRIAGE_STATE:-/tmp/triage}
REPO=openchamber/openchamber
n=$1
mkdir -p "$STATE"
if [ ! -e "$WT/.git" ]; then
  main_checkout=$(dirname "$(git -C "$(dirname "$0")" rev-parse --path-format=absolute --git-common-dir)")
  git -C "$main_checkout" fetch -q origin
  git -C "$main_checkout" worktree add -q --detach "$WT" origin/main || exit 1
fi
cd "$WT" || exit 1
if [ "${TRIAGE_DISCARD:-}" != 1 ]; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "REFUSED: $WT has uncommitted changes; finish or discard them (TRIAGE_DISCARD=1) first" >&2
    exit 3
  fi
  if [ "$(git rev-list --count "$(git merge-base HEAD origin/main)..HEAD")" -gt 0 ] \
    && [ "$(git rev-parse HEAD)" != "$(cat "$STATE/pushed.txt" 2>/dev/null)" ]; then
    echo "REFUSED: $WT holds an unpushed commit ($(git log -1 --format='%h %s')); finish it or discard it (TRIAGE_DISCARD=1) first" >&2
    exit 3
  fi
fi
read -r repository branch mcm < <(gh api "repos/$REPO/pulls/$n" \
  --jq '"\(.head.repo.full_name) \(.head.ref) \(.maintainer_can_modify)"')
if [[ ! "$repository" =~ ^[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9._-]+$ || -z "$branch" || ! "$mcm" =~ ^(true|false)$ ]]; then
  echo "cannot read the head repository and branch of pr$n from GitHub (deleted fork?)" >&2
  exit 1
fi
if [ "$repository" = "$REPO" ]; then
  # GitHub reports maintainerCanModify=false for every branch of the repository itself.
  access="same repository, pushing needs write permission"
else
  access="maintainerCanModify=$mcm"
  if [ "$mcm" != true ]; then echo "maintainerCanModify is false: we cannot push to $repository:$branch"; fi
fi
git merge --abort 2>/dev/null
git reset -q --hard
git clean -fdq -e node_modules
git fetch -q origin
git fetch -q "https://github.com/$repository.git" "$branch" || { echo "cannot fetch $repository:$branch" >&2; exit 1; }
git branch -f "pr${n}-head" FETCH_HEAD
# finish.sh pushes with a lease on this head, so an author push made since is never overwritten.
# A bare owner stands for <owner>/openchamber; any other repository name is written in full.
echo "${repository%/openchamber} $branch $mcm $(git rev-parse FETCH_HEAD)" > "$STATE/cur.txt"
rm -f "$STATE/pushed.txt"
git checkout -q -B "pr$n" origin/main
if git merge --squash "pr${n}-head" > "$STATE/merge.log" 2>&1; then
  echo CLEAN
else
  echo CONFLICTS
  git diff --name-only --diff-filter=U
fi
find . -maxdepth 3 -name node_modules -type l -exec rm {} +
if [ "${TRIAGE_SKIP_INSTALL:-}" != 1 ]; then
  bun install --frozen-lockfile > "$STATE/install.log" 2>&1 \
    || echo "INSTALL FAILED: see $STATE/install.log (rerun bun install after resolving bun.lock)"
fi
echo "$repository:$branch $access"
if [ -n "${TRIAGE_PREPARATION:-}" ]; then
  set -eo pipefail
  base=$(git rev-parse HEAD)
  fingerprint=$(fingerprint)
  printf '%s %s %s\n' "$TRIAGE_PREPARATION" "$base" "$fingerprint" > "$STATE/prepared.tmp"
  mv "$STATE/prepared.tmp" "$STATE/prepared.txt"
fi
