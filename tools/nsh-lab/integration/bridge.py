#!/usr/bin/env python3
"""Resume candidate-only transfers to the gallery or replay proof VM."""

import argparse
import base64
from collections.abc import Mapping
import fcntl
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile

from compose import (
    LabError, Store, atomic_write, digest, encoded, hierarchy_conflicts, materialize, read_json,
    read_preview, relpath, remove_tree, runtime_env, verify_snapshot,
)
from machine import setting, ssh_options
from ssh_session import session_command


def __getattr__(name):
    if name == "BB":
        return setting("bb", "ssh")
    raise AttributeError(name)


class ProofHosts(Mapping):
    def __len__(self):
        return 2

    def __contains__(self, role):
        return role in ("gallery", "replay")

    def __iter__(self):
        return iter(("gallery", "replay"))

    def __getitem__(self, role):
        if role not in self:
            raise KeyError(role)
        return setting(role, "ssh")


BASE = "e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4"
HOSTS = ProofHosts()
SSH = ["ssh", *ssh_options(), "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "UpdateHostKeys=no",
       "-o", "ControlPath=none", "-o", "ConnectTimeout=10"]
MAX_TRANSFER = 32 * 1024 * 1024
ROOT = Path(__file__).resolve().parent


def hex_id(value, length):
    if not isinstance(value, str) or len(value) != length or not re.fullmatch(r"[a-f0-9]+", value):
        raise LabError(f"invalid {length}-character hexadecimal identifier")
    return value


def export(argument, blobs):
    run, report, source, after = read_preview(argument, materialize_source=False)
    base = report["base"]
    if base["label"] != BASE:
        raise LabError("the remote proof VMs use the sealed e48fb08b base")
    store = Store(run.parent.parent)
    before = store.manifest(base)
    changes = {path: after.get(path) for path in set(before) | set(after) if before.get(path) != after.get(path)}
    if not blobs:
        offer = {"schema": 1, "run": hex_id(run.name, 32), "base": base, "candidate": report["candidate"],
                 "changes": changes}
        return bounded(encoded(offer))
    by_digest = {item[1]: path for path, item in changes.items() if item and item[0] in ("f", "x")}
    lines = []
    size = 0
    for key in blobs:
        if key not in by_digest:
            raise LabError("requested blob is not a changed file in this candidate")
        path = (source / by_digest[key]) if source.is_dir() else (store.root / "blobs" / key)
        if path.stat().st_size > MAX_TRANSFER:
            raise LabError(f"changed file exceeds the transfer limit: {by_digest[key]}")
        data = path.read_bytes()
        if digest(data) != key:
            raise LabError("candidate changed during transfer")
        record = encoded({"digest": key, "data": base64.b64encode(data).decode("ascii")})
        size += len(record)
        if size > MAX_TRANSFER:
            raise LabError("changed files exceed the transfer limit")
        lines.append(record)
    return b"".join(lines)


def bounded(data):
    if not data or len(data) > MAX_TRANSFER:
        raise LabError("empty transfer or transfer exceeds 32 MiB")
    return data


def decode_payload(key, payload):
    hex_id(key, 64)
    data = base64.b64decode(payload, validate=True)
    if digest(data) != key:
        raise LabError("transferred blob digest mismatch")
    return data


def blob_ids(offer):
    return {item[1] for item in offer["changes"].values() if item and item[0] in ("f", "x")}


def remote_paths(area, run):
    if area not in HOSTS:
        raise LabError("unknown remote area")
    remote = ROOT / "remote" / area
    return ROOT.parent / area, remote / hex_id(run, 32), remote / "blobs"


def check_offer(raw):
    offer = json.loads(bounded(raw))
    if offer["schema"] != 1 or offer["base"]["label"] != BASE:
        raise LabError("unsupported transfer schema or base")
    hex_id(offer["run"], 32)
    hex_id(offer["base"]["digest"], 64)
    hex_id(offer["candidate"], 64)
    for path, item in offer["changes"].items():
        relpath(path)
        if item is None or item == ["d"]:
            continue
        mode, value = item
        if mode in ("f", "x"):
            hex_id(value, 64)
        elif mode != "l" or not isinstance(value, str) or os.path.isabs(value):
            raise LabError(f"invalid candidate entry: {path}")
    return offer


