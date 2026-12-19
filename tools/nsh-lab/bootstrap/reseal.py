"""Point this source tree at a new sealed base.

  python3 -B bootstrap/reseal.py SEAL.json

SEAL.json is what `make-kit.py` printed. Every copy of the old tree id, its eight-character label and the pinned
digests changes, in code and in documents. `native/window.py` and `native/windows/` keep theirs: they read packaged
native builds of the old base, which a web kit does not replace. Run it in a clone that holds the new tree. Afterwards
record the gallery frames and the replay digests of the new base, then regenerate `sources.json`.
"""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "integration"))
import compose
import kit

KEPT = ("native/window.py", "native/windows/", "sources.json", "bootstrap/reseal.py")


def main():
    seal = json.loads(Path(sys.argv[1]).read_bytes())
    old = {"tree": kit.TREE, "archive": kit.ARCHIVE_SHA, "web": kit.PINS[kit.WEB / kit.MANIFEST],
           "description": kit.PINS[kit.DESCRIPTION], "helper": kit.PINS[kit.HELPER],
           "manifest": compose.SEALED_MANIFEST,
           "lock": re.search(r"`bun.lock` \(SHA-256 `([0-9a-f]{64})`", (ROOT / "gallery/README.md").read_text())[1]}
    for name in old:
        kit.check(re.fullmatch("[0-9a-f]{40}" if name == "tree" else "[0-9a-f]{64}", seal[name]), f"Not a digest: {name}")
    pairs = [(old[name].encode(), seal[name].encode()) for name in old]
    pairs.append((kit.TREE[:8].encode(), seal["tree"][:8].encode()))
    changed = []
    for path in sorted(ROOT.rglob("*")):
        name = path.relative_to(ROOT).as_posix()
        if not path.is_file() or name.startswith(KEPT):
            continue
        before = after = path.read_bytes()
        for a, b in pairs:
            after = after.replace(a, b)
        if after != before:
            path.write_bytes(after)
            changed.append(name)
    covered = ROOT / "replay/covered-base.json"
    hashes = {name: sha256(subprocess.run(["git", "-C", ROOT, "cat-file", "blob", f"{seal['tree']}:{name}"], check=True,
                                          capture_output=True).stdout).hexdigest() for name in json.loads(covered.read_bytes())}
    covered.write_text(json.dumps(hashes, indent=2) + "\n")
    print(json.dumps({"tree": seal["tree"], "changed": changed}, indent=2))


if __name__ == "__main__":
    main()
