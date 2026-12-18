#!/usr/bin/env python3
"""Install a private offline NSH proof kit, or check it without executing it."""
import argparse
import ctypes
from contextlib import ExitStack
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "integration"))
from machine import config_path, read_config, setting
from kit import (ARCHIVE, ARCHIVE_SHA, FIXTURE, HERE, MANIFEST, MODULES, PACKET, PINS,
                 SITE, TREE, WEB, check, directory, inspect_tree, packet, pinned,
                 NODE, RECEIPT, fingerprint, regular, stamps, verify_base, verify_proof, verify_web)


def layout(inputs):
    root, proof, base = (Path(setting("local", key)) for key in ("root", "proof", "base"))
    check(directory(root) == ROOT, "Run bootstrap from the deployed local.root")
    directory(root / "integration")
    paths = [root, proof, base, config_path().resolve()]
    if inputs is not None:
        check(inputs.is_absolute() and ".." not in inputs.parts, "Use an absolute input directory")
        paths.append(directory(inputs))
    for i, path in enumerate(paths):
        check(path.is_absolute() and path.resolve() == path, f"Use a direct path: {path}")
        for other in paths[:i]:
            check(not path.is_relative_to(other) and not other.is_relative_to(path),
                  "Keep sources, proof, base, configuration and inputs separate")
    setup = regular(root / "live/setup.sh").read_text()
    for digest in PINS.values():
        check(setup.count(digest) == 1, "Bootstrap pins differ from live/setup.sh")
    return proof, base, read_config()["local"]


def publish(source, target, committed=None):
    # A normal POSIX rename can replace a file or an empty directory.
    # Moving a directory between parents also updates its '..' entry.
    identity = source.lstat()
    mode = identity.st_mode
    def move():
        rename_exclusive(source, target)
        if committed is not None:
            committed.append((source, target, identity))
    if source.is_dir() and not mode & 0o200:
        source.chmod(mode | 0o200)
        try:
            move()
        except BaseException:
            source.chmod(mode)
            raise
        target.chmod(mode)
    else:
        move()


def rename_exclusive(source, target):
    libc = ctypes.CDLL(None, use_errno=True)
    if sys.platform == "linux":
        result = libc.renameat2(-100, bytes(source), -100, bytes(target), 1)
    elif sys.platform == "darwin":
        result = libc.renamex_np(bytes(source), bytes(target), 4)
    else:
        raise ValueError("This host lacks an exclusive rename implementation")
    if result:
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code), target)


def populate(proof, destination):
    for name in (FIXTURE, PACKET.parent):
        folder = proof / name
        check(folder.resolve() == folder, f"Redirected generated directory: {name}")
        current = proof
        for part in name.parts:
            current = current / part
            current.mkdir(exist_ok=True)
            current.chmod(0o700)
    with (proof / PACKET).open("xb") as stream:
        stream.write(packet(destination))
    for module in MODULES:
        name = module + ".mjs"
        with (proof / FIXTURE / name).open("xb") as stream:
            stream.write(regular(HERE / "fixture" / name).read_bytes())


def adapter(role):
    if role == "gallery":
        return ROOT / "gallery/logs", ROOT / "gallery/web"
    if role == "replay":
        return ROOT / "replay/web-files.sha256", ROOT / "replay/sealed"
    return ()


def web_paths(role, targets):
    if role == "gallery":
        return targets[0] / MANIFEST.name, targets[1] / SITE.name
    return targets[0], targets[1] / SITE


def validate(proof, base, archive, role, copies, destination):
    if archive is not None:
        pinned(archive, ARCHIVE_SHA)
    verify_base(base)
    count = verify_proof(proof, destination)
    if copies:
        verify_web(*web_paths(role, copies))
    return {"ok": True, "tree": TREE, "webFiles": count, "role": role}


def inspect(root):
    for _ in inspect_tree(root):
        pass


def input_proof(root):
    directory(root)
    check({p.name for p in root.iterdir()} == {"tools", "inputs", "react-ref"},
          "Expected only tools, inputs and react-ref in proof")
    for name in ("tools", "inputs", "react-ref"):
        inspect(root / name)
    return fingerprint(root)


