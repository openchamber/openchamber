#!/bin/bash
set -euo pipefail
umask 077
launcher=$(cd "$(dirname "$0")" && pwd -P)
host=$SCRATCH/host
fixture=$host/synthetic
kit=$NSH_PROOF/inputs/seal-chat/proofs-e48fb08b/main13b
NODE=$NSH_PROOF/tools/usr/bin/node
REACT_ROOT=$NSH_PROOF/react-ref
export HOME=$fixture/home OPENCHAMBER_DATA_DIR=$fixture/data OPENCHAMBER_HOST=127.0.0.1
export XDG_CONFIG_HOME=$HOME/.config XDG_CACHE_HOME=$HOME/.cache XDG_DATA_HOME=$HOME/.local/share XDG_STATE_HOME=$HOME/.local/state
export OPENCHAMBER_DIST_DIR=$REACT_ROOT/packages/web/dist OPENCODE_DISABLE_MODELS_FETCH=1
export OPENCODE_BINARY=$(dirname "$REACT_ROOT")/tools/bin/opencode
export OPENCODE_CONFIG_CONTENT=$("$NODE" "$kit/fixture-provider.mjs" 41970 --print-config | jq -ce '. + {enabled_providers:["perf"], model:"perf/parity-live", small_model:"perf/parity-live", autoupdate:false,share:"disabled"}')
project=$fixture/NSH-Lab
mkdir -p "$HOME" "$OPENCHAMBER_DATA_DIR" "$project"
echo 'Synthetic NSH Lab project. No imported sessions.' >"$project/README.md"
jq -n --arg path "$project" '{projects:[{id:"lab",path:$path,label:"NSH Lab (synthetic)"}],activeProjectId:"lab",lastDirectory:$path}' >"$OPENCHAMBER_DATA_DIR/settings.json"
app=$REACT_ROOT/packages/web
pids=()
cleanup(){
  if ((${#pids[@]})); then
    kill -TERM "${pids[@]}" 2>/dev/null || :
    wait "${pids[@]}" 2>/dev/null || :
  fi
  rm -f "$host/READY"
}
trap cleanup EXIT
trap 'exit 143' HUP TERM INT
"$NODE" "$kit/fixture-provider.mjs" 41970 >"$host/fixture.log" 2>&1 &
pids+=("$!")
cd "$project"
# The CLI registers its source loader relative to import.meta.url. Passing a
# raw filesystem path to --import would interpret literal '%' as URL escapes.
"$NODE" "$app/bin/cli.js" serve --port 47967 --foreground >"$host/stand.log" 2>&1 &
pids+=("$!")
until curl -fsS --max-time 2 http://127.0.0.1:47967/health 2>/dev/null | jq -e '.isOpenCodeReady' >/dev/null;do
  for pid in "${pids[@]}"; do kill -0 "$pid"; done
  (( SECONDS < 100 ))
  sleep .2
done
python3 -IB "$launcher/boundary.py" publish "$SCRATCH" "$project" 47967
wait -n "${pids[@]}"
