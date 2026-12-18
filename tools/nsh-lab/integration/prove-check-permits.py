"""Run real compose checks in a private lab with inert rendering."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch


def exercise(tmp):
    lab = tmp / "lab"
    root = Path(__file__).resolve().parents[1]
    for name in ("integration/compose.py", "integration/receipts.py", "integration/machine.py",
                 "integration/native_coverage.py", "native/scopes.json", "live/lab",
                 "live/sidebar.sh", "live/sidebar.json", "gallery/src/controls.py"):
        (lab / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(root / name, lab / name)
    sys.path.insert(0, str(lab / "integration"))
    import compose
    import receipts

    base = tmp / "base"
    base.mkdir()
    (base / "README.md").write_text("sample")
    node = tmp / "proof/tools/usr/bin/node"
    node.parent.mkdir(parents=True)
    node.touch()
    config = tmp / "machine.json"
    fields = dict(root=str(lab), base=str(base), proof=str(tmp / "proof"))
    config.write_text(json.dumps(dict(local="bb", machines=dict(bb=fields))))
    os.environ.update(PATH="/usr/bin:/bin", NSH_LAB_CONFIG=str(config), PYTHONDONTWRITEBYTECODE="1")
    gallery = lab / "gallery"
    (gallery / "evidence").mkdir()
    adapter = gallery / "lab"
    adapter.write_text("""#!/bin/bash
set -eu
claim(){ python3 -B "$(dirname "$0")/../integration/receipts.py" "$1"; }
echo preserve >failure-id
if claim replay; then exit 3; fi
other="$(cd ../.. && pwd -P)/dock-xxxxxxxx/run"
mkdir -p "$other"
cp active-check.json verified-manifest.json failure-id "$other/"
if (cd "$other" && NSH_LAB_RUN="$other" NSH_LAB_VERIFIED_MANIFEST="$other/verified-manifest.json" claim gallery >output.log); then exit 4; fi
test "$(cat "$other/failure-id")" = preserve
test "$(cat failure-id)" = preserve
claim gallery
test ! -f failure-id
echo dock-open >failure-id
exit 1
""")
    adapter.chmod(0o700)
    dock = base / "packages/nsh/src/ui/form-dock.tsx"
    dock.parent.mkdir(parents=True)
    dock.write_text('t("chat.questionCard.next")')
    subprocess.run([sys.executable, "-B", gallery / "src/controls.py", "dock"], check=True)
    output = Path(json.loads((gallery / "evidence/controls/dock.json").read_bytes())["output"]).parent
    assert not (output / "active-check.json").exists()
    assert (output / "failure-id").read_text().strip() == "dock-open"
    spec = json.loads((lab / "live/sidebar.json").read_bytes())
    target = base / spec["path"]
    target.write_text(spec["replace"][0])
    (lab / "live/isolate").write_text("""
set -eu
test "$1" = custom
cp active-check.json saved.json
if grep -q 'Sources in use' "$NSH_LAB_SOURCE/packages/nsh/src/ui/work-status-context-section.tsx"; then
    echo mismatch >scenario-failed
    exit 1
fi
touch scenario-passed
""")

    def preview(layout):
        store = compose.Store(lab / "integration" / layout)
        store.initialize()
        if layout.startswith("groups"):
            (store.root.parent / "policy.json").write_text("{}")
        store.register_base("sample", base)
        author = tmp / layout.replace("/", "-")
        (author / spec["path"]).parent.mkdir(parents=True)
        (author / spec["path"]).write_text(spec["replace"][1])
        with store.lock():
            store.edit("tester", author, [spec["path"]])
        args = SimpleNamespace(authors=["tester"], check=[("sidebar", str(lab / "live/sidebar.sh"))],
                               thin=False, timeout=15, minimize=2, promote=False)
        result, status = compose.preview(store, args)
        run = Path(result["run"])
        assert status == 1 and result.get("minimization", {}).get("classification") == "single-author-failure", (
            result, [p.read_text() for p in run.rglob("output.log")])
        assert not list(run.rglob("active-check.json"))
        assert (run / "minimization/000/check/scenario-passed").exists()
        return run

    with ThreadPoolExecutor(max_workers=3) as pool:
        runs = list(pool.map(preview, ("state", "workspaces/private", "groups/test/store")))
    run = runs[0]
    out = run / "minimization/000/check"
    source = out.parent / "source"
    source.mkdir()
    key = compose.digest((out / "verified-manifest.json").read_bytes())
    env = dict(os.environ, NSH_LAB_RUN=str(out), NSH_LAB_SOURCE=str(source),
               NSH_LAB_CANDIDATE=key, NSH_LAB_VERIFIED_MANIFEST=str(out / "verified-manifest.json"))
    marker = out / "coverage.json"
    marker.write_text("preserve")
    permit = out / "active-check.json"
    with (out / "output.log").open("ab") as log:
        def refused(area="live"):
            result = subprocess.run([sys.executable, "-B", receipts.__file__, area], env=env,
                                    stdout=log, stderr=subprocess.PIPE, cwd=out)
            assert result.returncode == 2 and marker.read_text() == "preserve", result

        permit.write_bytes((out / "saved.json").read_bytes())
        refused()
        permit.unlink()
        for error in (RuntimeError, KeyboardInterrupt):
            try:
                with receipts.authorize("live", source, out, key, log.fileno()):
                    refused("gallery")
                    selection = run / "selection.json"
                    original = selection.read_bytes()
                    for change in (dict(pid=os.getppid()), dict(process="reused"), {}):
                        compose.atomic_write(selection, compose.encoded({**json.loads(original), **change}))
                        refused()
                    compose.atomic_write(selection, original)
                    raise error
            except error:
                pass
            assert not permit.exists()
            refused()
        with receipts.authorize("live", source, out, key, log.fileno()):
            saved = out.with_name("moved")
            out.rename(saved)
            try:
                shutil.copytree(saved, out)
                refused()
                shutil.rmtree(out)
            finally:
                saved.rename(out)
            assert marker.read_text() == "preserve"
        with receipts.authorize("live", source, out, key, log.fileno()):
            result = subprocess.run([lab / "live/lab", "validate", "--scenario", tmp / "missing"],
                                    env=env, cwd=out, stdout=log, stderr=subprocess.PIPE)
            assert result.returncode == 2 and not marker.exists(), result
    print("Gallery controls, parallel live minimization, tampering, interruption and retry passed")


with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {}, clear=True):
    exercise(Path(folder).resolve())
