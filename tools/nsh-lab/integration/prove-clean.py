#!/usr/bin/env python3
"""Confirm that author cleanup preserves shared, foreign and active previews."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

from cleanup import clean
from compose import LAB, Store, atomic_write, encoded, process_identity, read_json, remove_tree


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    directory = Path(tempfile.mkdtemp(prefix=".cleanup-proof-", dir=args.receipt.parent.resolve()))
    report = {}
    try:
        source = directory / "base"
        source.mkdir()
        (source / "one").write_text("one\n")
        (source / "two").write_text("two\n")
        store = Store(directory / "store")
        command = [LAB / "lab", "--store", store.root]
        subprocess.run([*command, "base", "fixture", source], check=True, capture_output=True)

        def submit(author, path, content):
            draft = directory / (author + path)
            draft.mkdir()
            (draft / path).write_text(content)
            subprocess.run([*command, "edit", author, draft, path], check=True, capture_output=True)

        def preview(*authors):
            return json.loads(subprocess.check_output([*command, "preview", "--thin", *authors]))

        submit("alice", "one", "alice protected\n")
        submit("bob", "two", "bob only\n")
        protected = preview("alice")
        foreign = preview("bob")
        mixed = preview("alice", "bob")
        pointer = store.root / "last-good.json"
        atomic_write(pointer, encoded({**protected, "status": "pass", "promoted": True}))
        before = pointer.read_bytes()
        draft = directory / "alice-next"
        draft.mkdir()
        (draft / "one").write_text("alice scratch\n")
        subprocess.run([*command, "edit", "alice", draft, "one"], check=True, capture_output=True)
        active, abandoned = preview("alice"), preview("alice")
        lease = Path(active["run"]) / "leases"
        lease.mkdir()
        marker = lease / "active.json"
        atomic_write(marker, encoded({"pid": os.getpid(), "process": process_identity(os.getpid())}))
        result = clean(store, "alice", [row["run_id"] for row in (protected, foreign, mixed, active, abandoned)])
        assert result["removed_runs"] == [abandoned["run_id"]]
        assert result["kept"][protected["run_id"]] == "shared last-good"
        assert result["kept"][foreign["run_id"]] == result["kept"][mixed["run_id"]] == "not an exclusively owned preview"
        assert result["kept"][active["run_id"]] == "active run"
        assert Path(active["run"]).exists() and pointer.read_bytes() == before
        assert store.candidate_plan(active["base"], active["candidate"]) is not None
        report["first"] = result
        marker.unlink()
        result = clean(store, "alice", [active["run_id"]])
        assert result["removed_runs"] == [active["run_id"]] and result["removed_head"]
        assert result["removed_candidates"] == [active["candidate"]]
        assert not Path(active["run"]).exists() and pointer.read_bytes() == before
        assert all(Path(row["run"]).exists() for row in (protected, foreign, mixed))
        assert read_json(pointer)["candidate"] == protected["candidate"]
        report["after_close"] = result
    finally:
        args.receipt.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
        remove_tree(directory)
    print("Protected last-good, composed previews, foreign previews and open leases; cleaned only private versions.")


if __name__ == "__main__":
    main()
