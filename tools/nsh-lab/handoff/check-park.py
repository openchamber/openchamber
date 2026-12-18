"""Exercise the private work implementation without launching live or SSH."""

from contextlib import ExitStack, nullcontext
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "integration"))
import front
import work


base = {"file": "fixture.tsx", "screen": "sidebar", "idle": 600, "base": False}
owner = "work-" + "a" * 24
other = "work-" + "b" * 24
passed = []


def reject(action, text):
    try:
        action()
    except work.LabError as error:
        assert text in str(error), error
    else:
        raise AssertionError("expected rejection")


with patch.object(work, "client", side_effect=lambda args: args.park_seconds):
    assert work.main(["start", "fixture.tsx"]) == 60
    assert work.main(["start", "fixture.tsx", "--park-seconds", "0"]) == 0
passed.append("CLI default and explicit zero")

with patch.object(work, "Store", side_effect=AssertionError("invalid request touched the store")):
    for invalid in (-1, 14401, True, False, None, "0", 0.5):
        reject(lambda: work.server("start", owner, {**base, "park_seconds": invalid}), "park time")
passed.append("invalid payload rejected before side effects")

with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    run = root / "run"
    marker = run / "adapters/live/live.json"
    marker.parent.mkdir(parents=True)
    marker.touch()
    argv = []
    item = {"entry": ["f", "hash"], "origin": "base"}
    with ExitStack() as mocks:
        mocks.enter_context(patch.object(work.subprocess, "check_output",
                                        side_effect=["--shared --scenario", json.dumps(dict(run=str(run), candidate="c", authors={}))] * 3))
        mocks.enter_context(patch.object(work.subprocess, "run", side_effect=lambda args, **_: argv.append(args)))
        mocks.enter_context(patch.object(work, "unit_active", return_value=False))
        lease = {"leaseId": "12345678-1234-4123-8123-123456789012", "owner": "fixture", "host": "fixture",
                 "socket": str(root / "socket"), "run": str(marker.parent), "candidate": "c", "pid": 11, "started": "1"}
        mocks.enter_context(patch.object(work, "shared_executor", return_value=lease))
        mocks.enter_context(patch.object(work, "snapshot", return_value={}))
        mocks.enter_context(patch.object(work, "scenario_spec", return_value=[]))
        mocks.enter_context(patch.object(front, "editable_source", return_value=item))
        fixtures = [(owner, {**base, "park_seconds": 0}, "shared"),
                    (other, base, "shared"), (owner, {**base, "park_seconds": 0}, "isolated")]
        for index, (key, request, mode) in enumerate(fixtures):
            store_root = root / key
            store_root.mkdir(exist_ok=True)
            store = SimpleNamespace(root=store_root, author_names=list)
            state_file = store_root / "work.json"
            state = work.launch(store, key, request, state_file, mode=mode)
            expected = 60 if key == other else 0
            assert state["config"]["park_seconds"] == expected
            assert json.loads(state_file.read_text())["config"]["park_seconds"] == expected
            assert argv[index][argv[index].index("--park-seconds") + 1] == str(expected)
            assert any(key in argument for argument in argv[index])
    passed.append("actual launch argv, persisted config, isolated author policies")

    # Old active records can be reopened with the default. A different policy
    # never silently reconfigures an active lease.
    store_root = root / other
    state_file = store_root / "work.json"
    state = json.loads(state_file.read_text())
    state["config"].pop("park_seconds")
    work.atomic_write(state_file, work.encoded(state))
    (store_root / "base.json").touch()
    with ExitStack() as mocks:
        mocks.enter_context(patch.object(work, "Store", return_value=SimpleNamespace(root=store_root)))
        mocks.enter_context(patch.object(work, "unit_active", return_value=True))
        mocks.enter_context(patch.object(work, "reconcile", return_value=(None, None)))
        mocks.enter_context(patch.object(work, "shared_executor_owns_marker", return_value=True))
        version = {"version": 1, "revision": 0, "files": {"fixture.tsx": "hash"}, "session": "fixture",
                   "form": "fixture", "quarantined": False, "frozen": False, "cold": False, "parked": True}
        mocks.enter_context(patch.object(work, "live_command", return_value=(0, {"ok": True, "versions": [version]})))
        mocks.enter_context(patch.object(work, "snapshot", return_value={}))
        mocks.enter_context(patch.object(front, "editable_source", return_value=item))
        assert work.server("start", other, base)[1] == 0
        reject(lambda: work.server("start", other, {**base, "park_seconds": 0}), "already active")
    passed.append("legacy active record and policy mismatch")

    state = {"config": {**base, "park_seconds": 0}, "file": "fixture.tsx", "generation": "gen",
             "run": "before", "unit": "fixture", "revision": 1, "delta": "d", "accepted": "h", "mode": "shared"}
    pending = {"id": "abcdef123456", "digest": "d", "source": "source"}
    store = SimpleNamespace(root=root, lock=nullcontext, fork_delta=lambda *_: None)
    seen = []

    def launch_stub(_store, key, config, _state_file, **kwargs):
        seen.append((key, config["park_seconds"], kwargs["mode"]))
        return {**state, "config": config, "frame": {}, "input": {}, "run": "after"}

    with ExitStack() as mocks:
        for name, replacement in {
            "launch": launch_stub, "decode_payload": lambda *_: b"draft",
            "edit_draft": lambda *_: None, "save_edit": lambda *_: None,
            "save_applied": lambda *_: None, "stop": lambda *_: None, "unit_finished": lambda *_: True,
        }.items():
            mocks.enter_context(patch.object(work, name, replacement))
        assert work.fallback(store, owner, state, pending.copy(), state_file, root / "journal")[1] == 0
        assert work.conclude(store, owner, state, pending, {"status": "interrupted", "applied": True},
                             state_file, root / "journal")[1] == 0
        with patch.object(work, "pending_edit", side_effect=RuntimeError("stop after relaunch")):
            try:
                work.interrupted(store, owner, state, {**pending, "reload": False}, state_file, root / "journal")
            except RuntimeError as error:
                assert str(error) == "stop after relaunch"
            else:
                raise AssertionError("did not reach recovery launch")
    assert seen == [(owner, 0, "isolated"), (owner, 0, "shared"), (owner, 0, "shared")]
    passed.append("replacement, applied restart and unapplied recovery preserve zero")

print(json.dumps({"checks": passed, "live_launched": False, "ssh_used": False}, indent=2))
