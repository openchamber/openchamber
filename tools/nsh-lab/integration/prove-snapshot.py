#!/usr/bin/env python3
"""Exercise cached tree verification and live routing against private fixtures."""

import argparse
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
from unittest.mock import patch

from compose import FINGERPRINT_SETTLE_NS, LabError, digest, encoded, freeze, process_identity, remove_tree, scan, verify_snapshot


LAB = Path(__file__).resolve().parents[1]


def reject(operation, message):
    try:
        operation()
    except LabError as error:
        assert message in str(error), str(error)
        return str(error)
    raise AssertionError(f"accepted a changed source: {message}")


def replace(path, data):
    path.chmod(0o644)
    path.write_bytes(data)
    path.chmod(0o444)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    root = Path(tempfile.mkdtemp(prefix=".snapshot-proof-", dir=args.receipt.parent.resolve()))
    report = {}
    try:
        source = root / "source"
        source.mkdir()
        first = source / "first"
        second = source / "second"
        first.write_bytes(b"safe\n")
        second.write_bytes(b"next\n")
        link = source / "link"
        link.symlink_to("first")
        (source / "empty").mkdir()
        freeze(source)
        key = digest(encoded(scan(source)))
        cache = root / "cache.json"
        for phase, count in (("cold", 2), ("warm", 0)):
            if phase == "warm":
                time.sleep(FINGERPRINT_SETTLE_NS / 1_000_000_000)
            measures = {}
            verify_snapshot(source, key, cache, measures)
            assert measures["file_reads"] == count
            report[phase] = measures
        # A corrupt or writable index is only a hint and must be rebuilt.
        replace(cache, b"{partial")
        measures = {}
        verify_snapshot(source, key, cache, measures)
        assert measures["file_reads"] == 2
        report["corrupted_index_rebuilt"] = measures
        cache.chmod(0o644)
        verify_snapshot(source, key, cache, measures)
        assert measures["file_reads"] == 2
        report["writable_index_rebuilt"] = dict(measures)

        before = first.stat()
        replace(first, b"evil\n")
        os.utime(first, ns=(before.st_atime_ns, before.st_mtime_ns))
        current = first.stat()
        assert before.st_ino == current.st_ino and before.st_mtime_ns == current.st_mtime_ns
        report["same_inode_restored_mtime"] = reject(lambda: verify_snapshot(source, key, cache), "no longer matches")
        replace(first, b"safe\n")
        verify_snapshot(source, key, cache)
        source.chmod(0o755)
        before = first.stat()
        for _ in range(300):
            first.unlink()
            first.write_bytes(b"evil\n")
            first.chmod(0o444)
            os.utime(first, ns=(before.st_atime_ns, before.st_mtime_ns))
            if first.stat().st_ino == before.st_ino:
                break
        source.chmod(0o555)
        report["recreated_file"] = {"inode_reused": first.stat().st_ino == before.st_ino,
                                    "verdict": reject(lambda: verify_snapshot(source, key, cache), "no longer matches")}
        replace(first, b"safe\n")
        verify_snapshot(source, key, cache)

        source.chmod(0o755)
        link.unlink()
        link.symlink_to("second")
        source.chmod(0o555)
        report["symlink_replaced"] = reject(lambda: verify_snapshot(source, key, cache), "no longer matches")
        source.chmod(0o755)
        link.unlink()
        link.symlink_to("first")
        source.chmod(0o555)
        cache.unlink()
        real_open = os.open
        fired = False

        def open_racing(path, *arguments):
            nonlocal fired
            if Path(path) == first and not fired:
                fired = True
                replace(first, b"evil\n")
            return real_open(path, *arguments)

        with patch("compose.os.open", open_racing):
            report["race_after_stat"] = reject(lambda: verify_snapshot(source, key, cache), "before it was read")
        replace(first, b"safe\n")
        real_fdopen = os.fdopen

        class Reader:
            def __init__(self, stream):
                self.stream = stream

            def __enter__(self):
                return self

            def __exit__(self, *args):
                self.stream.close()

            def fileno(self):
                return self.stream.fileno()

            def seek(self, position):
                return self.stream.seek(position)

            def read(self, size):
                data = self.stream.read(size)
                if data == b"safe\n":
                    replace(first, b"evil\n")
                return data

        with patch("compose.os.fdopen", lambda *arg: Reader(real_fdopen(*arg))):
            report["race_during_read"] = reject(lambda: verify_snapshot(source, key, cache), "while it was read")
        replace(first, b"safe\n")
        verify_snapshot(source, key, cache)

        private = root / "lab"
        (private / "integration").mkdir(parents=True)
        shutil.copy2(LAB / "integration/compose.py", private / "integration/compose.py")
        shutil.copy2(LAB / "lab", private / "lab")
        fake = private / "live/lab"
        fake.parent.mkdir()
        fake.write_text("#!/bin/sh\nprintf '%s\\n' \"$NSH_LAB_CANDIDATE\"\n")
        fake.chmod(0o755)
        store = root / "store"
        commands = [private / "lab", "--store", store]
        subprocess.run([*commands, "base", "private", source], check=True, capture_output=True)
        preview = json.loads(subprocess.check_output([*commands, "preview", "--baseline"]))
        base = Path(preview["source"])
        evidence = Path(preview["run"]) / "adapters/live"
        evidence.mkdir(parents=True)
        with socket.socket(socket.AF_UNIX) as server:
            # Keep the socket one level below the receipt directory for Darwin's path limit.
            with tempfile.TemporaryDirectory(prefix=".sock-", dir=args.receipt.parent.resolve()) as control:
                address = str(Path(control) / "pin")
                server.bind(address)
                server.listen(8)
                marker = evidence / "live.json"
                owner = {"candidate": key, "source": str(base), "run": str(evidence), "owner": "fixture-owner"}
                (evidence / "owner.json").write_text(json.dumps(owner))
                marker.write_text(json.dumps({**owner, "socket": address}))
                replace(base / "first", b"evil\n")
                cmd = ["python3", private / "integration/compose.py", "_adapter", "live", "--from-run", preview["run"]]
                status = subprocess.run([*cmd, "status"], capture_output=True, text=True)
                edit = subprocess.run([*cmd, "edit", "--version", "1", "--from", "-"], capture_output=True, text=True)
                read = subprocess.run([*cmd, "edit", "--version", "1"], capture_output=True, text=True)
                start = subprocess.run([*cmd, "serve"], capture_output=True, text=True)
                assert status.returncode == edit.returncode == 0 and status.stdout.strip() == key
                assert read.returncode == start.returncode == 2
                report["live_control_only"] = {"status": status.returncode, "explicit_edit": edit.returncode,
                                               "tree_read_edit": read.returncode, "new_server": start.returncode}
                replace(base / "first", b"safe\n")
                other = json.loads(subprocess.check_output([*commands, "preview", "--baseline"]))
                foreign = Path(other["run"]) / "adapters/live"
                foreign.mkdir(parents=True)
                (foreign / "live.json").write_bytes(marker.read_bytes())
                foreign_cmd = ["python3", private / "integration/compose.py", "_adapter", "live", "--from-run", other["run"]]
                denied = subprocess.run([*foreign_cmd, "status"], capture_output=True, text=True)
                assert denied.returncode == 2 and "belongs to another run" in denied.stderr
                report["copied_live_marker_refused"] = denied.returncode
                (foreign / "live.json").unlink()
                (foreign / "owner.json").write_text(json.dumps({"candidate": key, "source": str(base), "run": str(foreign),
                    "owner": "fixture-starting", "pid": os.getpid(), "process": process_identity(os.getpid())}))
                starting = subprocess.check_output([*foreign_cmd, "status"], text=True)
                assert json.loads(starting)["state"] == "starting"
                report["starting_status"] = "starting"
                server.close()
                restart = subprocess.run([*cmd, "serve"], capture_output=True, text=True)
                assert restart.returncode == 0 and not marker.exists()
                report["dead_socket_did_not_block_serve"] = restart.returncode
    finally:
        args.receipt.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
        remove_tree(root)
    print(json.dumps(report, sort_keys=True))


if __name__ == "__main__":
    main()
