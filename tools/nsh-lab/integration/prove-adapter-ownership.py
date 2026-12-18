"""Exercise owned, misdirected and tampered preview evidence without launching adapters."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch

import receipts


def exercise(store, area):
    run = store / "runs" / ("a" * 32)
    out = run / "adapters" / area
    out.mkdir(parents=True)
    manifest = run / "verified-manifest.json"
    manifest.write_bytes(b"{}")
    key = hashlib.sha256(manifest.read_bytes()).hexdigest()
    source = store / "candidates" / key
    source.mkdir(parents=True, exist_ok=True)
    record = dict(run=str(run), run_id=run.name, source=str(source), candidate=key, status="unchecked")
    result = run / "result.json"
    result.write_text(json.dumps(record))
    env = dict(NSH_LAB_RUN=str(out), NSH_LAB_VERIFIED_MANIFEST=str(manifest),
               NSH_LAB_SOURCE=str(source), NSH_LAB_CANDIDATE=key)
    first, last = out / "coverage.json", out / "failure-id"
    foreign = run / "foreign"
    foreign.write_bytes(b"keep")

    def denied(path=out, invalidate=True):
        try:
            receipts.claim(area, path, invalidate=invalidate)
        except (ValueError, OSError, KeyError):
            return
        raise AssertionError(f"Accepted a foreign run: {path}")

    with patch.dict(os.environ, env):
        if area == "native":
            with patch.dict(os.environ, NSH_LAB_CANDIDATE="0" * 64):
                denied(invalidate=False)
        first.write_bytes(b"keep")
        last.symlink_to(foreign)
        denied()
        assert first.read_bytes() == foreign.read_bytes() and last.is_symlink()
        last.unlink()
        os.link(foreign, last)
        denied()
        assert first.read_bytes() == last.read_bytes() == foreign.read_bytes()
        last.unlink()
        last.write_bytes(b"keep")
        for field in ("run", "source", "candidate", "run_id", "status"):
            result.write_text(json.dumps({**record, field: "wrong"}))
            denied()
        result.write_text(json.dumps(record))
        alias = run / f"alias-{area}"
        alias.symlink_to(out)
        denied(alias)
        if store.parent.name == "workspaces":
            owner = run / "work-owner.json"
            owner.write_text(json.dumps({"owner":"other"}))
            denied()
            owner.write_text(json.dumps({"owner":store.name}))
        if store.name == "store":
            policy = store.parent / "policy.json"
            policy.unlink(missing_ok=True)
            denied()
            policy.write_text("{}")
        receipts.claim(area, out, invalidate=False)
        assert first.read_bytes() == last.read_bytes() == b"keep"
        receipts.claim(area, out)
        assert not first.exists() and not last.exists() and foreign.read_bytes() == b"keep"


with tempfile.TemporaryDirectory() as temp:
    integration = Path(temp).resolve() / "integration"
    with patch.object(receipts, "__file__", str(integration / "receipts.py")):
        for area in ("native", "gallery", "replay"):
            for store in ("state", "workspaces/worker", "groups/group/store"):
                exercise(integration / store, area)
print("Verified three adapters across three store layouts")
