"""Run the 50-client workload locally on BB under a dedicated client cgroup."""

import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import time

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("work_load", Path(__file__).with_name("work-load-50.py"))
workload = importlib.util.module_from_spec(spec)
spec.loader.exec_module(workload)


def local(command, **kwargs):
    return subprocess.check_output(["/bin/sh", "-c", command], timeout=40, **kwargs)


def resources():
    mem = {k: int(v.split()[0]) for k, v in (line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())}
    counters = dict(line.split() for line in Path("/proc/vmstat").read_text().splitlines())
    relative = Path(Path("/proc/self/cgroup").read_text().strip().split("::", 1)[1]).relative_to("/")
    group = Path("/sys/fs/cgroup") / relative
    scope = {}
    if group.name.startswith("nsh-work50-bb-"):
        for key in ("memory.current", "memory.peak", "memory.events", "memory.pressure",
                    "memory.swap.current", "cpu.stat", "cpu.pressure", "pids.current", "pids.events"):
            path = group / key
            if path.is_file():
                scope[key] = path.read_text().strip()
    return {"time": time.time(), "available_kib": mem["MemAvailable"], "swap_free_kib": mem["SwapFree"],
            "pageouts": int(counters["pswpout"]), "load1": os.getloadavg()[0],
            "disk_bytes": shutil.disk_usage(workload.LAB).free,
            "memory_psi": Path("/proc/pressure/memory").read_text().strip(),
            "cpu_psi": Path("/proc/pressure/cpu").read_text().strip(), "client_scope": scope}


def guard(current, baseline):
    full = next(line for line in current["memory_psi"].splitlines() if line.startswith("full "))
    return (current["available_kib"] >= 16 * 1024**2 and current["disk_bytes"] >= 16 * 1024**3
            and current["swap_free_kib"] >= baseline["swap_free_kib"]
            and current["pageouts"] == baseline["pageouts"] and current["load1"] < 24
            and float(re.search(r"avg10=([\d.]+)", full)[1]) < 0.5
            and workload.pid_limit_hits(current["client_scope"]["pids.events"])
            == workload.pid_limit_hits(baseline["client_scope"]["pids.events"]))


def crop(path):
    width, height, rgb = decode(path.read_bytes())
    x, right = round(width * .72), round(width * .99)
    top, bottom = round(height * .05), round(height * .22)
    rows = [rgb[(y * width + x) * 3:(y * width + right) * 3] for y in range(top, bottom)]
    return (width, height), b"".join(rows)


def reference():
    baseline = Path(workload.setting("local", "workReference"))
    if not baseline.is_absolute() or baseline.resolve() != baseline:
        raise ValueError("workReference must be an absolute, direct reference directory")
    receipt = json.loads((baseline / "visible-labels.json").read_text())
    images = {row["label"]: crop(baseline / "frames" / row["file"]) for row in receipt}
    assert len(images) >= 50 and len({shape for shape, _ in images.values()}) == 1
    shape = next(iter(images.values()))[0]
    # Keep only pixels where the already OCR-labelled reference frames differ.
    # Equality at these pixels identifies the label independently of work state.
    samples = [pixels for _, pixels in images.values()]
    mask = [i for i, pixel in enumerate(samples[0]) if any(other[i] != pixel for other in samples[1:])]
    assert mask
    signatures = {label: bytes(pixels[i] for i in mask) for label, (_, pixels) in images.items()}
    assert len(set(signatures.values())) == len(signatures)
    return shape, mask, signatures


