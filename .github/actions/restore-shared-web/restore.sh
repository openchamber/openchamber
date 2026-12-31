#!/usr/bin/env bash
set -euo pipefail

source_sha=$(git rev-parse HEAD)
exec bash "$(dirname "$0")/restore-outputs.sh" "$1" "$2" "$source_sha"
