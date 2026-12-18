"""Offline controls for isolation, fresh binding, and receipt/shot ordering."""

import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "integration"))
import work
import work_adapter as adapter


with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    executable = root / "live/lab"
    executable.parent.mkdir()
    executable.write_text("""import json, os, sys, time
if sys.argv[1] == "request":
    sys.exit("bad receipt")
if sys.argv[1] == "shot":
    time.sleep(1)
print(json.dumps({"owner": os.environ["NSH_LAB_LIVE_OWNER"], "source": sys.stdin.read()}))
""")
    bindings = []

    def bind(arguments, *, execute):
        bindings.append(tuple(arguments))
        execute(str(executable), [str(executable), *arguments[3:]], {"NSH_LAB_LIVE_OWNER": str(len(bindings))})

    env = dict(os.environ)
    argv, stdin = sys.argv, sys.stdin
    with patch.object(adapter, "LAB", root), patch.object(adapter, "run_adapter", side_effect=bind):
        edit = adapter.run("/one", ["edit", "--from", "-"], data=b"changed")
        assert json.loads(edit.stdout) == {"owner": "1", "source": "changed"}
        refused = adapter.run("/one", ["request"])
        assert refused.returncode == 1 and refused.stderr == b"bad receipt\n"
        try:
            adapter.run("/one", ["shot"], timeout=0.03)
        except subprocess.TimeoutExpired:
            pass
        else:
            raise AssertionError("shot deadline was ignored")
        edit = adapter.run("/two", ["edit", "--from", "-"], data=b"other")
        assert json.loads(edit.stdout) == {"owner": "4", "source": "other"}
        assert sys.argv is argv and sys.stdin is stdin and dict(os.environ) == env
        assert [call[3] for call in bindings] == ["edit", "request", "shot", "edit"]
        assert not any(adapter.signal.getitimer(adapter.signal.ITIMER_REAL))

    order = []
    state = {"run": "/one", "file": "file.tsx", "revision": 1, "mode": "shared", "candidate": "candidate",
             "executor": {"leaseId": "12345678-1234-4123-8123-123456789012", "host": "host", "owner": "owner",
                          "run": "/one/adapters/live", "candidate": "candidate", "socket": "/tmp/test",
                          "pid": 11, "started": "22"}}
    pending = {"id": "edit", "digest": work.digest(b"changed"),
               "source": base64.b64encode(b"changed").decode(), "base_revision": 1, "reload": False}
    journal, persisted = root / "pending.json", root / "work.json"
    work.atomic_write(journal, work.encoded(pending))

    def invoke(_run, args, **kwargs):
        order.append(args[0])
        if args[0] == "edit":
            assert json.loads(kwargs["env"]["NSH_LAB_EXPECTED_WORK_LEASE"])["leaseId"] == state["executor"]["leaseId"]
        return SimpleNamespace(returncode=0, stdout=b"{}")

    with patch.object(adapter, "enabled", return_value=True), patch.object(adapter, "run", side_effect=invoke), \
            patch.object(work, "shared_executor_owns_marker", return_value=True), \
            patch.object(work, "validate_request_receipt", return_value={"status": "committed", "result": {"revision": 2}}), \
            patch.object(work, "save_edit", side_effect=lambda *_: order.append("save")), \
            patch("front.capture", side_effect=lambda *_, **__: order.append("shot") or
                  {"version": {"version": 1, "revision": state["revision"]}}):
        work.send_edit(state, pending)
        work.reconcile(None, "owner", state, persisted, journal)
        work.snapshot(state)
        assert order == ["edit", "request", "save", "shot"]
    with patch.object(adapter, "enabled", return_value=True), \
            patch.object(work, "shared_executor_owns_marker", return_value=False):
        for action in [lambda: work.send_edit(state, pending), lambda: work.snapshot(state)]:
            try:
                action()
            except work.LabError:
                pass
            else:
                raise AssertionError("stale owner accepted")
    with patch.object(adapter, "enabled", return_value=True), \
            patch.object(adapter, "run", return_value=SimpleNamespace(returncode=1, stdout=b"not JSON")), \
            patch.object(work, "save_edit", side_effect=AssertionError("saved a rejected receipt")):
        retained, result = work.reconcile(None, "owner", state, persisted, journal)
        assert retained["id"] == pending["id"] and result == {"status": "read-error"} and journal.is_file()

print(json.dumps({"fresh_dispatches": 4, "process_context_restored": True, "timeout_isolated": True,
                  "durable_order": order, "stale_owner_refused": True, "bad_receipt_retained": True,
                  "runtime_launched": False}))