def verify_parked_smoke(output):
    def read(name):
        return [json.loads(line) for line in (output / name).read_text().splitlines()]

    result = json.loads((output / "result.json").read_text())
    actors = {1, 2}
    assert result["residency_mode"] == "parked" and result["early_probe_enabled"]
    assert not result["errors"] and not any(result["leftovers"].values()) and not result["local_scopes"]
    cohort, = [row["states"] for row in read("residency.jsonl") if row.get("phase") == "barrier-input"]
    before = {row["actor"]: row for row in cohort}
    assert len(cohort) == 2 and set(before) == actors
    assert all(row["kind"] == "parked" and not row["generation"] for row in cohort)
    png = result["barrier_png"]
    assert result["barrier_overlap"]["peak_cli"] == 2 and len(png["verified"]) == 2
    assert {row["actor"] for row in png["verified"]} == actors
    assert not any(png[key] for key in ("failed", "unfinished", "unverified"))
    assert set(result["post_state"]) == {"post-wave", "eight-second", "after-quiet-pause"}
    for rows in result["post_state"].values():
        assert len(rows) == 2 and {row["actor"] for row in rows} == actors
        for row in rows:
            assert not row["findings"] and row["revision"] == before[row["actor"]]["revision"] + 1
            assert row["selection"] == [3, 12, "backward"]
    for row in result["post_state"]["eight-second"]:
        assert row["kind"] == "active" and row["state_source"] == "current-dom" and row["checked"] == "current"
        assert row["focused"] is True and row["generation"] and row["probe_cpu_status"] == "thread"
        assert 8 <= row["seconds_after_cli"] <= row["seconds_after_cli_end"] <= 10


def check_scope(group):
    limits = {"memory.high": 2 * 1024**3, "memory.max": 3 * 1024**3,
              "memory.swap.max": 0, "pids.max": 384}
    if (not group.name.startswith("nsh-work50-bb-")
            or any((group / key).read_text().strip() != str(limit) for key, limit in limits.items())):
        raise ValueError("require a dedicated BB scope with 2 GiB high, 3 GiB max, no swap and TasksMax=384")
    quota, period = map(int, (group / "cpu.max").read_text().split())
    if period <= 0 or quota != 12 * period:
        raise ValueError("require CPUQuota=1200%")


def scoped_reference(group):
    check_scope(group)
    return reference()


