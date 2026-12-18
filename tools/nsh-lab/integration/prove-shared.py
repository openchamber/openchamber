#!/usr/bin/env python3
"""Use two independent Mac clients against one shared BB lab namespace."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from time import perf_counter
import uuid

from compose import remove_tree


LAB = Path(__file__).resolve().parents[1] / "lab"
DOCK = "packages/nsh/src/ui/form-dock.tsx"
DRAFTS = "packages/nsh/src/chat/live-drafts.ts"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    root = Path(tempfile.mkdtemp(prefix=".shared-client-", dir=args.receipt.parent.resolve()))
    key = "mac-proof-" + uuid.uuid4().hex[:12]
    report = {"workspace": key, "clients": {}}

    def call(actor, label, *command):
        environment = dict(os.environ, NSH_LAB_WORKSPACE=key, OPENCODE_SESSION_ID=key + "-" + actor,
                           NSH_LAB_AUTHOR="inherited-author-must-not-win",
                           PYTHONDONTWRITEBYTECODE="1")
        start = perf_counter()
        result = subprocess.run([LAB, *command], env=environment, text=True, capture_output=True, timeout=60)
        entry = {"code": result.returncode, "stdout": result.stdout, "stderr": result.stderr,
                 "seconds": round(perf_counter() - start, 3)}
        report["clients"].setdefault(actor, {})[label] = entry
        assert result.returncode == 0, (actor, label, entry)
        return result.stdout.strip()

    def prepare(actor, source_path, before, after):
        author = call(actor, "init", "shared", "init")
        target = root / actor
        target.mkdir()
        file = Path(call(actor, "source", "shared", "get", source_path, "--into", str(target)))
        original = file.read_bytes()
        assert original.count(before) == 1
        file.write_bytes(original.replace(before, after))
        edit = json.loads(call(actor, "edit", "shared", "edit", str(target), source_path))
        assert edit["author"] == author
        return author, edit, hashlib.sha256(original).hexdigest()

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            left = pool.submit(prepare, "left", DOCK, b"text-[12.5px] leading-[18px]", b"text-[12.6px] leading-[18px]")
            right = pool.submit(prepare, "right", DRAFTS, b"persist(session), 500", b"persist(session), 250 + 250")
            a, edit_a, original_a = left.result()
            b, edit_b, original_b = right.result()
            assert a != b
            repeated = pool.submit(call, "left", "reinit", "shared", "init")
            preview = pool.submit(call, "right", "own-preview", "shared", "preview")
            assert repeated.result() == a
            single_b = json.loads(preview.result())
        single_a = json.loads(call("left", "own-preview", "shared", "preview"))
        assert single_a["authors"] == {a: edit_a["delta"]} and single_a["changed_paths"] == [DOCK]
        assert single_b["authors"] == {b: edit_b["delta"]} and single_b["changed_paths"] == [DRAFTS]
        composed = json.loads(call("left", "explicit-composition", "shared", "preview", a, b))
        assert composed["authors"] == {a: edit_a["delta"], b: edit_b["delta"]}
        assert composed["changed_paths"] == [DRAFTS, DOCK] and composed["status"] == "unchecked"
        state = json.loads(call("left", "status-after-reinit", "shared", "status"))
        assert state["authors"] == composed["authors"] and state["last_good"] is None
        report["result"] = {"authors": [a, b], "individual_runs": [single_a["run_id"], single_b["run_id"]],
                            "composed_run": composed["run_id"], "candidate": composed["candidate"],
                            "sealed_input_sha256": {DOCK: original_a, DRAFTS: original_b}}
    finally:
        args.receipt.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
        remove_tree(root)
    print(json.dumps({"workspace": key, **report["result"]}, indent=2))


if __name__ == "__main__":
    main()
