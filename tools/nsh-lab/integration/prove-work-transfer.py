"""Exercise transfer through independent root lab invocations."""

import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys

from machine import setting
from bridge import BB, SSH
from compose import LAB
from work import private_directory


def main(proof):
    directory = proof / "private draft"
    namespace = proof.name.lower()
    assert namespace.startswith("transfer-cli-")
    file = "packages/nsh/src/ui/work-status-context-section.tsx"
    evidence = {}
    author = run = None
    env = {key: value for key, value in os.environ.items()
           if key not in ("NSH_LAB_WORKSPACE", "NSH_LAB_AUTHOR", "OPENCODE_SESSION_ID")}
    lab = LAB / "lab"
    work = ["work", "--dir", directory]

    def call(label, *args, code=0, shared=False, identity=None, json_output=True):
        current_env = dict(env)
        if shared:
            current_env["NSH_LAB_WORKSPACE"] = namespace
        if identity:
            current_env["NSH_LAB_AUTHOR"] = identity
        result = subprocess.run([lab, *args], env=current_env, text=True, capture_output=True, timeout=180)
        evidence[label] = {"exit": result.returncode, "stdout": result.stdout, "stderr": result.stderr}
        assert result.returncode == code, evidence[label]
        return json.loads(result.stdout) if json_output else result.stdout.strip()

    try:
        start = call("start", *work, "start", file, "sidebar")
        path = Path(start["edit"])
        original = path.read_text()
        modified = original.replace('title={t("chat.workStatus.section.contextBreakdown")}',
                                    'title="Accepted transfer proof"')
        assert modified != original
        path.write_text(modified)
        accepted = call("accepted", *work, "update")
        version = accepted["delta"]
        assert accepted["revision"] == 1 and re.fullmatch("[0-9a-f]{64}", version)
        shutil.copy2(accepted["after"], proof / "accepted.png")
        path.write_text(modified + "\nexport const rejected = (\n")
        rejected = call("invalid", *work, "update", code=1)
        assert rejected["status"] == "edit-rejected" and rejected["delta"] == version
        assert rejected["last_good_frame"] == accepted["after"]
        call("wrong_revision", *work, "transfer", "0"*64, code=1, shared=True, json_output=False)
        assert "not the current accepted revision" in evidence["wrong_revision"]["stderr"]
        revision = call("transfer_after_invalid", *work, "transfer", rejected["delta"], shared=True, json_output=False)
        author, delta = revision.split("@")
        assert re.fullmatch("[0-9a-f]{64}", delta)
        run = call("preview_exact", "shared", "preview", "--id", revision, shared=True, json_output=False)
        assert re.fullmatch("[0-9a-f]{32}", run)
        got = call("shared_get", "shared", "get", file, "--into", proof / "shared source",
                   shared=True, identity=author, json_output=False)
        assert Path(got).read_text() == modified
        close = call("plain_close", *work, "close")
        assert close["status"] == "closed" and close["delta"] == version and path.is_file()
        again = call("transfer_after_close", *work, "transfer", close["delta"], shared=True, json_output=False)
        assert again == revision
        clean = call("work_clean", *work, "clean")
        assert clean["status"] == "cleaned" and not path.exists()
        got = call("shared_after_work_clean", "shared", "get", file, "--into", proof / "shared after clean",
                   shared=True, identity=author, json_output=False)
        assert Path(got).read_text() == modified
        clean_shared = call("shared_clean", "shared", "clean", run, shared=True, identity=author)
        assert run in clean_shared["removed_runs"] and clean_shared["removed_head"]
        author = None
        private = private_directory(directory)[1]
        remote = f"""
import json
from pathlib import Path
root=Path({setting("bb", "root")!r})/"integration/workspaces"
result={{}}
for key in ({namespace!r},{private!r}):
    store=root/key
    result[key]=[name for name in ('runs','plans','overlays','candidates','authors') if (store/name).is_dir() and any((store/name).iterdir())]
    result[key]+=[name for name in ('work.json','pending-edit.json','launching.json') if (store/name).exists()]
print(json.dumps(result))
"""
        argv = [*SSH, BB, "python3 -c " + shlex.quote(remote)]
        leftovers = json.loads(subprocess.check_output(argv, timeout=30))
        assert not any(leftovers.values()), leftovers
        evidence["summary"] = {"workspace": namespace, "accepted": version, "selector": revision, "run": run,
                               "accepted_source_sha256": hashlib.sha256(modified.encode()).hexdigest(),
                               "wrong_version_exit": 1, "leftovers": leftovers}
        print(json.dumps(evidence["summary"]))
    finally:
        if "work_clean" not in evidence:
            for verb in ("close", "clean"):
                subprocess.run([lab, *work, verb], env=env, capture_output=True, timeout=60)
        if author:
            subprocess.run([lab, "shared", "clean", *([run] if run else [])],
                           env=dict(env, NSH_LAB_WORKSPACE=namespace, NSH_LAB_AUTHOR=author),
                           capture_output=True, timeout=60)
        (proof/"result.json").write_text(json.dumps(evidence, indent=2)+"\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
