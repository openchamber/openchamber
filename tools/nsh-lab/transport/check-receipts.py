"""Reproduce the final decoder and receipt checks at their work entry points."""

import base64
import contextlib
import io
import json
from pathlib import Path
from types import SimpleNamespace
import tempfile
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))
import frame_delta
import front
import work
from compose import Store, digest, encoded


def frame(root, damage):
    width, height = 1360, 850
    original = bytes((16, 19, 22))*width*height
    previous = frame_delta.encode(width, height, original)
    current = frame_delta.encode(width, height, b"\xff"+original[1:])
    rectangle = frame_delta.create(previous, current)
    valid = base64.b64decode(rectangle["blob"])
    bad = b"not-zlib" if damage == "corrupt" else valid[:-2]
    rectangle.update(blob=base64.b64encode(bad).decode(), full_sha=digest(current))
    directory, _ = work.private_directory(root)
    generation = "f"*32
    draft = directory/generation
    draft.mkdir()
    edit = draft/"edit.tsx"
    edit.write_text("edited")
    last = draft/"before.png"
    last.write_bytes(previous)
    (directory/"active.json").write_bytes(encoded({"edit": str(edit), "generation": generation,
                                                   "last_good_frame": str(last), "frame_reference": "v1-r0-1.png"}))
    calls = []

    def rpc(command, *, input, **kwargs):
        calls.append(command[0])
        request = json.loads(input)
        if command == ["work-update"]:
            assert request["base_frame"] == "v1-r0-1.png"
            reply = {"status": "ready", "generation": generation, "revision": 1, "delta": "proof",
                     "frame": {"path": "v1-r1-2.png", "rectangle": rectangle}}
        else:
            assert command == ["work-frame"] and request == {"generation": generation, "frame": "v1-r1-2.png"}
            reply = {"image": base64.b64encode(current).decode()}
        return SimpleNamespace(returncode=0, stdout=encoded(reply))

    with patch.object(front, "bb_command", side_effect=lambda verb, *args, **kwargs: [verb]), \
            patch.object(work.subprocess, "run", side_effect=rpc), contextlib.redirect_stdout(io.StringIO()) as stdout:
        assert work.client(SimpleNamespace(command="update", dir=root, reload=False)) == 0
    result = json.loads(stdout.getvalue())
    assert result["mac_profile"]["frame"] == "full-fallback" and result["revision"] == 1
    assert Path(result["after"]).read_bytes() == current and last.read_bytes() == previous
    assert calls == ["work-update", "work-frame"]
    return {"requests": calls, "exact_png_sha256": digest(current)}


