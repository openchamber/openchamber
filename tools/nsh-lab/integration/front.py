#!/usr/bin/env python3
"""The Mac entry point to the shared NSH lab and its proof machines."""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from time import monotonic
import uuid

from machine import ConfigError, read_config, setting
from bridge import BASE, HOSTS, bounded, command_for, hex_id, route
from compose import (
    LAB, LabError, Store, check_link, describe, digest, encoded, file_at, name, read_json, read_preview, relpath,
    remove_tree, scan, session_author, verify_snapshot,
)


TIMINGS = {}
AREAS = ("live", "gallery", "replay", "native")


def workspace():
    return name(os.environ.get("NSH_LAB_WORKSPACE", "default"))


def store_path(key):
    return "integration/state" if key == "default" else f"integration/workspaces/{name(key)}"


def in_bb():
    return read_config()["local"] == "bb" and LAB == Path(setting("bb", "root")).resolve()


def bb_command(*args, scope=None):
    if in_bb():
        return [sys.executable, str(Path(__file__)), "host", *args]
    return command_for(setting("bb", "ssh"), setting("bb", "root") + "/integration/front.py", ["host", *args], scope=scope)


def invoke(command, *, data=None, capture=False, target="bb"):
    result = subprocess.run(command, input=data, stdout=subprocess.PIPE if capture else None)
    if result.returncode == 255:
        raise LabError(f"cannot reach {target} over SSH; run lab machines to check the assigned hosts")
    if result.returncode not in (0, 1, 2):
        raise LabError(f"{target} exited with code {result.returncode}")
    return result


def require_output(result):
    if result.returncode:
        raise LabError("the lab operation failed; see the message above")
    return bounded(result.stdout)


def author_for(command):
    author = session_author()
    if author:
        return author
    if command == "init":
        return f"agent-{uuid.uuid4().hex[:16]}"
    raise LabError('no session author; run export NSH_LAB_AUTHOR="$(lab shared init)" once in this terminal')


def run_spec(value):
    BB_ROOT = setting("bb", "root")
    if value.startswith("bb:"):
        path = value[3:]
    elif value.startswith(BB_ROOT + "/"):
        path = value
    elif re.fullmatch(r"[a-f0-9]{32}", value):
        path = f"{BB_ROOT}/{store_path(workspace())}/runs/{value}"
    elif Path(value).is_absolute():
        return str(Path(value).resolve()), False
    else:
        raise LabError("expected the run ID from lab shared preview --id")
    parts = Path(path).parts
    if not path.startswith(BB_ROOT + "/integration/") or ".." in parts or parts[-2] != "runs":
        raise LabError("expected a shared lab preview run")
    hex_id(parts[-1], 32)
    return path, True


def outgoing_edit(source, paths):
    source = source.resolve()
    if not source.is_dir():
        raise LabError(f"edit directory is missing: {source}")
    values = {}
    total = 0
    for value in paths:
        candidate = file_at(source, relpath(value))
        item, content = describe(candidate)
        if item and item[0] == "l":
            check_link(candidate, source)
        if content is not None:
            total += len(content)
            if total > 16 * 1024 * 1024:
                raise LabError("one shared edit may contain at most 16 MiB of file content")
        values[value] = [item, None if content is None else base64.b64encode(content).decode("ascii")]
    return bounded(encoded(values))


def receive_edit(store, author, raw):
    from bridge import decode_payload

    files = json.loads(bounded(raw))
    if not isinstance(files, dict) or not files:
        raise LabError("shared edit must list at least one source-relative path")
    scratch = Path(tempfile.mkdtemp(prefix=".shared-edit-", dir=LAB / "integration"))
    try:
        for value, (entry, payload) in sorted(files.items()):
            path = file_at(scratch, relpath(value))
            if entry is None:
                if payload is not None:
                    raise LabError("a deleted file cannot have a payload")
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            if entry == ["d"] and payload is None:
                path.mkdir(exist_ok=True)
            elif entry[0] == "l" and payload is None:
                path.symlink_to(entry[1])
                check_link(path, scratch)
            elif entry[0] in ("f", "x"):
                data = decode_payload(entry[1], payload)
                with path.open("xb") as stream:
                    stream.write(data)
                if entry[0] == "x":
                    path.chmod(0o755)
            else:
                raise LabError(f"invalid shared edit entry: {value}")
        with store.lock():
            return store.edit(author, scratch, files)
    finally:
        remove_tree(scratch)


