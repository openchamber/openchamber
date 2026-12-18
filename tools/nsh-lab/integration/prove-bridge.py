#!/usr/bin/env python3
"""Prove that a cut transfer resumes without republishing partial source."""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from bridge import BASE
from compose import freeze, remove_tree


ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    root = Path(tempfile.mkdtemp(prefix=".bridge-proof-", dir=args.receipt.parent.resolve()))
    vm = root / "vm"
    trace = {}

    def call(label, want, *command, data=None, json_output=True):
        result = subprocess.run(command, input=data, capture_output=True, timeout=20,
                                env=dict(os.environ, NSH_LAB_CONFIG=str(root / "machine.json")))
        trace[label] = {"exit": result.returncode, "stderr": result.stderr.decode()}
        if json_output:
            trace[label]["stdout"] = result.stdout.decode()
        assert result.returncode == want, (label, trace[label])
        return json.loads(result.stdout) if json_output and result.stdout else result.stdout

    def node(label, want, *command, data=None, json_output=True):
        return call(label, want, "python3", vm / "integration/bridge.py", *command, data=data,
                    json_output=json_output)

    def lab(label, *command):
        return call(label, 0, ROOT / "lab", "--store", root / "store", *command)

    def offer(label, preview, *hashes):
        return call(label, 0, "python3", ROOT / "integration/bridge.py", "export", preview["run"], *hashes,
                    json_output=False)

    try:
        for filename in ("compose.py", "bridge.py", "machine.py", "ssh_session.py"):
            target = vm / "integration" / filename
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / "integration" / filename, target)
        source = vm / "gallery/base-ad80162f"
        (root / "machine.json").write_text(json.dumps({"local": "gallery", "machines": {
            "gallery": {"base": str(source), "root": str(vm)}}}))
        source.mkdir(parents=True)
        (source / "one").write_text("one before\n")
        (source / "two").write_text("two before\n")
        freeze(source)
        adapter = source.parent / "lab"
        adapter.write_text('#!/bin/sh\nprintf \'{"source":"%s"}\\n\' "$NSH_LAB_SOURCE"\n')
        adapter.chmod(0o755)
        lab("base", "base", BASE, source)
        previous = lab("baseline", "preview", "--baseline")
        old_metadata = offer("export-previous", previous)
        old = node("prepare-previous", 0, "prepare", "gallery", data=old_metadata)
        good = node("finish-previous", 0, "finalize", "gallery", old["run"])

        draft = root / "draft"
        draft.mkdir()
        (draft / "one").write_text("one after\n")
        (draft / "two").write_text("two after\n")
        lab("edit", "edit", "writer", draft, "one", "two")
        candidate = lab("preview", "preview", "writer")
        metadata = offer("export-new", candidate)
        target = node("prepare-new", 0, "prepare", "gallery", data=metadata)
        assert len(target["missing"]) == 2
        payload = offer("initial-two-blobs", candidate, *target["missing"])
        first, second = payload.splitlines(keepends=True)
        node("cut-blobs", 2, "upload", "gallery", target["run"], data=first + second[:len(second) // 2])
        node("cannot-publish-incomplete", 2, "finalize", "gallery", target["run"])
        assert not (vm / "integration/remote/gallery" / target["run"] / "snapshot").exists()
        assert node("previous-accessible", 0, "finalize", "gallery", old["run"], "inspect")["source"] == good["source"]
        assert (Path(good["source"]) / "one").read_text() == "one before\n"

        retry = node("resume-offer", 0, "prepare", "gallery", data=metadata)
        assert retry["missing"] == target["missing"][1:] and retry["reused"] == 1
        remainder = offer("resume-only-missing-blob", candidate, *retry["missing"])
        assert remainder == second
        received = node("resume-upload", 0, "upload", "gallery", retry["run"], data=remainder)
        assert received["received"] == target["missing"][1:]
        done = node("publish-complete", 0, "finalize", "gallery", retry["run"])
        assert done["candidate"] == candidate["candidate"]
        complete = node("repeat-sends-no-blobs", 0, "prepare", "gallery", data=metadata)
        assert complete["missing"] == [] and complete["reused"] == 2
        assert (Path(done["source"]) / "one").read_text() == "one after\n"

        changed = Path(done["source"]) / "one"
        changed.chmod(0o644)
        changed.write_text("bad\n")
        changed.chmod(0o444)
        node("reject-tampered-vm-source", 2, "finalize", "gallery", retry["run"], "inspect")
        assert "no longer matches" in trace["reject-tampered-vm-source"]["stderr"]
        trace["counts"] = {"initial_blobs": 2, "retried_blobs": 1, "repeated_blobs": 0,
                           "baseline_remained_accessible": True}
    finally:
        args.receipt.write_text(json.dumps(trace, indent=2, sort_keys=True) + "\n")
        remove_tree(root)
    print(f"Interrupted upload resumed with one missing blob; receipt {args.receipt}")


if __name__ == "__main__":
    main()
