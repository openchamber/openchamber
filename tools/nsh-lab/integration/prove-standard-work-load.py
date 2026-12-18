"""Exercise ordinary Mac work processes against the shared synthetic runtime."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import threading
import time

from machine import setting
from load_remote import remote, remote_command, remote_scope, resources
from compose import LAB
from ssh_session import work_scope


SOURCE = "packages/nsh/src/ui/work-status-context-section.tsx"
ANCHOR = 'title={t("chat.workStatus.section.contextBreakdown")}'


def limits(sample):
    bb = sample["bb"]
    return (sample["mac_disk_bytes"] >= 8 * 1024**3 and sample["mac_memory_free_pct"] >= 20
            and sample["mac_load"][0] < 12 and bb["disk_bytes"] >= 12 * 1024**3
            and bb["available_kib"] >= 8 * 1024**2 and bb["load1"] < bb["cpus"] * 1.2)


def host_status():
    return json.loads(remote(shlex.quote(setting("bb", "root") + "/lab") + " live host-status"))


def actor(index):
    return f"load-{index:02}"


def main(evidence):
    evidence.mkdir()
    frames = evidence / "frames"
    frames.mkdir()
    token = evidence.name
    remote_dir = setting("bb", "root") + f"/integration/{token}"
    samples = []
    commands = []
    stages = []
    initialized = {}
    attempted = set()
    owner_keys = {}
    errors = []
    done = threading.Event()
    pressured = threading.Event()
    start_sample = resources()
    samples.append(start_sample)
    assert limits(start_sample), start_sample

    def watch():
        while not done.wait(6):
            try:
                sample = resources()
                samples.append(sample)
                if not limits(sample):
                    pressured.set()
            except Exception as error:
                errors.append(f"resource sampling: {error}")
                pressured.set()

    def call(index, verb, *arguments, expected=0, label=None):
        env = dict(os.environ, OPENCODE_SESSION_ID=f"{token}-{actor(index)}", PYTHONDONTWRITEBYTECODE="1")
        begin = time.monotonic()
        process = subprocess.run([LAB / "lab", "work", verb, *arguments], env=env,
                                 capture_output=True, text=True, timeout=420)
        value = json.loads(process.stdout) if process.stdout else {}
        command = {"actor": index, "verb": label or verb, "seconds": time.monotonic() - begin,
                   "exit": process.returncode, "status": value.get("status"),
                   "bb_profile": value.get("bb_profile"), "mac_profile": value.get("mac_profile")}
        commands.append(command)
        if process.returncode != expected:
            command["error"] = value.get("error") or process.stderr or value
            raise RuntimeError(command)
        return value

    def save_frame(path, name):
        data = Path(path).read_bytes()
        assert data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) > 1024
        (frames / (name + ".png")).write_bytes(data)
        return hashlib.sha256(data).hexdigest()

    def start(index):
        attempted.add(index)
        identity = f"agent:{token}-{actor(index)}"
        owner_keys[index] = "work-" + hashlib.sha256(identity.encode()).hexdigest()[:24]
        value = call(index, "start", SOURCE, "sidebar", "--idle", "650")
        path = Path(value["edit"])
        initialized[index] = {"edit": path, "original": path.read_text(), "revision": 0,
                              "first": value["before"], "last": value["before"], "delta": None}
        assert Path(value["run"]).parent.parent.name == owner_keys[index]
        assert initialized[index]["original"].count(ANCHOR) == 1
        save_frame(value["before"], f"{actor(index)}-start")

    def change(index, sequence, invalid):
        state = initialized[index]
        label = f"Actor {index:02} Round {sequence:02}"
        if invalid:
            state["edit"].write_text(state["original"] + "\nexport const invalidLoadProof = (\n")
            result = call(index, "update", expected=1)
            assert result["status"] == "edit-rejected" and result["revision"] == state["revision"]
            assert result["last_good_frame"] == state["last"] and "after" not in result
            return {"actor": index, "invalid": True, "retained": result["last_good_frame"]}
        state["edit"].write_text(state["original"].replace(ANCHOR, f'title="{label}"'))
        result = call(index, "update")
        assert result["status"] == "ready" and result["revision"] == state["revision"] + 1
        assert result["after"] != state["last"] and result["delta"] != state["delta"]
        name = f"{actor(index)}-round-{sequence:02}"
        sha = save_frame(result["after"], name)
        state.update(revision=result["revision"], delta=result["delta"], last=result["after"])
        return {"actor": index, "label": label, "sha256": sha, "file": name + ".png", "delta": result["delta"]}

    def parallel(indices, fn):
        indices = list(indices)
        if not indices:
            return []
        with ThreadPoolExecutor(max_workers=len(indices)) as pool:
            return list(pool.map(fn, indices))

    monitor = threading.Thread(target=watch, daemon=True)
    monitor.start()
    failure = None
    initial_host = None
    sequence = 0
    try:
        for count in (20,):
            assert not pressured.is_set() and limits(resources()), "resource pressure stopped growth"
            parallel(range(len(initialized)+1, count+1), start)
            status = host_status()
            initial_host = initial_host or status["host"]
            assert status["host"] == initial_host and status["leases"] == count, status
            stage = {"authors": count, "host": status, "rounds": []}
            stages.append(stage)
            for round_index in range(3):
                if round_index == 2:
                    time.sleep(22)
                assert not pressured.is_set(), "resource pressure stopped updates"
                sequence += 1
                before = len(commands)
                result = parallel(range(1, count+1),
                                  lambda index: change(index, sequence, count == 20 and round_index == 1 and index == 1))
                shas = {item["sha256"] for item in result if "sha256" in item}
                assert len(shas) == sum("sha256" in item for item in result)
                stage["rounds"].append({"sequence": sequence, "frames": result, "commands": commands[before:]})
            if count == 20:
                ready = parallel(range(1, count+1), lambda index: call(index, "status"))
                assert all(value["status"] == "ready" and value["revision"] == initialized[index]["revision"]
                           for index, value in enumerate(ready, 1))
    except Exception as error:
        failure = str(error)
    finally:
        for label in ("finalize", "finalize_repeat"):
            def finish(index):
                try:
                    result = call(index, "close", "--clean", label=label)
                    assert result["status"] == "cleaned" and not result["kept"]
                    if label == "finalize_repeat":
                        assert not result["removed_runs"]
                except Exception as error:
                    errors.append(str(error))
            parallel(sorted(attempted), finish)
        done.set()
        monitor.join(timeout=45)

    audit_code = f"""