def shared_command(args):
    key = workspace()
    if args.command == "init":
        author = author_for("init")
        info = json.loads(require_output(invoke(bb_command("init", key), capture=True)))
        print(f"Shared e48fb08b lab ready for {author}. Base {info['digest'][:12]}.", file=sys.stderr)
        print(author)
        return 0
    if args.command == "get":
        relative = relpath(args.path)
        author = "" if args.base else (session_author() or "")
        raw = require_output(invoke(bb_command("get", key, args.path, author), capture=True))
        info = json.loads(raw)
        entry, payload = info["entry"], info["data"]
        from bridge import decode_payload
        dest = file_at(args.into.resolve(), relative)
        data = decode_payload(entry[1], payload)
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open("xb") as stream:
            stream.write(data)
        dest.chmod(0o755 if entry[0] == "x" else 0o644)
        origin = info["origin"]
        if origin["kind"] == "author":
            print(f"Source: {origin['author']} revision {origin['revision'][:12]}. Use --base for the sealed file.",
                  file=sys.stderr)
        else:
            print(f"Source: sealed base {origin['base'][:12]}.", file=sys.stderr)
        print(dest)
        return 0
    if args.command == "edit":
        author = name(args.author) if args.author else author_for("edit")
        return invoke(bb_command("edit", key, author), data=outgoing_edit(args.source, args.paths)).returncode
    if args.command == "clean":
        author = author_for("clean")
        return invoke(bb_command("clean", key, author, *args.runs)).returncode
    if args.command == "preview":
        author = author_for("preview") if not args.authors and not args.baseline else ""
        flags = (["--baseline"] if args.baseline else []) + args.authors
        result = invoke(bb_command("preview", key, author, *flags), capture=args.id)
        if args.id:
            if result.returncode:
                sys.stderr.buffer.write(result.stdout)
            else:
                print(json.loads(result.stdout)["run_id"])
        return result.returncode
    if args.command == "check":
        run, shared = run_spec(args.run)
        if not shared:
            raise LabError("shared checks require a run from lab shared preview")
        return shared_check(run, args.areas, args.timeout)
    if args.command == "handoff":
        command = [sys.executable, LAB / "handoff/handoff.py", "fetch", "--workspace", key,
                   "--run", args.run, "--candidate", args.candidate, "--parent", args.parent]
        if args.base is not None:
            command.extend(["--base", args.base])
        return subprocess.run(command).returncode
    return invoke(bb_command(args.command, key)).returncode


def shared_check(run, areas, timeout):
    if not 1 <= timeout <= 3600:
        raise LabError("check timeout must be between 1 and 3600 seconds")
    plan = json.loads(require_output(invoke(bb_command("check-begin", run, *areas), capture=True)))
    token = plan["attempt"]
    remote = {}
    for area in areas:
        print(f"Checking {area} for {plan['candidate'][:12]}…", file=sys.stderr)
        try:
            if area in HOSTS:
                result = route(area, f"bb:{run}", ["__coverage_check", token, str(timeout)], capture=True)
                remote[area] = json.loads(require_output(result))
            else:
                result = invoke(bb_command("check-probe", run, area, token, str(timeout)), capture=True)
                require_output(result)
        except (LabError, OSError, ValueError) as error:
            print(f"{area}: {error}", file=sys.stderr)
    return invoke(bb_command("check-finish", run, token), data=encoded(remote)).returncode


