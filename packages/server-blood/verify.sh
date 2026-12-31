#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
binary=$(bash dev.sh)
exec bash process-check.sh "$binary" "$@"