import json
from pathlib import Path
root=Path({setting("bb", "root")!r})/"integration/workspaces"
result={{}}
for key in {list(owner_keys.values())!r}:
    store=root/key
    result[key]=[name for name in ('runs','plans','overlays','candidates','authors') if (store/name).is_dir() and any((store/name).iterdir())]
    result[key]+=[name for name in ('launching.json','work.json','pending-edit.json') if (store/name).exists()]
print(json.dumps(result))
"""
    leftovers = json.loads(remote("python3 -c " + shlex.quote(audit_code)))
    scopes = [key for key in owner_keys.values() if work_scope(LAB, key).exists()]
    timings = {}
    for verb in sorted({row["verb"] for row in commands}):
        elapsed = sorted(row["seconds"] for row in commands if row["verb"] == verb and row["exit"] == 0)
        if elapsed:
            timings[verb] = {"n": len(elapsed), "p50": (elapsed[(len(elapsed)-1)//2]+elapsed[len(elapsed)//2])/2,
                             "p95": elapsed[math.ceil(.95*len(elapsed))-1], "max": elapsed[-1]}
    report = {"stages": stages, "commands": commands, "samples": samples, "latencies": timings,
              "leftovers": leftovers, "local_scopes": scopes, "host_after": host_status(), "failure": failure,
              "errors": errors}
    (evidence / "result.json").write_text(json.dumps(report, indent=2) + "\n")
    subprocess.run(remote_command("mkdir -m 700 " + shlex.quote(remote_dir)), check=True, timeout=30)
    with subprocess.Popen(["tar", "--no-xattrs", "-C", str(evidence), "-cf", "-", "result.json", "frames"],
                          stdout=subprocess.PIPE) as tar:
        subprocess.run(remote_command("tar -C " + shlex.quote(remote_dir) + " -xf -"), stdin=tar.stdout,
                       check=True, timeout=180)
        assert tar.wait() == 0
    print(json.dumps({"evidence": remote_dir, "latencies": timings, "stages": [s["authors"] for s in stages],
                      "failure": failure, "errors": errors, "local_scopes": scopes, "leftovers": leftovers}))
    assert not failure and not errors and not scopes and not any(leftovers.values()) and report["host_after"]["leases"] == 0


if __name__ == "__main__":
    with remote_scope():
        main(Path(sys.argv[1]))
