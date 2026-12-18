"""Exercise both launchers without starting a browser, server or SSH."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

lab = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve() / "another installation"
    (root / "integration").mkdir(parents=True)
    shutil.copy(lab / "integration/receipts.py", root / "integration")
    (root / "integration/machine.py").write_text("raise SystemExit(2)\n")
    (root / "bin").mkdir()
    uname = root / "bin/uname"
    uname.write_text("#!/bin/sh\necho Linux\n")
    uname.chmod(0o700)
    for area in ("replay", "gallery"):
        adapter = root / area
        adapter.mkdir()
        shutil.copy(lab / area / "lab", adapter)
        if area == "gallery":
            shutil.copytree(lab / area / "src", adapter / "src", ignore=shutil.ignore_patterns("*.*js", "*.tsx"))
        run = root / "runs" / area
        run.mkdir(parents=True)
        manifest = run / "verified-manifest.json"
        manifest.write_bytes(b"{}")
        env = dict(PATH=str(root / "bin") + os.pathsep + os.environ["PATH"], NSH_LAB_RUN=str(run),
                   NSH_LAB_SOURCE=str(root), NSH_LAB_VERIFIED_MANIFEST=str(manifest),
                   NSH_LAB_CANDIDATE=hashlib.sha256(b"{}").hexdigest())
        files = [run / "coverage.json", run / "failure-id"]
        for file in files:
            file.write_bytes(b"previous")
        with (run / "output.log").open("wb") as log:
            def invoke(command, cwd, **extra):
                return subprocess.run([adapter / "lab", command], env={**env, **extra}, cwd=cwd,
                                      stdout=log, stderr=subprocess.STDOUT).returncode
            assert invoke("--help", run) == 0
            assert invoke("unknown", run) == 2
            assert invoke("check", root) == 2
            assert invoke("browser" if area == "replay" else "capture", run) == 2
            assert invoke("check", run, NSH_LAB_CANDIDATE="0" * 64) == 2
            link = root / ("alias-" + area)
            link.symlink_to(run)
            assert invoke("check", run, NSH_LAB_RUN=str(link)) == 2
            assert all(file.read_bytes() == b"previous" for file in files)
            assert invoke("check", run) == 2
            # A matching cwd and output descriptor cannot authorize an attempt.
            assert all(file.read_bytes() == b"previous" for file in files)
        print(area, "preserved foreign receipts without a compose grant")
