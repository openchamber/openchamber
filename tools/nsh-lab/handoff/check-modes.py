"""Check local/remote dispatch and preservation of the reviewed thaw recovery."""

import json
from pathlib import Path
import sys
from unittest.mock import patch

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "integration"))
import front
import work
import work_adapter


state = {"mode": "shared", "run": "/run", "file": "fixture.tsx", "accepted": "accepted", "revision": 4,
         "candidate": "candidate",
         "executor": {"leaseId": "12345678-1234-4123-8123-123456789012", "host": "host", "owner": "owner",
                      "run": "/run/adapters/live", "candidate": "candidate", "socket": "/tmp/test",
                      "pid": 11, "started": "22"}}
attempt = "12345678-1234-4123-8123-123456789013"
healthy = {"version": 1, "revision": 4, "files": {"fixture.tsx": "accepted"}, "quarantined": False,
           "session": "session", "form": "form", "cold": False, "frozen": False, "parked": False,
           "generation": "generation", "context": "context", "errors": []}
quarantined = {**healthy, "quarantined": True, "thawRecovery": attempt}

with patch.object(front, "in_bb", return_value=True), patch.object(sys, "argv", ["front.py", "host", "work-update"]):
    assert not work_adapter.enabled(state)
    token = work_adapter.LOCAL_UPDATE.set(True)
    try:
        assert work_adapter.enabled(state)
        assert not work_adapter.enabled({**state, "mode": "isolated"})
        calls = []

        def adapter(_run, *args, env):
            lease = json.loads(env["NSH_LAB_EXPECTED_WORK_LEASE"])
            assert lease["leaseId"] == state["executor"]["leaseId"] and lease["revision"] == 4
            calls.append(args)
            if args[0] == "status":
                return 0, {"ok": True, "versions": [quarantined if len(calls) == 1 else healthy]}
            assert args == ("resume", "--version", "1", "--recover-thaw", attempt)
            return 0, {"ok": True, "version": healthy}

        with patch.object(work, "shared_executor_owns_marker", return_value=True), \
                patch.object(work, "live_command", side_effect=adapter):
            assert work.live_availability(state, recover=True) == "ready"
            assert [x[0] for x in calls] == ["status", "resume", "status"]
        with patch.object(work, "shared_executor_owns_marker", return_value=True), \
                patch.object(work, "live_command", return_value=(0, {"ok": True, "versions": [{**healthy, "revision": 5}]})):
            assert work.live_availability(state, recover=True) == "unavailable"
    finally:
        work_adapter.LOCAL_UPDATE.reset(token)

print(json.dumps({"local_shared_inline_default": True, "remote_and_isolated_subprocess": True,
                  "bound_recovery_preserved": True, "wrong_revision_refused": True}))
