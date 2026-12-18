"""Read-only checks shared by staging and verification. Never run kit code."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import stat

from export_base import verify as verify_tree

HERE = Path(__file__).resolve().parent
TREE = "ad80162f4a9542c5c01107b6ef5556d1a036c0e0"
ARCHIVE = Path("integration/base-ad80162f.tar.gz")
ARCHIVE_SHA = "b7b8358aa414ce3d4cc25b2fb77e71201ff1b1138908bbb3fcbdd1a84f3658fe"
REF = Path("inputs/seal-chat/proofs/ref-ad80162f")
FIXTURE = Path("inputs/seal-chat/proofs-ad80162f/main13b")
PACKET = Path("inputs/portable-overflow-5d6412f57c/packet.env")
WEB = Path("inputs/seal-final/archive/ad80162f")
SITE = Path("web/OpenChamber NSH Test")
MANIFEST = Path("logs/web-files.sha256")
HELPER = Path("inputs/minute-loop/live_bundle")
DESCRIPTION = REF / "packages/nsh/.nsh/rust-describe/description.json"
NODE = Path("tools/usr/bin/node")
PINS = {
    HELPER: "9cb95400102bbc701d96dbdf673928b668940a9f1dde2d27bac1b72c49107f61",
    DESCRIPTION: "cfb2d8c9f62b98e97d63d9d567e8344a872e8d9457e06d8da62c0079e049e2ce",
    WEB / MANIFEST: "ab629b80a10086afbe0e496ee65cee15cc13fa2590423662a1f001f28af2f5f4",
}
MODULES = ("fixture-provider", "fixture-conversations", "fixture-forge",
           "fixture-review", "fixture-routing", "shell-command")
RECEIPT = Path("integration/bootstrap-receipt.json")
PARSER = REF / "node_modules/.bun/@babel+parser@7.29.0/node_modules/@babel/parser"
BINARIES = (NODE, "tools/.bun/bin/bun", "tools/opt/google/chrome/chrome", "tools/bin/opencode")
APP = Path("react-ref/packages/web")
APP_FILES = ("dist/index.html", "scripts/register-server-sources.mjs", "bin/cli.js")


def check(ok, message):
    if not ok:
        raise ValueError(message)


def directory(path):
    check(path.resolve(strict=True) == path and path.is_dir(), f"Expected a direct directory: {path}")
    return path


def regular(path, executable=False):
    check(path.resolve(strict=True) == path and path.is_file() and path.stat().st_size,
          f"Expected a nonempty regular file: {path}")
    check(os.access(path, os.R_OK) and (not executable or os.access(path, os.X_OK)),
          f"Check read and execute permissions: {path}")
    return path


def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def pinned(path, expected):
    check(sha(regular(path)) == expected, f"SHA-256 mismatch: {path}")


def inspect_tree(root, links=True):
    """Check the whole copy boundary, including links ignored by the manifest."""
    def walk(folder):
        for path in folder.iterdir():
            mode = path.lstat().st_mode
            if stat.S_ISLNK(mode):
                check(links and not os.path.isabs(os.readlink(path))
                      and path.resolve(strict=True).is_relative_to(root),
                      f"Unexpected or escaping link: {path}")
            elif stat.S_ISDIR(mode):
                yield from walk(path)
            else:
                check(stat.S_ISREG(mode) and not mode & 0o6000, f"Unsafe file: {path}")
                yield path
    yield from walk(directory(root))


def verify_web(manifest, site):
    pinned(manifest, PINS[WEB / MANIFEST])
    expected = {}
    for line in manifest.read_text(encoding="utf-8").splitlines():
        match = re.fullmatch(r"([0-9a-f]{64})  \./(.+)", line)
        check(match, "Malformed web manifest")
        digest, name = match.groups()
        path = Path(name)
        check(not path.is_absolute() and ".." not in path.parts and str(path) == name
              and "\\" not in name and name not in expected, "Unsafe or duplicate web entry")
        expected[name] = digest
    count = len(expected)
    check("index.html" in expected, "Missing web entry")
    for file in inspect_tree(site, links=False):
        name = file.relative_to(site).as_posix()
        check(name in expected and sha(file) == expected.pop(name), f"Unexpected or corrupt web file: {name}")
    check(not expected, f"Missing {len(expected)} web files")
    return count


def packet(proof):
    return (f"NODE={shlex.quote(str(proof / NODE))}\n"
            f"REACT_ROOT={shlex.quote(str(proof / 'react-ref'))}\n").encode()


def verify_base(base):
    directory(base)
    check(not base.stat().st_mode & 0o222, "The base must be read-only")
    counts = dict(root=base, files=0, directories=0, executable=0, symlinks=0)
    check(verify_tree(base, counts).hex() == TREE, "Wrong base tree")


def verify_proof(proof, destination, fast=False):
    for name, expected in PINS.items():
        pinned(proof / name, expected)
    regular(proof / HELPER, executable=True)
    for name in BINARIES:
        binary = regular(proof / name, executable=True)
        with binary.open("rb") as stream:
            header = stream.read(64)
        check(len(header) == 64 and header.startswith(b"\x7fELF\x02\x01")
              and header[18:20] == b"\x3e\x00", f"Expected Linux x86-64 ELF: {name}")
    app = proof / APP
    for name in APP_FILES:
        regular(app / name)
    check(regular(proof / PACKET).read_bytes() == packet(destination), "Wrong packet.env")
    for module in MODULES:
        name = module + ".mjs"
        pinned(proof / FIXTURE / name, sha(regular(HERE / "fixture" / name)))
    ref = proof / REF
    check(any(directory(ref / "packages/ui/node_modules").iterdir()), "Empty UI dependencies")
    for name, version in (("@babel/parser", "7.29.0"), ("@babel/traverse", "7.29.0"), ("pngjs", "5.0.0")):
        package = ref / "node_modules/.bun" / (name.replace("/", "+") + "@" + version) / "node_modules" / name
        meta = json.loads(regular(package / "package.json").read_bytes())
        check(isinstance(meta, dict) and meta.get("name") == name and meta.get("version") == version,
              f"Wrong package: {name}")
        entry = meta.get("main")
        check(isinstance(entry, str) and not Path(entry).is_absolute() and ".." not in Path(entry).parts,
              f"Invalid package entry: {name}")
        regular(package / entry)
    if not fast:
        return verify_web(proof / WEB / MANIFEST, proof / WEB / SITE)


def fingerprint(proof):
    digest = hashlib.sha256()
    for name in ("inputs", "tools", "react-ref"):
        root = directory(proof / name)
        for path in sorted(root.rglob("*")):
            mode = path.lstat().st_mode
            if stat.S_ISDIR(mode):
                continue
            value = os.readlink(path) if stat.S_ISLNK(mode) else sha(path)
            digest.update(json.dumps([str(path.relative_to(proof)), mode, value]).encode())
    return digest.hexdigest()


def stamp(path):
    info = regular(path).stat()
    return [info.st_dev, info.st_ino, info.st_size, info.st_ctime_ns]


def stamps(proof, base, node_only=False):
    parser = regular(proof / PARSER / "package.json")
    entry = json.loads(parser.read_bytes())["main"]
    check(isinstance(entry, str) and not Path(entry).is_absolute() and ".." not in Path(entry).parts,
          "Unsafe parser entry")
    paths = [proof / NODE, parser, parser.parent / entry]
    if not node_only:
        paths.extend(proof / item for item in BINARIES[1:])
        paths.extend(proof / APP / item for item in APP_FILES)
        paths.extend([proof / WEB / SITE / "index.html", base / "packages/nsh/bundle.tsx"])
    return [stamp(path) for path in paths]
