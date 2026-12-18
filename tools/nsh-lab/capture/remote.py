"""Worker endpoint for approved synthetic capture plans."""

import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager


ROOT = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT.parent / "integration"))
from machine import setting


def storage():
    require(Path(setting("local", "root")) == ROOT.parent, "Wrong capture installation")
    instance = digest(os.fsencode(ROOT.parent))[:24]
    store = Path(setting("local", "proof")) / "nsh-lab/capture" / instance / ".remote-captures"
    require(store.resolve() == store, "Redirected capture store")
    return store


MAX_STORE = 1024 * 1024 * 1024
MAX_OWNER = 256 * 1024 * 1024
MAX_JOBS = 256
MAX_OWNER_JOBS = 32
LOCK_SECONDS = 15
MAX_PLAN = 16_384
MAX_FILE = 4 * 1024 * 1024
MAX_DOWNLOAD = 16 * 1024 * 1024
LABEL = re.compile(r"[a-z][a-z0-9-]{0,47}\Z")
KEY = re.compile(r"[a-f0-9]{64}\Z")
JOB = re.compile(r"(?:record|proof)-[a-f0-9]{32}\Z")
FILE = re.compile(r"(?:[a-z][a-z0-9-]{0,63}\.png|state\.json|comparison\.json)\Z")
CSS = re.compile(r"""[a-zA-Z0-9_ .,:#>\[\]()*=+~^$"'?-]{1,240}\Z""")
FOREIGN = re.compile(r"password|secret|token|authorization|cookie|api[_-]?key|https?:|[\\/@%]", re.I)
COMPONENT = re.compile(r"(?:components/(?:[\w.-]+/)*[\w.-]+\.tsx#)?[A-Z][a-zA-Z0-9_$]{0,79}\Z", re.ASCII)
ATTR = re.compile(r"""\[([\w-]+)[^=\]]*=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\]""")
FIXTURE_TEXT = {"", "Replay fixture", "Synthetic result: Blue", "Synthetic result: Red",
                "Color", "Notes", "Choose a color", "Submit"}
WORDS = {"Blue", "Red", "Sky"}


def require(ok, message="Invalid or unavailable capture request"):
    if not ok:
        raise ValueError(message)


def matches(pattern, value):
    return isinstance(value, str) and bool(pattern.fullmatch(value))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encoded(value):
    return json.dumps(value, separators=(",", ":")).encode()


def read(path, limit):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_size <= limit, "Invalid capture artifact")
    return path.read_bytes()


def selector(value):
    require(matches(CSS, value) and not FOREIGN.search(value), "Only synthetic CSS selectors are accepted")
    for attribute, double, single, unquoted in ATTR.findall(value):
        selected = double or single or unquoted
        if attribute.lower() == "href":
            require(re.fullmatch(r"#oc-[a-z0-9-]+", selected), "Only bundled icon references are accepted")
        elif attribute.lower() == "aria-label":
            require(selected in {"Question 1: Color", "Question 2: Notes"}, "Only fixture labels may be selected")
        elif attribute.lower() == "class":
            require(re.fullmatch(r"[\w .:-]+", selected, re.ASCII))
        else:
            require((attribute.startswith("data-") or attribute in {"role", "type", "aria-selected", "aria-checked"}) and
                    re.fullmatch(r"[a-zA-Z0-9_-]+", selected), "Only synthetic attributes may be selected")
            require(not re.search(r"ses_(?!replay0001\b)", selected), "Only the fixture session may be selected")


