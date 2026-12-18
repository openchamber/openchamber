#!/usr/bin/env bash
set -euo pipefail
cd "$1"
arm=$2
case "$arm" in baseline|warm-first-12) ;; *) exit 64;; esac
umask 077
test -f live/trial.mjs
test "$(./lab live host-status)" = 'No live host.'
exec 9<>live/host/launch.lock
flock -n 9
test ! -S live/host/service.sock
test ! -e live/host/trial.jsonl
test ! -e live/host/catalog-readiness.jsonl
test ! -e live/host/trial-barrier.json
temporary=$(mktemp .arm.XXXXXXXX)
trap 'rm -f "$temporary"' EXIT
printf '%s\n' "$arm" > "$temporary"
mv "$temporary" arm
