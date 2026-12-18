#!/usr/bin/env python3
"""Leave pending work intact until a bound terminal receipt arrives."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import uuid
from unittest.mock import patch

import work
from compose import LAB, Store, atomic_write, digest, encoded, read_json, remove_tree


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    root = Path(tempfile.mkdtemp(prefix=".work-requests-", dir=args.receipt.parent.resolve()))
    report = {}
    try:
        base = root / "source"
        base.mkdir()
        (base / "edit.tsx").write_text("accepted\n")
        store = Store(root / "store")
        store.initialize()
        store.register_base("fixture", base)
        first = root / "run-first"
        settings = {"unit": "fixture", "mode": "shared", "candidate": "a" * 64, "accepted": digest(b"accepted\n"),
                    "run": str(first), "generation": "0" * 32, "delta": None, "file": "edit.tsx", "revision": 0,
                    "config": {"base": False}}
        state_file = root / "work.json"
        journal = root / "pending-edit.json"
        current = {}
        owner = "fixture-owner"

        def bind(state):
            control = Path(state["run"]) / "adapters/live"
            state["executor"] = {"leaseId": str(uuid.uuid4()), "owner": owner, "host": "fixture",
                                 "candidate": state["candidate"], "run": str(control),
                                 "socket": str(control / "fixture.sock"), "pid": 1, "started": "1"}

        bind(settings)

        def save_request(status, state, pending, revision=1):
            receipts = Path(state["run"]) / "adapters/live/requests"
            receipts.mkdir(parents=True, exist_ok=True)
            atomic_write(receipts.parent / "owner.json", encoded({"owner": owner}))
            draft = receipts / f"{pending['id']}.tsx"
            atomic_write(draft, work.decode_payload(pending["digest"], pending["source"]))
            current.clear()
            current.update({"status": status, "candidate": state["candidate"], "owner": owner,
                            "requestId": pending["id"], "run": str(receipts.parent), "file": state["file"],
                            "sourceHash": pending["digest"], "version": 1, "revision": pending["base_revision"],
                            "reload": pending["reload"], "draft": str(draft)})
            if status == "committed":
                current["result"] = {"ok": True, "mode": "hot", "requestId": pending["id"], "i": 1,
                                     "revision": revision, "file": state["file"], "sourceHash": pending["digest"],
                                     "version": {"version": 1, "revision": revision,
                                                 "files": {state["file"]: pending["digest"]}}}

        calls = []

        def timed_out(command, **kwargs):
            lease = json.loads(kwargs["env"]["NSH_LAB_EXPECTED_WORK_LEASE"])
            assert lease == {**settings["executor"], "revision": settings["revision"]}
            calls.append(command[command.index("--request-id") + 1])
            raise subprocess.TimeoutExpired(command, 0)

        atomic_write(state_file, encoded(settings))
        pending = work.pending_edit(settings, b"late commit\n", False)
        current.update(status="unknown", requestId=pending["id"])
        atomic_write(journal, encoded(pending))
        with patch.object(work, "live_command", return_value=(0, current)):
            with patch.object(work.subprocess, "run", timed_out):
                work.send_edit(settings, pending)
                waiting, receipt = work.reconcile(store, "editor", settings, state_file, journal)
                assert waiting == pending and receipt == current and read_json(journal) == pending
                work.send_edit(settings, waiting)
            assert calls == [pending["id"], pending["id"]]
            save_request("committed", settings, pending)
            waiting, receipt = work.reconcile(store, "editor", settings, state_file, journal)
            assert waiting is None and receipt["applied"] and not journal.exists() and settings["revision"] == 1
            assert work.decode_payload(store.delta("editor")[1]["edit.tsx"][1], pending["source"]) == b"late commit\n"
            report["late_commit"] = {"same_id": calls[0], "saved_delta": settings["delta"], "revision": settings["revision"]}

            pending = work.pending_edit(settings, b"recover me\n", False)
            atomic_write(journal, encoded(pending))
            save_request("interrupted", settings, pending)
            previous = settings.copy()
            attempt = []

            def launch(*_, **__):
                # A fresh runtime starts from the last accepted author revision.
                assert store.blob(store.delta("editor")[1]["edit.tsx"]) == b"late commit\n"
                replacement = {**previous, "run": str(root / "run-after-death"), "candidate": "b" * 64, "revision": 0}
                bind(replacement)
                atomic_write(state_file, encoded(replacement))
                return replacement

            def committed(state, new):
                assert new["id"] != pending["id"]
                assert new["digest"] == pending["digest"] and new["source"] == pending["source"]
                attempt.append(new["id"])
                save_request("committed", state, new)

            with patch.object(work, "stop"), patch.object(work, "launch", launch), \
                    patch.object(work, "send_edit", committed), patch.object(work, "snapshot", return_value={}):
                result, code = work.interrupted(store, "editor", settings, pending, state_file, journal)
            assert code == 0 and result["status"] == "ready" and len(attempt) == 1
            assert store.blob(store.delta("editor")[1]["edit.tsx"]) == b"recover me\n"
            report["host_death"] = {"interrupted": pending["id"], "new_id": attempt[0], "restored_then_committed": True}
    finally:
        args.receipt.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
        remove_tree(root)
    print(json.dumps(report, sort_keys=True))


if __name__ == "__main__":
    main()
