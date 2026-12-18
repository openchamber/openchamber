"""Install a disposable Linux stand and test a real edit against an ordinary build."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--inputs", required=True, type=Path)
parser.add_argument("--sha256", required=True)
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--case", choices=("trial", "browser-case", "native-input", "thaw"), default="trial")
args = parser.parse_args()
if (not sys.platform.startswith("linux") or os.getuid() == 0 or not __debug__
        or not re.fullmatch("[a-f0-9]{64}", args.sha256)):
    parser.error("Use an unprivileged Linux worker with assertions enabled and a trusted proof digest")
for folder in (args.inputs, args.output):
    if not folder.is_absolute() or folder.resolve() != folder or folder.is_relative_to(root):
        parser.error("Choose direct, absolute input and output paths outside the distribution")
if args.output.is_relative_to(args.inputs):
    parser.error("Keep receipts outside the input kit")
os.umask(0o077)
args.output.mkdir()
with tempfile.TemporaryDirectory(prefix="lab's 100% ", dir=args.output.parent) as scratch:
    temp = Path(scratch)
    lab = temp / "lab"
    config = temp / "machine.json"
    config.write_text(json.dumps({"local": "bb", "machines": {"bb": dict(
        root=str(lab), base=str(temp / "base"), proof=str(temp / "proof"), proofSha256=args.sha256)}}))
    env = dict(PATH="/usr/bin:/bin", HOME=str(temp), NSH_LAB_CONFIG=str(config), LANG="C.UTF-8",
               PYTHONDONTWRITEBYTECODE="1")

    def run(*command, cwd=lab):
        subprocess.run(command, cwd=cwd, env=env, check=True)

    py = sys.executable
    run(py, "-B", "deploy.py", "install", "--module", "live", cwd=root)
    run(py, "-B", "live/check-boundary.py", "--linux")
    run(py, "-B", "bootstrap/bootstrap.py", "install-live", "--inputs", args.inputs)
    fixture = lab / "bootstrap/fixture/fixture-conversations.mjs"
    installed = temp / "proof/inputs/seal-chat/proofs-ad80162f/main13b/fixture-conversations.mjs"
    run("sha256sum", fixture, installed)
    assert fixture.read_bytes() == installed.read_bytes()
    for scope in ("verify-node", "verify-live"):
        run(py, "-B", "bootstrap/bootstrap.py", scope)
    run("./lab", "live", "preflight")
    live = lab / "live"
    try:
        if args.case == "trial":
            run("./lab", "live", "trial", "--scenario", "live/sidebar.json")
            trial, = (live / "runs").glob("*/trial.json")
            record = json.loads(trial.read_bytes())
            assert record["revision"]["mode"] == "hot" and record["pixels"]["regionDifferent"] == 0
            assert record["visible"]["text"] == "Sources in use"
        else:
            # Overlay only the disposable copy's diagnostic entry point.
            with tempfile.TemporaryDirectory(dir=lab, prefix="case-") as stage:
                entry = Path(stage)
                for file in live.iterdir():
                    if file.is_file():
                        shutil.copy2(file, entry)
                shutil.copytree(live / "checks", entry / "checks")
                for name in ("probe.mjs", "typing.mjs"):
                    shutil.copy2(live / "checks" / name, entry)
                shutil.copyfile(live / "checks" / (args.case + ".mjs"), entry / "run.mjs")
                env["NSH_LAB_RUN"] = str(live / "runs" / args.case)
                run(entry / "isolate")
        run(py, "-B", "deploy.py", "verify", "--module", "live")
        assert not list(live.glob("scratch.*"))
    finally:
        shutil.copytree(live / "runs", args.output / "runs", symlinks=True)
