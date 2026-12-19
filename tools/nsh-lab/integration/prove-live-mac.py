#!/usr/bin/env python3
"""Time the documented Mac live workflow using one isolated shared preview."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import select
import subprocess
from time import monotonic


LAB = Path(__file__).resolve().parents[1] / "lab"
DOCK = "packages/nsh/src/ui/form-dock.tsx"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run")
    parser.add_argument("evidence", type=Path)
    args = parser.parse_args()
    evidence = args.evidence.resolve()
    evidence.mkdir(exist_ok=False)
    commands = [LAB, "live", "--from-run", args.run]
    record = {}

    def invoke(label, command, expected=0):
        start = monotonic()
        result = subprocess.run(command, capture_output=True, text=True, timeout=120)
        record[label] = {"seconds": round(monotonic() - start, 3), "exit": result.returncode,
                         "stdout": result.stdout, "stderr": result.stderr}
        assert result.returncode == expected, record[label]
        return result.stdout

    def live(label, *values, expected=0):
        return json.loads(invoke(label, [*commands, *values], expected))

    source = Path(invoke("exact-source", [LAB, "shared", "get", DOCK, "--into", evidence]).strip())
    original = source.read_text()
    assert original.count("{title()}</Text>\n        <If") == 1
    source.write_text(original.replace("text-[12.5px] leading-[18px]", "text-[12.6px] leading-[18px]")
                      .replace("{title()}</Text>\n        <If", '{"Mac preview proof: " + title()}</Text>\n        <If'))
    command = [*commands, "serve", "--versions", "1", "--idle-seconds", "120", "--file", DOCK]
    with (evidence / "serve.log").open("wb") as log:
        started = monotonic()
        process = subprocess.Popen(command, start_new_session=True, stdout=subprocess.PIPE, stderr=log)
        ready = False
        try:
            output = b""
            assert process.stdout is not None
            while monotonic() - started < 105:
                if not select.select([process.stdout], [], [], 5)[0]:
                    continue
                chunk = os.read(process.stdout.fileno(), 65536)
                if not chunk:
                    break
                log.write(chunk)
                log.flush()
                output += chunk
                if b"READY " in output:
                    ready = True
                    break
            assert ready, f"live failed to become ready: {log.name}"
            record["serve_ready"] = {"seconds": round(monotonic() - started, 3)}
            previous = live("status-before", "status")["versions"][0]
            first = live("first-frame", "shot", "--version", "1", "--out", str(evidence / "before.png"))
            edit = ["edit", "--version", "1", "--revision", "0", "--file", DOCK, "--from", str(source)]
            change = live("edit", *edit)
            assert change["mode"] == "hot" and change["version"]["revision"] == 1
            assert change["version"]["state"] == previous["state"]
            assert "Stale" in live("stale-edit", *edit, expected=1)["error"]
            second = live("second-frame", "shot", "--version", "1", "--out", str(evidence / "after.png"))
            frames = [Path(item["path"]) for item in (first, second)]
            assert all(path.parent == evidence for path in frames)
            hashes = [hashlib.sha256(path.read_bytes()).hexdigest() for path in frames]
            assert hashes[0] != hashes[1]
            record["frames"] = dict(zip(["before", "after"], hashes))
        finally:
            try:
                if ready and process.poll() is None:
                    live("dispose", "dispose")
                process.wait(timeout=25)
            except (AssertionError, subprocess.TimeoutExpired):
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
            (evidence / "result.json").write_text(json.dumps(record, indent=2, sort_keys=True) + "\n")
    assert process.returncode == 0
    print(json.dumps({"evidence": str(evidence), "seconds": {k: item["seconds"] for k, item in record.items()
                                                            if "seconds" in item}}, indent=2))


if __name__ == "__main__":
    main()
