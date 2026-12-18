#!/usr/bin/env python3
"""Exercise two Mac work leases, a hostile first stop, and structural fallback."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
from time import monotonic

from machine import setting
from bridge import BB, SSH
from compose import LAB
from work import private_directory


FILE = "packages/nsh/src/ui/work-status-context-section.tsx"
OLD = 'title={t("chat.workStatus.section.contextBreakdown")}'
NEW = 'title="Sources in use"'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence", type=Path)
    parser.add_argument("--first", type=Path)
    args = parser.parse_args()
    evidence = args.evidence.resolve()
    evidence.mkdir(exist_ok=False)
    first, second = args.first or evidence / "first", evidence / "second"
    report = {}

    def call(label, page, *command, expected=0):
        start = monotonic()
        result = subprocess.run([LAB / "lab", "work", "--dir", page, *command], capture_output=True,
                                text=True, timeout=440)
        output = json.loads(result.stdout) if result.stdout else None
        report[label] = {"seconds": round(monotonic() - start, 3), "exit": result.returncode, "receipt": output,
                         "stderr": result.stderr}
        assert result.returncode == expected, report[label]
        return output

    def connect(page):
        state = call(f"{page.name}-status", page, "status")
        if state["status"] == "closed":
            return call(f"{page.name}-start", page, "start", FILE, "sidebar", "--idle", "480")
        local, key = private_directory(page)
        record = json.loads((local / "active.json").read_text())
        return {"edit": record["edit"], "generation": record["generation"], "key": key}

    def apply(page, ready, label):
        edit = Path(ready["edit"])
        before = edit.read_text()
        assert before.count(OLD) == 1
        edit.write_text(before.replace(OLD, NEW))
        saved = call(label, page, "update")
        assert saved["status"] == "ready" and saved["revision"] == 1 and saved["delta"]
        assert Path(saved["after"]).read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
        return before, saved

    def bb(code):
        argv = [*SSH, BB, "python3 -c " + shlex.quote(code)]
        return json.loads(subprocess.check_output(argv, text=True, timeout=45))

    try:
        a = connect(first)
        b = connect(second)
        edit_a = Path(a["edit"])
        original_a = edit_a.read_text()
        edit_a.write_text(original_a + "\nexport const labInvalid = (\n")
        invalid = call("invalid_edit", first, "update", expected=1)
        assert invalid["status"] == "edit-rejected" and invalid["revision"] == 0 and invalid["delta"] is None
        edit_a.write_text(original_a)
        _, saved_a = apply(first, a, "fixed_edit")
        _, key_a = private_directory(first)
        _, key_b = private_directory(second)
        call("first_close_for_delta_run", first, "close")
        reopened = call("first_reopen_saved_delta", first, "start", FILE, "sidebar", "--idle", "480")
        assert reopened["source_origin"]["kind"] == "author" and reopened["delta"] == saved_a["delta"]
        park_script = f'''
import json
from pathlib import Path
import subprocess
root=Path({setting("bb", "root")!r})
state=json.loads((root/"integration/workspaces"/{key_a!r}/"work.json").read_text())
run=Path(state["run"])
marker=json.loads((run/"adapters/live/live.json").read_text())
delta=Path(marker["source"])
assert delta.parent==run.parent.parent/"overlays" and delta.is_dir()
absent=delta.with_name(".private-park-proof-"+delta.name)
assert not absent.exists()
delta.rename(absent)
results={{}}
try:
  for operation in ("park","resume"):
    assert not delta.exists()
    results[operation]=json.loads(subprocess.check_output([root/"lab","live","--from-run",run,operation,"--version","1"]))
    assert results[operation]["ok"]
finally:
  absent.rename(delta)
print(json.dumps(results))
'''
        report["park_resume_without_delta"] = bb(park_script)
        script = f'''
import json
from pathlib import Path
import re
import subprocess
import sys
import time
root=Path({setting("bb", "root")!r})
sys.path.insert(0,str(root/"integration"))
from work import separate_host
versions=[json.loads((root/"integration/workspaces"/name/"work.json").read_text()) for name in {[(key_a), (key_b)]!r}]
assert all(v["mode"]=="shared" for v in versions)
assert versions[0]["run"]!=versions[1]["run"]
bra=json.loads(subprocess.check_output([root/"lab","live","host-status"],text=True))
assert bra["leases"]==2
unit=versions[0]["unit"]
assert re.fullmatch(r"nsh-lab-work-[a-f0-9]{{24}}-[a-f0-9]{{12}}\\.service",unit)
assert separate_host(unit)
subprocess.run(["systemctl","--user","stop",unit],check=True)
limit=time.monotonic()+12
while True:
  late=json.loads(subprocess.check_output([root/"lab","live","host-status"],text=True))
  assert late["host"]==bra["host"], (bra,late)
  if late["leases"]==1:
    break
  assert time.monotonic()<limit,(bra,late)
  time.sleep(.2)
print(json.dumps({{"before":bra,"after":late,"unit":unit}}))
'''
        report["systemctl_stop_first"] = bb(script)
        assert call("first_stopped", first, "status")["status"] == "closed"
        base_b, saved_b = apply(second, b, "second_edit")
        assert saved_a["delta"] != saved_b["delta"]
        Path(b["edit"]).write_text(base_b + "\nexport const labFallbackStructure = 1;\n")
        full = call("structural_fallback", second, "update")
        assert full["status"] == "ready" and full["mode"] == "isolated" and full["delta"] != saved_b["delta"]
        assert "kept until" in full["previous_version"]
        report["frames"] = {name: hashlib.sha256(Path(result["after"]).read_bytes()).hexdigest()
                            for name, result in (("first", saved_a), ("second", saved_b), ("fallback", full))}
        for name, result in (("first", saved_a), ("second", saved_b), ("fallback", full)):
            shutil.copy2(result["after"], evidence / f"{name}.png")
    finally:
        for name, page in (("first", first), ("second", second)):
            try:
                call(f"{name}_close", page, "close")
                call(f"{name}_clean", page, "clean")
            except (AssertionError, subprocess.SubprocessError, ValueError) as error:
                report[f"{name}_cleanup_error"] = str(error)
        (evidence / "result.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    print(json.dumps({"evidence": str(evidence), "times": {name: item["seconds"] for name, item in report.items()
                                                          if "seconds" in item}}, sort_keys=True))


if __name__ == "__main__":
    main()
