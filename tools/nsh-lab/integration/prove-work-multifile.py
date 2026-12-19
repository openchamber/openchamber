#!/usr/bin/env python3
"""Check that isolated fallback carries previous private edits into the new frame."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from time import monotonic

from compose import LAB, Store, remove_tree


A = "packages/nsh/src/ui/form-dock.tsx"
B = "packages/nsh/src/ui/form-field-control.tsx"


def recognize(path):
    script = '''
import Foundation
import Vision
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
try VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1])).perform([request])
for observation in request.results ?? [] {
    if let text = observation.topCandidates(1).first?.string { print(text) }
}
'''
    scratch = Path(tempfile.mkdtemp(prefix=".nsh-ocr-", dir=path.parent))
    try:
        swift = scratch / "read.swift"
        swift.write_text(script)
        return subprocess.check_output(["/usr/bin/swift", str(swift), str(path)], text=True, timeout=75)
    finally:
        remove_tree(scratch)


def fork_removal_fixture(parent):
    root = Path(tempfile.mkdtemp(prefix=".fork-proof-", dir=parent))
    try:
        base = root / "base"
        one = root / "one"
        two = root / "two"
        for folder in (base, one, two):
            folder.mkdir()
        for name in ("a", "b", "removed"):
            (base / name).write_text("base\n")
        (one / "a").write_text("previous A\n")
        (two / "b").write_text("structural B\n")
        store = Store(root / "store")
        store.initialize()
        store.register_base("fixture", base)
        with store.lock():
            saved = store.edit("author", one, ["a", "removed"])
            store.fork_delta("author", saved["delta"], "fallback")
            store.edit("fallback", two, ["b"])
        data = json.loads(subprocess.check_output([LAB / "lab", "--store", store.root, "preview", "fallback"]))
        tree = Path(data["source"])
        assert (tree / "a").read_text() == "previous A\n"
        assert (tree / "b").read_text() == "structural B\n"
        assert not (tree / "removed").exists()
        return {"verified_paths": data["changed_paths"], "deleted_path_absent": True}
    finally:
        remove_tree(root)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence", type=Path)
    args = parser.parse_args()
    evidence = args.evidence.resolve()
    evidence.mkdir(exist_ok=False)
    commands = [LAB / "lab", "work", "--dir", evidence / "private"]
    report = {}

    def run(label, *args, expected=0):
        start = monotonic()
        result = subprocess.run([*commands, *args], capture_output=True, text=True, timeout=440)
        payload = json.loads(result.stdout) if result.stdout else None
        report[label] = {"seconds": round(monotonic() - start, 3), "exit": result.returncode, "receipt": payload,
                         "stderr": result.stderr}
        assert result.returncode == expected, report[label]
        return payload

    def frame(name, value, key):
        path = evidence / (name + ".png")
        shutil.copy2(value[key], path)
        report[name + "_sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
        return path

    try:
        report["deletion"] = fork_removal_fixture(evidence)
        first = run("start_A", "start", A, "form-dock", "--idle", "480")
        a = Path(first["edit"])
        original_a = a.read_text()
        assert original_a.count("{title()}</Text>\n        <If") == 1
        a.write_text(original_a.replace("{title()}</Text>\n        <If", '{"Prior A: " + title()}</Text>\n        <If'))
        saved = run("save_A", "update")
        assert saved["delta"]
        run("close_A", "close")
        second = run("start_B", "start", B, "form-dock", "--idle", "480")
        assert second["delta"] == saved["delta"] and second["source_origin"]["kind"] == "base"
        before = recognize(frame("A-before-B", second, "before"))
        assert "Prior A" in before and "New B" not in before, before
        b = Path(second["edit"])
        original_b = b.read_text()
        b.write_text(original_b + "\nexport const invalidProof = (\n")
        invalid = run("invalid_B", "update", expected=1)
        assert invalid["status"] == "edit-rejected" and invalid["revision"] == second["revision"]
        assert invalid["last_good_frame"] == second["before"] and "after" not in invalid
        assert original_b.count("{label()}</Text>") == 1
        change = original_b.replace("{label()}</Text>", '{"New B: " + label()}</Text>')
        b.write_text(change + '\nexport { brokenDependency } from "./nsh-lab-missing-proof-module";\n')
        error = run("failed_isolated_fallback", "update", expected=2)
        assert error["status"] == "fallback-failed" and error["previous_version"] == "kept"
        assert error["last_good_frame"] == second["before"] and "after" not in error
        b.write_text(original_b)
        retained = run("retained_previous", "update")
        assert retained["revision"] == 0 and retained["delta"] == saved["delta"]
        still = recognize(frame("A-after-failure", retained, "after"))
        assert "Prior A" in still and "New B" not in still
        b.write_text(change + "\nexport const labStructureProof = 1;\n")
        full = run("successful_isolated_fallback", "update")
        assert full["mode"] == "isolated" and full["delta"] != saved["delta"]
        assert retained["after"] != full["after"]
        assert hashlib.sha256(Path(retained["after"]).read_bytes()).hexdigest() == report["A-after-failure_sha256"]
        after = recognize(frame("A-and-B", full, "after"))
        assert "Prior A" in after and "New B" in after, after
        report["visible"] = {"previous_A": "Prior A", "new_B": "New B", "after_text": after}
    finally:
        for command in ("close", "clean"):
            try:
                run(command, command)
            except (AssertionError, subprocess.SubprocessError, ValueError) as error:
                report[f"{command}_error"] = str(error)
        (evidence / "result.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    print(json.dumps({"evidence": str(evidence), "visible": report["visible"]}, indent=2))


if __name__ == "__main__":
    main()
