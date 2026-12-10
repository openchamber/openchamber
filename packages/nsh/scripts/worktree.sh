#!/bin/sh
# Gives a writer session a worktree of this clone on a branch of its own,
# ready to build against the machine's shared Cargo target.
#
#   packages/nsh/scripts/worktree.sh <name> [base]
#
# Creates $OPENCHAMBER_NSH_HOME/worktrees/<name> (default home:
# ~/.openchamber-nsh) on branch port/unit/<name> from <base> (default: the
# current HEAD), installs the locked workspace dependencies, then runs
# `nsh check`, which writes the app's Rust workspace and type declarations. NSH's
# crates come from the shared target, only openchamber-native and the
# programs that link it build again for the new path.
#
# Remove it with: git worktree remove <dir> && git branch -D port/unit/<name>
set -eu

name="${1:?usage: worktree.sh <name> [base]}"
base="${2:-HEAD}"
home="${OPENCHAMBER_NSH_HOME:-$HOME/.openchamber-nsh}"
dir="$home/worktrees/$name"
repo="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"

command -v bun >/dev/null 2>&1 || { echo "bun is required to set up an NSH worktree" >&2; exit 1; }
mkdir -p "$home/worktrees"
git -C "$repo" worktree add -b "port/unit/$name" "$dir" "$base"
(cd "$dir" && bun install --frozen-lockfile)
"$dir/packages/nsh/scripts/nsh" check "$dir/packages/nsh"
echo "worktree ready: $dir (branch port/unit/$name)"
