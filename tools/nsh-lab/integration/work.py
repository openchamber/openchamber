"""One private live edit loop, with state shared across shell invocations."""

import argparse
import base64
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import re
import socket
import stat
import struct
import subprocess
import sys
import tempfile
from time import monotonic, sleep
import uuid

from bridge import bounded, decode_payload
from machine import config_path
from compose import LAB, LabError, Store, atomic_write, digest, encoded, name, process_identity, read_json, relpath, remove_tree


FORM_PATHS = {
    "packages/nsh/src/ui/form-dock.tsx",
    "packages/nsh/src/ui/form-field-control.tsx",
}
MAX_EDIT = 3 * 1024 * 1024
USE_CURRENT_HEAD = object()
SERVER_TIMINGS = {}
DEFAULT_PARK_SECONDS = 60
MAX_PARK_SECONDS = 14400


def validate_park_seconds(value):
    if type(value) is not int or not 0 <= value <= MAX_PARK_SECONDS:
        raise LabError(f"private live park time must be an integer between 0 and {MAX_PARK_SECONDS} seconds")
    return value


def work_config(request):
    return {**request, "park_seconds": validate_park_seconds(request.get("park_seconds", DEFAULT_PARK_SECONDS))}


@contextmanager
def lock(path):
    with path.open("a") as stream:
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise LabError("another command is using this private work session") from error
        yield


def private_directory(explicit):
    identifier = os.environ.get("OPENCODE_SESSION_ID")
    if explicit is not None:
        parent = explicit.resolve() / ".nsh-lab-work"
        identity = "directory:" + str(parent)
    elif identifier:
        identity = "agent:" + identifier
        parent = LAB / "integration/clients" / digest(identity.encode())[:24]
    else:
        raise LabError("work needs an OpenCode session or an explicit lab work --dir DIRECTORY")
    parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    return parent, "work-" + digest(identity.encode())[:24]


def user_input(path):
    if path.stat().st_size > MAX_EDIT:
        raise LabError(f"file exceeds the {MAX_EDIT // (1024 * 1024)} MiB live input limit: {path}")
    return path.read_bytes()


def download_image(value, directory, filename, *, require_sha=False):
    image = base64.b64decode(value.pop("image"), validate=True)
    if not image.startswith(b"\x89PNG\r\n\x1a\n"):
        raise LabError("live frame was not a PNG")
    if require_sha and digest(image) != value.get("full_sha"):
        raise LabError("local frame digest mismatch")
    output = directory / filename
    atomic_write(output, image)
    return str(output)


def frame_file(run, name):
    if not isinstance(name, str) or not re.fullmatch(r"v\d+-r\d+-\d+\.png", name):
        raise LabError("invalid frame reference")
    path = Path(run) / "adapters/live" / name
    if path.is_symlink() or path.stat().st_size > 10 * 1024 * 1024:
        raise LabError("invalid stored frame")
    return path


def compact_frame(result, request):
    from frame_delta import create

    frame = result.get("frame")
    if frame and request.get("local_full_frame") is True:
        frame["full_sha"] = digest(base64.b64decode(frame["image"], validate=True))
        return
    reference = request.get("base_frame")
    if not frame or not reference:
        return
    start = monotonic()
    current = Path(frame["path"])
    try:
        previous = frame_file(current.parent.parent.parent, reference)
        current_bytes = base64.b64decode(frame["image"], validate=True)
        rect = create(previous.read_bytes(), current_bytes)
    except (OSError, ValueError, LabError):
        return
    if rect:
        frame.pop("image")
        rect["full_sha"] = digest(current_bytes)
        frame["rectangle"] = rect
    SERVER_TIMINGS["rectangle"] = monotonic() - start