def install(inputs, proof, base, role, live):
    targets = [proof, base, ROOT / RECEIPT]
    if not live:
        targets.extend([ROOT / ARCHIVE, *adapter(role)])
    for target in targets:
        info = directory(target.parent).stat()
        check(info.st_uid == os.getuid() and not info.st_mode & 0o077,
              f"Use a private parent directory: {target.parent}")
        check(not os.path.lexists(target), f"Refusing to replace {target}")
    if not live:
        pinned(inputs / ARCHIVE, ARCHIVE_SHA)
    for name, digest in PINS.items():
        pinned(inputs / "proof" / name, digest)
    trusted = setting("local", "proofSha256")
    check(input_proof(inputs / "proof") == trusted, "Untrusted input proof digest")
    inspect(inputs / "base")
    with ExitStack() as stack:
        stages = [Path(stack.enter_context(tempfile.TemporaryDirectory(
            prefix=".nsh-bootstrap-", dir=target.parent))) / "new" for target in targets]
        staged, source, receipt, *rest = stages
        archive, copies = (None, []) if live else (rest[0], rest[1:])
        if archive:
            shutil.copyfile(inputs / ARCHIVE, archive)
        shutil.copytree(inputs / "base", source, symlinks=True)
        shutil.copytree(inputs / "proof", staged, symlinks=True)
        staged.chmod(0o700)
        check(input_proof(staged) == trusted, "Staged proof digest mismatch")
        inspect(source)
        populate(staged, proof)
        if copies:
            manifest, site = web_paths(role, copies)
            manifest.parent.mkdir(parents=True, exist_ok=True)
            site.parent.mkdir(parents=True, exist_ok=True)
            verify_web(staged / WEB / MANIFEST, staged / WEB / SITE)
            shutil.copyfile(staged / WEB / MANIFEST, manifest)
            shutil.copytree(staged / WEB / SITE, site)
        result = validate(staged, source, archive, role, copies, proof)
        receipt.write_text(json.dumps({"schema": 1, "proof": str(proof), "base": str(base),
                                      "tree": TREE, "trusted": trusted, "digest": fingerprint(staged),
                                      "files": stamps(staged, source)}))
        receipt.chmod(0o400)
        committed = []
        try:
            for stage, target in zip(stages, targets):
                publish(stage, target, committed)
        except BaseException:
            for stage, target, identity in reversed(committed):
                if os.path.samestat(target.lstat(), identity):
                    publish(target, stage)
            raise
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest="action")
    for action in ("install", "install-live", "digest"):
        commands.add_parser(action).add_argument("--inputs", required=True, type=Path)
    for action in ("verify", "verify-live", "verify-node"):
        commands.add_parser(action)
    args = parser.parse_args()
    inputs = getattr(args, "inputs", None)
    if args.action == "digest":
        check(inputs.is_absolute(), "Expected an absolute kit directory")
        return {"ok": True, "proofSha256": input_proof(directory(inputs) / "proof")}
    proof, base, role = layout(inputs)
    if inputs is not None:
        return install(inputs, proof, base, role, args.action == "install-live")
    receipt = json.loads(regular(ROOT / RECEIPT).read_bytes())
    check(receipt["schema"] == 1 and receipt["trusted"] == setting("local", "proofSha256")
          and receipt["tree"] == TREE and receipt["proof"] == str(proof)
          and receipt["base"] == str(base), "Wrong installation receipt")
    node_only = args.action == "verify-node"
    regular(proof / NODE, executable=True)
    actual = stamps(proof, base, node_only)
    check(actual == (receipt["files"][:3] if node_only else receipt["files"]), "Installed live files changed")
    if args.action != "verify":
        if not node_only:
            verify_proof(proof, proof, fast=True)
        return {"ok": True, "scope": args.action}
    # Runtime state may appear beside these three immutable inputs.
    for folder in ("tools", "inputs", "react-ref"):
        inspect(proof / folder)
    check(receipt["digest"] == fingerprint(proof), "Proof contents changed since installation")
    return validate(proof, base, ROOT / ARCHIVE, role, adapter(role), proof)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        print(json.dumps(main(), sort_keys=True))
    except (OSError, ValueError, KeyError, TypeError, RuntimeError, AttributeError, shutil.Error) as error:
        sys.exit(f"bootstrap: {error}")
