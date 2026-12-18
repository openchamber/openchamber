"""Time real Mac work updates within one explicit SSH scope."""

import hashlib
import json
import math
from pathlib import Path
import statistics
import subprocess
import sys
import tempfile
import time

from compose import LAB


def main(evidence):
    report = {}
    with tempfile.TemporaryDirectory(prefix="nsh-transport-work-") as scratch:
        work = [LAB / "lab", "work", "--dir", scratch]

        def invoke(label, *args, code=0):
            start = time.monotonic()
            process = subprocess.run([*work, *args], capture_output=True, text=True, timeout=420)
            value = json.loads(process.stdout)
            report[label] = {"seconds": time.monotonic() - start, "exit": process.returncode, "receipt": value}
            assert process.returncode == code, (label, value, process.stderr)
            return value

        try:
            source = "packages/nsh/src/ui/work-status-context-section.tsx"
            first = invoke("cold_start", "start", source, "sidebar")
            path = Path(first["edit"])
            original = path.read_text()
            anchor = 'title={t("chat.workStatus.section.contextBreakdown")}'
            assert original.count(anchor) == 1
            path.write_text(original + "\nexport const invalidProof = (\n")
            original_frame = Path(first["before"]).read_bytes()
            repeated = invoke("repeat_start", "start", source, "sidebar")
            assert repeated["generation"] == first["generation"] and repeated["local_draft"]
            assert repeated["before"] != first["before"] and Path(first["before"]).read_bytes() == original_frame
            invalid = invoke("invalid", "update", code=1)
            assert invalid["revision"] == first["revision"] and invalid["last_good_frame"] == repeated["before"]
            assert "after" not in invalid
            frames = {}
            times = []
            for index in range(12):
                label = f"update_{index:02}"
                path.write_text(original.replace(anchor, f'title="Sources in use {index:02}"'))
                result = invoke(label, "update")
                assert result["revision"] == first["revision"] + index + 1 and result["delta"]
                image = Path(result["after"])
                data = image.read_bytes()
                assert image not in frames and data.startswith(b"\x89PNG\r\n\x1a\n")
                frames[image] = hashlib.sha256(data).hexdigest()
                times.append(report[label]["seconds"])
            assert len(set(frames.values())) == len(frames)
            assert all(hashlib.sha256(frame.read_bytes()).hexdigest() == sha for frame, sha in frames.items())
            assert invoke("status", "status")["revision"] == result["revision"]
            report["latency_seconds"] = {"n": len(times), "p50": statistics.median(times),
                                         "p95": sorted(times)[math.ceil(0.95 * len(times)) - 1]}
        finally:
            try:
                invoke("close", "close")
                invoke("clean", "clean")
                assert not invoke("clean_again", "clean")["removed_runs"]
            finally:
                evidence.write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
