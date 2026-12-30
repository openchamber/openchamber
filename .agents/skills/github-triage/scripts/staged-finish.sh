#!/usr/bin/env bash
# Commands for the local pr-triage-finish workflow. Run from the project checkout.
set -euo pipefail

action=$1 wt=$2 state=$3
cd "$wt"

blocked() { echo "BLOCKED: $*" >&2; exit 1; }
clean_index() {
  git diff --quiet -- || blocked "Working files differ from the index."
  [ -z "$(git ls-files --others --exclude-standard)" ] || blocked "Untracked files remain."
}
check_port_commit() {
  local pinned_base=$1 head=$2
  [ "$(git rev-list --parents -n 1 HEAD)" = "$head $pinned_base" ] \
    || blocked "HEAD is not exactly one commit on the pinned main."
  if git diff --quiet "$pinned_base" HEAD --; then
    blocked "The port commit is empty."
  fi
  if git merge-base --is-ancestor "$head" origin/main; then
    blocked "HEAD is already on origin/main."
  elif [ "$?" -ne 1 ]; then
    blocked "Cannot verify HEAD against origin/main."
  fi
}
check_staged() {
  if [ "$mode" = port ]; then
    [ -r "$state/finish-port.txt" ] && read -r pinned_base pinned_head < "$state/finish-port.txt" \
      || blocked "Missing rebased port receipt."
    head=$(git rev-parse HEAD)
    [ "$base" = "$pinned_base" ] && [ "$head" = "$pinned_head" ] \
      || blocked "The port or its integration base changed."
    check_port_commit "$base" "$head"
  else
    [ "$mode" = fresh ] || blocked "Unknown preparation mode."
    [ "$(git rev-parse HEAD)" = "$base" ] || blocked "The integration base changed."
  fi
  git diff --cached --quiet "$tree" -- || blocked "The staged tree changed."
  [ "$(git rev-parse "$base^{tree}")" != "$tree" ] || blocked "The staged delta is empty."
  clean_index
}

