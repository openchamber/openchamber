"""Install only sealed resources in a fresh worker. Never copy results or identities."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import sys

from metadata import restore, store

gallery = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(gallery.parent / "integration"))
from machine import setting

SEAL = "1341466cdde3b67160d869227e94b114c50a5d2f544d9761e2197f70873c865e"


def verified(root):
    index = (root / "SHA256SUMS").read_bytes()
    if sha256(index).hexdigest() != SEAL:
        raise ValueError("Untrusted gallery archive")
    names = set()
    for line in index.decode().splitlines():
        digest, name = line.split("  ", 1)
        file = root / name
        if file.resolve(strict=True) != file or not file.is_file() or sha256(file.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Changed input: {name}")
        names.add(name)
    names.add("SHA256SUMS")
    for path in root.rglob("*"):
        if path.is_symlink() or not (path.is_dir() or path.relative_to(root).as_posix() in names):
            raise ValueError("Unexpected recovery entry")
    return restore(root / "minute-loop")


def bind(root, deps, bundle):
    pins = json.loads((root / "logs/resources.json").read_bytes())
    result = {}
    for key, expected in pins.items():
        if key == "bundle" or key.startswith("deps/"):
            path = bundle if key == "bundle" else deps / key[5:]
            if sha256(path.read_bytes()).hexdigest() != expected:
                raise ValueError(f"Unexpected worker resource: {key}")
            key = str(path)
        result[key] = expected
    return result


def check_web(root, web, manifest):
    if manifest.is_symlink() or manifest.read_bytes() != (root / "logs/web-files.sha256").read_bytes():
        raise ValueError("Unexpected installed web manifest")
    if web.is_symlink() or not web.is_dir():
        raise ValueError("Expected an installed web directory")
    expected = {p.relative_to(root / "web") for p in (root / "web").rglob("*") if p.is_file()}
    for path in web.rglob("*"):
        if path.is_symlink():
            raise ValueError("Redirected web entry")
        if not path.is_dir():
            name = path.relative_to(web)
            if not path.is_file() or name not in expected or path.read_bytes() != (root / "web" / name).read_bytes():
                raise ValueError("Unexpected installed web resource")
            expected.remove(name)
    if expected:
        raise ValueError("Incomplete installed web tree")


def install(root, target):
    data = verified(root)
    if target == "verify":
        print("Verified gallery inputs including all 52 screens")
        return
    if Path(setting("local", "root")).resolve() != gallery.parent:
        raise ValueError("Run from the installed lab")
    if target == "replay":
        replay = gallery.parent / "replay"
        if os.path.lexists(replay / "sealed"):
            if (replay / "sealed").is_symlink():
                raise ValueError("Redirected replay tree")
            check_web(root, replay / "sealed/web", replay / "web-files.sha256")
            return
        (replay / "sealed").mkdir()
        with (replay / "web-files.sha256").open("xb") as dest:
            dest.write((root / "logs/web-files.sha256").read_bytes())
        shutil.copytree(root / "web", replay / "sealed/web")
        return
    for name in ("generated", "golden", "evidence", "work", "react", "bundle", "base-ad80162f"):
        if os.path.lexists(gallery / name):
            raise ValueError("Use a fresh gallery installation")
    pins = bind(root, Path(setting("local", "deps")), Path(setting("local", "bundle")))
    if os.path.lexists(gallery / "logs") or os.path.lexists(gallery / "web"):
        logs = gallery / "logs"
        if logs.is_symlink() or {p.name for p in logs.iterdir()} != {"web-files.sha256"}:
            raise ValueError("Expected only the bootstrap web manifest")
        check_web(root, gallery / "web", logs / "web-files.sha256")
    else:
        shutil.copytree(root / "web", gallery / "web")
        (gallery / "logs").mkdir()
        shutil.copyfile(root / "logs/web-files.sha256", gallery / "logs/web-files.sha256")
    for name in ("generated", "golden"):
        shutil.copytree(root / name, gallery / name)
    (gallery / "logs/resources.json").write_text(json.dumps(pins, indent=2) + "\n")
    store(data, gallery / "src")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("target", choices=("verify", "gallery", "replay"))
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    install(args.archive.resolve(strict=True), args.target)
