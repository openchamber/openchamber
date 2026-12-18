"""Verify correct-PNG timings in a partial barrier, including negative cases."""

import json
from pathlib import Path
import runpy
import shlex
import subprocess
import sys
import tempfile
from unittest.mock import patch


root = Path(__file__).resolve().parent
runner = runpy.run_path(str(root / "work-load-50.py"))

# Exercise the remote workspace check through a local shell, without SSH.
with tempfile.TemporaryDirectory(prefix="lab's $root ") as directory:
    bb = Path(directory).resolve()
    key = "work-" + "a" * 24
    store = bb / "integration/workspaces" / key
    check = runner["checked_store"]

    def execute(command):
        assert shlex.split(command)[-2] == str(store)
        return subprocess.check_output(["/bin/sh", "-c", command], stderr=subprocess.PIPE)

    with patch.object(sys, "platform", "darwin"), patch.dict(check.__globals__, {
        "remote": execute, "target_root": lambda: bb,
    }):
        assert check(key, fresh=True) == store
        store.mkdir(parents=True)
        assert check(key, fresh=False) == store
        for fresh in (True, False):
            if not fresh:
                store.rmdir()
                store.symlink_to(bb)
            try:
                check(key, fresh=fresh)
            except subprocess.CalledProcessError:
                pass
            else:
                raise AssertionError("existing or redirected workspace accepted")

with tempfile.TemporaryDirectory() as directory:
    path = Path(directory) / "barrier.jsonl"
    events = [{"event": "release", "at": 10}]
    for actor in range(1, 6):
        events.extend([{"actor": actor, "event": "admit", "at": 10.1},
                       {"actor": actor, "event": "spawn", "at": 11}])
        if actor != 3:
            events.extend([{"actor": actor, "event": "exit", "at": 12, "code": int(actor == 2)},
                           {"actor": actor, "event": "result", "at": 13, **({"error": "rejected"} if actor == 2 else {})}])
    path.write_text("".join(json.dumps(event) + "\n" for event in events) + '{"incomplete":')
    rows, overlap = runner["read_barrier"](path)
    assert overlap["peak_cli"] == 5 and overlap["unfinished_cli"] == 1
    frames = [{"actor": i, "file": f"{i:02}-round-3.png", "label": f"label {i}",
               "sha256": str(i) * 64} for i in range(1, 6)]
    checked = [frames[0], frames[1], frames[2], {**frames[3], "label": "wrong label"},
               {**frames[4], "sha256": "0" * 64}]
    summary = runner["summarize_barrier_png"](rows, frames, checked)
    assert [row["actor"] for row in summary["verified"]] == [1]
    assert summary["verified"][0]["seconds_to_correct_png"] == 3
    assert summary["failed"] == [{"actor": 2, "error": "rejected", "exit": 1}]
    assert summary["unfinished"] == [3, *range(6, 51)]
    assert summary["unverified"] == [4, 5]
    assert all("seconds_to_correct_png" not in row for row in summary["failed"])
print(json.dumps({"verified_timings": 1, "failed": 1, "unfinished": 46, "unverified": 2,
                  "wrong_label_rejected": True, "wrong_sha_rejected": True,
                  "truncated_journal_recovered": True}))
