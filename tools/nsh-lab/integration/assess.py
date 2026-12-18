"""Run named checks in separate labs and assess their declared coverage."""

from pathlib import Path
import socket
import time
import uuid

from bridge import hex_id
from attestation import REMOTE, verify
from compose import (
    LabError, Store, atomic_write, check_source, encoded, preview_context, read_json, read_preview,
    run_check, state_of,
)


AREAS = {"live", "gallery", "replay", "native"}


def begin(run_path, requested):
    run, preview, _, manifest = read_preview(run_path, materialize_source=False)
    if not requested or len(set(requested)) != len(requested) or not set(requested) <= AREAS:
        raise LabError("select distinct checks from live, gallery, replay, and native")
    store = Store(run.parent.parent)
    request = uuid.uuid4().hex
    evidence = run / "assessments" / request
    _, changes = preview_context(run, preview, manifest)
    heads = preview.get("selected_heads", preview["authors"])
    plan = {"schema": 1, "attempt": request, "requested": requested, "candidate": preview["candidate"],
            "run": str(run), "heads": heads, "changed_paths": changes, "expires_at": time.time() + 21600}
    with store.lock():
        if any(store.delta(author)[0] != revision for author, revision in heads.items()):
            raise LabError("this preview's author revisions changed; preview again or select explicit revision digests")
        evidence.mkdir(parents=True)
        atomic_write(evidence / "plan.json", encoded(plan))
        if changes:
            atomic_write(store.root / "preview-ticket", (request + "\n").encode())
    return plan


def probe(area, executable, source, base, candidate, preview_run, request, timeout, manifest, base_source, changes, parent):
    if area not in AREAS or not 1 <= timeout <= 3600:
        raise LabError("invalid shared check area or timeout")
    evidence = parent / hex_id(request, 32) / area
    evidence.parent.mkdir(parents=True, exist_ok=True)
    verdict = run_check((area, str(executable)), source, evidence, base, candidate, timeout,
                        manifest, base_source, changes)
    check_source(verdict, source, manifest)
    verdict.update({"attempt": request, "candidate": candidate, "preview_run": hex_id(preview_run, 32),
                    "machine": socket.gethostname(),
                    "run": str(evidence)})
    atomic_write(evidence / "result.json", encoded(verdict))
    return verdict


def local_probe(run_path, area, request, timeout):
    run, report, source, manifest = read_preview(run_path)
    plan = read_json(run / "assessments" / hex_id(request, 32) / "plan.json")
    if area not in ("live", "native") or area not in plan["requested"] or plan["candidate"] != report["candidate"]:
        raise LabError("check is not part of the requested assessment")
    base_source, changes = preview_context(run, report, manifest)
    executable = Path(__file__).resolve().parents[1] / area / "lab"
    return probe(area, executable, source, report["base"], report["candidate"], run.name, request, timeout,
                 manifest, base_source, changes, run / "assessments")


def finish(run_path, request, remote):
    run, preview, source, _ = read_preview(run_path, materialize_source=False)
    store = Store(run.parent.parent)
    evidence = run / "assessments" / hex_id(request, 32)
    plan = read_json(evidence / "plan.json")
    if not isinstance(remote, dict) or not set(remote) <= (set(plan["requested"]) & REMOTE):
        raise LabError("only signed receipts from the requested proof VMs can be submitted")
    checks = []
    for area in plan["requested"]:
        if area in REMOTE:
            check = verify(area, remote[area]) if area in remote else None
        else:
            receipt = evidence / area / "result.json"
            check = read_json(receipt) if receipt.is_file() and not receipt.is_symlink() else None
        if check is None:
            check = {"name": area, "code": 2, "error": "no completed proof receipt",
                     "coverage": {"state": "unreported", "scope": area, "paths": []}}
        elif (check["name"] != area or check["preview_run"] != run.name
              or check["candidate"] != preview["candidate"] or check["attempt"] != request):
            raise LabError(f"the {area} proof receipt is for a different run, attempt, or candidate")
        checks.append(check)
    declared = [check["coverage"] for check in checks
                if state_of(check) == "pass" and check["coverage"]["state"] == "declared"]
    covered = {path for claim in declared for path in claim["paths"]}
    changes = set(plan["changed_paths"])
    verdict = {**preview, "assessment": str(evidence), "checks": checks,
               "verified_paths": sorted(changes & covered), "unverified_paths": sorted(changes - covered),
               "promoted": False, "source": str(source)}
    states = {state_of(check) for check in checks}
    if "setup-error" in states:
        verdict["status"], code = "setup-error", 2
    elif "fail" in states:
        verdict["status"], code = "fail", 1
    elif verdict["unverified_paths"] or not declared:
        verdict["status"], code = "unchecked", 0
    else:
        verdict["status"], code = "pass", 0
    with store.lock():
        final = evidence / "result.json"
        if final.exists():
            raise LabError("this assessment is already complete")
        if verdict["status"] == "pass" and changes:
            ticket = (store.root / "preview-ticket").read_text().strip()
            stale = ticket != request or any(store.delta(author)[0] != revision for author, revision in plan["heads"].items())
            if stale:
                verdict["status"], code = "stale", 2
                verdict["error"] = "a newer checked preview or author revision superseded this assessment"
            else:
                verdict["promoted"] = True
        atomic_write(final, encoded(verdict))
        if verdict["promoted"]:
            atomic_write(store.root / "last-good.json", encoded(verdict))
    return verdict, code
