"""Exercise native receipt ownership in a temporary POSIX lab without linking."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch


def minimization(tmp, native, store, config):
    import compose
    original = (native / "native.py").read_bytes()
    # Substitute only the scene: exercise the actual launcher and ownership checks.
    (native / "native.py").write_text("""
import os
from pathlib import Path
from paths import evidence
source = Path(os.environ["NSH_LAB_SOURCE"])
out = evidence(source)
if out.name == "check":
    for name in ("failure-id", "coverage.json"):
        (out / name).write_text("preserve")
    saved = source.with_name("saved")
    source.rename(saved)
    try:
        source.mkdir()
        try:
            evidence(source)
        except (OSError, ValueError):
            pass
        else:
            raise AssertionError("accepted a replaced source")
        source.rmdir()
    finally:
        saved.rename(source)
    for name in ("failure-id", "coverage.json"):
        marker = out / name
        assert marker.read_text() == "preserve"
        marker.unlink()
if (source / "sample").read_text() == "changed":
    (out / "failure-id").write_text("sample-mismatch")
    raise SystemExit(1)
""")
    db = compose.Store(store)
    db.initialize()
    source = tmp / ("sample-" + store.parent.name)
    source.mkdir()
    (source / "sample").write_text("original")
    db.register_base("sample", source)
    (source / "sample").write_text("changed")
    with db.lock():
        db.edit("tester", source, ["sample"])
    args = SimpleNamespace(authors=["tester"], check=[("native", str(native / "lab"))],
                           thin=False, timeout=15, minimize=2, promote=False)
    with patch.dict(os.environ, dict(PATH="/usr/bin:/bin", NSH_LAB_CONFIG=str(config)), clear=True):
        report, code = compose.preview(db, args)
    (native / "native.py").write_bytes(original)
    run = Path(report["run"])
    assert code == 1 and report.get("minimization", {}).get("classification") == "single-author-failure", (
        report, [p.read_text() for p in run.rglob("output.log")])
    assert not list(run.rglob("active-check.json"))
    for trial in (run / "minimization/000", tmp / ("foreign-" + store.parent.name)):
        out = trial / "check"
        out.mkdir(parents=True, exist_ok=True)
        (trial / "source").mkdir()
        manifest = out / "verified-manifest.json"
        if not manifest.exists():
            manifest.write_bytes(b"{}")
        env = dict(PATH="/usr/bin:/bin", NSH_LAB_CONFIG=str(config), NSH_LAB_RUN=str(out),
                   NSH_LAB_SOURCE=str(trial / "source"), NSH_LAB_CANDIDATE=hashlib.sha256(manifest.read_bytes()).hexdigest(),
                   NSH_LAB_VERIFIED_MANIFEST=str(manifest))
        markers = [out / name for name in ("coverage.json", "failure-id")]
        for marker in markers:
            marker.write_text("preserve")
        with (out / "output.log").open("wb") as log:
            proc = subprocess.run([native / "lab", "scene"], env=env, cwd=out, stdout=log, stderr=subprocess.PIPE)
        assert proc.returncode == 2 and all(p.read_text() == "preserve" for p in markers), proc.stderr


def guard_failure(native, env):
    (native / "bench.py").write_text("from paths import root\ndef guard(initial=False):\n    raise RuntimeError('pressure')\n")
    result = subprocess.run([sys.executable, "-EsB", native / "guard.py"], env=env, capture_output=True)
    assert result.returncode == 2 and b"pressure" in result.stderr, result
    for status, expected in [(1, 2), (2, 2), (42, 1)]:
        shell = f'systemd-run() {{ return {status}; }}; set -- build; source "$0"'
        result = subprocess.run(["/bin/bash", "-c", shell, native / "lab"], env=env, capture_output=True)
        assert result.returncode == expected, result
    assert (Path(env["NSH_LAB_RUN"]) / "failure-id").read_text() == "preserve"


def check(tmp):
    lab = tmp / "lab"
    here = Path(__file__).resolve().parent
    integration = lab / "integration"
    integration.mkdir(parents=True)
    sys.path.insert(0, str(integration))
    for name in ("machine.py", "receipts.py", "compose.py", "native_coverage.py"):
        shutil.copy2(here.parent / "integration" / name, integration)
    native = lab / "native"
    native.mkdir()
    for name in ("paths.py", "ready.py", "graph.py", "native.py", "guard.py", "lab"):
        shutil.copy2(here / name, native)
    fields = dict(root=str(lab), base=str(tmp / "base"), proof=str(tmp / "proof"), nativeState=str(tmp / "state"))
    config = tmp / "machine.json"
    config.write_text(json.dumps(dict(local="native", machines=dict(native=fields))))
    key = hashlib.sha256(b"{}").hexdigest()
    env = dict(PATH="/usr/bin:/bin", NSH_LAB_CONFIG=str(config), NSH_LAB_CANDIDATE=key)

    for rel in ("state", "workspaces/private", "groups/test/store"):
        store = integration / rel
        source = store / "candidates" / key
        source.mkdir(parents=True)
        if rel.startswith("groups"):
            (store.parent / "policy.json").write_text("{}")
        preview = store / "runs" / ("a" * 32)
        run = preview / "adapters/native"
        run.mkdir(parents=True)
        manifest = preview / "verified-manifest.json"
        manifest.write_bytes(b"{}")
        record = dict(run=str(preview), run_id=preview.name, candidate=key, source=str(source), status="pass")
        result = preview / "result.json"
        result.write_text(json.dumps(record))
        bound = dict(env, NSH_LAB_RUN=str(run), NSH_LAB_SOURCE=str(source), NSH_LAB_VERIFIED_MANIFEST=str(manifest))
        markers = [run / name for name in ("coverage.json", "failure-id")]
        for marker in markers:
            marker.write_text("preserve")

        def invoke(command, variables=bound, success=False, **kwargs):
            proc = subprocess.run(command, env=variables, stderr=subprocess.PIPE, **kwargs)
            assert (proc.returncode == 0) == success, proc.stderr
            assert all(marker.read_text() == "preserve" for marker in markers)

        check_paths = [sys.executable, "-EsB", native / "paths.py", "check"]
        invoke(check_paths, success=True)
        invoke([native / "lab", "--help"], success=True, stdout=subprocess.DEVNULL)
        invoke([native / "lab", "scene"], dict(bound, NSH_LAB_CANDIDATE="0" * 64))
        result.write_text(json.dumps(dict(record, source=str(lab))))
        invoke([native / "lab", "scene"])
        result.write_text(json.dumps(record))
        os.link(manifest, preview / "alias")
        invoke(check_paths)
        (preview / "alias").unlink()
        markers[0].rename(preview / "original")
        markers[0].symlink_to(preview / "original")
        invoke([native / "lab", "scene"])
        assert markers[0].is_symlink()
        markers[0].unlink()
        (preview / "original").rename(markers[0])
        pending = store / "candidates" / (".pending-" + preview.name + "-1")
        pending.mkdir()
        direct = preview / "native"
        direct.mkdir()
        shutil.copyfile(manifest, direct / manifest.name)
        check_env = dict(bound, NSH_LAB_RUN=str(direct), NSH_LAB_SOURCE=str(pending),
                         NSH_LAB_VERIFIED_MANIFEST=str(direct / manifest.name))
        with (direct / "output.log").open("wb") as log:
            invoke(check_paths, check_env, cwd=direct, stdout=log)
            invoke(check_paths, check_env, cwd=tmp, stdout=log)
            invoke(check_paths, check_env, cwd=direct, stdout=subprocess.DEVNULL)
        guard_failure(native, bound)
        minimization(tmp, native, store, config)
        print(rel, "preview, guard, direct validator and minimization passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        check(Path(tmp).resolve())
