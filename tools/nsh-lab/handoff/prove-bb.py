"""Export, verify and unpack a synthetic promoted assessment in a private folder."""

import argparse
import json
from pathlib import Path
import subprocess
import sys

sys.dont_write_bytecode = True
args = argparse.ArgumentParser()
args.add_argument("root", type=Path)
options = args.parse_args()
lab_root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(lab_root / "integration"))

from assess import begin, finish, probe
from compose import read_preview, preview_context


root = options.root.resolve(strict=True)
if any(root.iterdir()):
    args.error("use an empty scratch directory outside the checkout")
base = root / "base"
edit = root / "edit"
base.mkdir()
edit.mkdir()
(base / "message").write_text("before\n")
(base / "obsolete").write_text("remove this fixture\n")
(base / "unchanged").write_text("this stays in the base\n")
(edit / "message").write_text("after\n")
(edit / "added").write_text("#!/bin/sh\nexit 0\n")
(edit / "added").chmod(0o755)
(edit / "alias").symlink_to("message")
store = root / "store"
cli = [sys.executable, lab_root / "integration/compose.py", "--store", store]


def lab(*parts):
    return json.loads(subprocess.check_output([*cli, *parts]))


lab("base", "handoff-fixture", base)
lab("edit", "fixture", edit, "message", "obsolete", "added", "alias")
preview = lab("preview", "--thin", "fixture")
tool = [sys.executable, lab_root / "handoff/handoff.py", "export", "--store", store,
        "--run", preview["run_id"], "--candidate", preview["candidate"]]
rejected = subprocess.run(tool, capture_output=True)
assert rejected.returncode and not rejected.stdout

plan = begin(preview["run"], ["native"])
run, report, source, manifest = read_preview(preview["run"])
base_source, paths = preview_context(run, report, manifest)
executable = root / "check"
executable.write_text("""#!/usr/bin/env python3
import json, os, subprocess
from pathlib import Path
source = Path(os.environ["NSH_LAB_SOURCE"])
assert (source / "message").read_text() == "after\\n"
assert not (source / "obsolete").exists()
assert (source / "alias").is_symlink() and (source / "alias").read_text() == "after\\n"
assert subprocess.run([source / "added"]).returncode == 0
Path(os.environ["NSH_LAB_RUN"], "coverage.json").write_text(json.dumps({
    "schema": 1, "candidate": os.environ["NSH_LAB_CANDIDATE"],
    "scope": "private handoff fixture", "paths": ["message", "obsolete", "alias", "added"]
}))
""")
executable.chmod(0o700)
proof = probe("native", executable, source, report["base"], report["candidate"], run.name, plan["attempt"],
              10, manifest, base_source, paths, run / "assessments")
assert proof["code"] == 0 and proof["error"] is None, proof
verdict, code = finish(run, plan["attempt"], {})
assert code == 0 and verdict["status"] == "pass" and verdict["promoted"]

for index, wrong in [(-3, "0" * 32), (-1, "0" * 64)]:
    wrong_tool = tool.copy()
    wrong_tool[index] = wrong
    denied = subprocess.run(wrong_tool, capture_output=True)
    assert denied.returncode and not denied.stdout
with (root / "delta.json").open("wb") as payload, (root / "delta.sha256").open("wb") as pin:
    subprocess.run(tool, stdout=payload, stderr=pin, check=True)
pin = (root / "delta.sha256").read_text().strip()
verify = [sys.executable, lab_root / "handoff/handoff.py", "verify", root / "delta.json", "--sha256", pin,
          "--base", base]
assert json.loads(subprocess.check_output(verify))["candidate"] == preview["candidate"]
for index, wrong in [(5, "0" * 64), (7, edit)]:
    invalid = verify.copy()
    invalid[index] = wrong
    rejected = subprocess.run(invalid, capture_output=True)
    assert rejected.returncode and not rejected.stdout
verify[2] = "unpack"
parent = root / "output"
parent.mkdir(mode=0o700)
result = json.loads(subprocess.check_output([*verify, "--parent", parent]))
received = Path(result["source"])
assert received.parent.parent == parent and (received / "message").read_text() == "after\n"
assert (received / "alias").is_symlink() and (received / "alias").read_text() == "after\n"
assert not (received / "obsolete").exists() and (received / "added").stat().st_mode & 0o100
assert (base / "message").read_text() == "before\n" and (base / "obsolete").exists()
print(json.dumps({"confirmed": True, "unconfirmed_denied": True, "wrong_run_or_candidate_denied": True,
                  "unpacked": True, "wrong_digest_and_base_denied": True,
                  "run": run.name, "candidate": report["candidate"], "changed": paths}))
