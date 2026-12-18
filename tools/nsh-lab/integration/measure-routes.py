#!/usr/bin/env python3
"""Measure adapter startup from the Mac and verifier work on each machine."""

import argparse
import json
from pathlib import Path
import subprocess
from time import monotonic

from machine import setting
from bridge import HOSTS, command_for
from front import bb_command, run_spec


LAB = Path(__file__).resolve().parents[1] / "lab"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run")
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    run, shared = run_spec(args.run)
    if not shared:
        parser.error("measure a shared preview on the assigned machines")
    stats = {"mac_to_adapter_seconds": {}}
    for area in ("live", "native", "gallery", "replay"):
        measurements = []
        for _ in range(3):
            start = monotonic()
            invocation = "key" if area == "native" else "--help"
            result = subprocess.run([LAB, area, "--from-run", args.run, invocation], capture_output=True,
                                    text=True, timeout=90)
            assert result.returncode == 0, (area, result.stderr, result.stdout)
            measurements.append(round(monotonic() - start, 4))
        stats["mac_to_adapter_seconds"][area] = measurements
    on_host = {"bb": bb_command("profile", run)}
    for area in ("gallery", "replay"):
        on_host[area] = command_for(HOSTS[area], setting(area, "root") + "/integration/front.py",
                                   ["vm-profile", area, Path(run).name])
    stats["verification_by_host"] = {target: json.loads(subprocess.check_output(command, timeout=45))
                                     for target, command in on_host.items()}
    args.receipt.write_text(json.dumps(stats, indent=2, sort_keys=True) + "\n")
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