def recovery(root, final_command):
    base = root/"base"
    base.mkdir(parents=True)
    (base/"edit.tsx").write_text("before")
    key = "work-"+"a"*24
    store = Store(root/key)
    store.initialize()
    store.register_base("fixture", base)
    run = root/"private-run"
    marker = run/"adapters/live"
    requests = marker/"requests"
    requests.mkdir(parents=True)
    (marker/"owner.json").write_bytes(encoded({"owner": "proof"}))
    state_file, journal = store.root/"work.json", store.root/"pending-edit.json"
    state = {"revision": 0, "generation": "proof", "unit": "dead", "mode": "shared", "delta": None,
             "accepted": digest(b"before"), "run": str(run), "file": "edit.tsx", "candidate": "proof"}
    pending = work.pending_edit(state, b"applied", False)
    draft = requests/(pending["id"]+".tsx")
    draft.write_bytes(b"applied")
    inner = {"ok": True, "requestId": pending["id"], "i": 1, "file": state["file"], "mode": "hot",
             "sourceHash": pending["digest"], "revision": 1,
             "version": {"version": 1, "revision": 1, "files": {state["file"]: pending["digest"]}}}
    durable = {"status": "committed", "result": inner, "owner": "proof", "reload": False,
               "candidate": "proof", "version": 1, "revision": 0, "requestId": pending["id"],
               "run": str(marker), "file": state["file"], "sourceHash": pending["digest"], "draft": str(draft)}
    (requests/(pending["id"]+".json")).write_bytes(encoded(durable))
    state_file.write_bytes(encoded(state))
    journal.write_bytes(encoded(pending))
    request = {"generation": "proof", "source": pending["source"], "digest": pending["digest"]}
    failed = {"ok": False, "requestId": pending["id"], "error": "handler failed"}
    identity = {key: value for key, value in durable.items() if key not in ("status", "result")}
    valid = [
        (durable, "committed", True),
        ({**identity, "status": "pending"}, "pending", False),
        ({**identity, "status": "interrupted"}, "interrupted", False),
        ({**identity, "status": "interrupted", "result": failed}, "interrupted", True),
        ({**identity, "status": "rejected", "result": failed}, "rejected", False),
        ({**identity, "status": "rejected", "result": {
            **{key: inner[key] for key in ("i", "file", "sourceHash", "requestId")},
            "ok": False, "revision": 0, "mode": "reload-required", "reason": "structural",
        }}, "rejected", False),
        ({**durable, "result": {**inner, "mode": "unchanged", "revision": 0,
                               "version": {**inner["version"], "revision": 0}}}, "committed", False),
    ]
    invalid = {
        "forged_commit": {**durable, "result": {"ok": False, "revision": 99, "requestId": "wrong"}},
        "empty_interrupted_result": {**identity, "status": "interrupted", "result": {}},
        "foreign_nested_request": {**durable, "result": {**inner, "requestId": "wrong"}},
        "wrong_commit_revision": {**durable, "result": {**inner, "revision": 99}},
        "wrong_nested_revision": {**durable, "result": {**inner, "version": {**inner["version"], "revision": 99}}},
        "wrong_nested_source": {**durable, "result": {**inner, "sourceHash": "wrong"}},
        "wrong_rendered_source": {**durable, "result": {**inner, "version": {**inner["version"], "files": {}}}},
        "false_applied": {**identity, "status": "interrupted", "result": failed, "applied": False},
        "unproven_applied": {**identity, "status": "interrupted", "applied": True},
        "pending_with_result": {**identity, "status": "pending", "result": failed},
        "rejected_ok": {**identity, "status": "rejected", "result": {**failed, "ok": True}},
        "wrong_reload": {**durable, "reload": True},
        "wrong_outer_revision": {**durable, "revision": 1},
        "wrong_outer_version_type": {**durable, "version": True},
        "false_unknown": {"status": "unknown", "requestId": "wrong"},
    }
    if final_command == "update":
        for value, status, applied in valid:
            with patch.object(work, "live_command", return_value=(0, value)):
                receipt = work.request_status(state, pending)
                assert receipt["status"] == status and receipt["applied"] is applied
        launch_path = store.root/"launching.json"
        launch_path.write_bytes(encoded({"unit": "must-not-stop"}))
        before = [p.read_bytes() for p in (state_file, journal, draft, launch_path)]
        for fault, value in invalid.items():
            for verb, flags in (("update", request), ("close", {}), ("close", {"clean": True})):
                with patch.object(front, "store_path", return_value=store.root), \
                        patch.object(work, "live_command", return_value=(0, value)), \
                        patch.object(work, "unit_active", return_value=False), \
                        patch.object(work, "unit_finished", return_value=True), \
                        patch.object(work, "shared_lease_finished", return_value=True), \
                        patch.object(work, "send_edit", side_effect=AssertionError("edit resent")), \
                        patch.object(work, "interrupted", side_effect=AssertionError("new UUID created")), \
                        patch.object(work, "stop", side_effect=AssertionError("lease stopped")):
                    result, code = work.server(verb, key, flags)
                assert (result["status"], code) == (("pending", 0) if verb == "update" else ("recovery-required", 2)), fault
                assert result.get("request_id", result.get("pending_draft")) == pending["id"], fault
                assert before == [p.read_bytes() for p in (state_file, journal, draft, launch_path)], fault
                assert not (store.root/"authors"/key).exists(), fault
        launch_path.unlink()
    reads = [(1, {}), (1, durable), (0, []), (0, {**durable, "result": {**inner, "version": []}}),
             (1, {}), (1, {}), (0, durable)]
    with patch.object(front, "store_path", return_value=store.root), \
            patch.object(work, "live_command", side_effect=reads) as live, \
            patch.object(work, "unit_active", return_value=False), \
            patch.object(work, "unit_finished", return_value=True), \
            patch.object(work, "shared_lease_finished", return_value=True), \
            patch.object(work, "send_edit", side_effect=AssertionError("edit resent")), \
            patch.object(work, "interrupted", side_effect=AssertionError("new UUID created")), patch.object(work, "stop"):
        for _ in range(4):
            result, code = work.server("update", key, request)
            assert code == 0 and result["status"] == "pending" and result["request_id"] == pending["id"]
        for flags in ({}, {"clean": True}):
            result, code = work.server("close", key, flags)
            assert code == 2 and result["status"] == "recovery-required" and result["pending_draft"] == pending["id"]
            assert json.loads(journal.read_bytes()) == pending
        result, code = work.server(final_command, key, request if final_command == "update" else {})
        assert code == 0 and result["status"] == ("saved" if final_command == "update" else "closed")
        assert live.call_count == len(reads)
    assert not journal.exists() and store.blob(store.delta(key)[1]["edit.tsx"]) == b"applied"
    assert json.loads(state_file.read_bytes())["committed_request"] == pending["id"]
    return {"retained_request": pending["id"], "blocked_close_during_read_failure": True,
            "status_after_read_recovered": result["status"], "edit_redispatches": 0,
            **({"valid_status_shapes": len(valid), "invalid_receipts_rejected_for_each_entry": list(invalid)}
               if final_command == "update" else {})}


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp)
    report = {"frames": {kind: frame(root/kind, kind) for kind in ("corrupt", "truncated")},
              "receipts": {verb: recovery(root/verb, verb) for verb in ("update", "close")}}
    print(json.dumps(report, indent=2))