case "$action" in
  start-port)
    mkdir -p "$state"
    rm -f "$state/finish-port.txt" "$state/finish-port-base.txt"
    [ -z "$(git status --porcelain)" ] || blocked "The port worktree is dirty."
    git fetch -q origin
    git rev-parse origin/main > "$state/finish-port-base.txt"
    git -c core.hooksPath=/dev/null rebase "$(cat "$state/finish-port-base.txt")"
    ;;
  seal-port)
    [ ! -d "$(git rev-parse --git-path rebase-merge)" ] \
      && [ ! -d "$(git rev-parse --git-path rebase-apply)" ] || blocked "Rebase is still in progress."
    base=$(cat "$state/finish-port-base.txt")
    head=$(git rev-parse HEAD)
    check_port_commit "$base" "$head"
    printf '%s %s\n' "$base" "$head" > "$state/finish-port.txt"
    printf '%s\n' "$base"
    ;;
  check|commit|revision)
    mode=$4 base=$5 tree=$6
    [[ "$base" =~ ^[0-9a-f]{40}$ && "$tree" =~ ^[0-9a-f]{40}$ ]] \
      || blocked "Expected full base and reviewed tree SHAs."
    [ "$(git cat-file -t "$base")" = commit ] && [ "$(git cat-file -t "$tree")" = tree ] \
      || blocked "Expected a base commit and a reviewed tree object."
    check_staged
    if [ "$action" = check ]; then exit 0; fi
    if [ "$action" = revision ]; then
      [ "$#" -eq 8 ] && [ "$mode" = fresh ] && [[ "$8" =~ ^[0-9a-f]{40}$ ]] \
        && [ "$(cat "$state/pushed.txt")" = "$base" ] && [ "$(git rev-parse "$base^")" = "$8" ] \
        && [ "$(git rev-parse "$8^{tree}")" != "$tree" ] || blocked "Invalid revision base, lease or delta."
    else
      [ "$#" -eq 7 ] || blocked "Expected CI metadata on stdin."
      [ ! -e "$state/pushed.txt" ] || blocked "A prior push is recorded; use push-pending.py --reissue after review."
    fi
    number=$7
    [[ "$number" =~ ^[1-9][0-9]*$ ]] || blocked "Expected a positive PR number."
    read -r repository branch may_modify lease extra < "$state/cur.txt" \
      || blocked "Missing prepared PR source."
    [[ "$repository" =~ ^[A-Za-z0-9][A-Za-z0-9-]{0,38}(/[A-Za-z0-9._-]{1,100})?$ && "$lease" =~ ^[0-9a-f]{40}$ \
      && ( "$may_modify" = true || "$may_modify" = false ) && -z "$extra" ]] \
      || blocked "Invalid prepared PR source."
    # prep.sh writes a bare owner for <owner>/openchamber and any other repository in full.
    [[ "$repository" = */* ]] || repository="$repository/openchamber"
    ref="refs/heads/$branch"
    git check-ref-format "$ref" || blocked "Invalid prepared PR branch."
    [ "$(git rev-parse --verify "refs/heads/pr${number}-head")" = "$lease" ] \
      || blocked "The local author ref differs from the prepared lease."
    prepared_author=$(git log -1 --format='%an <%ae>' "$lease")
    metadata=$(jq -ces '
      if length == 1 then .[0] else error("Expected one metadata object") end
      | select(.reviewed == true and (.subject | type == "string" and length > 0)
        and (.authorComment | type == "string") and (.closes | type == "array")
        and (.notes | type == "string") and (.declined | type == "array"))
    ') || blocked "Missing or invalid CI metadata."
    subject=$(jq -r '.subject' <<< "$metadata")
    check_staged
    if [ "$mode" = port ]; then
      author=$(git log -1 --format='%an <%ae>')
      [ "$author" = "$prepared_author" ] || blocked "The port author differs from the prepared PR author."
      if [ "$(git log -1 --format=%s)" = "$subject" ]; then
        git -c core.hooksPath=/dev/null commit --amend --no-edit
      else
        git -c core.hooksPath=/dev/null commit --amend -m "$subject"
      fi
    else
      author=$prepared_author
      git -c core.hooksPath=/dev/null commit --author="$author" -m "$subject"
    fi
    [ "$(git rev-parse HEAD^)" = "$base" ] && [ "$(git rev-parse 'HEAD^{tree}')" = "$tree" ] \
      || blocked "The landing commit does not match the validated delta."
    [ "$(git log -1 --format='%an <%ae>')" = "$author" ] || blocked "The landing commit author changed."
    commit=$(git rev-parse HEAD)
    if [ "$action" = revision ]; then
      exec python3 "$(dirname "${BASH_SOURCE[0]}")/push-pending.py" --reissue "$number:$commit" \
        --worktree "$wt" --tree "$tree" --base "$8" --previous-lease "$base" <<< "$metadata"
    fi
    subject=$(git log -1 --format=%s)
    destination="$state/pending-ci-$commit.json"
    receipt=$(mktemp "$state/finish-pending-ci.XXXXXXXX")
    trap 'rm -f "$receipt"' EXIT
    jq -e --argjson number "$number" --arg base "$base" --arg tree "$tree" --arg commit "$commit" \
      --arg subject "$subject" --arg author "$author" \
      --arg repository "$repository" --arg ref "$ref" --arg lease "$lease" \
      '{reviewed, authorComment, closes, notes, declined} +
       {status: "PENDING_CI", number: $number, base: $base, tree: $tree, commit: $commit,
         subject: $subject, author: $author, source: {repository: $repository, ref: $ref, lease: $lease}}' \
      <<< "$metadata" > "$receipt"
    ln "$receipt" "$destination" || blocked "Could not publish a new receipt without replacing an existing file."
    printf 'PENDING_CI\ncommit=%s\nreceipt=%s\n' "$commit" "$destination"
    ;;
  *) blocked "Unknown command: $action." ;;
esac
