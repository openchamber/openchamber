"""Exercise staggered synthetic CLI exits and bounded status probes."""

import json
from pathlib import Path
import subprocess
import sys
import threading
import tempfile
import time
from unittest.mock import patch

sys.dont_write_bytecode = True
from early_status import EarlyStatus, communicate_owned, complete_phase, probe_pid_headroom, spawn_status


exits = {actor: 31.5 * (actor - 1) / 49 for actor in range(1, 51)}
assert len(exits) == 50 and 31 < max(exits.values()) - min(exits.values()) < 32
misses_after_join = sum(at + 10 < max(exits.values()) for at in exits.values())
start = time.monotonic()
scale = .04
positions = []
lock = threading.Lock()


def observe(actor, exited, deadline):
    now = time.monotonic()
    assert exited + 8 * scale <= now < deadline
    with lock:
        positions.append((actor, now))
    if actor == 6:
        raise ValueError("status refused")
    return {"kind": "active"}


pressure = threading.Event()
runner = EarlyStatus(observe, pressure, interval=(8 * scale, 10 * scale))
for actor, at in sorted(exits.items(), key=lambda row: row[1]):
    stamp = start + (at - min(exits.values())) * scale
    time.sleep(max(0, stamp - time.monotonic()))
    runner.submit(actor, stamp)
results = runner.join()
assert len(results) == 50 and len(positions) == 50
assert results[6]["error"] == "status refused"
assert any(now < start + (max(exits.values()) - min(exits.values())) * scale for _, now in positions)

started = []
active = peak = 0


def busy(actor, _exited, deadline):
    global active, peak
    with lock:
        active += 1
        peak = max(active, peak)
        started.append(actor)
    try:
        subprocess.run([sys.executable, "-c", "import time;time.sleep(10)"],
                       check=True, timeout=max(.001, deadline - time.monotonic()))
    except subprocess.TimeoutExpired:
        return {"error": "status timed out"}
    finally:
        with lock:
            active -= 1
    raise AssertionError("hanging subprocess unexpectedly finished")


runner = EarlyStatus(busy, pressure, interval=(.05, .18))
at = time.monotonic()
for actor in range(12):
    runner.submit(actor, at)
burst = runner.join()
assert len(burst) == 12 and peak == 4
assert any(row.get("error") == "status timed out" for row in burst.values())
assert any("window expired" in row.get("error", "") for row in burst.values())
pressure.set()
runner = EarlyStatus(lambda *_: (_ for _ in ()).throw(AssertionError("guard admitted a probe")),
                     pressure, interval=(.05, .2))
runner.submit(1, time.monotonic())
assert runner.join()[1]["error"] == "pressure guard stopped admission"

wrapper = subprocess.Popen(
    [sys.executable, "-c",
     "import subprocess,sys; print(subprocess.Popen([sys.executable,'-c','import time;time.sleep(60)']).pid,flush=True)"],
    stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
child = int(wrapper.stdout.readline())
assert wrapper.wait(timeout=1) == 0
started = time.monotonic()
try:
    communicate_owned(wrapper, started + .1)
except subprocess.TimeoutExpired:
    assert time.monotonic() - started < 1
else:
    raise AssertionError("inherited pipe unexpectedly reached EOF")
assert wrapper.stdout.closed and wrapper.stderr.closed
deadline = time.monotonic() + 1
while True:
    state = subprocess.run(["ps", "-o", "stat=", "-p", str(child)], capture_output=True, text=True).stdout.strip()
    if not state or state.startswith("Z"):
        break
    assert time.monotonic() < deadline, "pipe holder survived"
    time.sleep(.01)

with tempfile.TemporaryDirectory() as scratch:
    group = Path(scratch)
    (group / "pids.max").write_text("384")
    (group / "pids.current").write_text("347")
    events = group / "pids.events"
    events.write_text("max 0\n")
    assert probe_pid_headroom(group, 3, 4)
    assert not probe_pid_headroom(group, 4, 4)
    for current, remaining in ((198, 47), (159, 34), (384, 0)):
        (group / "pids.current").write_text(str(current))
        assert probe_pid_headroom(group, remaining, 0, baseline_hits=0)
        assert not probe_pid_headroom(group, remaining, 4, baseline_hits=0)
    events.write_text("max 1\n")
    try:
        probe_pid_headroom(group, 0, 0, baseline_hits=0)
    except RuntimeError as error:
        assert "rejected task creation" in str(error)
    else:
        raise AssertionError("real PID refusal was ignored")
    events.write_text("max 0\n")
    (group / "pids.current").write_text("347")
    read_text = Path.read_text

    def delayed_read(path, *args, **kwargs):
        if path.name == "pids.current":
            time.sleep(.05)
        return read_text(path, *args, **kwargs)

    with patch.object(Path, "read_text", delayed_read), patch("early_status.subprocess.Popen") as popen:
        deadline = time.monotonic() + .01
        assert probe_pid_headroom(group, 3, 4)
        try:
            spawn_status(["unused"], deadline)
        except RuntimeError as error:
            assert "expired before process start" in str(error)
        else:
            raise AssertionError("expired probe was admitted")
        popen.assert_not_called()
saved = {"actor": 3, "kind": "active", "observed": 123}
for reason, observed in (("preflight refused", {}), ("run left before observation", {3: saved})):
    rows = complete_phase("post-wave", 50, observed, lambda _: reason)
    assert len(rows) == 50 and rows[0]["error"] == reason
    if observed:
        assert rows[2] is saved
print(json.dumps({"synthetic_exit_count": len(exits), "exit_spread_s": max(exits.values()) - min(exits.values()),
                  "old_post_join_misses": misses_after_join, "new_replay_admitted": len(positions),
                  "explicit_refusal": True, "hanging_status_timeout": True, "burst_peak": peak,
                  "pressure_stopped_admission": True, "inherited_pipe_cleaned": True,
                  "pid_reservation_checked": True, "slow_cgroup_spawn_count": 0,
                  "partial_phase_preserved": True, "real_live_started": False}))