def prepare_manifest(base_source, offer, index):
    manifest = verify_snapshot(base_source, offer["base"]["digest"], index)
    for path, item in offer["changes"].items():
        if item is None:
            if path not in manifest:
                raise LabError(f"transferred deletion is absent from base: {path}")
            del manifest[path]
        else:
            manifest[path] = item
    conflict = next(hierarchy_conflicts(manifest), None)
    if conflict:
        raise LabError(f"invalid candidate hierarchy: {conflict}")
    if digest(encoded(manifest)) != offer["candidate"]:
        raise LabError("reconstructed candidate manifest digest mismatch")
    return manifest


def valid_blob(cache, key):
    path = cache / key
    return (not path.is_symlink() and path.is_file() and not path.stat().st_mode & 0o222
            and digest(path.read_bytes()) == key)


def prepare(area, raw):
    offer = check_offer(raw)
    adapter, route, cache = remote_paths(area, offer["run"])
    cache.mkdir(parents=True, exist_ok=True)
    route.mkdir(exist_ok=True)
    request = route / "request.json"
    with (route / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if request.exists():
            if request.read_bytes() != raw:
                raise LabError("an existing remote run has different input")
        else:
            prepare_manifest(Path(setting(area, "base")), offer, route.parent / "base-index.json")
            atomic_write(request, raw)
    missing = sorted(key for key in blob_ids(offer) if not valid_blob(cache, key))
    print(json.dumps({"run": offer["run"], "missing": missing, "reused": len(blob_ids(offer)) - len(missing)}))
    return 0


def upload(area, run, stream):
    _, route, cache = remote_paths(area, run)
    offer = check_offer((route / "request.json").read_bytes())
    allowed = blob_ids(offer)
    total = 0
    received = []
    while record := stream.readline(MAX_TRANSFER + 1):
        total += len(record)
        if not record.endswith(b"\n") or total > MAX_TRANSFER:
            raise LabError("incomplete or oversized blob transfer; complete blobs were retained")
        value = json.loads(record)
        key = value["digest"]
        if key not in allowed:
            raise LabError("blob was not requested for this candidate")
        data = decode_payload(key, value["data"])
        if not valid_blob(cache, key):
            atomic_write(cache / key, data)
        received.append(key)
    print(json.dumps({"received": received, "wire_bytes": total}))
    return 0


def finalize(area, run, command):
    adapter, route, cache = remote_paths(area, run)
    raw = (route / "request.json").read_bytes()
    offer = check_offer(raw)
    base_source = Path(setting(area, "base"))
    manifest = prepare_manifest(base_source, offer, route.parent / "base-index.json")
    snapshot = route / "snapshot"
    source = snapshot / "source"
    evidence = route / "evidence"
    receipt = snapshot / "receipt.json"
    report = {"schema": 1, "request_sha256": digest(raw), "base": offer["base"]["label"],
              "candidate": offer["candidate"], "source": str(source), "changed_paths": sorted(offer["changes"]),
              "writable_run": str(evidence), "metadata_bytes": len(raw)}
    with (route / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if snapshot.exists():
            if read_json(receipt) != report:
                raise LabError("remote receipt no longer matches the preview")
        else:
            changes = {}
            for path, item in offer["changes"].items():
                data = None
                if item and item[0] in ("f", "x"):
                    key = item[1]
                    if not valid_blob(cache, key):
                        raise LabError(f"candidate transfer is incomplete: {path}")
                    data = (cache / key).read_bytes()
                changes[path] = (item, data)
            staging = Path(tempfile.mkdtemp(prefix=".incoming-", dir=route))
            try:
                materialize(base_source, manifest, changes, staging / "source")
                atomic_write(staging / "receipt.json", encoded(report))
                staging.chmod(0o555)
                staging.rename(snapshot)
            finally:
                remove_tree(staging)
        evidence.mkdir(exist_ok=True)
    verify_snapshot(source, report["candidate"], route / "snapshot-index.json")
    if not command:
        print(json.dumps(report, indent=2, sort_keys=True))
        return 0
    if command[0] == "__coverage_check":
        from assess import probe
        from attestation import sign
        if len(command) != 3:
            raise LabError("invalid remote check request")
        result = probe(area, adapter / "lab", source, offer["base"], report["candidate"], run, command[1], int(command[2]),
                       manifest, base_source, report["changed_paths"], evidence / "shared-checks")
        print(json.dumps(sign(area, result)))
        return 0
    executable = str(adapter / "lab")
    env = runtime_env(source, evidence, offer["base"], report["candidate"], route, manifest, base_source,
                      report["changed_paths"])
    os.execve(executable, [executable, *command], env)


def command_for(host, script, arguments, *, scope=None):
    if not Path(script).is_absolute():
        raise LabError("Expected an absolute remote script path")
    command = "exec python3 " + shlex.join([str(script), *arguments])
    return session_command(SSH, host, command, scope=scope)


def read_command(command, data=None):
    result = subprocess.run(command, input=data, stdout=subprocess.PIPE)
    if result.returncode:
        raise LabError(f"transfer command failed with exit {result.returncode}")
    return bounded(result.stdout)


def route(area, argument, command, capture=False):
    def origin(blobs):
        if not argument.startswith("bb:"):
            return export(argument, blobs)
        run = argument.removeprefix("bb:")
        if not run.startswith(setting("bb", "root") + "/integration/") or ".." in Path(run).parts:
            raise LabError("BB preview must be in its lab integration directory")
        return read_command(command_for(setting("bb", "ssh"), setting("bb", "root") + "/integration/bridge.py", ["export", run, *blobs]))

    def remote(*args):
        return command_for(HOSTS[area], setting(area, "root") + "/integration/bridge.py", list(args))

    raw = origin([])
    offer = check_offer(raw)
    pending = json.loads(read_command(remote("prepare", area), raw))
    run, missing = pending["run"], pending["missing"]
    if run != offer["run"] or not set(missing) <= blob_ids(offer) or len(set(missing)) != len(missing):
        raise LabError("target returned an invalid missing-blob list")
    if missing:
        wrote = json.loads(read_command(remote("upload", area, run), origin(missing)))
        if wrote["received"] != missing:
            raise LabError("target did not acknowledge every requested file")
        print(f"Delivered {len(missing)} changed blobs in {wrote['wire_bytes']} bytes", file=sys.stderr)
    else:
        print("All changed blobs are already on the target", file=sys.stderr)
    result = subprocess.run(remote("finalize", area, run, *command), stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE if capture else None)
    if capture:
        return result
    return result.returncode if result.returncode in (0, 1) else 2


def main():
    action = sys.argv[1:2]
    if action == ["prepare"]:
        return prepare(sys.argv[2], sys.stdin.buffer.read(MAX_TRANSFER + 1))
    if action == ["upload"]:
        return upload(sys.argv[2], sys.argv[3], sys.stdin.buffer)
    if action == ["finalize"]:
        return finalize(sys.argv[2], sys.argv[3], sys.argv[4:])
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    exporter = commands.add_parser("export")
    exporter.add_argument("run")
    exporter.add_argument("blobs", nargs="*")
    router = commands.add_parser("route")
    router.add_argument("area", choices=HOSTS)
    router.add_argument("--from-run", required=True)
    if action == ["route"]:
        options = parser.parse_args(sys.argv[1:5])
        return route(options.area, options.from_run, sys.argv[5:])
    options = parser.parse_args()
    sys.stdout.buffer.write(export(options.run, options.blobs))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (LabError, OSError, ValueError, KeyError, TypeError, IndexError, RuntimeError) as error:
        print(f"lab: {error}", file=sys.stderr)
        sys.exit(2)