def validate_plan(mode, plan):
    require(isinstance(plan, list) and len(encoded(plan)) <= MAX_PLAN, "Invalid synthetic plan")
    scenes = plan if mode == "auto" else [plan]
    require(1 <= len(scenes) <= 10 and all(isinstance(scene, list) and scene for scene in scenes))
    steps = [step for scene in scenes for step in scene]
    require(len(steps) <= 80)
    common = {"capture": {"id", "target"}, "click": {"selector"}, "type": {"text"},
              "key": {"key"}, "emit": set()}
    fields = common | ({"focus": {"selector"}, "searchResponse": {"text"}} if mode == "auto" else
                       {"expect": {"selector", "text", "absent", "disabled"}, "settle": {"answer"}, "release": set()})
    for step in steps:
        require(isinstance(step, dict) and isinstance(step.get("action"), str))
        action = step["action"]
        require(action in fields and set(step) <= fields[action] | {"action"}, "Unknown synthetic plan action or field")
        if action in {"focus", "click", "expect"}:
            selector(step.get("selector"))
        if action in {"type", "searchResponse"}:
            require(isinstance(step.get("text"), str) and step["text"] in WORDS, "Only synthetic input words are accepted")
        if action == "key":
            require(step.get("key") in (["Escape", "Settings"] if mode == "auto" else ["Escape", "Tab", "Enter"]))
        if action == "capture":
            target = step.get("target")
            require(matches(LABEL, step.get("id")) and not FOREIGN.search(step["id"]) and
                    isinstance(target, dict) and len(target) == 1)
            if "selector" in target:
                selector(target["selector"])
            else:
                require(matches(COMPONENT, target.get("component")) and
                        not FOREIGN.search(target["component"].replace("/", "")), "Use a synthetic component name or CSS selector")
        if action == "expect":
            text = step.get("text", "")
            require(isinstance(text, str) and text in FIXTURE_TEXT, "Only fixture text may be asserted")
            require(all(type(step.get(key, False)) is bool for key in ("disabled", "absent")))
        if action == "settle":
            answer = step.get("answer")
            require(isinstance(answer, dict) and set(answer) <= {"color", "notes"} and
                    answer.get("color") in ["Blue", "Red"] and answer.get("notes") in [None, "", "Sky"],
                    "Only synthetic form answers are accepted")


def run_lab(args, approvals):
    command = ["systemd-run", "--user", "--scope", "-q", "-p", "CPUQuota=300%",
               "-p", "MemoryMax=6G", "-p", "MemorySwapMax=0",
               "timeout", "--kill-after=8s", "240s", str(ROOT / "lab"), *args]
    result = subprocess.run(command, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.PIPE, check=False,
                            env=dict(os.environ, NSH_CAPTURE_APPROVALS=str(approvals)))
    if result.returncode not in {0, 1}:
        # The lab's data and outputs are synthetic, but don't echo arbitrary input.
        raise ValueError(f"Capture lab refused or failed (exit {result.returncode}); verify the plan against capture/README.md")
    return result.returncode


def manifest(folder):
    files = {}
    for file in sorted(folder.iterdir()):
        require(matches(FILE, file.name), "Unexpected capture output")
        data = read(file, MAX_FILE)
        files[file.name] = {"sha256": digest(data), "size": len(data)}
    require(files, "No artifacts were produced")
    return files


def load(owner, job):
    require(matches(JOB, job))
    folder = owner / job
    require(folder.is_dir() and not folder.is_symlink(), "Capture job unavailable to this author")
    return folder, json.loads(read(folder / "receipt.json", MAX_PLAN))


def usage(folder):
    if not folder.exists():
        return 0
    size = 0
    for path in folder.rglob("*"):
        info = path.lstat()
        require(stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode), "Unexpected capture entry")
        size += max(info.st_size, info.st_blocks * 512)
    return size


@contextmanager
def admission(store, timeout=LOCK_SECONDS):
    with (store / ".lock").open("a") as lock:
        deadline = time.monotonic() + timeout
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                remaining = deadline - time.monotonic()
                require(remaining > 0, "Capture worker busy; retry later")
                time.sleep(min(0.1, remaining))
        yield


def cleanup_pending(owner):
    # A disconnected endpoint may leave timeout(1) running for 248 seconds.
    for folder in owner.parent.glob(f".pending-{owner.name}-*"):
        info = folder.lstat()
        if stat.S_ISDIR(info.st_mode) and time.time() - info.st_mtime > 300:
            shutil.rmtree(folder)


def capacity(owner):
    store = owner.parent
    total = usage(store)
    private = usage(owner)
    count = sum(1 for path in store.glob("*/*") if matches(JOB, path.name))
    owned = sum(1 for path in owner.glob("*") if matches(JOB, path.name))
    require(count < MAX_JOBS and owned < MAX_OWNER_JOBS and total < MAX_STORE and private < MAX_OWNER,
            "Capture capacity reached; discard finished jobs")
    return min(MAX_STORE - total, MAX_OWNER - private)


