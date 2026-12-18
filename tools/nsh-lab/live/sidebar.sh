#!/bin/bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
export NSH_LAB_SCENARIO="$here/sidebar.json"
exec "$here/lab"