def adapter(area, value, args):
    if area == "live" and args[:1] == ["shot"] and any(flag in args for flag in ("--help", "-h")):
        print("Usage: lab live --from-run RUN_ID shot --version NUMBER [--out IMAGE.png]\n"
              "Use --out to copy the frame to a new PNG on this Mac.")
        return 0
    if area == "native" and args[:1] == ["window"] and any(flag in args for flag in ("--help", "-h")):
        print("Usage: lab native --from-run RUN_ID window --quick --out IMAGE.png\n"
              "Use --out to save the verified native frame on this Mac.")
        return 0
    run, shared = run_spec(value)
    if area in HOSTS:
        return route(area, "bb:" + run if shared else run, args)
    if not shared:
        raise LabError(f"{area} runs on bb; create a shared preview with lab shared preview")
    if not args:
        raise LabError(f"give {area} an adapter command")
    request = list(args)
    payload = None
    destination = None
    native_window = area == "native" and request[0] == "window"
    if area == "live" and request[0] == "edit" and "--from" in request:
        index = request.index("--from") + 1
        if index == len(request):
            raise LabError("live edit expects --from FILE or --from -")
        if request[index] != "-":
            payload = bounded(Path(request[index]).read_bytes())
            request[index] = "-"
    if ("--out" in request) and ((area == "live" and request[0] == "shot") or native_window):
        index = request.index("--out")
        if index + 1 == len(request):
            raise LabError("frame output expects --out IMAGE.png")
        destination = Path(request[index + 1]).absolute()
        if os.path.lexists(destination):
            raise LabError(f"refusing to overwrite screenshot: {destination}")
        del request[index:index + 2]
    if native_window and "--image" in request:
        raise LabError("use --quick --out IMAGE.png to save native frames on the Mac")
    if destination is None:
        return invoke(bb_command("adapter", area, run, *request), data=payload).returncode
    if native_window:
        if "--quick" not in request:
            raise LabError("native window --out requires --quick")
        shot = json.loads(require_output(invoke(bb_command("adapter", area, run, *request, "--image"), capture=True)))
    else:
        shot = json.loads(require_output(invoke(bb_command("capture", run, *request), capture=True)))
    png = base64.b64decode(shot.pop("image"), validate=True)
    if not png.startswith(b"\x89PNG\r\n\x1a\n"):
        raise LabError("the adapter did not return a PNG")
    if native_window and digest(png) != shot["png"]:
        raise LabError("native capture digest mismatch")
    with destination.open("xb") as stream:
        stream.write(png)
    print(json.dumps({**shot, "path": str(destination)}))
    return 0


def capture(run, request, *, env=None, runner=None):
    if request[:1] != ["shot"]:
        raise LabError("only live screenshots can be copied through this route")
    executable = str(LAB / "lab")
    started = monotonic()
    result = (runner(run, request, timeout=None, env=env) if runner else
              subprocess.run([executable, "live", "--from-run", run, *request], stdout=subprocess.PIPE, env=env))
    TIMINGS["capture"] = monotonic() - started
    started = monotonic()
    shot = json.loads(require_output(result))
    artifact = Path(shot["path"]).resolve()
    if artifact.parent != Path(run).resolve() / "adapters/live" or not re.fullmatch(r"v\d+-r\d+-\d+\.png", artifact.name):
        raise LabError("screenshot is outside this run's live evidence directory")
    if artifact.stat().st_size > 10 * 1024 * 1024:
        raise LabError("screenshot exceeds 10 MiB")
    data = artifact.read_bytes()
    image = base64.b64encode(data).decode("ascii")
    TIMINGS["encode"] = monotonic() - started
    TIMINGS["png_bytes"] = len(data)
    return {**shot, "image": image}


