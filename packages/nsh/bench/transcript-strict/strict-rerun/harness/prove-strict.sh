#!/bin/sh
set -eu
root="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
variant="$1"
deadline="$2"
first="${3:-1}"
last="${4:-5}"
out="$root/proof-$variant-$(date +%s)"
mkdir "$out"
echo "Proof output: $out"
pair="$first"
attempt=0
consecutive_rejections=0
printf '[]\n' > "$out/results.json"
while [ "$pair" -le "$last" ]; do
    if [ "$((deadline - $(date +%s)))" -lt 180 ]; then
        echo "Foreground reservation has no room for another pair" >&2
        exit 1
    fi
    attempt=$((attempt + 1))
    log="$out/pair-$pair-attempt-$attempt.log"
    if ! /bin/sh "$root/run-strict.sh" "$variant" series "$pair" 1 "$deadline" >"$log" 2>&1; then
        tail -25 "$log"
        exit 1
    fi
    result="$(tail -1 "$log")/results.json"
    case "$result" in "$root"/acceptance/series-*/results.json) ;; *) exit 1 ;; esac
    test -f "$result"
    cp "$result" "$out/pair-$pair-attempt-$attempt.json"
    jq -s 'add' "$out/results.json" "$result" > "$out/results.tmp"
    mv "$out/results.tmp" "$out/results.json"
    jq -c '.[] | {kind,pair,reason,loadMax,distance:.scroll.distance,scrollCPU:.scroll.cpu,streamCPU:.stream.cpu,streamCharacters:.stream.clientTextCharacters,scrollMemory}' "$result"
    run="$(dirname "$result")"
    rm -rf -- "$run/$pair-Electron/profile" "$run/$pair-Electron/oc-data" \
        "$run/$pair-Electron/home" "$run/$pair-NSH/home"
    if jq -e 'length == 2 and all(.[]; .reason == null)' "$result" >/dev/null; then
        pair=$((pair + 1))
        consecutive_rejections=0
    elif jq -e 'any(.[]; ((.reason // "") | test("foreign |load |40 GiB|reservation")))' "$result" >/dev/null; then
        echo "Environment changed; resume with BENCH_FIRST_PAIR=$pair when quiet" >&2
        exit 1
    else
        consecutive_rejections=$((consecutive_rejections + 1))
        if [ "$consecutive_rejections" -ge 2 ]; then
            echo "Pair $pair rejected twice; inspect its saved results" >&2
            exit 1
        fi
    fi
done
echo "$out"