def execute(owner, request):
    action = request["action"]
    require(not owner.is_symlink(), "Unexpected capture owner")
    cleanup_pending(owner)
    if action in {"fetch", "discard"}:
        fields = {"action", "key", "job"} | ({"files"} if action == "fetch" else set())
        require(set(request) == fields)
        folder, receipt = load(owner, request["job"])
        if action == "discard":
            shutil.rmtree(folder)
            if not any(owner.iterdir()):
                owner.rmdir()
            return 0, {"discarded": request["job"]}
        names = request["files"]
        require(isinstance(names, list) and 1 <= len(names) <= 12 and all(matches(FILE, x) for x in names)
                and len(set(names)) == len(names))
        blobs = {}
        total = 0
        for name in names:
            require(name in receipt["files"], "Artifact was not produced by this job")
            data = read(folder / "artifacts" / name, MAX_FILE)
            entry = receipt["files"][name]
            require(len(data) == entry["size"] and digest(data) == entry["sha256"], "Remote artifact SHA-256 mismatch")
            total += len(data)
            require(total <= MAX_DOWNLOAD, "Selected artifacts exceed the transfer limit")
            blobs[name] = {**entry, "base64": base64.b64encode(data).decode("ascii")}
        return 0, {"job": request["job"], "files": blobs}
    require(action in {"record-auto", "replay-auto", "record-flow", "replay-flow"})
    verb, mode = action.split("-")
    if verb == "record":
        require(set(request) == {"action", "key", "plan"})
        validate_plan(mode, request["plan"])
    else:
        require(set(request) <= {"action", "key", "record", "sha256", "runs", "continue"} and
                matches(KEY, request.get("sha256")))
        source, previous = load(owner, request.get("record"))
        require(previous["action"] == "record-" + mode and previous["sha256"] == request["sha256"],
                "Recording mode or SHA-256 does not match")
        if "runs" in request:
            require(mode == "auto" and type(request["runs"]) is int and 2 <= request["runs"] <= 5)
        if "continue" in request:
            require(mode == "flow")
            validate_plan(mode, request["continue"])
    budget = capacity(owner)
    with tempfile.TemporaryDirectory(prefix=f".pending-{owner.name}-", dir=owner.parent) as temporary:
        work = Path(temporary)
        output = work / "artifacts"
        plan = work / "plan.json"
        if verb == "record":
            plan.write_bytes(encoded(request["plan"]))
            args = [action, str(output), str(plan)]
        else:
            args = [action, str(source / "artifacts"), request["sha256"], str(output)]
            if "runs" in request:
                args += ["--runs", str(request["runs"])]
            if "continue" in request:
                plan.write_bytes(encoded(request["continue"]))
                args += ["--continue", str(plan)]
        approvals = (work if verb == "record" else source) / "approved"
        if verb == "replay":
            require(approvals.is_dir() and not approvals.is_symlink(), "Missing job approval")
        code = run_lab(args, approvals)
        files = manifest(output)
        job = ("record" if verb == "record" else "proof") + "-" + secrets.token_hex(16)
        receipt = {"job": job, "action": action, "status": "passed" if code == 0 else "different", "files": files}
        if verb == "record":
            require(code == 0 and "state.json" in files, "Recording is incomplete")
            receipt["sha256"] = files["state.json"]["sha256"]
            require(read(approvals / receipt["sha256"], 64) ==
                    (b"synthetic-auto-v3\n" if mode == "auto" else b"synthetic-flow-v2\n"),
                    "Missing recording approval")
        else:
            require("comparison.json" in files, "Replay is incomplete")
        plan.unlink(missing_ok=True)
        data = encoded(receipt)
        require(len(data) <= MAX_PLAN, "Capture receipt exceeds the download limit")
        (work / "receipt.json").write_bytes(data)
        require(usage(work) + 8192 <= budget, "Capture capacity reached; discard finished jobs")
        owner.mkdir(mode=0o700, exist_ok=True)
        work.rename(owner / job)
        return code, receipt


def main():
    require(len(sys.argv) == 1)
    os.umask(0o077)
    data = sys.stdin.buffer.read(MAX_PLAN + 4096)
    require(len(data) < MAX_PLAN + 4096)
    request = json.loads(data)
    require(isinstance(request, dict) and isinstance(request.get("action"), str) and matches(KEY, request.get("key")))
    store = storage()
    store.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(not store.is_symlink() and store.stat().st_mode & 0o077 == 0, "Capture store must be private")
    with admission(store):
        return execute(store / digest(request["key"].encode()), request)


if __name__ == "__main__":
    try:
        status, response = main()
    except (ValueError, OSError, KeyError, TypeError, RecursionError) as error:
        status = 2
        response = {"error": str(error) if type(error) is ValueError else "Invalid or unavailable capture request"}
    sys.stdout.buffer.write(encoded(response) + b"\n")
    sys.exit(status)
