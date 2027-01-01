#!/usr/bin/env bash
# Starts or stops N stands for the search:  stands.sh <N|0> <old checkout> [name=server ...]
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p out
for pid in out/stand-*.pid; do [[ -f $pid ]] || continue; kill "$(<"$pid")" 2>/dev/null || :; while kill -0 "$(<"$pid")" 2>/dev/null; do sleep 0.2; done; rm -f "$pid"; done
n=${1:-0}; [[ $n != 0 ]] || exit 0
shift; old=$1; shift
open=()
if [[ ${1:-} == --open ]]; then open=(--open); shift; fi
for i in $(seq "$n"); do rm -f "out/state-$i.json"; setsid bun stand.ts "out/state-$i.json" "$old" "${open[@]}" "$@" > "out/stand-$i.log" 2>&1 < /dev/null & echo $! > "out/stand-$i.pid"; done
for i in $(seq "$n"); do for _ in $(seq 600); do [[ ! -f out/state-$i.json ]] || break; kill -0 "$(<"out/stand-$i.pid")" 2>/dev/null || { cat "out/stand-$i.log"; exit 1; }; sleep 0.1; done; cat "out/stand-$i.log"; done
