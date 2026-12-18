"""Small controls for handshake admission, damaged records, and work recovery."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from multiprocessing import get_context
from pathlib import Path
import tempfile
from time import sleep
from unittest.mock import patch
import uuid

import front
import ssh_session as ssh
import work
from compose import Store, digest, encoded


def admission_worker(host, counter, peak, guard):
    def handshake(_):
        with ssh.handshake_slot(host):
            with guard:
                counter.value += 1
                peak.value = max(peak.value, counter.value)
            sleep(.12)
            with guard:
                counter.value -= 1

    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(handshake, range(6)))


def admission():
    ctx = get_context("spawn")
    guard = ctx.Lock()
    count, peak = ctx.Value("i", 0), ctx.Value("i", 0)
    host = "tail-proof-" + uuid.uuid4().hex
    children = [ctx.Process(target=admission_worker, args=(host, count, peak, guard)) for _ in range(3)]
    for child in children:
        child.start()
    for child in children:
        child.join(15)
        assert child.exitcode == 0
    assert peak.value == ssh.HANDSHAKES and count.value == 0
    key = hashlib.sha256(host.encode()).hexdigest()[:16]
    for slot in range(ssh.HANDSHAKES):
        (Path("/tmp") / f"nsh-ssh-admission-{__import__('os').getuid()}-{key}-{slot}").unlink(missing_ok=True)
    return {"processes": 3, "threads_each": 6, "maximum_admitted": peak.value}


def corrupt(root):
    scope = root / "scope"
    scope.mkdir(mode=0o700)
    options, host = ["ssh"], "test"
    for index in range(32):
        route = [options, host, index] if index else [options, host]
        key = hashlib.sha256(json.dumps(route).encode()).hexdigest()[:24]
        (scope / f"{key}.json").write_text('{"pid":')
    with patch.object(ssh, "master_pid", side_effect=AssertionError("unknown master contacted")):
        fresh, owner, pid = ssh.control_path(scope, options, host)
        assert fresh.parent != scope and owner is None and pid is None
        again, _, _ = ssh.control_path(scope, options, host)
        assert again == fresh
        ssh.release(scope)
    assert len(list(scope.iterdir())) == 32 and not fresh.parent.exists()
    return {"preserved_damaged_records": 32, "fresh_private_area": True}


def replaced_scope(root):
    scope = root / "recreated"
    scope.mkdir(mode=0o700)
    lock = ssh.fcntl.flock

    def replace(fd, operation):
        scope.rmdir()
        scope.mkdir(mode=0o700)
        (scope / "foreign").write_bytes(b"unchanged")
        lock(fd, operation)

    with patch.object(ssh.fcntl, "flock", side_effect=replace):
        try:
            ssh.release(scope)
        except RuntimeError as error:
            assert "replaced" in str(error)
        else:
            raise AssertionError("Accepted the old scope's lock")
    assert (scope / "foreign").read_bytes() == b"unchanged"
    return True


def receipts(root):
    base = root / "base"
    base.mkdir()
    (base / "edit.tsx").write_text("previous")
    owner = "work-" + "a"*24
    store = Store(root / owner)
    store.initialize()
    store.register_base("fixture", base)
    run = root / "lease"
    control = run / "adapters/live"
    control.mkdir(parents=True)
    state_file = store.root / "work.json"
    journal = store.root / "pending-edit.json"
    state = {"unit": "dead", "revision": 0, "delta": None, "mode": "shared", "generation": "g",
             "executor": {"host": "fixture-host", "owner": owner, "socket": str(control / "lease.sock"),
                          "ready_ns": 1}, "run": str(run),
             "config": {"base": False}, "file": "edit.tsx", "accepted": digest(b"previous")}
    pending = work.pending_edit(state, b"applied", False)
    (control / "owner.json").write_bytes(encoded({"owner": owner}))
    state_file.write_bytes(encoded(state))
    journal.write_bytes(encoded(pending))
    request = {"generation": "g", "source": pending["source"], "digest": pending["digest"]}
    with patch.object(front, "store_path", return_value=store.root), patch.object(work, "unit_finished", return_value=True), \
            patch.object(work, "unit_active", return_value=False), \
            patch.object(work, "request_status", return_value={"status": "unknown"}), patch.object(work, "shared_executor_dead", return_value=False), \
            patch.object(work, "interrupted", return_value=({"status": "recovering"}, 0)) as dispatch:
        assert work.server("update", owner, request)[0]["status"] == "pending" and not dispatch.called
        receipt = control / "cleanup.json"
        receipt.write_bytes(encoded({"host": "foreign", "versions": 0, "residual": [], "errors": []}))
        assert work.server("update", owner, request)[0]["status"] == "pending" and not dispatch.called
        receipt.write_bytes(encoded({"host": "fixture-host", "versions": 0, "residual": [], "errors": []}))
        assert work.server("update", owner, request)[0]["status"] == "recovering" and dispatch.call_count == 1
        assert json.loads(journal.read_bytes()) == pending

    def launch(*args, **kwargs):
        assert store.blob(store.delta(owner)[1]["edit.tsx"]) == b"applied"
        return {"generation": "g", "revision": 0, "delta": store.delta(owner)[0], "frame": {}}

    with patch.object(work, "stop"), patch.object(work, "unit_finished", return_value=True), patch.object(work, "launch", side_effect=launch), \
            patch.object(work, "send_edit", side_effect=AssertionError("applied edit submitted again")):
        result, code = work.conclude(store, owner, state, pending, {"status": "interrupted", "applied": True}, state_file, journal)
    assert code == 0 and result["status"] == "ready" and not journal.exists()
    return {"unknown_or_foreign_evidence_stayed_pending": True, "own_lease_receipt_allows_recovery": True,
            "applied_bytes_saved_and_restored_without_dispatch": True}


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(dir="/tmp") as directory:
        root = Path(directory)
        print(json.dumps({"admission": admission(), "corruption": corrupt(root),
                          "stale_lock_rejected": replaced_scope(root), "receipts": receipts(root)}, indent=2))