def client(args):
    from front import bb_command, in_bb
    from ssh_session import PROFILE, release, work_scope

    directory, key = private_directory(args.dir)
    scope = work_scope(LAB, key)
    active = directory / "active.json"
    with lock(directory / ".lock"):
        request = {}
        if args.command == "start":
            request = work_config({"file": relpath(args.file).as_posix(), "screen": args.screen,
                                   "idle": args.idle, "base": args.base, "park_seconds": args.park_seconds})
            if args.scenario:
                request["scenario"] = json.loads(user_input(args.scenario))
        elif args.command == "recover":
            request = {"generation": read_json(active)["generation"], "home": args.home}
        elif args.command == "update":
            if not active.is_file():
                raise LabError("start a private work session before applying an edit")
            state = read_json(active)
            edit = Path(state["edit"])
            if not edit.resolve().is_relative_to(directory) or edit.is_symlink():
                raise LabError("the edit file is outside this private work directory")
            content = user_input(edit)
            request = {"source": base64.b64encode(content).decode("ascii"), "digest": digest(content),
                       "generation": state["generation"], "reload": args.reload}
            if in_bb():
                request["local_full_frame"] = True
            elif state.get("frame_reference"):
                from frame_delta import png
                try:
                    png()
                except (OSError, AttributeError):
                    pass
                else:
                    request["base_frame"] = state.get("frame_reference")
        elif args.command == "close" and args.clean:
            request["clean"] = True
        started = monotonic()
        command = bb_command("work-" + args.command, key, scope=scope)
        prepared = monotonic()
        answer = subprocess.run(command, input=encoded(request),
                                 capture_output=True, timeout=420)
        received = monotonic()
        if answer.returncode == 255:
            raise LabError("SSH disconnected; the remote outcome is unknown. Retry the same work command with the draft unchanged.")
        if not answer.stdout:
            if answer.stderr:
                sys.stderr.buffer.write(answer.stderr)
            raise LabError("the private work command did not return a receipt")
        result = json.loads(answer.stdout)
        result["mac_profile"] = {**PROFILE, "prepare": prepared - started, "rpc": received - prepared,
                                 "reply_bytes": len(answer.stdout)}
        if result.get("error"):
            if args.command == "update" and result.get("status") in ("edit-rejected", "fallback-failed"):
                frame = state.get("last_good_frame")
                if (frame and "delta" in result and result["revision"] == state.get("revision")
                        and result["delta"] == state.get("delta") and Path(frame).is_file()):
                    result["last_good_frame"] = frame
            print(json.dumps(result, indent=2))
            return answer.returncode or 2
        if args.command == "start":
            generation = name(result["generation"])
            draft = directory / generation
            file = draft / relpath(result["file"])
            file.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            content = decode_payload(result["input"]["entry"][1], result["input"]["data"])
            if not file.exists():
                with file.open("xb") as stream:
                    stream.write(content)
            elif digest(file.read_bytes()) != digest(content):
                result["local_draft"] = "retained unsubmitted edits"
            result["source_origin"] = result.pop("input")["origin"]
            result.pop("config", None)
            before = "before.png" if not (draft / "before.png").exists() else f"before-{uuid.uuid4().hex}.png"
            frame = result.pop("frame")
            frame_reference = Path(frame["path"]).name
            result["before"] = download_image(frame, draft, before)
            result["edit"] = str(file)
            state = {"edit": str(file), "generation": generation}
            last_good_frame = result["before"]
        elif args.command == "update" and "frame" in result:
            draft = directory / name(result["generation"])
            frame = result.pop("frame")
            frame_reference = Path(frame["path"]).name
            filename = f"after-r{result['revision']}-{uuid.uuid4().hex}.png"
            rectangle = frame.get("rectangle")
            if rectangle:
                from frame_delta import restore
                try:
                    prior = Path(state["last_good_frame"]).read_bytes()
                    pixels = restore(prior, rectangle)
                    atomic_write(draft / filename, pixels)
                    result["after"] = str(draft / filename)
                    result["mac_profile"]["frame"] = "rectangle"
                except (OSError, ValueError, KeyError):
                    retry = subprocess.run(bb_command("work-frame", key, scope=scope),
                                           input=encoded({"generation": result["generation"], "frame": frame_reference}),
                                           capture_output=True, check=True, timeout=45)
                    frame = json.loads(retry.stdout)
                    if digest(base64.b64decode(frame["image"], validate=True)) != rectangle["full_sha"]:
                        raise LabError("fallback PNG differs from the captured frame")
                    result["after"] = download_image(frame, draft, filename)
                    result["mac_profile"]["frame"] = "full-fallback"
            else:
                result["after"] = download_image(frame, draft, filename,
                                                 require_sha=request.get("local_full_frame") is True)
                result["mac_profile"]["frame"] = "local-full" if request.get("local_full_frame") else "full"
            last_good_frame = result["after"]
        elif args.command == "close" and result["status"] == "closed":
            active.unlink(missing_ok=True)
        elif (args.command == "clean" or args.command == "close" and args.clean) and answer.returncode == 0 and not result.get("kept"):
            active.unlink(missing_ok=True)
            for child in directory.iterdir():
                if child.is_dir() and re.fullmatch(r"[a-f0-9]{32}", child.name):
                    remove_tree(child)
        if args.command == "start" or (args.command == "update" and "after" in result):
            state.update(revision=result["revision"], delta=result["delta"], last_good_frame=last_good_frame,
                         frame_reference=frame_reference)
            atomic_write(active, encoded(state))
        if args.command in ("close", "clean") and answer.returncode == 0 and scope.is_dir():
            release(scope)
        result["mac_profile"]["finish"] = monotonic() - received
        print(json.dumps(result, indent=2, sort_keys=True))
        return answer.returncode


def live_command(run, *args, env=None):
    process = subprocess.run([LAB / "lab", "live", "--from-run", run, *args], capture_output=True, timeout=150, env=env)
    try:
        payload = json.loads(process.stdout)
    except ValueError:
        payload = {"ok": False, "error": process.stderr.decode(errors="replace").strip() or "live returned no receipt"}
    return process.returncode, payload


def unit_active(unit):
    if not re.fullmatch(r"nsh-lab-work-[a-f0-9]{24}-[a-f0-9]{12}\.service", unit):
        raise LabError("invalid private live unit")
    return subprocess.run(["systemctl", "--user", "is-active", "--quiet", unit], timeout=15).returncode == 0


def unit_finished(unit):
    if not re.fullmatch(r"nsh-lab-work-[a-f0-9]{24}-[a-f0-9]{12}\.service", unit):
        raise LabError("invalid private live unit")
    result = subprocess.run(["systemctl", "--user", "show", unit, "--property=ActiveState", "--value"],
                            capture_output=True, text=True, timeout=15)
    return result.returncode == 0 and result.stdout.strip() in ("inactive", "failed")


def stop(state):
    unit = state["unit"]
    if not unit_active(unit):
        return
    try:
        live_command(state["run"], "dispose")
    except subprocess.TimeoutExpired:
        pass
    deadline = monotonic() + 3
    while unit_active(unit) and monotonic() < deadline:
        sleep(0.1)
    if unit_active(unit) and (state.get("mode") == "isolated" or separate_host(unit)):
        subprocess.run(["systemctl", "--user", "stop", unit], check=True, timeout=25)
    if unit_active(unit):
        raise LabError("the lease hasn't stopped; leaving the shared host and its clients running")


