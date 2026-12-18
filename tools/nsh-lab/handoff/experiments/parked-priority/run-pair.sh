#!/usr/bin/env bash
set -euo pipefail
root=$(realpath "$1")
runner=$(realpath "$2")
identity=$3
experiment=$(cd "$(dirname "$0")" && pwd)
cd "$root"
umask 077
mkdir -p handoff
exec 8>handoff/.parked-priority.lock
flock -n 8
smoke=
for wave in smoke baseline warm-first-12; do
  python3 - "$wave" <<'PY'
import pathlib, shutil, sys, time

def sample():
    return int(pathlib.Path('/proc/pressure/io').read_text().splitlines()[1].split('total=')[1])

before = sample()
started = time.monotonic()
time.sleep(5)
elapsed = time.monotonic() - started
io_full = (sample() - before) / elapsed / 1e4
free = shutil.disk_usage('.').free
reserve = (512 if sys.argv[1] == 'smoke' else 1024) * 2**20
print(f'DISK_BEFORE {free} io_full={io_full:.2f}%', flush=True)
assert free >= 16*2**30 + reserve and io_full < 5
PY
  test "$(./lab live host-status)" = 'No live host.'
  ./lab live preflight | python3 -c 'import json,sys;p=json.load(sys.stdin);m=json.load(open("runs/manifest.json")); assert p["ok"] and p["active"] is None and p["identity"]==m["identity"]==sys.argv[1] and p["manifest"]==m["manifest"]' "$identity"
  arm=$wave
  if [[ $wave == smoke ]]; then arm=warm-first-12; args=(--smoke); else args=(--parked-smoke-proof "$smoke"); fi
  bash "$experiment/select-arm.sh" "$root" "$arm"
  stamp=$(date -u +%Y%m%dt%H%M%S)
  out="$root/handoff/work-50-bb-priority-$wave-$stamp"
  printf 'WAVE %s %s\n' "$wave" "$out"
  rc=0
  systemd-run --user --scope --unit="nsh-work50-bb-priority-$wave-$stamp" \
    -p MemoryHigh=2G -p MemoryMax=3G -p MemorySwapMax=0 -p CPUQuota=1200% -p TasksMax=384 \
    env NSH_LAB_TRIAL_BARRIER=1 python3 -B "$runner" --approved-window --lab-root "$root" \
    --expected-engine "$identity" --residency parked --early-status bound "${args[@]}" "$out" || rc=$?
  status=$(./lab live host-status)
  if [[ $status != 'No live host.' ]]; then
    python3 -c 'import json,sys;p=json.loads(sys.argv[1]);assert p["leases"]==p["versions"]==0' "$status"
    ./lab live stop-host | tee "$out/stop-host.json"
    for i in {1..20}; do
      [[ $(./lab live host-status) == 'No live host.' && ! -S live/host/service.sock ]] && break
      sleep .25
    done
  fi
  test "$(./lab live host-status)" = 'No live host.'
  (
    flock -n 9
    test ! -S live/host/service.sock
    for file in trial.jsonl catalog-readiness.jsonl trial-barrier.json; do
      if [[ -f live/host/$file ]]; then mv "live/host/$file" "$out/$file"; fi
    done
  ) 9<>live/host/launch.lock
  df -B1 --output=avail . | tee "$out/disk-after-cleanup.txt"
  printf 'BB_HOST_CLEAN %s rc=%s\n' "$wave" "$rc"
  if ((rc != 0)); then exit "$rc"; fi
  if [[ $wave == smoke ]]; then smoke=$out; analysis=(--smoke); else analysis=(); fi
  python3 -B "$experiment/phases.py" "$out" --identity "$identity" "${analysis[@]}" | tee "$out/phases.json"
done
