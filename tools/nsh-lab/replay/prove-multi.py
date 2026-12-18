"""Replay only, in a private fixture. No access to any integration workspace."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import sys

adapter = Path(__file__).resolve().parent
sys.path.insert(0, str(adapter.parent / "integration"))
from machine import setting
base = Path(setting("local", "base"))
draft = "packages/nsh/src/chat/live-drafts.ts"
dock = "packages/nsh/src/ui/form-dock.tsx"
route = "packages/web/server/lib/message-queue/routes.ts"
env = {k: v for k, v in os.environ.items() if k == "NSH_LAB_CONFIG" or not k.startswith(("NSH_LAB_", "NSH_REPLAY_SCENARIO"))}


def run(**bindings):
    result = subprocess.run([adapter / "lab"], env={**env, **bindings}, capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(result.stderr or result.stdout[:500])
    return json.loads(result.stdout)


with tempfile.TemporaryDirectory(dir=adapter) as tmp:
    root = Path(tmp)
    original = run(NSH_LAB_SOURCE=base, NSH_LAB_RUN=root / "reference")
    inputs = json.loads((Path(original["run"]) / "inputs.json").read_text())
    for case, changes in [("pair", [draft, dock]), ("mixed", [draft, dock, route])]:
        src = root / case
        delta = root / (case + ".json")
        delta.write_text(json.dumps(changes))
        delta.chmod(0o444)
        files = [delta]
        for name in sorted(set(inputs["files"]) | set(changes)):
            target = src / name
            target.parent.mkdir(parents=True, exist_ok=True)
            ref = base / name
            text = ref.read_text() if ref.exists() else "export const sample = 1;"
            if name == draft:
                text = text.replace("persist(session), 500", "persist(session), 250 + 250")
            elif name == dock:
                text += "\n// Foreign validator fixture\n"
            elif name == route and name in changes:
                text = text.replace("res.json(await runtime.reorder", "res.status(500).json(await runtime.reorder")
            target.write_text(text)
            target.chmod(0o444)
            files.append(target)

        def snapshot():
            return [(str(p.relative_to(root)), p.stat().st_mode, hashlib.sha256(p.read_bytes()).hexdigest()) for p in files]

        before = snapshot()
        key = hashlib.sha256(json.dumps(before).encode()).hexdigest()
        observations = []
        for attempt in range(2):
            output = root / f"out-{case}-{attempt}"
            result = run(NSH_LAB_SOURCE=src, NSH_LAB_BASE_SOURCE=base, NSH_LAB_CHANGED_PATHS=delta,
                         NSH_LAB_CANDIDATE=key, NSH_LAB_RUN=output)
            receipt = json.loads((output / "coverage.json").read_text())
            assert receipt["candidate"] == key and receipt["paths"] == [draft]
            decisions = result["coverage_decisions"]
            assert decisions[dock]["reason"] == "outside-runtime"
            if route in changes:
                assert decisions[route]["uncovered"][0]["reason"] == "not-executed"
            assert before == snapshot()
            observations.append((receipt, decisions))
        assert observations[0] == observations[1]
        print(json.dumps(dict(case=case, repeats=2, unchanged=True, paths=receipt["paths"], decisions=decisions)))