def main():
    global decode
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--approved-window", action="store_true")
    parser.add_argument("--smoke", action="store_true", help="exercise the complete harness with two versions")
    parser.add_argument("--parked-smoke-proof", type=Path, help="completed bound parked smoke evidence directory")
    parser.add_argument("--no-early-probe", action="store_true")
    parser.add_argument("--early-status", choices=("subprocess", "bound"), default="bound")
    parser.add_argument("--lab-root", type=Path, required=True)
    parser.add_argument("--expected-engine", required=True)
    parser.add_argument("--residency", choices=("active", "frozen", "parked", "mixed"))
    parser.add_argument("--frozen-park-seconds", type=int, default=900)
    parser.add_argument("output", nargs="?", type=Path)
    args = parser.parse_args()
    if not __debug__:
        parser.error("run with Python assertions enabled")
    main_root = Path(workload.setting("local", "root"))
    root = args.lab_root
    if sys.platform != "linux" or root != main_root or root != workload.LAB or root.resolve() != root:
        parser.error("use an approved exact BB lab root")
    if not re.fullmatch(r"[a-f0-9]{64}", args.expected_engine):
        parser.error("supply the reviewed full private runtime fingerprint")
    integration = root / "integration"
    for relative in ("lab", "live/lab", "live/shared.py", "live/host.mjs", "live/lease_client.py",
                     "integration/compose.py", "integration/front.py", "integration/work.py", "integration/work_adapter.py",
                     "integration/cleanup.py", "integration/ssh_session.py", "integration/frame_delta.py"):
        path = root / relative
        if not path.is_file() or path.resolve() != path:
            parser.error(f"missing or redirected private path: {path}")
    for relative in ("integration", "integration/workspaces", "integration/clients", "live/host"):
        path = root / relative
        if path.resolve() != path:
            parser.error(f"redirected private directory: {path}")
    sys.path.insert(0, str(integration))
    from frame_delta import decode
    from front import in_bb
    from compose import LAB

    if LAB != root or not in_bb():
        parser.error("integration must resolve locally to the selected root")
    workload.LAB = root
    if args.output is not None:
        if args.output.resolve().parent != root / "handoff" or args.output.absolute() != args.output.resolve():
            parser.error("use a fresh evidence directory directly under the selected handoff")
    lease_client = None
    if args.early_status == "bound" and not args.no_early_probe:
        spec = importlib.util.spec_from_file_location("private_lease_client", root / "live/lease_client.py")
        lease_client = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(lease_client)
    try:
        relative = Path(Path("/proc/self/cgroup").read_text().strip().split("::", 1)[1]).relative_to("/")
        shape, mask, signatures = scoped_reference(Path("/sys/fs/cgroup") / relative)
    except (OSError, IndexError, ValueError) as error:
        parser.error(f"invalid BB client scope or references: {error}")
    workload.remote = local
    workload.sample = resources
    workload.guard = guard
    engine = workload.engine()
    workload.verify_engine(engine)
    if (engine["protocol"] != "preflight-v1" or engine["deployment"] != args.expected_engine
            or engine["root"] != str(root / "live") or engine["resident"] is not None):
        parser.error("expected an empty host on the exact reviewed engine")
    if (root / "live/host/service.sock").exists():
        parser.error("private host socket remains")
    current = resources()
    print(json.dumps({"references": len(signatures), "shape": shape, "mask_bytes": len(mask),
                      "engine": engine["deployment"], "resources": current, "host": workload.host()},
                     sort_keys=True), flush=True)
    if not args.approved_window:
        return
    if args.no_early_probe or args.early_status != "bound":
        parser.error("use the same bound early status for both comparison arms")
    if args.smoke:
        if args.residency != "parked":
            parser.error("the required smoke is --smoke --residency parked --early-status bound")
        workload.COUNT = 2
    else:
        evidence = args.parked_smoke_proof
        if evidence is None or evidence.resolve().parent != root / "handoff":
            parser.error("supply --parked-smoke-proof from the completed private two-author smoke")
        evidence = evidence.resolve()
        verify_parked_smoke(evidence)
        engines = [json.loads(line) for line in (evidence / "engine.jsonl").read_text().splitlines()]
        assert engines and all(row["deployment"] == args.expected_engine and row["root"] == str(root / "live")
                               for row in engines)
    if args.residency is None:
        parser.error("select --residency active, frozen, parked, or mixed")
    if args.residency in ("active", "frozen"):
        help_text = subprocess.check_output([workload.LAB / "lab", "work", "start", "--help"], text=True)
        if "--park-seconds" not in help_text:
            parser.error("active and frozen modes need ordinary lab work start --park-seconds")
    if not 180 <= args.frozen_park_seconds <= 14400:
        parser.error("--frozen-park-seconds must be between 180 and 14400 seconds")
    if not args.output or not re.fullmatch(r"work-50-bb-[a-z0-9-]{8,}", args.output.name):
        parser.error("choose a fresh work-50-bb-<unique-token> evidence directory")
    # Ordinary work uses front.in_bb(). Block any regressions to SSH explicitly.
    labels = sorted(signatures)[:50]

    def label(actor, phase):
        return labels[(actor - 1 + (17 if phase == 3 else 0)) % 50]

    def verify(frames, rows):
        verified = []
        failed = []
        for row in rows:
            path = frames / row["file"]
            try:
                actual_shape, pixels = crop(path)
                if (actual_shape != shape or bytes(pixels[i] for i in mask) != signatures[row["label"]]
                        or hashlib.sha256(path.read_bytes()).hexdigest() != row["sha256"]):
                    raise ValueError("pixels, frame geometry or SHA-256 do not match")
                verified.append(row)
            except (OSError, ValueError) as error:
                failed.append({**row, "error": str(error)})
        (frames.parent / "verified-pixels.json").write_text(json.dumps({"verified": verified, "failed": failed},
                                                                      indent=2) + "\n")
        return verified

    import tempfile

    with tempfile.TemporaryDirectory(prefix="nsh-no-self-ssh-") as folder:
        blocker = Path(folder) / "ssh"
        marker = Path(folder) / "attempt"
        blocker.write_text(f"#!/bin/sh\n: > {shlex.quote(str(marker))}\nexit 97\n")
        blocker.chmod(0o700)
        os.environ["PATH"] = folder + os.pathsep + os.environ["PATH"]
        try:
            workload.run(args.output.resolve(), barrier_workers=workload.COUNT, labels=label, frame_check=verify,
                         time_args=("/usr/bin/time", "-f", "work_peak_rss_kib=%M\nupdate_cpu=%U,%S"), residency=args.residency,
                         frozen_park_seconds=args.frozen_park_seconds,
                         early_probe=not args.no_early_probe, lease_client=lease_client)
        finally:
            if marker.exists():
                raise RuntimeError("BB work attempted to SSH")
    if args.smoke:
        verify_parked_smoke(args.output)


if __name__ == "__main__":
    main()
