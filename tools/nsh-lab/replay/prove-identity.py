"""Exercise the real minimizer with two distinct wrong values at the same checkpoint."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import sys

adapter = Path(__file__).resolve().parent
root = adapter.parent
sys.path.insert(0, str(root / "integration"))
from machine import setting
source = Path(setting("local", "base"))
out = Path(tempfile.mkdtemp(dir=adapter, prefix="identity-"))
store = out / "state"
print(out, flush=True)


def lab(*args, expected=0):
    result = subprocess.run([root / "lab", "--store", store, *args], text=True, capture_output=True)
    if result.returncode != expected:
        raise RuntimeError(result.stderr or result.stdout[:1000])
    return json.loads(result.stdout)


try:
    lab("base", "e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4", source)
    name = "packages/nsh/src/chat/live-drafts.ts"
    original = (source / name).read_text()
    changes = {
        "left": ("const draft = drafts.get(session);\n    writeChatDraft",
                 "const draft = { ...drafts.get(session)!, text: 'left-' + drafts.get(session)?.text };\n    writeChatDraft"),
        "right": ('writeChatDraft(identity, draft?.text ?? "",', 'writeChatDraft(identity, (draft?.text ?? "") + "-right",'),
    }
    for author, (before, after) in changes.items():
        assert original.count(before) == 1
        with tempfile.TemporaryDirectory(dir=out) as folder:
            target = Path(folder) / name
            target.parent.mkdir(parents=True)
            target.write_text(original.replace(before, after))
            lab("edit", author, folder, name)
    report = lab("preview", *changes, "--check", f"replay={adapter / 'lab'}", expected=1)
    assert report["status"] == "fail" and report["minimization"]["authors"] == list(changes), report
    run = Path(report["run"])
    trials = []
    for file in sorted(run.rglob("replay-check-*/result.json")):
        result = json.loads(file.read_text())
        if result["ok"]:
            continue
        change = result["regression"]
        assert change["index"] == 3 and change["path"] == "$.nsh.saved"
        key = result["failure_id"]
        assert key == (file.parent.parent / "failure-id").read_text().strip()
        assert key == change["failure_id"] and key.startswith("replay-draft-regression-3-")
        assert not any(word in key for word in ["left", "right", "helper"])
        trials.append(change)
    assert len(trials) == 4 and len({t["failure_id"] for t in trials}) == 3
    assert len({t["candidate"] for t in trials}) == 3
    assert sum(t["failure_id"] == report["checks"][0]["failure_id"] for t in trials) == 2
    shutil.copytree(run, out / "receipts")
    result = {"minimization": report["minimization"], "differences": trials}
    (out / "proof.json").write_text(json.dumps(result, indent=2))
    print(json.dumps(result))
finally:
    if store.exists():
        for folder, _, _ in os.walk(store):
            os.chmod(folder, 0o700)
        shutil.rmtree(store)
