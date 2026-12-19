#!/usr/bin/env python3
"""Exercise a pinned composed preview through the live adapter's public CLI."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import time


LAB = Path(__file__).resolve().parents[1]
DOCK = "packages/nsh/src/ui/form-dock.tsx"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    args = parser.parse_args()
    run = args.run.resolve()
    candidate = json.loads((run / "result.json").read_bytes())
    source = Path(candidate["source"])
    original = (source / DOCK).read_text()
    assert original.count("{title()}</Text>\n        <If") == 1
    changed = original.replace("{title()}</Text>\n        <If", '{"Integration smoke: " + title()}</Text>\n        <If')
    command = [LAB / "lab", "live", "--from-run", run]
    evidence = run / "adapters/live"
    evidence.mkdir(parents=True, exist_ok=True)
    recorded = {}

    def call(label, *flags, data=None, expect=0):
        start = time.monotonic()
        result = subprocess.run([*command, *flags], input=data, text=True, capture_output=True, timeout=120)
        payload = json.loads(result.stdout) if result.stdout else None
        recorded[label] = {"seconds": round(time.monotonic() - start, 3), "code": result.returncode,
                           "json": payload, "stderr": result.stderr}
        assert result.returncode == expect, recorded[label]
        return payload

    with (evidence / "smoke-server.log").open("wb") as log:
        process = subprocess.Popen([*command, "serve", "--versions", "2", "--idle-seconds", "120", "--file", DOCK],
                                   stdout=log, stderr=subprocess.STDOUT)
        ready = evidence / "live.json"
        deadline = time.monotonic() + 100
        try:
            while not ready.exists():
                if process.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f"live server failed to become ready, see {log.name}")
                time.sleep(0.15)
            initial = call("status-before", "status")["versions"]
            assert len(initial) == 2 and all(item["revision"] == 0 for item in initial)
            shots = [call(f"before-{version}", "shot", "--version", str(version)) for version in (1, 2)]
            edit = ("edit", "--version", "1", "--file", DOCK, "--from", "-", "--revision", "0")
            result = call("edit-one", *edit, data=changed)
            assert result["mode"] == "hot" and result["version"]["revision"] == 1
            assert result["version"]["state"] == initial[0]["state"]
            repeat = call("reject-stale", *edit, data=original, expect=1)
            assert "Stale" in repeat["error"]
            after = call("status-after", "status")["versions"]
            assert after[1] == initial[1]
            paired = [call(f"after-{version}", "shot", "--version", str(version)) for version in (1, 2)]

            def hashes(items):
                return [hashlib.sha256(Path(item["path"]).read_bytes()).hexdigest() for item in items]

            recorded["screenshot_hashes"] = {"before": hashes(shots), "after": hashes(paired)}
            assert recorded["screenshot_hashes"]["before"][0] != recorded["screenshot_hashes"]["after"][0]
            call("dispose-one", "dispose", "--version", "1")
            assert call("status-remaining", "status")["versions"] == [initial[1]]
        finally:
            try:
                if ready.exists() and process.poll() is None:
                    call("dispose-all", "dispose")
                process.wait(timeout=25)
            except (subprocess.TimeoutExpired, AssertionError):
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
            receipt = evidence / "integration-smoke.json"
            receipt.write_text(json.dumps(recorded, indent=2, sort_keys=True) + "\n")
    assert process.returncode == 0 and not ready.exists()
    assert original == (source / DOCK).read_text()
    print(f"Two pinned live versions, isolated hot edit and stale retry, clean disposal: {receipt}")


if __name__ == "__main__":
    main()
