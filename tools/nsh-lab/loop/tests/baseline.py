"""Results of clean commits, indexed by the inputs the NSH bundler actually read."""

import gzip
import json
import os
from pathlib import Path
import re
import tempfile
from collections import Counter


def read(folder, revision):
    if not revision:
        return {}
    path = target(folder, revision)
    if not path.exists():
        return {}
    with gzip.open(path, "rt") as source:
        return json.load(source)


def target(folder, revision):
    if not re.fullmatch("[0-9a-f]{40}", revision):
        raise ValueError(f"Expected a full commit id: {revision}")
    return folder / f"{revision}.json.gz"


def save(path, report):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        try:
            with gzip.open(tmp, "wt", compresslevel=2) as out:
                json.dump(report, out, separators=(",", ":"), ensure_ascii=False)
            tmp.flush()
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def affected(files, baseline, changes):
    if not baseline:
        return files
    paths = set(changes)
    global_inputs = ("packages/nsh/ext/", "packages/nsh/patches/", "packages/nsh/tools/",
                     "packages/nsh/tests/fixtures/", "packages/ui/src/lib/i18n/")
    execution_inputs = {
        "bun.lock", "package.json", "packages/nsh/scripts/nsh-patches.sh",
        "tools/nsh-lab/loop/tests/baseline.py", "tools/nsh-lab/loop/tests/engine.py",
        "tools/nsh-lab/loop/tests/run.py", "tools/nsh-lab/loop/tests/pool.py", "tools/nsh-lab/loop/tests/install.sh",
        "tools/nsh-lab/loop/tests/test_bundle.rs",
    }
    if any(p.startswith(global_inputs) or p.endswith(("/package.json", "/nsh-rust.lock", "/nsh.json", "/scripts/nsh"))
           or p in execution_inputs for p in paths):
        return files
    return {file for file in files if file not in baseline or file in paths
            or (paths and not paths.isdisjoint(baseline[file]["deps"]))
            or incomplete(baseline[file])}


def incomplete(row):
    return not row["results"] or any(item["name"] == "[file]" for item in row["results"])


def lost(row):
    """The worker killed this file's process, so nothing is known about its tests."""
    return any(item.get("lost") for item in row["results"])


def publish(folder, revision, report):
    # Tests that finished before the kill would pass for a complete list.
    report = {file: {**row, "results": [item for item in row["results"] if item.get("lost")]} if lost(row) else row for file, row in report.items()}
    if not report or any(incomplete(row) and not lost(row) for row in report.values()):
        raise ValueError("Incomplete run: no baseline published. See the report directory for failed files.")
    save(target(folder, revision), report)


def cause(item):
    message = item["failure"]["message"].strip()
    if 'Uninitialized"uninitialized"' in message:
        for line in item.get("logs", []):
            if line.startswith("NSH mount: "):
                return line.removeprefix("NSH mount: ").strip()
    return message


def category(item):
    """Report related failures together. These labels never decide whether a failure is known."""
    message = cause(item)
    if "UNRESOLVED_IMPORT" in message and ".layout.json" in message:
        return "missing React reference"
    if item["name"] == "[file]":
        return "file did not complete"
    if "is not defined" in message:
        return "missing fixture binding or host API"
    if "must be used within" in message or "Runtime APIs are not available" in message:
        return "missing screen provider"
    if "the app threw" in message or 'Uninitialized"uninitialized"' in message:
        return "application exception"
    if any(field in message for field in ('"height":', '"width":', '"fill":', '"background":')):
        return "geometry or fill differs"
    if " to contain " in message and message.startswith("expected ["):
        return "missing visible text or list entry"
    if "never held" in message or "did not end" in message or "rendered nothing" in message:
        return "state did not arrive"
    if any(key in message for key in ("no pressable", "never happened", "no view", "no layout", " matches ")):
        return "view missing or ambiguous"
    return "assertion or interaction differs"


def signature(item):
    failure = item["failure"]
    # Overlay and temporary paths vary by run. App bundles move when unrelated modules change.
    def stable(text):
        text = re.sub(r"/home/[^/]+/oc-workers/nsh-slots/\d+/repo/", "", text)
        text = re.sub(r"\.nsh/tmp[\w-]+/", ".nsh/tmp/", text)
        return re.sub(r"\(bundle\.js:\d+:\d+\)", "(bundle.js)", text)
    return item["name"], stable(cause(item)), stable(failure.get("stack") or "")


def classify(results, previous):
    known = Counter(signature(item) for item in previous if item["failure"])
    for item in results:
        if not item["failure"]:
            continue
        key = signature(item)
        old = known[key] > 0 and item["name"] != "[file]"
        known[key] -= 1
        yield item, old


def check_coverage(results, previous, changed=False):
    """A focused test silently skips its neighbours in NSH."""
    if any(item["name"] == "[file]" for item in results):
        return
    inactive = {"Skipped", "Todo"}
    expected = Counter(item["name"] for item in previous if item["status"] not in inactive and item["name"] != "[file]")
    ran = Counter(item["name"] for item in results if item["status"] not in inactive)
    if changed:
        expected &= Counter(item["name"] for item in results)
    for name in (expected - ran).elements():
        results.append(dict(name="[file]", status="Failed", failure={"message": f"Test did not run: {name}"}))
