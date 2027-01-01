#!/usr/bin/env bash
# One-line check of this tree during work: chat.sh <check|record|twice> [options of chat/run.ts]
set -euo pipefail
cd "$(dirname "$0")"
old=${OLD:-$HOME/openchamber-main}
mode=$1; shift
# PARITY_GROUP=knowledge plays the scenes of chat/knowledge. The scenes of chat/load send hundreds of
# requests at once and count threads, so they run one at a time.
[[ ${PARITY_GROUP:-} != load ]] || set -- --jobs 1 "$@"
group=${PARITY_GROUP:-sessions}
set -- --group "$group" "$@"
case $mode in
  twice) exec bun chat/run.ts twice "$old" "$@" ;;
  record) exec bun chat/run.ts record "$old" "cases/$group".jsonl "$@" ;;
  check) exec bun chat/run.ts check "$old" "cases/$group".jsonl "${BLOOD:-$(cd ../../.. && bun run --silent build:blood)}" --accepted "cases/$group".accepted.tsv "$@" ;;
esac
