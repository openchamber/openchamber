"""Check a private build against the digest supplied by its trusted producer."""
from hashlib import sha256
import os
from pathlib import Path
import re
import sys


def verify(root, expected):
    manifest = root / "artifacts.sha256"
    if not expected or manifest.is_symlink() or not manifest.is_file():
        raise ValueError("Supply GALLERY_MANIFEST_SHA256 from an independent trusted source")
    data = manifest.read_bytes()
    if sha256(data).hexdigest() != expected:
        raise ValueError("Untrusted artifact manifest")
    actual = {}
    for path in root.rglob("*"):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError("Invalid build entry")
        if path.is_file() and path != manifest:
            name = path.relative_to(root).as_posix()
            if name != "selection.json" and not name.startswith(("bundle/", "react/")):
                raise ValueError("Unexpected artifact")
            actual[name] = sha256(path.read_bytes()).hexdigest()
    if "selection.json" not in actual or not all(any(n.startswith(d) for n in actual) for d in ("bundle/", "react/")):
        raise ValueError("Incomplete build")
    for line in data.decode().splitlines():
        match = re.fullmatch(r"([0-9a-f]{64})  (?:\./)?(.+)", line)
        if not match or actual.pop(match[2], None) != match[1]:
            raise ValueError("Changed or unlisted artifact")
    if actual:
        raise ValueError("Incomplete artifact manifest")
    return expected


if __name__ == "__main__":
    print(verify(Path(sys.argv[1]), os.getenv("GALLERY_MANIFEST_SHA256")))
