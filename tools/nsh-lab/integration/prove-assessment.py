#!/usr/bin/env python3
"""Reject fabricated assessment lists and replayed or modified signed receipts."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile
from unittest.mock import patch

import attestation
from assess import begin, finish
from compose import LAB, atomic_write, encoded, remove_tree


def denied(operation, expected):
    from compose import LabError
    try:
        operation()
    except LabError as error:
        assert expected in str(error), str(error)
        return str(error)
    raise AssertionError("accepted a false check receipt")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    root = Path(tempfile.mkdtemp(prefix=".assessment-proof-", dir=args.receipt.parent.resolve()))
    results = {}
    try:
        expected = root / "base"
        changes = root / "edit"
        expected.mkdir()
        changes.mkdir()
        (expected / "file").write_text("before\n")
        (changes / "file").write_text("after\n")
        store = root / "store"
        lab = [LAB / "lab", "--store", store]
        subprocess.run([*lab, "base", "private", expected], check=True, capture_output=True)
        subprocess.run([*lab, "edit", "alice", changes, "file"], check=True, capture_output=True)
        preview = json.loads(subprocess.check_output([*lab, "preview", "--thin", "alice"]))
        run, candidate = preview["run"], preview["candidate"]

        def claim(plan, area):
            return {"name": area, "attempt": plan["attempt"], "preview_run": Path(run).name,
                    "candidate": candidate, "code": 0, "error": None,
                    "coverage": {"state": "declared", "scope": "private test scope", "paths": ["file"]}}

        plan = begin(run, ["live"])
        arbitrary = claim(plan, "live")
        results["forged_list"] = denied(lambda: finish(run, plan["attempt"], [arbitrary]), "only signed")
        result, code = finish(run, plan["attempt"], {})
        assert code == 2 and result["checks"][0]["error"] == "no completed proof receipt"
        assert not (store / "last-good.json").exists()
        results["absent_local_probe"] = result["status"]

        signing = root / "probe-identity"
        signing.mkdir()
        public = root / "trusted-probes"
        public.mkdir()
        private = signing / "ed25519"
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", private], check=True, capture_output=True)
        public_key = private.with_suffix(".pub").read_text().split()
        atomic_write(public / "replay.signers", f"replay {public_key[0]} {public_key[1]}\n".encode())
        with patch.object(attestation, "config_path", return_value=root / "machine.json"):
            plan = begin(run, ["replay"])
            envelope = attestation.sign("replay", claim(plan, "replay"))
            good, code = finish(run, plan["attempt"], {"replay": envelope})
            assert code == 0 and good["promoted"]
            pointer = (store / "last-good.json").read_bytes()
            next_plan = begin(run, ["replay"])
            results["replayed_signature"] = denied(lambda: finish(run, next_plan["attempt"], {"replay": envelope}),
                                                    "different run, attempt, or candidate")
            envelope["receipt"]["attempt"] = next_plan["attempt"]
            results["changed_signed_receipt"] = denied(lambda: finish(run, next_plan["attempt"], {"replay": envelope}),
                                                        "did not come from its proof VM")
            assert (store / "last-good.json").read_bytes() == pointer
        results["real_signature_promoted"] = True
    finally:
        args.receipt.write_text(json.dumps(results, indent=2, sort_keys=True) + "\n")
        remove_tree(root)
    print(json.dumps(results, sort_keys=True))


if __name__ == "__main__":
    main()
