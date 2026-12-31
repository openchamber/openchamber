#!/usr/bin/env bash
set -euo pipefail
umask 077
guard=$(realpath "$(dirname "$0")/profile-guard.mjs")
base=$(mktemp -d /tmp/opencode/oc-test-XXXXXXXX)
trap 'rm -rf -- "$base"' EXIT
mkdir "$base"/{home,config,data,cache,state,runtime,chamber,opencode}
case "$1" in
  bun) runner=("$(command -v bun)" --no-env-file --preload "$guard") ;;
  node)
    if [[ $(realpath "$(command -v node)") == "$(realpath "$(command -v bun)")" ]]; then
      runner=("$(command -v bun)" --no-env-file --preload "$guard")
    else
      runner=("$(command -v node)" --import "$guard")
    fi ;;
  *) exit 2 ;;
esac
shift
options=()
if [[ ${1:-} == events.mjs && ${4:-} == --relay-wss ]]; then
  options+=("NODE_EXTRA_CA_CERTS=$5/cert")
fi
for key in OC_UI_DIST PLAYWRIGHT_MODULE CHROME_BIN OCPROCESS_TEST_BINARY CHAT_RECORD CHAT_TEAM CHAT_WAIT CHAT_SQUAD CHAT_QUOTA CHAT_PUSH CHAT_ACTIONS CHAT_RENDER CHAT_WORKFLOW CHAT_SKILLS CHAT_OUTAGE; do
  if [[ -n ${!key:-} ]]; then options+=("$key=${!key}"); fi
done
env -i PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" GIT_CONFIG_NOSYSTEM=1 \
  OC_TEST_ROOT="$base" HOME="$base/home" USERPROFILE="$base/home" \
  XDG_CONFIG_HOME="$base/config" XDG_DATA_HOME="$base/data" XDG_CACHE_HOME="$base/cache" \
  XDG_STATE_HOME="$base/state" XDG_RUNTIME_DIR="$base/runtime" \
  OPENCHAMBER_DATA_DIR="$base/chamber" OPENCODE_CONFIG_DIR="$base/opencode" \
  "${options[@]}" "${runner[@]}" "$@"