def host(args):
    action, key, *rest = args
    if action in ("group-join", "group-status", "group-view", "group-touch"):
        from group import backend
        print(json.dumps(backend(action.removeprefix("group-"), key, rest)))
        return 0
    if action == "adapter":
        area, run, *command = (key, *rest)
        if area not in ("live", "native"):
            raise LabError("this adapter runs on its assigned proof VM")
        executable = str(LAB / "lab")
        os.execv(executable, [executable, area, "--from-run", run, *command])
    if action == "capture":
        print(json.dumps(capture(key, rest)))
        return 0
    if action == "profile":
        _, report, source, _ = read_preview(key, verify=False)
        candidate = report["candidate"]
        return profile(source, candidate, source.parent.parent / "candidate-index" / f"{candidate}.json")
    if action.startswith("check-"):
        from assess import begin, finish, local_probe
        if action == "check-begin":
            result, code = begin(key, rest), 0
        elif action == "check-probe":
            area, attempt, timeout = rest
            result, code = local_probe(key, area, attempt, int(timeout)), 0
        elif action == "check-finish":
            attempt, = rest
            result, code = finish(key, attempt, json.loads(bounded(sys.stdin.buffer.read(32 * 1024 * 1024 + 1))))
        else:
            raise LabError("unknown shared check operation")
        print(json.dumps(result, indent=2, sort_keys=True))
        return code
    if action.startswith("work-"):
        import front
        from work import compact_frame, server
        payload = json.loads(bounded(sys.stdin.buffer.read(32 * 1024 * 1024 + 1)))
        from work import SERVER_TIMINGS
        from work_adapter import LOCAL_UPDATE, TIMINGS as inline_timings
        started = monotonic()
        local_update = LOCAL_UPDATE.set(action == "work-update" and payload.get("local_full_frame") is True)
        try:
            result, code = server(action.removeprefix("work-"), key, payload)
        finally:
            LOCAL_UPDATE.reset(local_update)
        if action == "work-update" and code == 0:
            compact_frame(result, payload)
        result["bb_profile"] = {**front.TIMINGS, **SERVER_TIMINGS, **inline_timings, "total": monotonic() - started}
        print(json.dumps(result, indent=2, sort_keys=True))
        return code
    store = Store(LAB / store_path(key))
    if action == "init":
        if (store.root / "base.json").is_file():
            receipt = store.base()
            if receipt["label"] != BASE:
                raise LabError("shared store is already bound to a different base")
        else:
            receipt = store.register_sealed_reference()
        print(json.dumps(receipt))
        return 0
    if action == "get":
        value, author = rest
        print(json.dumps(editable_source(store, value, author)))
        return 0
    if action == "edit":
        author, = rest
        print(json.dumps(receive_edit(store, author, sys.stdin.buffer.read(32 * 1024 * 1024 + 1))))
        return 0
    if action == "clean":
        from cleanup import clean
        author, *runs = rest
        print(json.dumps(clean(store, author, runs), indent=2, sort_keys=True))
        return 0
    environ = os.environ.copy()
    if action == "preview":
        author, *rest = rest
        environ.pop("OPENCODE_SESSION_ID", None)
        environ["NSH_LAB_AUTHOR"] = author
        rest = ["--thin", *rest]
    elif action not in ("status", "verify"):
        raise LabError("unknown shared lab operation")
    executable = str(LAB / "lab")
    os.execve(executable, [executable, "--store", str(store.root), action, *rest], environ)


def editable_source(store, value, author):
    relative = relpath(value)
    with store.lock():
        base = store.base()
        if author and (store.root / "authors" / name(author)).is_file():
            revision, changes = store.delta(author)
            if value in changes:
                entry = changes[value]
                if entry is None or entry[0] not in ("f", "x"):
                    raise LabError(f"your revision does not have a regular file at {value}; use --base for the sealed file")
                data = store.blob(entry)
                return {"entry": entry, "data": base64.b64encode(data).decode("ascii"),
                        "origin": {"kind": "author", "author": author, "revision": revision}}
    entry, data = describe(file_at(store.base_source(base), relative))
    if data is None or entry != store.manifest(base).get(value):
        raise LabError(f"sealed source does not have a regular file at {value}")
    return {"entry": entry, "data": base64.b64encode(data).decode("ascii"),
            "origin": {"kind": "base", "base": base["label"]}}


def machines():
    inventory = [
        ("bb", ["shared", "live", "native"], lambda: bb_command("health", "default")),
        ("gallery", ["gallery"],
         lambda: command_for(HOSTS["gallery"], setting("gallery", "root") + "/integration/front.py", ["health", "gallery"])),
        ("replay", ["replay"],
         lambda: command_for(HOSTS["replay"], setting("replay", "root") + "/integration/front.py", ["health", "replay"])),
    ]

    def inspect(item):
        machine, areas, build_command = item
        try:
            result = subprocess.run(build_command(), capture_output=True, text=True, timeout=20)
        except (ConfigError, OSError, subprocess.SubprocessError) as error:
            return {"machine": machine, "areas": areas, "available": False, "message": str(error)}
        record = {"machine": machine, "areas": areas, "available": result.returncode == 0,
                  "check": "adapter-executables-only"}
        if result.returncode:
            record["message"] = result.stderr.strip() or "lab adapter is unavailable"
        else:
            record["adapters"] = json.loads(result.stdout)
        return record

    with ThreadPoolExecutor(max_workers=len(inventory)) as pool:
        print(json.dumps(list(pool.map(inspect, inventory)), indent=2))
    return 0