def separate_host(unit):
    try:
        with socket.socket(socket.AF_UNIX) as client:
            client.settimeout(0.4)
            client.connect(str(LAB / "live/host/service.sock"))
            pid, uid, _ = struct.unpack("3i", client.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        if uid != os.getuid():
            return False
        host_group = next(line.split(":", 2)[-1] for line in Path(f"/proc/{pid}/cgroup").read_text().splitlines()
                          if line.startswith("0::"))
        work_group = subprocess.check_output(["systemctl", "--user", "show", unit, "--property=ControlGroup",
                                             "--value"], text=True, timeout=15).strip()
        return bool(work_group) and host_group != work_group and not host_group.startswith(work_group + "/")
    except (OSError, subprocess.SubprocessError, StopIteration):
        return False


def shared_executor(marker):
    record = read_json(marker)
    identity = {}
    if "leaseId" in record:
        identity = {key: record.get(key) for key in LEASE_FIELDS}
        if not valid_lease(identity) or identity["run"] != str(marker.parent):
            raise LabError("shared live marker has an invalid lease identity")
    endpoint = record["socket"]
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(.4)
        client.connect(endpoint)
        pid, uid, _ = struct.unpack("3i", client.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
    started = process_identity(pid)
    if uid != os.getuid() or not started or not started.isdecimal():
        raise LabError("could not identify the shared live executor")
    return {"pid": pid, "started": started, "host": record.get("host"), "owner": record["owner"],
            "socket": endpoint, "ready_ns": marker.stat().st_mtime_ns, **identity}


LEASE_FIELDS = ("leaseId", "host", "owner", "run", "candidate", "socket")


def valid_lease(record):
    lease = record.get("leaseId")
    return (isinstance(lease, str) and re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", lease)
            and all(isinstance(record.get(key), str) and record[key] for key in LEASE_FIELDS)
            and Path(record["run"]).is_absolute() and Path(record["socket"]).is_absolute())


def read_lease_json(path):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
            raise LabError("live lease record is not a regular file")
        data = stream.read(4097)
    if len(data) > 4096:
        raise LabError("live lease record is too large")
    return json.loads(data)


def shared_executor_owns_marker(state):
    executor = state.get("executor") or {}
    if "leaseId" not in executor:
        return True
    if not valid_lease(executor):
        return False
    try:
        marker = read_lease_json(Path(executor["run"]) / "live.json")
        return isinstance(marker, dict) and all(marker.get(key) == executor[key] for key in LEASE_FIELDS)
    except (LabError, OSError, ValueError):
        return False


def shared_executor_dead(state):
    executor = state.get("executor")
    if executor is None or ("leaseId" in executor and not valid_lease(executor)):
        return False
    try:
        current = Path(f"/proc/{executor['pid']}/stat").read_text().rsplit(")", 1)[1].split()
        return current[19] != executor["started"]
    except FileNotFoundError:
        return Path("/proc/self/stat").is_file()
    except (OSError, IndexError):
        return False


def lease_path_absent(path):
    try:
        path.lstat()
    except FileNotFoundError:
        return True
    except OSError:
        return False
    return False


def shared_lease_finished(state):
    executor = state.get("executor")
    if executor and "leaseId" in executor:
        control = Path(state["run"]) / "adapters/live"
        if not valid_lease(executor) or executor["run"] != str(control) or executor["candidate"] != state["candidate"]:
            return False
        publication = control / f'terminal-{executor["leaseId"]}.pending'
        if not lease_path_absent(Path(executor["socket"])) or not lease_path_absent(publication):
            return False
        try:
            receipt = read_lease_json(control / f'terminal-{executor["leaseId"]}.json')
        except (LabError, OSError, ValueError):
            return False
        return (isinstance(receipt, dict) and type(receipt.get("schema")) is int and receipt["schema"] == 1
                and receipt.get("state") == "drained" and all(receipt.get(key) == executor[key] for key in LEASE_FIELDS)
                and lease_path_absent(publication))
    if not executor or not all(executor.get(key) for key in ("host", "owner", "socket", "ready_ns")):
        return False
    control = Path(state["run"]) / "adapters/live"
    try:
        receipt = control / "cleanup.json"
        if receipt.is_symlink() or receipt.stat().st_mtime_ns < executor["ready_ns"]:
            return False
        if read_json(control / "owner.json")["owner"] != executor["owner"]:
            return False
        for path in (control / "live.json", Path(executor["socket"])):
            try:
                path.lstat()
            except FileNotFoundError:
                continue
            return False
        cleanup = read_json(receipt)
    except (OSError, ValueError, KeyError, TypeError):
        return False
    return (cleanup.get("host") == executor["host"] and cleanup.get("versions") == 0
            and cleanup.get("residual") == [] and cleanup.get("errors") == [])


def snapshot(state):
    from front import capture
    from work_adapter import enabled, run

    if not enabled(state):
        return capture(state["run"], ["shot", "--version", "1"], env=work_lease_env(state))
    if not shared_executor_owns_marker(state):
        raise LabError("the original shared lease no longer owns this capture")
    frame = capture(state["run"], ["shot", "--version", "1"], runner=run, env=work_lease_env(state))
    version = frame.get("version", {})
    if version.get("version") != 1 or version.get("revision") != state["revision"]:
        raise LabError("inline capture returned a different version or revision")
    return frame


def work_lease_env(state):
    env = dict(os.environ)
    env.pop("NSH_LAB_EXPECTED_WORK_LEASE", None)
    if state["mode"] != "shared":
        return env
    lease = state.get("executor", {})
    if (not valid_lease(lease) or lease["run"] != str(Path(state["run"]) / "adapters/live")
            or lease["candidate"] != state["candidate"] or type(lease.get("pid")) is not int
            or not isinstance(lease.get("started"), str) or not lease["started"].isdecimal()):
        raise LabError("private work has no valid shared lease; reopen the accepted revision")
    expected = {key: lease[key] for key in (*LEASE_FIELDS, "pid", "started")}
    expected["revision"] = state["revision"]
    env["NSH_LAB_EXPECTED_WORK_LEASE"] = json.dumps(expected)
    return env


def status_version(state):
    code, result = live_command(state["run"], "status", env=work_lease_env(state))
    if not isinstance(result, dict):
        raise LabError("invalid live status")
    if code or result.get("ok") is not True or not isinstance(result.get("versions"), list) or len(result["versions"]) != 1:
        raise LabError(result.get("error") or f"private live session is {result.get('state', 'unavailable')}")
    version = result["versions"][0]
    if not isinstance(version, dict) or type(version.get("version")) is not int or version["version"] != 1:
        raise LabError("the private live session has no version 1")
    return version


def live_availability(state, recover=False, *, home=None, actions=None):
    def checked():
        if state["mode"] == "shared" and not shared_executor_owns_marker(state):
            raise LabError("original lease not found")
        v = status_version(state)
        if (type(v.get("revision")) is not int or v["revision"] != state["revision"]
                or not isinstance(v.get("files"), dict) or v["files"].get(state["file"]) != state["accepted"]
                or type(v.get("quarantined")) is not bool
                or any(not isinstance(v.get(k), str) or not v[k] for k in ("session", "form"))
                or type(v.get("parked")) is not bool or type(v.get("frozen")) is not bool or v.get("cold") is not False
                or (v["parked"] and (v["frozen"] or v["quarantined"] or v.get("generation") is not None))
                or (not v["parked"] and (not isinstance(v.get("generation"), str) or not v["generation"]
                    or v.get("errors") != [] or state["mode"] == "shared" and not v.get("context")))
                or state["mode"] == "shared" and not shared_executor_owns_marker(state)):
            raise LabError("unverified live version")
        return v
    try:
        version = checked()
        if not version["quarantined"]:
            if home is not None:
                return "unavailable"
            return "ready" if not version.get("thawRecovery") else "unavailable"
        attempt = version.get("thawRecovery")
        if not isinstance(attempt, str) or not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", attempt):
            return "unavailable"
        offer = version.get("homeOffer")
        if home is not None and (not isinstance(home, str) or not home or home != offer):
            return "unavailable"
        if offer and home is None:
            if actions is not None:
                actions["confirm_home"] = offer
                actions["notice"] = "The field changed. To keep its text and move to the start, run lab work recover --home CONFIRMATION with confirm_home."
            return "recovery-required"
        if not recover:
            return "recovery-required"
        extra = ["--confirm-home", home] if home else []
        code, result = live_command(state["run"], "resume", "--version", "1", "--recover-thaw", attempt, *extra, env=work_lease_env(state))
        if code or not isinstance(result, dict) or result.get("ok") is not True:
            return "recovery-required"
        current = checked()
        if (current["quarantined"] or current.get("thawRecovery") or current.get("errors") != []
                or any(current.get(k) != version.get(k) for k in ("generation", "session", "form", "context", "files"))):
            return "unavailable"
        return "ready"
    except (LabError, OSError, ValueError, subprocess.SubprocessError):
        return "unavailable"


def ensure_available(state, state_file):
    if live_availability(state, recover=True) != "ready":
        raise LabError("The current page could not be verified. The live session and local draft have been retained.")
    if state.pop("check_live", None):
        atomic_write(state_file, encoded(state))


def save_edit(store, key, state, pending, journal, state_file, previous_head=USE_CURRENT_HEAD):
    source = decode_payload(pending["digest"], pending["source"])
    with tempfile.TemporaryDirectory(prefix=".work-edit-", dir=store.root) as folder:
        draft = Path(folder) / relpath(state["file"])
        draft.parent.mkdir(parents=True, exist_ok=True)
        draft.write_bytes(source)
        with store.lock():
            pointer = store.root / "authors" / key
            head = pointer.read_text().strip() if pointer.is_file() else None
            expected = state.get("author_head", state.get("delta")) if previous_head is USE_CURRENT_HEAD else previous_head
            if head == expected:
                result = store.edit(key, Path(folder), [state["file"]])
            else:
                wanted = store.delta(key, expected)[1] if expected else {}
                value = state["file"]
                item = ["f", pending["digest"]]
                if store.manifest(store.base()).get(value) == item:
                    wanted.pop(value, None)
                else:
                    wanted[value] = item
                if head is None or store.delta(key, head)[1] != wanted:
                    raise LabError("the private author revision changed during this edit")
                result = {"delta": head}
    state.update({"revision": pending["revision"], "accepted": pending["digest"], "delta": result["delta"],
                  "author_head": result["delta"]})
    atomic_write(state_file, encoded(state))
    journal.unlink(missing_ok=True)
    return result["delta"]


def request_status(state, pending):
    from work_adapter import enabled, run

    try:
        args = ["request", "--request-id", pending["id"]]
        if enabled(state):
            response = run(state["run"], args)
            code, result = response.returncode, json.loads(response.stdout)
        else:
            code, result = live_command(state["run"], *args)
        if code or not isinstance(result, dict):
            return {"status": "read-error"}
        if result == {"status": "unknown", "requestId": pending["id"]}:
            return result
        return validate_request_receipt(state, pending, result)
    except (LabError, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        return {"status": "read-error"}


def validate_request_receipt(state, pending, result):
    executor = state.get("executor") or {}
    if "leaseId" in executor:
        if (not valid_lease(executor) or executor["run"] != str(Path(state["run"]) / "adapters/live")
                or executor["candidate"] != state["candidate"]):
            raise LabError("invalid original shared lease identity")
        owner = executor["owner"]
    else:
        owner = read_json(Path(state["run"]) / "adapters/live/owner.json")["owner"]
    expected = {"owner": owner, "candidate": state["candidate"], "version": 1, "revision": pending["base_revision"],
                 "requestId": pending["id"], "run": str(Path(state["run"]) / "adapters/live"),
                 "file": state["file"], "sourceHash": pending["digest"]}
    if (result.keys() - expected.keys() - {"reload", "draft", "status", "result", "applied"}
            or any(result.get(key) != value for key, value in expected.items())):
        raise LabError("received a live request receipt for a different version or source")
    if result.get("reload") is not pending["reload"]:
        raise LabError("live request receipt has a different reload setting")
    if type(result["version"]) is not int or type(result["revision"]) is not int:
        raise LabError("live request receipt has invalid version or revision")
    status = result.get("status")
    if status not in ("pending", "committed", "rejected", "interrupted"):
        raise LabError("unknown live request state")
    draft = Path(state["run"]) / "adapters/live/requests" / f"{pending['id']}.tsx"
    if Path(result.get("draft", "")) != draft or draft.is_symlink() or digest(user_input(draft)) != pending["digest"]:
        raise LabError("the saved live draft does not match the request digest")
    applied = validate_request_result(result, pending)
    if "applied" in result and result["applied"] is not applied:
        raise LabError("live request has a conflicting applied flag")
    return {**result, "applied": applied}


def validate_request_result(receipt, pending):
    status = receipt["status"]
    if "result" not in receipt:
        if status in ("pending", "interrupted"):
            # The offline reader can relabel a pending record after a failed socket probe.
            return False
        raise LabError("live request has no result")
    result = receipt["result"]
    if (status == "pending" or not isinstance(result, dict) or result.get("requestId") != pending["id"]
            or result.get("ok") is not (status == "committed") or "applied" in result):
        raise LabError("live request result does not match its receipt")
    if status != "committed" and "mode" not in result:
        # The producer only emits these fields when its handler throws. It
        # publishes interrupted with this result only after revision and digest changed.
        if set(result) != {"ok", "requestId", "error"} or not isinstance(result["error"], str):
            raise LabError("invalid failed live request result")
        return status == "interrupted"
    revision = pending["base_revision"]
    mode = result.get("mode")
    if "error" in result:
        raise LabError("structured live edit result also contains an error")
    if status == "committed":
        if mode not in ("unchanged", "source-only", "hot", "reload") or (mode == "reload" and not pending["reload"]):
            raise LabError("invalid committed live edit mode")
        if mode != "unchanged":
            revision += 1
        version = result.get("version")
        if (not isinstance(version, dict) or type(version.get("version")) is not int
                or version["version"] != receipt["version"] or type(version.get("revision")) is not int
                or version["revision"] != revision or not isinstance(version.get("files"), dict)
                or version["files"].get(receipt["file"]) != receipt["sourceHash"]):
            raise LabError("committed live edit contains a different version, revision, or source")
    elif (status != "rejected" or mode != "reload-required" or pending["reload"]
          or not isinstance(result.get("reason"), str) or "version" in result):
        raise LabError("invalid rejected live edit mode")
    if (type(result.get("revision")) is not int or result["revision"] != revision
            or type(result.get("i")) is not int or result["i"] != receipt["version"]
            or result.get("file") != receipt["file"] or result.get("sourceHash") != receipt["sourceHash"]):
        raise LabError("live edit result does not match its version, revision, or source")
    return status == "committed" and mode != "unchanged"


def reconcile(store, key, state, state_file, journal):
    if not journal.is_file():
        return None, None
    pending = read_json(journal)
    if state.get("accepted") == pending["digest"] and state.get("committed_request") == pending["id"]:
        journal.unlink()
        return None, None
    started = monotonic()
    result = request_status(state, pending)
    SERVER_TIMINGS["receipt"] = SERVER_TIMINGS.get("receipt", 0) + monotonic() - started
    if result is not None and result["status"] == "committed":
        pending["revision"] = result["result"]["revision"]
        state["committed_request"] = pending["id"]
        started = monotonic()
        save_edit(store, key, state, pending, journal, state_file)
        SERVER_TIMINGS["save_delta"] = monotonic() - started
        return None, result
    return pending, result


def scenario_spec(store, file, request):
    scenario = request.get("scenario")
    screen = request["screen"]
    if scenario is None and screen == "sidebar":
        scenario = json.loads((LAB / "live/sidebar.json").read_bytes())
    if scenario is None:
        if screen != "form-dock" or file not in FORM_PATHS:
            raise LabError("use form-dock, sidebar, or pass a live fixture with --scenario FILE.json")
        return []
    if not isinstance(scenario, dict) or scenario.get("path") != file or not isinstance(scenario.get("actions"), list):
        raise LabError("the live scenario must list the requested source path and its actions")
    data = encoded(scenario)
    if len(data) > 128 * 1024:
        raise LabError("live scenario exceeds 128 KiB")
    path = store.root / "scenario.json"
    atomic_write(path, data)
    return ["--scenario", str(path)]


def launch(store, key, request, state_file, *, author=None, generation=None, mode="shared", persist=True):
    from front import editable_source

    request = work_config(request)
    file = relpath(request["file"]).as_posix()
    idle = request["idle"]
    if not isinstance(idle, int) or not 10 <= idle <= 1800:
        raise LabError("private live idle time must be between 10 and 1800 seconds")
    help_text = subprocess.check_output([LAB / "live/lab", "serve", "--help"], text=True, timeout=15)
    if "--shared" not in help_text or "--scenario" not in help_text:
        raise LabError("the shared live adapter is not ready on bb")
    scenario = scenario_spec(store, file, request)
    author = author or key
    use_base = request.get("base", False)
    selected = [author] if not use_base and author in store.author_names() else ["--baseline"]
    preview = json.loads(subprocess.check_output([LAB / "lab", "--store", store.root, "preview", "--thin", *selected],
                                                 timeout=60))
    atomic_write(Path(preview["run"]) / "work-owner.json", encoded({"owner": key}))
    item = editable_source(store, file, "" if use_base else author)
    pointer = store.root / "authors" / key
    head = pointer.read_text().strip() if pointer.is_file() else None
    generation = generation or uuid.uuid4().hex
    unit = f"nsh-lab-{key}-{uuid.uuid4().hex[:12]}.service"
    state = {"generation": generation, "run": preview["run"], "file": file, "screen": request["screen"], "unit": unit,
             "candidate": preview["candidate"], "mode": mode, "config": request,
             "revision": 0, "accepted": item["entry"][1],
             "delta": preview["authors"].get(author), "author_head": head, "origin": item["origin"]}
    launching = store.root / "launching.json"
    atomic_write(launching, encoded({**state, "pid": os.getpid(), "process": process_identity(os.getpid())}))
    try:
        strategy = ["--shared", "--lazy"] if mode == "shared" else []
        subprocess.run(["systemd-run", "--user", "--quiet", "--collect", f"--unit={unit}",
                        f"--setenv=NSH_LAB_CONFIG={config_path()}",
                        "-p", "Type=exec", "-p", "RuntimeMaxSec=14400", "-p", "TimeoutStopSec=15s",
                        "-p", "KillMode=control-group", str(LAB / "lab"), "live", "--from-run", preview["run"],
                        "serve", *strategy, "--versions", "1", "--idle-seconds", str(idle),
                        "--park-seconds", str(request["park_seconds"]),
                        "--file", file, *scenario], check=True, timeout=20)
        marker = Path(preview["run"]) / "adapters/live/live.json"
        deadline = monotonic() + 120
        while not marker.is_file():
            if monotonic() >= deadline or not unit_active(unit):
                raise LabError(f"private live lease stopped before READY; see BB unit {unit}")
            sleep(0.20)
        if mode == "shared":
            state["executor"] = shared_executor(marker)
        frame = snapshot(state)
        if persist:
            atomic_write(state_file, encoded(state))
        return {**state, "status": "ready", "input": item, "frame": frame}
    except BaseException:
        stop(state)
        raise
    finally:
        if (persist and state_file.is_file() and read_json(state_file).get("unit") == unit) or not unit_active(unit):
            launching.unlink(missing_ok=True)


def pending_edit(state, content, reload):
    return {"id": str(uuid.uuid4()), "digest": digest(content), "source": base64.b64encode(content).decode("ascii"),
            "base_revision": state["revision"], "reload": reload}


def send_edit(state, pending):
    from work_adapter import enabled, run

    body = decode_payload(pending["digest"], pending["source"])
    arguments = [LAB / "lab", "live", "--from-run", state["run"], "edit", "--version", "1",
                 "--revision", str(pending["base_revision"]), "--request-id", pending["id"],
                 "--file", state["file"], "--from", "-"]
    if pending["reload"]:
        arguments.append("--reload")
    started = monotonic()
    try:
        if enabled(state):
            if not shared_executor_owns_marker(state):
                raise LabError("the original shared lease no longer owns this edit")
            run(state["run"], arguments[4:], data=body, env=work_lease_env(state))
        else:
            subprocess.run(arguments, input=body, capture_output=True, timeout=150, env=work_lease_env(state))
    except subprocess.TimeoutExpired:
        pass
    finally:
        SERVER_TIMINGS["live_edit"] = monotonic() - started


def edit_draft(store, author, file, content):
    with tempfile.TemporaryDirectory(prefix=".work-draft-", dir=store.root) as folder:
        path = Path(folder) / relpath(file)
        path.parent.mkdir(parents=True)
        path.write_bytes(content)
        with store.lock():
            return store.edit(author, Path(folder), [file])


def fallback(store, key, state, pending, state_file, journal):
    staged = key + "-stage-" + pending["id"][:8]
    with store.lock():
        store.fork_delta(key, state.get("author_head", state["delta"]), staged)
    edit_draft(store, staged, state["file"], decode_payload(pending["digest"], pending["source"]))
    config = {**state["config"], "base": False}
    try:
        result = launch(store, key, config, state_file, author=staged, generation=state["generation"],
                        mode="isolated", persist=False)
    except (LabError, OSError, subprocess.SubprocessError) as error:
        journal.unlink(missing_ok=True)
        return {"status": "fallback-failed", "error": str(error), "revision": state["revision"],
                "delta": state["delta"], "previous_version": "kept"}, 2
    frame = result.pop("frame")
    result.pop("input")
    replacement = {**result, "committed_request": pending["id"], "previous_run": state["run"]}
    pending["revision"] = replacement["revision"]
    try:
        save_edit(store, key, replacement, pending, journal, state_file, state.get("author_head", state["delta"]))
    except BaseException:
        stop(replacement)
        raise
    warning = None
    try:
        stop(state)
    except LabError as error:
        warning = str(error)
    return {"status": "ready", "mode": "isolated", "generation": replacement["generation"],
            "revision": replacement["revision"], "delta": replacement["delta"], "frame": frame,
            "reason": "The replacement changes the live component structure. An isolated runtime compiled the full candidate.",
            "previous_version": "kept until the replacement was ready", "notice": warning}, 0


def interrupted(store, key, state, pending, state_file, journal):
    try:
        stop(state)
    except LabError:
        return {"status": "pending", "request_id": pending["id"], "revision": state["revision"],
                "notice": "The interrupted lease hasn't stopped; the saved draft will be retried after it does."}, 0
    content = decode_payload(pending["digest"], pending["source"])
    retry = launch(store, key, {**state["config"], "base": False}, state_file, generation=state["generation"],
                   mode=state["mode"], persist=False)
    if retry["accepted"] != state["accepted"] or retry["delta"] != state["delta"]:
        stop(retry)
        raise LabError("restored source does not match the last committed revision")
    restored = {"sha256": state["accepted"], "delta": state["delta"], "run": retry["run"],
                "interrupted_request": pending["id"]}
    state = {key: value for key, value in retry.items() if key not in ("input", "frame", "status")}
    retry_pending = pending_edit(state, content, pending["reload"])
    # Keep the interrupted source and checkpoint even if the replacement run stops too.
    archived = store.root / "interrupted"
    archived.mkdir(exist_ok=True)
    atomic_write(archived / f"{pending['id']}.json", encoded(pending))
    state["recovering"] = {"pending": retry_pending, "restored": restored}
    atomic_write(state_file, encoded(state))
    atomic_write(journal, encoded(retry_pending))
    state.pop("recovering")
    state["restored"] = restored
    atomic_write(state_file, encoded(state))
    (store.root / "launching.json").unlink(missing_ok=True)
    send_edit(state, retry_pending)
    waiting, outcome = reconcile(store, key, state, state_file, journal)
    if waiting and outcome and outcome["status"] == "rejected":
        return conclude(store, key, state, waiting, outcome, state_file, journal)
    if waiting:
        return {"status": "pending", "request_id": retry_pending["id"], "revision": state["revision"],
                "restored": restored,
                "notice": "Restored the last accepted source and resubmitted the saved draft in a new run."}, 0
    return {"status": "ready", "generation": retry["generation"], "revision": state["revision"],
            "delta": state["delta"], "frame": snapshot(state), "restored": restored,
            "notice": "Restored the last accepted source and committed the saved draft in a new run."}, 0


def was_applied(outcome):
    return outcome is not None and outcome["status"] == "interrupted" and outcome.get("applied") is True


def save_applied(store, key, state, pending, state_file, journal):
    pending["revision"] = pending["base_revision"] + 1
    state["committed_request"] = pending["id"]
    state["applied_recovery"] = pending["digest"]
    save_edit(store, key, state, pending, journal, state_file)


def conclude(store, key, state, pending, outcome, state_file, journal):
    if pending is None:
        if outcome and outcome["status"] == "committed" and not unit_active(state["unit"]):
            return {"status": "saved", "revision": state["revision"], "delta": state["delta"],
                    "notice": "The edit was committed. Start again to reopen the saved revision."}, 0
        try:
            frame = snapshot(state)
        except (OSError, LabError, ValueError, subprocess.SubprocessError):
            state["check_live"] = True
            atomic_write(state_file, encoded(state))
            return {"status": "frame-unavailable", "revision": state["revision"], "delta": state["delta"],
                    "error": "The revision is saved. Check work status before requesting another frame."}, 1
        return {"status": "ready", "generation": state["generation"], "revision": state["revision"],
                "delta": state["delta"], "frame": frame}, 0
    if outcome and outcome["status"] == "interrupted":
        # The live controller publishes a result for interrupted edits only if
        # the revision and source already changed. Offline pending receipts have no result.
        if was_applied(outcome):
            state["check_live"] = True
            save_applied(store, key, state, pending, state_file, journal)
            if state["mode"] == "shared" and not unit_finished(state["unit"]):
                return {"status": "frame-unavailable", "revision": state["revision"], "delta": state["delta"],
                        "error": "The edit was applied once. The live draft is retained. Check work status."}, 1
            stop(state)
            result = launch(store, key, {**state["config"], "base": False}, state_file,
                            generation=state["generation"], mode=state["mode"])
            return {"status": "ready", "generation": result["generation"], "revision": result["revision"],
                    "delta": result["delta"], "frame": result["frame"],
                    "notice": "Reopened the applied source without submitting the edit again."}, 0
    if outcome and outcome["status"] == "rejected":
        refusal = outcome["result"]
        if refusal.get("mode") == "reload-required":
            return fallback(store, key, state, pending, state_file, journal)
        state["check_live"] = True
        atomic_write(state_file, encoded(state))
        journal.unlink()
        return {"status": "edit-rejected", "error": refusal.get("error", "live rejected the edit"),
                "revision": state["revision"], "delta": state["delta"]}, 1
    notice = "No terminal host receipt yet. The draft is retained; update checks the same request ID."
    if outcome and outcome["status"] == "read-error":
        notice = "The host receipt could not be read. The draft and request ID are retained."
    return {"status": "pending", "request_id": pending["id"], "revision": state["revision"], "notice": notice}, 0


def server(command, key, request):
    from front import store_path

    if not re.fullmatch(r"work-[a-f0-9]{24}", key):
        raise LabError("invalid private work identity")
    if command == "start":
        request = work_config(request)
    store = Store(LAB / store_path(key))
    finalize = command == "close" and request.get("clean") is True
    if command == "start" and not (store.root / "base.json").is_file():
        store.register_sealed_reference()
    if not store.root.is_dir():
        if finalize:
            return {"status": "cleaned", "removed_runs": [], "kept": {}}, 0
        if command in ("clean", "close", "status"):
            return {"status": "closed"}, 0
        raise LabError("no private live work; run lab work start")
    launching = store.root / "launching.json"
    if command == "status" and launching.is_file():
        progress = read_json(launching)
        process = progress.get("process")
        if unit_active(progress["unit"]) or process and process_identity(progress["pid"]) == process:
            return {"status": "starting", "file": progress["file"], "revision": progress["revision"]}, 0
    with lock(store.root / ".work-lock"):
        state_file = store.root / "work.json"
        journal = store.root / "pending-edit.json"
        state = read_json(state_file) if state_file.is_file() else None
        if command == "frame":
            if state is None or request.get("generation") != state["generation"]:
                raise LabError("frame belongs to a different work session")
            path = frame_file(state["run"], request.get("frame"))
            return {"image": base64.b64encode(path.read_bytes()).decode("ascii")}, 0
        if state and state.get("recovering"):
            recovery = state.pop("recovering")
            atomic_write(journal, encoded(recovery["pending"]))
            state["restored"] = recovery["restored"]
            atomic_write(state_file, encoded(state))
        pending, outcome = reconcile(store, key, state, state_file, journal) if state else (None, None)
        if pending and outcome and outcome["status"] == "read-error":
            if command == "close":
                return {"status": "recovery-required", "revision": state["revision"], "delta": state["delta"],
                        "pending_draft": pending["id"], "notice": "The host receipt could not be read."}, 2
            if command == "clean":
                raise LabError("recover the unconfirmed draft before cleaning this private work session")
            if command == "update":
                return conclude(store, key, state, pending, outcome, state_file, journal)
        if command in ("close", "clean") and launching.is_file():
            draft_launch = read_json(launching)
            if unit_active(draft_launch["unit"]):
                if command == "clean":
                    raise LabError("close the pending live lease before removing its previews")
                stop(draft_launch)
            launching.unlink(missing_ok=True)
        if command == "start":
            if state and unit_active(state["unit"]):
                if request != work_config(state["config"]):
                    raise LabError("this private work session is already active; close it before choosing another source")
                if pending:
                    raise LabError("a saved edit is pending; use update to resume it")
                ensure_available(state, state_file)
                from front import editable_source
                item = editable_source(store, state["file"], "" if request.get("base") and not state["delta"] else key)
                if item["entry"][1] != state["accepted"]:
                    raise LabError("the saved source changed outside the active work session")
                return {**state, "status": "ready", "input": item, "frame": snapshot(state)}, 0
            if pending:
                raise LabError("a saved edit is pending; use update to resume it")
            return launch(store, key, request, state_file,
                          mode=state["mode"] if state and not request.get("base") else "shared"), 0
        if command == "recover":
            if (not state or pending or request.get("generation") != state["generation"]
                    or not request.get("home") or not unit_active(state["unit"])):
                raise LabError("Recovery requires the current live session and no pending edit")
            if live_availability(state, recover=True, home=request["home"]) != "ready":
                raise LabError("Recovery was not verified. Check work status before retrying.")
            return {"status": "ready", "revision": state["revision"]}, 0
        if command == "status":
            actions = {}
            status = live_availability(state, actions=None if pending else actions) if state and unit_active(state["unit"]) else "closed"
            if status == "ready" and pending:
                status = "pending"
            return {**actions, "status": status, "file": state["file"] if state else None,
                    "revision": state["revision"] if state else None, "request": pending["id"] if pending else None,
                    "request_status": outcome.get("status") if outcome else ("unknown" if pending else None)}, 0
        if command == "close":
            if pending and was_applied(outcome):
                save_applied(store, key, state, pending, state_file, journal)
                pending = None
            if pending and (outcome is None or outcome["status"] in ("pending", "interrupted", "unknown", "read-error")):
                return {"status": "recovery-required", "revision": state["revision"], "delta": state["delta"],
                        "pending_draft": pending["id"],
                        "notice": "The edit outcome is unconfirmed. Run update with the saved draft before closing."}, 2
            if state:
                stop(state)
            if pending and outcome and outcome["status"] in ("rejected", "interrupted"):
                archive = store.root / "interrupted"
                archive.mkdir(exist_ok=True)
                atomic_write(archive / f"{pending['id']}.json", encoded(pending))
                journal.unlink()
            if not finalize:
                return {"status": "closed", "delta": state.get("delta") if state else None,
                        "pending_draft": pending["id"] if pending else None}, 0
            pending = None
        if command == "clean" or finalize:
            from cleanup import clean
            if pending and (outcome is None or outcome["status"] in ("pending", "interrupted", "unknown", "read-error")):
                raise LabError("recover the unconfirmed draft before cleaning this private work session")
            if state and unit_active(state["unit"]):
                raise LabError("close this private work session before removing its previews")
            pin = store.root / "applied-close.json"
            if finalize and state and state.get("applied_recovery") == state["accepted"]:
                atomic_write(pin, encoded({"delta": state["delta"]}))
            preserved = read_json(pin)["delta"] if finalize and pin.is_file() else None
            result = clean(store, key, [], private_baseline_owner=key, preserve_head=preserved)
            if preserved:
                pointer = store.root / "authors" / key
                if pointer.is_file() and pointer.read_text().strip() == preserved:
                    result["retained_applied_delta"] = preserved
                else:
                    pin.unlink(missing_ok=True)
            elif not finalize:
                pin.unlink(missing_ok=True)
            for author in store.author_names():
                if not author.startswith(key + "-stage-"):
                    continue
                auxiliary = clean(store, author, [])
                result["removed_runs"].extend(auxiliary["removed_runs"])
                result["removed_candidates"].extend(auxiliary["removed_candidates"])
                result["kept"].update(auxiliary["kept"])
            if not result["kept"]:
                state_file.unlink(missing_ok=True)
                (store.root / "scenario.json").unlink(missing_ok=True)
                journal.unlink(missing_ok=True)
                remove_tree(store.root / "interrupted")
            return {"status": "cleaned" if not result["kept"] else "partially-cleaned", **result}, 0
        if command != "update" or not state or request.get("generation") != state["generation"]:
            raise LabError("the local edit belongs to a different private work session")
        body = decode_payload(request["digest"], request["source"])
        if len(body) > MAX_EDIT:
            raise LabError("source exceeds the private live edit limit")
        if pending:
            if state.get("check_live") and (not outcome or outcome["status"] in ("pending", "unknown", "read-error")):
                raise LabError("The prior request is unconfirmed. Recovery is blocked.")
            if outcome and (outcome["status"] == "rejected" or was_applied(outcome)):
                return conclude(store, key, state, pending, outcome, state_file, journal)
            if request["digest"] != pending["digest"]:
                raise LabError("the prior edit is pending; finish its saved draft before submitting a different edit")
            if (unit_active(state["unit"]) and not (outcome and outcome["status"] == "interrupted")
                    and (state["mode"] != "shared" or shared_executor_owns_marker(state))):
                send_edit(state, pending)
                pending, outcome = reconcile(store, key, state, state_file, journal)
            elif unit_finished(state["unit"]) and (state["mode"] == "isolated" or shared_lease_finished(state) or shared_executor_dead(state)):
                # Check durable state again once the executor cannot commit any more edits.
                pending, outcome = reconcile(store, key, state, state_file, journal)
                if pending and outcome and outcome["status"] in ("unknown", "pending", "interrupted") and not was_applied(outcome):
                    return interrupted(store, key, state, pending, state_file, journal)
            return conclude(store, key, state, pending, outcome, state_file, journal)
        if not unit_active(state["unit"]):
            if outcome and outcome["status"] == "committed":
                return {"status": "saved", "revision": state["revision"], "delta": state["delta"],
                        "notice": "The edit was committed. Start again to reopen the saved revision."}, 0
            raise LabError("this private live session stopped; start again to reopen the saved revision")
        if state.get("check_live") or request["digest"] == state["accepted"]:
            ensure_available(state, state_file)
        if request["digest"] != state["accepted"]:
            if state["mode"] == "shared" and not shared_executor_owns_marker(state):
                raise LabError("the original shared lease no longer owns this edit; reopen the saved revision")
            pending = pending_edit(state, body, request.get("reload", False) and state["mode"] == "isolated")
            atomic_write(journal, encoded(pending))
            send_edit(state, pending)
            pending, outcome = reconcile(store, key, state, state_file, journal)
        return conclude(store, key, state, pending, outcome, state_file, journal)


def main(argv):
    parser = argparse.ArgumentParser(prog="lab work", description=__doc__)
    parser.add_argument("--dir", type=Path, help="private local directory when outside an OpenCode session")
    commands = parser.add_subparsers(dest="command", required=True)
    start = commands.add_parser("start", help="start one private live preview and copy the first frame")
    start.add_argument("file")
    start.add_argument("screen", nargs="?", default="form-dock")
    start.add_argument("--scenario", type=Path, help="use a local JSON scenario")
    start.add_argument("--base", action="store_true", help="start from the sealed file, ignoring your saved delta")
    start.add_argument("--idle", type=int, default=600, help="seconds before an idle lease closes")
    start.add_argument("--park-seconds", type=int, default=DEFAULT_PARK_SECONDS,
                       help="seconds before automatically unloading an idle page; 0 disables parking")
    update = commands.add_parser("update", help="apply the edit file, save the accepted delta, and copy a frame")
    update.add_argument("--reload", action="store_true", help="allow a new document for an incompatible edit")
    commands.add_parser("status", help="show the private preview state")
    recover = commands.add_parser("recover", help="confirm a new cursor position on the current field")
    recover.add_argument("--home", required=True, metavar="CONFIRMATION", help="keep the draft and move to its start using confirm_home from status")
    close = commands.add_parser("close", help="release only this private live lease")
    close.add_argument("--clean", action="store_true", help="also remove this session's eligible drafts and previews")
    commands.add_parser("clean", help="remove your inactive private previews and drafts")
    transfer = commands.add_parser("transfer", help="copy the exact accepted private delta to the shared author")
    transfer.add_argument("accepted_delta", metavar="ACCEPTED_DELTA")
    args = parser.parse_args(argv)
    if args.command == "transfer":
        command = [sys.executable, LAB / "handoff/transfer.py", "transfer", args.accepted_delta]
        if args.dir is not None:
            command.extend(["--dir", args.dir])
        return subprocess.run(command).returncode
    return client(args)
