#!/usr/bin/env python3
"""Export a promoted NSH lab delta and verify or unpack it off the lab host."""

import argparse
import base64
from collections import deque
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import select
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
from time import monotonic
import unicodedata

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))
from machine import setting

from compose import (
    LAB, SEALED_BASE, SEALED_MANIFEST, LabError, Store, changed_paths, digest, encoded, hierarchy_conflicts, materialize,
    name, read_json, relpath, remove_tree, scan,
)


LIMIT = 48 * 1024 * 1024
BASE_IDLE_SECONDS = 90
BASE_TOTAL_SECONDS = 3600
BASE_ARCHIVE = "base-e48fb08b.tar.gz"
BASE_ARCHIVE_SHA256 = "de79fc15c22db656a20b29639423c03d8ace30b2b52f0d7a65521a08f2e768af"


def identifier(value, length=64):
    if not isinstance(value, str) or not re.fullmatch(f"[0-9a-f]{{{length}}}", value):
        raise LabError("invalid digest or run identifier")
    return value


def export(root, run_id, candidate):
    store = Store(root)
    with (root / ".lock").open("rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_SH)
        verdict = read_json(root / "last-good.json")
        if (verdict["run_id"], verdict["candidate"]) != (run_id, candidate):
            raise LabError("requested run and candidate are not the store's last good")
        if verdict["status"] != "pass" or verdict["promoted"] is not True or verdict["unverified_paths"]:
            raise LabError("candidate has no promoted passing result")
        run = root / "runs" / run_id
        if Path(verdict["run"]) != run or verdict["base"] != store.base():
            raise LabError("promotion does not match its run or base")
        if "assessment" in verdict:
            assessment = Path(verdict["assessment"])
            if assessment != run / "assessments" / identifier(assessment.name, 32):
                raise LabError("promotion does not match its assessment")
            completed = assessment / "result.json"
        else:
            completed = run / "result.json"
        if read_json(completed) != verdict:
            raise LabError("promotion differs from the completed receipt")
        base = verdict["base"]
        before = store.manifest(base)
        snapshot = root / "candidates" / candidate
        if snapshot.is_dir() or snapshot.is_symlink():
            after = scan(snapshot, readonly=True)
        else:
            plan = store.candidate_plan(base, candidate)
            if plan is None:
                raise LabError("confirmed candidate has neither a snapshot nor a delta plan")
            after, _ = plan
        if digest(encoded(after)) != candidate:
            raise LabError("stored snapshot differs from confirmed candidate")
        check_links(after)
        paths = changed_paths(before, after)
        if not paths or paths != verdict["changed_paths"] or paths != verdict["verified_paths"]:
            raise LabError("promotion does not cover exactly the changed paths")
        checks = []
        for check in verdict["checks"]:
            if check["code"] != 0 or check["error"] is not None:
                raise LabError("promotion contains a failed check")
            coverage = check["coverage"]
            checks.append({"name": name(check["name"]), "code": 0,
                           "paths": sorted(set(coverage["paths"]) & set(paths))
                           if coverage["state"] == "declared" else []})
        changes = {path: {"before": before.get(path), "after": after.get(path)} for path in paths}
        validate_checks(checks, changes)
        blobs = {}
        size = 0
        for key in sorted(blob_ids(changes)):
            blob = root / "blobs" / key
            if blob.stat().st_size > LIMIT - size:
                raise LabError("changed blobs exceed the handoff limit")
            data = store.blob(["f", key])
            size += len(data)
            blobs[key] = base64.b64encode(data).decode("ascii")
        payload = encoded({"schema": 1, "base": base, "run": run_id, "candidate": candidate,
                           "checks": checks, "changes": changes, "blobs": blobs})
        if len(payload) > LIMIT:
            raise LabError("package exceeds the handoff limit")
    return payload


def entry(value):
    if value is None or value == ["d"]:
        return
    if not isinstance(value, list) or len(value) != 2 or not isinstance(value[1], str):
        raise LabError("invalid manifest entry")
    kind, value = value
    if kind in ("f", "x"):
        identifier(value)
    elif kind != "l" or not value or os.path.isabs(value) or "\x00" in value:
        raise LabError("invalid manifest entry")


def blob_ids(changes):
    return {change["after"][1] for change in changes.values()
            if change["after"] and change["after"][0] in ("f", "x")}


def validate_checks(checks, changes):
    covered = set()
    labels = set()
    for check in checks:
        label = name(check["name"])
        paths = check["paths"]
        if (set(check) != {"name", "code", "paths"} or check["code"] != 0 or label in labels
                or not isinstance(paths, list) or paths != sorted(set(paths)) or not set(paths) <= changes.keys()):
            raise LabError("invalid check summary")
        covered.update(paths)
        labels.add(label)
    if not changes or covered != changes.keys():
        raise LabError("checks do not cover the complete delta")


def load(raw, pin):
    if len(raw) > LIMIT or digest(raw) != pin:
        raise LabError("package does not match its trusted SHA-256")
    package = json.loads(raw)
    if raw != encoded(package) or set(package) != {"schema", "base", "run", "candidate", "checks", "changes", "blobs"}:
        raise LabError("invalid handoff package")
    if package["schema"] != 1 or package["base"]["schema"] != 1 or set(package["base"]) != {"schema", "label", "digest"}:
        raise LabError("unsupported handoff or base schema")
    name(package["base"]["label"])
    identifier(package["base"]["digest"])
    identifier(package["run"], 32)
    identifier(package["candidate"])
    changes = package["changes"]
    for path, change in changes.items():
        relpath(path)
        if "\x00" in path or set(change) != {"before", "after"} or change["before"] == change["after"]:
            raise LabError("invalid delta entry")
        entry(change["before"])
        entry(change["after"])
    validate_checks(package["checks"], changes)
    if set(package["blobs"]) != blob_ids(changes):
        raise LabError("package has missing or unrelated blobs")
    blobs = {}
    for key, value in package["blobs"].items():
        content = base64.b64decode(value, validate=True)
        if digest(content) != key:
            raise LabError("changed blob digest mismatch")
        blobs[key] = content
    return package, blobs


def outside_checkout(path):
    for parent in (path, *path.parents):
        if os.path.lexists(parent / ".git"):
            raise LabError("use a separate tree outside any Git checkout")
    return path


def mac_path(path):
    return unicodedata.normalize("NFD", path).casefold()


def check_links(manifest):
    aliases = {mac_path(path): item for path, item in manifest.items()}
    if len(aliases) != len(manifest):
        raise LabError("candidate paths collide on a case-insensitive Mac volume")
    check_targets(manifest, lambda path: path)
    check_targets(aliases, mac_path)


def check_targets(aliases, key):
    for path, item in aliases.items():
        if item[0] != "l":
            continue
        parts = path.split("/")[:-1]
        pending = deque(item[1].split("/"))
        followed = 1
        while pending:
            part = pending.popleft()
            if part in ("", "."):
                continue
            if part == "..":
                if not parts:
                    raise LabError(f"symlink escapes source: {path}")
                parts.pop()
                continue
            target = aliases.get(key("/".join([*parts, part])))
            if not target or target[0] != "l":
                parts.append(part)
                continue
            followed += 1
            if followed > 40:
                raise LabError(f"cannot resolve symlink: {path}")
            pending.extendleft(reversed(target[1].split("/")))


def reconstruct(package, base):
    before = scan(base)
    if digest(encoded(before)) != package["base"]["digest"]:
        raise LabError("separate base copy does not match the confirmed base")
    after = before.copy()
    for path, change in package["changes"].items():
        if before.get(path) != change["before"]:
            raise LabError("delta conflicts with its base")
        if change["after"] is None:
            del after[path]
        else:
            after[path] = change["after"]
    if next(hierarchy_conflicts(after), None) or digest(encoded(after)) != package["candidate"]:
        raise LabError("delta does not reconstruct the confirmed candidate")
    check_links(after)
    return after


def private_parent(parent):
    mode = parent.stat()
    if not parent.is_dir() or mode.st_uid != os.getuid() or mode.st_mode & 0o077:
        raise LabError("output parent must be private")
    return parent


def unpack(package, blobs, base, manifest, parent):
    if parent.is_relative_to(base):
        raise LabError("output parent must be separate from the base")
    root = Path(tempfile.mkdtemp(prefix="nsh-candidate-", dir=parent))
    try:
        payloads = {path: (item, blobs[item[1]]) for path in package["changes"]
                    if (item := manifest.get(path)) and item[0] in ("f", "x")}
        materialize(base, manifest, payloads, root / "source")
    except BaseException:
        remove_tree(root)
        raise
    return root / "source"


def bb_command(*args):
    from front import in_bb

    if in_bb():
        return [sys.executable, LAB / "handoff/handoff.py", *args]
    from bridge import BB, command_for

    return command_for(BB, setting("bb", "root") + "/handoff/handoff.py", args)


def receive(command, destination, limit, timeout, *, idle=None):
    started = monotonic()
    deadline = started + timeout
    progress = started
    size = 0

    def timed_out():
        reason = "total time limit" if monotonic() >= deadline else "no progress"
        return LabError(f"BB handoff timed out ({reason}, {size} bytes received in {monotonic() - started:.1f}s)")

    def remaining(now):
        stop = min(deadline, progress + idle) if idle is not None else deadline
        if now >= stop:
            raise timed_out()
        return stop - now

    with subprocess.Popen(command, stdout=subprocess.PIPE, stdin=subprocess.DEVNULL) as process:
        try:
            while True:
                wait = remaining(monotonic())
                if not select.select([process.stdout], [], [], wait)[0]:
                    raise timed_out()
                remaining(monotonic())
                block = os.read(process.stdout.fileno(), 1024 * 1024)
                received = monotonic()
                remaining(received)
                if not block:
                    break
                progress = received
                size += len(block)
                if size > limit:
                    raise LabError("BB handoff response exceeds its size limit")
                destination.write(block)
            status = process.wait(timeout=remaining(monotonic()))
            remaining(monotonic())
            if status:
                raise LabError("BB could not provide the requested handoff")
        except subprocess.TimeoutExpired as error:
            raise timed_out() from error
        finally:
            if process.poll() is None:
                process.kill()
    remaining(monotonic())


def fetch_response(workspace, run, candidate):
    command = bb_command("serve", "--workspace", workspace, "--run", run, "--candidate", candidate)
    response = io.BytesIO()
    receive(command, response, LIMIT + 65, 90)
    header, separator, raw = response.getvalue().partition(b"\n")
    if not separator:
        raise LabError("BB returned no confirmed handoff package")
    pin = identifier(header.decode("ascii"))
    package, blobs = load(raw, pin)
    if package["run"] != run or package["candidate"] != candidate:
        raise LabError("BB response does not match requested run and candidate")
    return package, blobs, pin, raw


def fetch_base(folder):
    archive = folder / BASE_ARCHIVE
    sha = hashlib.sha256()
    with archive.open("xb") as stream:
        receive(bb_command("serve-base"), stream, 128 * 1024 * 1024, BASE_TOTAL_SECONDS, idle=BASE_IDLE_SECONDS)
    with archive.open("rb") as stream:
        while block := stream.read(1024 * 1024):
            sha.update(block)
    if sha.hexdigest() != BASE_ARCHIVE_SHA256:
        raise LabError("BB archive does not match the sealed base SHA-256")
    # This exact archive is pinned above. macOS BSD tar treats the tracked
    # ._index.tsx as AppleDouble metadata and skips the file.
    with tarfile.open(archive, "r:gz") as stream:
        stream.extractall(folder)
    return folder / "base-e48fb08b"


def fetch(args):
    from front import in_bb

    parent = private_parent(outside_checkout(args.parent.resolve(strict=True)))
    package, blobs, pin, raw = fetch_response(name(args.workspace), identifier(args.run, 32), identifier(args.candidate))
    if package["base"] != {"schema": 1, "label": SEALED_BASE, "digest": SEALED_MANIFEST}:
        raise LabError("BB handoff does not use the sealed e48fb08b base")
    if args.base or in_bb():
        sealed = args.base or Path(setting("local", "base"))
        base = sealed.resolve(strict=True)
        if args.base is None and base != sealed:
            raise LabError("BB sealed source must be a direct directory")
        base = outside_checkout(base)
        source = unpack(package, blobs, base, reconstruct(package, base), parent)
    else:
        if shutil.disk_usage(parent).free < 1024**3:
            raise LabError("reserve 1 GiB for the sealed base and candidate, or provide --base")
        folder = Path(tempfile.mkdtemp(prefix=".nsh-base-", dir=parent))
        try:
            base = fetch_base(folder)
            source = unpack(package, blobs, base, reconstruct(package, base), parent)
        finally:
            remove_tree(folder)
    bundle = source.parent / "delta.json"
    try:
        bundle.write_bytes(raw)
        (source.parent / "delta.sha256").write_text(pin + "\n", encoding="ascii")
    except BaseException:
        remove_tree(source.parent)
        raise
    return {"base": package["base"], "run": package["run"], "candidate": package["candidate"],
            "checks": package["checks"], "sha256": pin, "source": str(source), "package": str(bundle)}


def serve_base(output):
    directory = os.open(LAB / "integration", os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY)
    try:
        fd = os.open(BASE_ARCHIVE, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW, dir_fd=directory)
    finally:
        os.close(directory)
    # Send the verified snapshot even if the installed archive changes during delivery.
    with os.fdopen(fd, "rb") as source, tempfile.TemporaryFile() as snapshot:
        if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
            raise LabError("expected a regular base archive")
        sha = hashlib.sha256()
        while block := source.read(1024 * 1024):
            if snapshot.tell() + len(block) > 128 * 1024 * 1024:
                raise LabError("base archive exceeds the transfer limit")
            sha.update(block)
            snapshot.write(block)
        if sha.hexdigest() != BASE_ARCHIVE_SHA256:
            raise LabError("base archive does not match the sealed SHA-256")
        snapshot.seek(0)
        shutil.copyfileobj(snapshot, output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="verb", required=True)
    send = commands.add_parser("export")
    send.add_argument("--store", type=Path, required=True)
    send.add_argument("--run", required=True)
    send.add_argument("--candidate", required=True)
    serve = commands.add_parser("serve")
    receive = commands.add_parser("fetch")
    for command in (serve, receive):
        command.add_argument("--workspace", required=True)
        command.add_argument("--run", required=True)
        command.add_argument("--candidate", required=True)
    receive.add_argument("--parent", type=Path, required=True)
    receive.add_argument("--base", type=Path)
    commands.add_parser("serve-base")
    for verb in ("verify", "unpack"):
        receive = commands.add_parser(verb)
        receive.add_argument("package", type=Path)
        receive.add_argument("--sha256", required=True)
        receive.add_argument("--base", type=Path, required=True)
        if verb == "unpack":
            receive.add_argument("--parent", type=Path, required=True)
    args = parser.parse_args()
    if args.verb in ("export", "serve"):
        if args.verb == "serve":
            from front import store_path

            root = LAB / store_path(name(args.workspace))
            if root.resolve(strict=True) != root:
                raise LabError("workspace must be a direct store directory")
        else:
            root = args.store.resolve(strict=True)
        payload = export(root, identifier(args.run, 32), identifier(args.candidate))
        if args.verb == "serve":
            sys.stdout.buffer.write((digest(payload) + "\n").encode("ascii"))
        else:
            print(digest(payload), file=sys.stderr)
        sys.stdout.buffer.write(payload)
        return
    if args.verb == "serve-base":
        serve_base(sys.stdout.buffer)
        return
    if args.verb == "fetch":
        print(json.dumps(fetch(args), sort_keys=True))
        return
    with args.package.open("rb") as stream:
        package, blobs = load(stream.read(LIMIT + 1), identifier(args.sha256))
    base = outside_checkout(args.base.resolve(strict=True))
    manifest = reconstruct(package, base)
    receipt = {key: package[key] for key in ("base", "run", "candidate", "checks")}
    if args.verb == "unpack":
        parent = private_parent(outside_checkout(args.parent.resolve(strict=True)))
        receipt["source"] = str(unpack(package, blobs, base, manifest, parent))
    print(json.dumps(receipt, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (LabError, OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError,
            subprocess.SubprocessError) as error:
        sys.exit(f"handoff: {error}")