def health(areas, root):
    result = {}
    for area in areas:
        path = root / area / "lab"
        result[area] = path.is_file() and not path.is_symlink() and os.access(path, os.X_OK)
    print(json.dumps(result))
    return 0 if result and all(result.values()) else 2


def profile(source, candidate, cache):
    samples = []
    for mode in ("full", "cached", "cached", "cached"):
        measures = {"mode": mode}
        started = monotonic()
        if mode == "full":
            manifest = scan(source, readonly=True, measures=measures)
            if digest(encoded(manifest)) != candidate:
                raise LabError("preview source no longer matches its receipt")
        else:
            verify_snapshot(source, candidate, cache, measures)
        measures["seconds"] = round(monotonic() - started, 4)
        samples.append(measures)
    print(json.dumps(samples))
    return 0


def main():
    verb, *args = sys.argv[1:]
    if verb == "group":
        from group import main as group
        return group(args)
    if verb == "machines":
        return machines()
    if verb == "work":
        from work import main as work
        return work(args)
    if verb == "adapter":
        area, flag, run, *args = args
        if area not in AREAS or flag != "--from-run":
            raise LabError("expected lab AREA --from-run RUN_ID COMMAND")
        return adapter(area, run, args)
    if verb == "health":
        return health(args, LAB)
    if verb == "vm-profile":
        area, identifier = args
        if area not in HOSTS:
            raise LabError("unknown remote area")
        path = LAB / "integration/remote" / area / hex_id(identifier, 32)
        receipt = read_json(path / "snapshot/receipt.json")
        return profile(path / "snapshot/source", receipt["candidate"], path / "snapshot-index.json")
    if verb == "host":
        if args[:1] == ["health"]:
            return health(["live", "native"], LAB)
        return host(args)
    if verb != "shared":
        raise LabError("expected lab shared or lab machines")
    parser = argparse.ArgumentParser(prog="lab shared", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("init", help="open the sealed base and identify this session's author")
    commands.add_parser("status", help="show the shared base, revisions, and last good")
    commands.add_parser("verify", help="verify the shared base and last good")
    get = commands.add_parser("get", help="copy the current author file or its exact sealed source")
    get.add_argument("path")
    get.add_argument("--into", required=True, type=Path)
    get.add_argument("--base", action="store_true", help="ignore this author's changes and get the sealed file")
    edit = commands.add_parser("edit", help="publish explicitly listed files for this session's author")
    edit.add_argument("source", type=Path)
    edit.add_argument("paths", nargs="+")
    edit.add_argument("--author")
    cleanup = commands.add_parser("clean", help="remove only this author's inactive, exclusively owned previews")
    cleanup.add_argument("runs", nargs="*", help="optional run IDs, otherwise clean every eligible owned preview")
    preview = commands.add_parser("preview", help="preview this session's changes or explicitly selected authors")
    preview.add_argument("authors", nargs="*")
    preview.add_argument("--baseline", action="store_true")
    preview.add_argument("--id", action="store_true", help="print only the run ID")
    checks = commands.add_parser("check", help="check one shared preview on the machines for the selected areas")
    checks.add_argument("run")
    checks.add_argument("areas", nargs="+", choices=AREAS)
    checks.add_argument("--timeout", type=int, default=180)
    handoff = commands.add_parser("handoff", help="fetch the current confirmed candidate into a private directory")
    handoff.add_argument("run", type=lambda value: hex_id(value, 32))
    handoff.add_argument("candidate", type=lambda value: hex_id(value, 64))
    handoff.add_argument("--parent", required=True, type=Path)
    handoff.add_argument("--base", type=Path)
    return shared_command(parser.parse_args(args))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (LabError, OSError, ValueError, TypeError, KeyError, RuntimeError, subprocess.SubprocessError) as error:
        print(f"lab: {error}", file=sys.stderr)
        sys.exit(2)
