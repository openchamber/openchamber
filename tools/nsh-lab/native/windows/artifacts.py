"""Publish only reviewed offline inputs and bind payload reuse to this workspace."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import stat
import sys
import tarfile


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def direct(path):
    info = path.lstat()
    if path.is_symlink() or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError("Redirected artifact")
    if not (stat.S_ISREG(info.st_mode) or stat.S_ISDIR(info.st_mode)):
        raise ValueError("Unexpected artifact type")


def inventory(root, cache=False):
    direct(root)
    result = {}
    for folder, dirs, files in os.walk(root, onerror=raise_error):
        for name in dirs + files:
            path = Path(folder) / name
            direct(path)
            if cache:
                lower = name.casefold().rstrip(". ")
                if (lower in {".git", ".gitconfig", ".git-credentials", ".netrc", "_netrc", ".npmrc",
                              ".yarnrc", ".yarnrc.yml", "credentials", "credentials.toml", ".ssh",
                              "id_rsa", "id_ed25519", ".cargo", ".config", ".env", "config", "config.toml"}
                        or lower.startswith(".env.") or lower.endswith((".pem", ".key", ".pfx", ".p12"))):
                    raise ValueError("Local configuration or credentials in seed")
        for name in files:
            file = Path(folder) / name
            result[file.relative_to(root).as_posix()] = digest(file)
    if not result:
        raise ValueError("Empty artifact")
    return result


def raise_error(error):
    raise error


def stage(job, seed, pin, publish=True):
    manifest = job / "inputs/cache.json"
    raw = manifest.read_bytes()
    if hashlib.sha256(raw).hexdigest() != pin.lower():
        raise ValueError("Unreviewed cache manifest")
    expected = json.loads(raw)
    groups = ("cargo/registry", "bun-cache", "warm/opencode-server")
    if set(expected) != set(groups):
        raise ValueError("Unexpected cache groups")
    for parent in (job, job / "inputs", seed, job / "cargo", job / "warm", seed / "cargo", seed / "warm"):
        if parent.exists() or parent.is_symlink():
            direct(parent)
    if (job / "cargo/git").exists():
        raise ValueError("Do not stage local Git caches")
    if publish:
        for group in groups:
            if inventory(seed / group, True) != expected[group]:
                raise ValueError("Seed differs from reviewed manifest")
    for group in groups:
        target = job / group
        if publish and not target.exists():
            target.parent.mkdir(exist_ok=True)
            pending = target.with_name(".native-stage-" + target.name)
            if pending.exists():
                direct(pending)
                shutil.rmtree(pending)
            shutil.copytree(seed / group, pending, symlinks=True)
            if inventory(pending, True) != expected[group]:
                raise ValueError("Incomplete staged cache")
            pending.rename(target)
        if inventory(target, True) != expected[group]:
            raise ValueError("Unverified cache in workspace")


def workspace(job):
    archive = job / "inputs/tree-ad80162f.tar.gz"
    source = job / "source"
    direct(source)
    # Only tracked files contribute. Build outputs are created alongside them.
    with tarfile.open(archive, "r:gz") as tree:
        for entry in tree:
            if entry.isdir():
                continue
            path = source / entry.name
            if not path.resolve().is_relative_to(source.resolve()):
                raise ValueError("Invalid tree member")
            if entry.issym() and path.is_symlink() and os.readlink(path).replace("\\", "/") == entry.linkname:
                continue
            direct(path)
            if not entry.isfile() or digest(path) != hashlib.file_digest(tree.extractfile(entry), "sha256").hexdigest():
                raise ValueError("Workspace differs from pinned tree")
    return {"workspace": str(job.resolve()), "archive": digest(archive)}


def payload(job, publish):
    receipt = job / "evidence/payload.json"
    binding = workspace(job)
    files = inventory(job / "payload")
    binding["sha256"] = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()
    if publish:
        with receipt.open("x") as stream:
            json.dump(binding, stream)
    elif json.loads(receipt.read_bytes()) != binding:
        raise ValueError("Payload or workspace changed")


if __name__ == "__main__":
    action, directory, *args = sys.argv[1:]
    job = Path(directory)
    if action in ("stage", "verify"):
        stage(job, Path(args[0]), args[1], action == "stage")
    elif action in ("seal", "resume"):
        payload(job, action == "seal")
    elif action == "workspace":
        workspace(job)
    else:
        raise ValueError("Unknown artifact action")
