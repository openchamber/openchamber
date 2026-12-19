#!/usr/bin/env python3
"""Explicitly transfer the current accepted private work delta to a shared author."""

import argparse
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))

from machine import setting
from handoff import check_links, entry, identifier
from compose import (
    LAB, SEALED_BASE, SEALED_MANIFEST, LabError, Store, atomic_write, hierarchy_conflicts, name,
    read_json, relpath, session_author,
)
from front import in_bb, store_path, workspace
from work import lock, private_directory


BASE = {"schema": 1, "label": SEALED_BASE, "digest": SEALED_MANIFEST}


def store_for(key):
    path = LAB / store_path(key)
    if path.resolve() != path:
        raise LabError("workspace must be a direct store directory")
    return Store(path)


def transfer(owner, destination, author, accepted):
    if not re.fullmatch(r"work-[a-f0-9]{24}", owner):
        raise LabError("invalid private work identity")
    if destination.startswith("work-") or author.startswith("work-"):
        raise LabError("the work namespace is reserved for private sessions")
    source = store_for(owner)
    target = store_for(destination)
    state_file = source.root / "work.json"
    if not state_file.is_file():
        raise LabError("no accepted revision for this private work owner")
    # The work client holds this lock while reconciling and committing accepted edits.
    with lock(source.root / ".work-lock"):
        with source.lock():
            state = read_json(state_file)
            head = source.root / "authors" / owner
            if (state.get("author_head", state.get("delta")) != accepted
                    or not head.is_file() or head.read_text().strip() != accepted):
                raise LabError("requested delta is not the current accepted revision of this private work owner")
            if source.base() != BASE:
                raise LabError("private work is not bound to the sealed e48fb08b base")
            _, incoming = source.delta(owner, accepted)
            if not incoming:
                raise LabError("the accepted revision has no changes to transfer")
            for path, item in incoming.items():
                relpath(path)
                entry(item)
            blobs = {item[1]: source.blob(item) for item in incoming.values() if item and item[0] in ("f", "x")}
            return merge(target, author, incoming, blobs)


def merge(target, author, incoming, blobs):
    if not (target.root / "base.json").exists():
        target.register_sealed_reference()
    with target.lock():
        if target.base() != BASE:
            raise LabError("shared workspace is bound to a different base")
        pointer = target.root / "authors" / author
        revision, previous = target.delta(author) if pointer.is_file() else (None, {})
        conflicts = sorted(path for path in incoming.keys() & previous.keys() if incoming[path] != previous[path])
        if conflicts:
            raise LabError("transfer would overwrite existing shared changes: " + ", ".join(conflicts))
        combined = {**previous, **incoming}
        if combined == previous:
            return f"{author}@{revision}"
        manifest = target.manifest(BASE)
        for path, item in combined.items():
            if item is None:
                manifest.pop(path, None)
            else:
                manifest[path] = item
        for path in tuple(manifest):
            for parent in PurePosixPath(path).parents:
                key = parent.as_posix()
                if key != "." and key not in combined:
                    manifest.setdefault(key, ["d"])
        if conflict := next(hierarchy_conflicts(manifest), None):
            raise LabError(f"transfer conflicts with the shared directory structure: {conflict[0]}")
        check_links(manifest)
        for key, data in blobs.items():
            blob = target.root / "blobs" / key
            if blob.exists():
                target.blob(["f", key])
            else:
                atomic_write(blob, data)
        result = target.write_delta(author, BASE, combined)
        return f"{author}@{result['delta']}"


def transfer_command(owner, destination, author, accepted):
    from bridge import BB, command_for

    return command_for(BB, setting("bb", "root") + "/handoff/transfer.py",
                       ["serve", owner, destination, author, accepted])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="verb", required=True)
    client = commands.add_parser("transfer")
    client.add_argument("accepted_delta")
    client.add_argument("--dir", type=Path)
    client.add_argument("--workspace")
    server = commands.add_parser("serve")
    server.add_argument("owner")
    server.add_argument("workspace")
    server.add_argument("author")
    server.add_argument("accepted_delta")
    args = parser.parse_args()
    accepted = identifier(args.accepted_delta)
    if args.verb == "serve":
        print(transfer(args.owner, name(args.workspace), name(args.author), accepted))
        return
    destination = name(args.workspace) if args.workspace is not None else workspace()
    _, owner = private_directory(args.dir)
    author = session_author() or f"agent-{owner.removeprefix('work-')}"
    if in_bb():
        print(transfer(owner, destination, author, accepted))
        return
    command = transfer_command(owner, destination, author, accepted)
    result = subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True, timeout=90)
    if result.returncode:
        raise LabError("BB did not transfer the accepted delta")
    selector = result.stdout.strip()
    result_author, separator, delta = selector.partition("@")
    if not separator or result_author != author:
        raise LabError("BB returned an invalid shared revision")
    identifier(delta)
    print(selector)


if __name__ == "__main__":
    try:
        main()
    except (LabError, OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError) as error:
        sys.exit(f"handoff: {error}")
