#!/usr/bin/env bash
# One-line check of this tree during work: chat.sh <check|record|twice> [options of chat/run.ts]
set -euo pipefail
cd "$(dirname "$0")"
old=${OLD:-$HOME/openchamber-main}
mode=$1; shift
case $mode in
  twice) exec bun chat/run.ts twice "$old" "$@" ;;
  record) exec bun chat/run.ts record "$old" cases/sessions.jsonl "$@" ;;
  check) exec bun chat/run.ts check "$old" cases/sessions.jsonl "${BLOOD:-$(cd ../../.. && bun run --silent build:blood)}" --accepted cases/sessions.accepted.tsv "$@" ;;
esac
