"""Exercise both root commands on BB with SSH blocked for all subprocesses."""

import hashlib
import json
import os
import shlex
from pathlib import Path
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
confirmed_workspace, run_id, candidate, expected_pin = sys.argv[1:]
lab = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(lab / "integration"))
from compose import digest, encoded, remove_tree, scan
from front import in_bb, store_path
from work import private_directory


assert in_bb()
root = Path(tempfile.mkdtemp(prefix=".nsh-local-route-", dir=Path.home()))
workspace = root.name.removeprefix(".")
work = root / "work"
_, owner = private_directory(work)
env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "NSH_LAB_WORKSPACE": workspace}
env.pop("OPENCODE_SESSION_ID", None)
env.pop("NSH_LAB_AUTHOR", None)
commands = root / "bin"
commands.mkdir()
blocked = root / "ssh-attempt"
fake_ssh = commands / "ssh"
fake_ssh.write_text(f'#!/bin/sh\nprintf "unexpected SSH\\n" > {shlex.quote(str(blocked))}\nexit 97\n')
fake_ssh.chmod(0o700)
env["PATH"] = str(commands) + os.pathsep + env["PATH"]
cli = lab / "lab"
work_cli = [cli, "work", "--dir", work]


def call(*args, with_env=None, error=None):
    result = subprocess.run(args, env=with_env or env, capture_output=True, text=True, timeout=120)
    if error:
        assert result.returncode and not result.stdout and error in result.stderr, (args, result)
    else:
        assert result.returncode == 0, (args, result.stderr, result.stdout[:500])
    return result.stdout


out = root / "output"
out.mkdir(mode=0o700)
file = "packages/nsh/src/ui/work-status-context-section.tsx"
try:
    start = json.loads(call(*work_cli, "start", file, "sidebar", "--idle", "240"))
    path = Path(start["edit"])
    marker = 'title={t("chat.workStatus.section.contextBreakdown")}'
    before = path.read_text()
    assert before.count(marker) == 1
    path.write_text(before.replace(marker, 'title="Sources in use"'))
    accepted = json.loads(call(*work_cli, "update"))
    assert accepted["status"] == "ready" and accepted["delta"] and accepted["after"]
    assert json.loads(call(*work_cli, "close"))["status"] == "closed"
    call(*work_cli, "transfer", "0" * 64, error="not the current accepted revision")
    call(cli, "work", "--dir", root / "wrong-owner", "transfer", accepted["delta"],
         error="no accepted revision")
    selector = call(*work_cli, "transfer", accepted["delta"]).strip()
    assert selector == call(*work_cli, "transfer", accepted["delta"]).strip()
    author, delta = selector.split("@")
    preview = json.loads(call(cli, "shared", "preview", selector))
    assert preview["authors"] == {author: delta} and preview["changed_paths"] == [file]
    handoff = [cli, "shared", "handoff"]
    call(*handoff, preview["run_id"], preview["candidate"], "--parent", out,
         error="could not provide the requested handoff")
    assert not list(out.iterdir())
    confirmed_env = {**env, "NSH_LAB_WORKSPACE": confirmed_workspace}
    call(*handoff, run_id, "0" * 64, "--parent", out, with_env=confirmed_env,
         error="could not provide the requested handoff")
    wrong_base = root / "wrong-base"
    wrong_base.mkdir()
    (wrong_base / "file").write_text("not ad80162f")
    call(*handoff, run_id, candidate, "--parent", out, "--base", wrong_base,
         with_env=confirmed_env, error="does not match the confirmed base")
    assert not list(out.iterdir())
    receipt = json.loads(call(*handoff, run_id, candidate, "--parent", out, with_env=confirmed_env))
    source = Path(receipt["source"])
    package = Path(receipt["package"])
    manifest = scan(source, readonly=True)
    assert source.parent.parent == out and not blocked.exists()
    assert receipt["sha256"] == hashlib.sha256(package.read_bytes()).hexdigest() == expected_pin
    assert digest(encoded(manifest)) == receipt["candidate"] == candidate
    assert sum(item[0] in ("f", "x") for item in manifest.values()) == 25284
    assert sum(item[0] == "l" for item in manifest.values()) == 23
    result = {"ssh_attempted": False, "local_work_transfer": True, "local_shared_handoff": True,
              "wrong_owner_and_revision_denied": True, "unconfirmed_and_wrong_base_denied": True,
              "transfer_preview": preview["candidate"], "candidate": candidate, "package_sha256": expected_pin}
finally:
    subprocess.run([*work_cli, "close", "--clean"], env=env, capture_output=True, check=True, timeout=45)
    for path in (lab / store_path(owner), lab / store_path(workspace), root):
        remove_tree(path)
        assert not path.exists()
print(json.dumps({**result, "private_stores_and_unpacked_copy_removed": True}, sort_keys=True))
