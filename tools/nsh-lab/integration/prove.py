#!/usr/bin/env python3
"""Run composition controls using untouched ad80162f sources as input."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import time


LAB = Path(__file__).resolve().parents[1]
ROOT = LAB / "integration"
TREE = "ad80162f4a9542c5c01107b6ef5556d1a036c0e0"
SELECT = "packages/nsh/src/ui/select.tsx"
TRIGGER = "packages/nsh/src/ui/select-trigger.tsx"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("evidence", type=Path)
    args = parser.parse_args()
    source = args.source.resolve()
    evidence = args.evidence.resolve()
    if evidence.is_relative_to(source) or source.is_relative_to(evidence):
        parser.error("use separate source and evidence trees")
    evidence.mkdir(parents=False, exist_ok=False)
    store = evidence / "state"
    checks = ["--check", f"select={ROOT / 'proof-select.sh'}"]
    timings = {}

    def call(label, status, *command):
        start = time.monotonic()
        done = subprocess.run([LAB / "lab", "--store", store, *command], capture_output=True, text=True)
        timings[label] = round(time.monotonic() - start, 3)
        (evidence / f"{label}.json").write_text(done.stdout)
        if done.stderr:
            (evidence / f"{label}.stderr").write_text(done.stderr)
        if done.returncode != status:
            raise RuntimeError(f"{label} returned {done.returncode}, expected {status}: {done.stdout} {done.stderr}")
        return json.loads(done.stdout)

    def edit(folder, author, path, old, new):
        copy = folder / author
        out = copy / path
        out.parent.mkdir(parents=True)
        original = (source / path).read_text()
        if original.count(old) != 1:
            raise RuntimeError(f"expected a unique edit in {path}: {old!r}")
        out.write_text(original.replace(old, new))
        return call(f"delta-{author}", 0, "edit", author, copy, path)

    def verify_export(out):
        receipt = subprocess.check_output(["python3", ROOT / "export_base.py", TREE, source], text=True)
        (evidence / out).write_text(receipt)

    verify_export("source-before.json")
    call("base", 0, "base", TREE, source)
    baseline = call("baseline", 0, "preview", "--baseline", *checks)
    with tempfile.TemporaryDirectory(dir=evidence) as temp:
        folder = Path(temp)
        edit(folder, "alpha", SELECT, "disabled={props.disabled}\n            invalid={props.invalid}",
             "disabled={props.disabled ?? props.options.length === 0}\n            invalid={props.invalid}")
        edit(folder, "beta", TRIGGER, "accessibilityLabel={props.label}",
             "accessibilityLabel={props.disabled ? undefined : props.label}")
        edit(folder, "cosmetic", TRIGGER, 'name="arrow-down-s" class="text-muted-foreground opacity-50"',
             'name="arrow-down-s" class="text-muted-foreground opacity-60"')
        edit(folder, "overlap", TRIGGER, "accessibilityLabel={props.label}",
             "accessibilityLabel={props.label.trim()}")
        individual_a = call("alpha-only", 0, "preview", "alpha", *checks)
        individual_b = call("beta-only", 0, "preview", "beta", *checks)
        good = call("disjoint-same-file", 0, "preview", "beta", "cosmetic", *checks)
        good_tree = Path(good["source"])
        assert "opacity-60" in (good_tree / TRIGGER).read_text()
        assert "props.disabled ? undefined" in (good_tree / TRIGGER).read_text()
        pointer = store / "last-good.json"
        before = hashlib.sha256(pointer.read_bytes()).hexdigest()
        overlap = call("overlap", 1, "preview", "beta", "overlap", *checks)
        assert overlap["conflicts"] == [{"path": TRIGGER, "authors": ["beta", "overlap"], "reason": "overlap"}]
        bad = call("interaction", 1, "preview", "alpha", "beta", "cosmetic", *checks)
        assert bad["minimization"]["classification"] == "interaction-failure", bad
        assert bad["minimization"]["authors"] == ["alpha", "beta"], bad
        assert bad["minimization"]["one_deletion_minimal"], bad
        setup_check = folder / "setup-error.sh"
        setup_check.write_text("#!/bin/sh\nexit 2\n")
        setup_check.chmod(0o700)
        setup = call("setup-error", 2, "preview", "alpha", "--check", f"setup={setup_check}")
        # An unchecked preview still has a source tree but cannot become last good.
        unchecked = call("unchecked", 0, "preview", "alpha", "cosmetic")
        assert unchecked["status"] == "unchecked"
        after = hashlib.sha256(pointer.read_bytes()).hexdigest()
        assert before == after
        assert bad["candidate"] not in (baseline["candidate"], individual_a["candidate"], individual_b["candidate"])
        assert setup["status"] == "setup-error"
        assert call("verify", 0, "verify")["last_good"]["candidate"] == good["candidate"]
    verify_export("source-after.json")
    summary = {"tree": TREE, "baseline": baseline["candidate"], "last_good": good["candidate"],
               "interaction": bad["minimization"], "pointer_sha256_before": before, "pointer_sha256_after": after,
               "seconds": timings}
    (evidence / "summary.json").write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n")
    print(json.dumps(summary, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
