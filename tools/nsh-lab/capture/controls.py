"""Exercise ownership, quota and isolation refusals without launching Chrome."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import patch

sys.dont_write_bytecode = True
import remote


def refuse(fn):
    try:
        fn()
    except ValueError:
        return
    raise AssertionError("Request was accepted")


def recording(args, approvals):
    out = Path(args[1])
    out.mkdir()
    data = b"{}"
    (out / "state.json").write_bytes(data)
    approvals.mkdir()
    (approvals / remote.digest(data)).write_bytes(b"synthetic-auto-v3\n")
    return 0


def check(temp):
    a, b = temp / "alice", temp / "bob"
    with remote.admission(temp):
        with patch.object(remote, "LOCK_SECONDS", 0):
            def contended():
                with remote.admission(temp, timeout=0.02):
                    pass
            refuse(contended)
    (temp / ".lock").unlink()
    for owner in (a, b):
        stale = temp / f".pending-{owner.name}-old"
        stale.mkdir()
        os.utime(stale, (1, 1))
    remote.cleanup_pending(a)
    assert not (temp / ".pending-alice-old").exists() and (temp / ".pending-bob-old").exists()
    plan = json.loads((remote.ROOT / "auto-example.json").read_bytes())
    request = {"action": "record-auto", "key": "test", "plan": plan}
    with patch.object(remote, "run_lab", recording):
        _, first = remote.execute(a, request)
        _, peer = remote.execute(b, request)
        assert first["sha256"] == peer["sha256"]
        with patch.object(remote, "MAX_JOBS", 2):
            refuse(lambda: remote.execute(a, request))
        with patch.object(remote, "MAX_STORE", remote.usage(temp) + 1):
            refuse(lambda: remote.execute(b, request))
        assert not list(temp.glob(".pending-*"))
        discard = {"action": "discard", "key": "test", "job": first["job"]}
        refuse(lambda: remote.execute(b, discard))
        remote.execute(a, discard)
        assert not a.exists()
        assert (b / peer["job"] / "approved" / peer["sha256"]).is_file()
        remote.execute(b, dict(discard, job=peer["job"]))
        assert not list(temp.iterdir())
    env = dict(os.environ)
    env.pop("CAPTURE_OUTER_NET", None)
    result = subprocess.run(["node", "-e", "require('./network.cjs').requireLoopback()"],
                            cwd=remote.ROOT, env=env, capture_output=True)
    assert result.returncode and b"private loopback" in result.stderr
    subprocess.run(["node", "-e", r"""
const assert = require('node:assert/strict');
const {onlyLoopback} = require('./network.cjs');
const header = 'Inter-| Receive | Transmit\n' +
  ' face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed\n';
const row = '    lo:' + ' 0'.repeat(16) + '\n';
assert.equal(onlyLoopback(header + row), true);
for (const bad of ['', header, row, 'bad\nbad\n' + row, header + 'lo: 0\n',
                   header + row + row.replace('lo:', 'gre0:'), header + row.replace('lo:', 'eth0:')]) {
  assert.equal(onlyLoopback(bad), false);
}
"""], cwd=remote.ROOT, check=True)


def flow_json():
    store = remote.storage()
    store.mkdir(mode=0o700, parents=True, exist_ok=True)
    with remote.admission(store), tempfile.TemporaryDirectory(dir=store) as folder:
        owner = Path(folder) / "control"
        plan = json.loads((remote.ROOT / "flow-example.json").read_bytes())
        _, record = remote.execute(owner, dict(action="record-flow", key="test", plan=plan))
        state = json.loads((owner / record["job"] / "artifacts/state.json").read_bytes())
        assert state["plan"] == plan and state["frames"]
        status, replay = remote.execute(owner, dict(action="replay-flow", key="test",
                                                    record=record["job"], sha256=record["sha256"]))
        report = json.loads((owner / replay["job"] / "artifacts/comparison.json").read_bytes())
        assert status == 0 and [s["id"] for s in report["scores"]] == [f["id"] for f in state["frames"]]


if __name__ == "__main__":
    if sys.argv[1:] == ["--flow"]:
        flow_json()
    elif sys.argv[1:]:
        sys.exit("Usage: controls.py [--flow]")
    with tempfile.TemporaryDirectory() as folder:
        check(Path(folder))
    print("Capture controls passed")
