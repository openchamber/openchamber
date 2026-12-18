#!/usr/bin/env python3
"""Interrupt only a private isolated browser while its work edit is pending."""

import argparse
import hashlib
import json
from pathlib import Path
import select
import shlex
import shutil
import subprocess
from time import monotonic

from machine import setting
from bridge import BB, SSH
from compose import LAB
from work import private_directory


FILE = "packages/nsh/src/ui/work-status-context-section.tsx"
ANCHOR = 'title={t("chat.workStatus.section.contextBreakdown")}'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("evidence", type=Path)
    args = parser.parse_args()
    evidence = args.evidence.resolve()
    evidence.mkdir(exist_ok=False)
    draft = evidence / "private"
    _, namespace = private_directory(draft)
    commands = [LAB / "lab", "work", "--dir", draft]
    report = {}

    def invoke(label, *args):
        start = monotonic()
        result = subprocess.run([*commands, *args], capture_output=True, text=True, timeout=440)
        payload = json.loads(result.stdout) if result.stdout else None
        report[label] = {"seconds": round(monotonic() - start, 3), "exit": result.returncode,
                         "receipt": payload, "stderr": result.stderr}
        assert result.returncode == 0, report[label]
        return payload

    def bb(script):
        return [*SSH, BB,
                "python3 -c " + shlex.quote(script)]

    try:
        started = invoke("start", "start", FILE, "sidebar", "--idle", "480")
        edit = Path(started["edit"])
        original = edit.read_text()
        structure = original + "\nexport const isolatedWorkStructure = 1;\n"
        edit.write_text(structure)
        isolated = invoke("isolated_before_failure", "update")
        assert isolated["mode"] == "isolated" and isolated["delta"]
        before_hash = hashlib.sha256(structure.encode()).hexdigest()
        offered = structure.replace(ANCHOR, 'title="Sources in use"')
        assert offered != structure
        edit.write_text(offered)
        wanted = hashlib.sha256(offered.encode()).hexdigest()
        arm = f'''
import hashlib,json,os,re,signal,subprocess,time
from pathlib import Path
root=Path({setting("bb", "root")!r})
state=json.loads((root/"integration/workspaces"/{namespace!r}/"work.json").read_bytes())
assert state["mode"]=="isolated" and state["accepted"]=={before_hash!r}
unit=state["unit"]
assert re.fullmatch(r"nsh-lab-work-[a-f0-9]{{24}}-[a-f0-9]{{12}}\\.service",unit)
group=subprocess.check_output(["systemctl","--user","show",unit,"--property=ControlGroup","--value"],text=True).strip()
assert group.endswith("/"+unit)
source=Path("/sys/fs/cgroup"+group)/"cgroup.procs"
browser=[]
controllers=[]
def proc_group(pid):
    return (Path("/proc")/str(pid)/"cgroup").read_text().strip()
for pid in map(int,source.read_text().split()):
    try:
        cmd=Path(f"/proc/{{pid}}/cmdline").read_bytes().split(b"\\0")
        if proc_group(pid)!="0::"+group: continue
    except (FileNotFoundError,PermissionError): continue
    exe=cmd[0].rsplit(b"/",1)[-1]
    if exe in (b"chrome",b"chromium",b"chromium-browser",b"chrome-headless-shell") and not any(a.startswith(b"--type=crashpad") for a in cmd):
        browser.append(pid)
    if exe in (b"node",b"nodejs") and any(a.rsplit(b"/",1)[-1]==b"run.mjs" for a in cmd[1:]):
        controllers.append(pid)
assert browser and len(controllers)==1,{{"browser":browser,"controllers":controllers,"group":group}}
for pid in browser:
    os.kill(pid,signal.SIGSTOP)
host=[root/"lab","live","host-status"]
shared=subprocess.check_output(host,text=True).strip()
print("ARMED",flush=True)
requests=Path(state["run"])/"adapters/live/requests"
try:
    deadline=time.monotonic()+35
    while time.monotonic()<deadline:
        for entry in requests.glob("*.json"):
            value=json.loads(entry.read_bytes())
            if value.get("sourceHash")!={wanted!r} or value.get("status")!="pending":
                continue
            draft=Path(value["draft"])
            assert draft.parent==requests and hashlib.sha256(draft.read_bytes()).hexdigest()=={wanted!r}
            assert proc_group(controllers[0])=="0::"+group
            os.kill(controllers[0],signal.SIGKILL)
            after=subprocess.check_output(host,text=True).strip()
            if shared.startswith("{{"):
                assert json.loads(shared)["host"]==json.loads(after)["host"]
            print(json.dumps({{"target_unit":unit,"isolated_run":state["run"],"frozen_browser_pids":browser,
                              "isolated_host_pid":controllers[0],
                              "interrupted_request":value["requestId"],"source_sha256":value["sourceHash"],
                              "shared_host_before":shared,"shared_host_after":after}}),flush=True)
            raise SystemExit(0)
        time.sleep(.02)
    raise RuntimeError("the request never reached pending")
finally:
    for pid in browser:
        try:
            if proc_group(pid)=="0::"+group:
                os.kill(pid,signal.SIGCONT)
        except FileNotFoundError:
            pass
'''
        killer = subprocess.Popen(bb(arm), text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            assert killer.stdout is not None
            assert select.select([killer.stdout], [], [], 20)[0], "private fault did not arm"
            signal_line = killer.stdout.readline().strip()
            if signal_line != "ARMED":
                out, err = killer.communicate(timeout=15)
                report["fault_arm_error"] = {"stdout": signal_line + out, "stderr": err}
                raise RuntimeError(report["fault_arm_error"])
            recovered = invoke("update_after_private_death", "update")
            stdout, stderr = killer.communicate(timeout=25)
            assert killer.returncode == 0, stderr
            cut = json.loads(stdout)
            report["private_host_death"] = cut
        finally:
            if killer.poll() is None:
                killer.terminate()
                killer.wait(timeout=15)
        assert recovered["status"] == "ready" and recovered["restored"]["sha256"] == before_hash
        assert recovered["restored"]["delta"] == isolated["delta"] and recovered["delta"] != isolated["delta"]
        assert recovered["restored"]["interrupted_request"] == cut["interrupted_request"]
        check = f'''
import json
from pathlib import Path
root=Path({setting("bb", "root")!r})/"integration/workspaces"/{namespace!r}
state=json.loads((root/"work.json").read_bytes())
old=json.loads((root/"interrupted"/({cut["interrupted_request"]!r}+".json")).read_bytes())
assert state["accepted"]=={wanted!r} and state["committed_request"]!=old["id"]
assert state["run"]!={cut["isolated_run"]!r}
receipt=json.loads((Path(state["run"])/"adapters/live/requests"/(state["committed_request"]+".json")).read_bytes())
assert receipt["status"]=="committed" and receipt["sourceHash"]==old["digest"]
print(json.dumps({{"old":old["id"],"new":state["committed_request"],"candidate":state["candidate"],
                  "run":state["run"],"sha256":receipt["sourceHash"]}}))
'''
        report["verified_retry"] = json.loads(subprocess.check_output(bb(check), timeout=25))
        shutil.copy2(recovered["after"], evidence / "recovered.png")
    finally:
        for command in ("close", "clean"):
            try:
                invoke(command, command)
            except (AssertionError, ValueError, subprocess.SubprocessError) as error:
                report[f"{command}_error"] = str(error)
        (evidence / "result.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    print(json.dumps({"evidence": str(evidence), "recovery": report["verified_retry"]}, sort_keys=True))


if __name__ == "__main__":
    main()
