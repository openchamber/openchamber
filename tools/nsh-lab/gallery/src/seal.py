"""Make the gallery recovery archive of a new sealed base and pin it in these sources.

  python3 -B gallery/src/seal.py --previous OLD_ARCHIVE --output NEW_ARCHIVE [--sources TREE]

Run it on the gallery worker, from a fresh installed lab whose kit already holds the new base. The search inputs come
from the previous archive, the catalogs from the sealed source, the web build from the kit. The golden frames are the
sealed base itself, drawn twice in a scratch copy of this gallery: a frame that differs between the two runs is an
error. --sources is a second copy of `tools/nsh-lab` to pin as well, the one that goes into the repository.
"""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
GALLERY = Path(__file__).resolve().parents[1]
LAB = GALLERY.parent
sys.path.insert(0, str(LAB / "integration"))
sys.path.insert(0, str(LAB / "bootstrap"))
from kit import MANIFEST, SITE, WEB
from machine import setting

RECORDER = """function regression(key,view,file){
  fs.mkdirSync('recorded',{recursive:true});
  const facts=JSON.stringify(view),json=`recorded/${key}.json`,png=`recorded/${key}.png`;
  if(!fs.existsSync(json)){fs.writeFileSync(json,facts);fs.copyFileSync(file,png);return}
  if(fs.readFileSync(json,'utf8')!==facts)throw new Mismatch(`${key} is not steady: text, roles, state or geometry`);
  const diff=pixels(file,png);
  if(!diff||diff.over12)throw new Mismatch(`${key} is not steady: ${JSON.stringify(diff)}`);
}
"""


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def replaced(path, pattern, value):
    text = path.read_text()
    changed, count = re.subn(pattern, lambda match: match[1] + value + match[2], text)
    if count != 1:
        raise ValueError(f"Expected one pin in {path}")
    path.write_text(changed)


def generate(base, deps, scratch, archive):
    """The catalogs, made the way the live setup makes them."""
    subprocess.run(["bash", str(LAB / "live/setup.sh"), str(scratch)], check=True, stdout=subprocess.DEVNULL)
    nsh = archive / "generated/packages/nsh"
    (nsh / "src/lib/i18n").mkdir(parents=True)
    made = scratch / "packages/nsh/src/lib/i18n"
    shutil.copyfile(made / "catalog.generated.ts", nsh / "src/lib/i18n/catalog.generated.ts")
    shutil.copytree(made / "catalogs", nsh / "src/lib/i18n/catalogs")
    (nsh / ".nsh/rust-describe").mkdir(parents=True)
    shutil.copyfile(deps / "packages/nsh/.nsh/rust-describe/description.json", nsh / ".nsh/rust-describe/description.json")
    shutil.copyfile(base / "postcss.config.js", archive / "generated/postcss.config.js")
    (archive / "deps/packages/nsh/.nsh").mkdir(parents=True)
    shutil.copyfile(deps / "packages/nsh/.nsh/tsconfig.json", archive / "deps/packages/nsh/.nsh/tsconfig.json")


def resources(archive, deps, bundle):
    """The order `resources.mjs` hashes: the digest of this text is its pin."""
    pins = {"logs/web-files.sha256": digest(archive / "logs/web-files.sha256"), "bundle": digest(bundle),
            "deps/bun.lock": digest(deps / "bun.lock"),
            "deps/packages/nsh/.nsh/tsconfig.json": digest(deps / "packages/nsh/.nsh/tsconfig.json")}
    for path in sorted((archive / "generated/packages").rglob("*")):
        if path.is_file():
            pins[path.relative_to(archive).as_posix()] = digest(path)
    text = json.dumps(pins, indent=2) + "\n"
    (archive / "logs/resources.json").write_text(text)
    return pins, sha256(text.encode()).hexdigest()


def pin_resources(root, value):
    replaced(root / "gallery/src/resources.mjs", r"(digest\('hex'\)!==')[0-9a-f]{64}('\)throw Error\('Untrusted gallery)", value)


def record(archive, pins, pin, deps, bundle, parent):
    """Draw the sealed base in a copy of the gallery that writes frames instead of comparing them."""
    lab = parent / "lab"
    shutil.copytree(LAB, lab, ignore=lambda folder, names: [
        name for name in names if Path(folder) == GALLERY and name in ("web", "logs", "evidence", "work", "golden", "generated", "react", "bundle")
        or name in ("runs", "sealed", "workspaces", "state")])
    pin_resources(lab, pin)
    check = lab / "gallery/src/check.mjs"
    text = check.read_text()
    start, end = text.index("function regression("), text.index("function receipt()")
    check.write_text(text[:start].replace("?loadGolden():null", "?new Map():null") + RECORDER + text[end:])
    keys = lab / "gallery/src/resources.mjs"
    keys.write_text(re.sub(r"(?m)^if\(fs\.existsSync\('golden'\).*\n", "", keys.read_text()))
    gallery = lab / "gallery"
    for name in ("web", "generated", "logs"):
        shutil.copytree(archive / name, gallery / name)
    local = {str(bundle) if key == "bundle" else str(deps / key[5:]) if key.startswith("deps/") else key: value
             for key, value in pins.items()}
    (gallery / "logs/resources.json").write_text(json.dumps(local, indent=2) + "\n")
    config = json.loads(Path(os.environ.get("NSH_LAB_CONFIG", Path.home() / ".config/nsh-lab/machine.json")).read_bytes())
    config["machines"][config["local"]]["root"] = str(lab)
    (parent / "machine.json").write_text(json.dumps(config))
    env = {**os.environ, "NSH_LAB_CONFIG": str(parent / "machine.json")}
    env.pop("NSH_LAB_SOURCE", None)
    subprocess.run(["bash", "src/prepare"], cwd=gallery, env=env, check=True, stdout=sys.stderr)
    for attempt in ("first", "second"):
        for mode in ("check", "compare"):
            subprocess.run(["node", "src/check.mjs", mode], cwd=gallery, check=True, stdout=sys.stderr,
                           env={**env, "NSH_LAB_RUN": str(parent / f"{attempt}-{mode}")})
    return gallery / "recorded"


def golden_seal(folder):
    whole = sha256()
    for path in sorted(folder.iterdir()):
        whole.update(path.name.encode() + b"\0" + path.read_bytes())
    return whole.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--previous", required=True, type=lambda value: Path(value).resolve())
    parser.add_argument("--output", required=True, type=lambda value: Path(value).resolve())
    parser.add_argument("--sources", type=lambda value: Path(value).resolve())
    args = parser.parse_args()
    base, deps, bundle, proof = (Path(setting("local", key)) for key in ("base", "deps", "bundle", "proof"))
    archive = args.output
    archive.mkdir(mode=0o700)
    shutil.copytree(args.previous / "minute-loop", archive / "minute-loop")
    (archive / "tools").mkdir()
    shutil.copy2(bundle, archive / "tools/live_bundle")
    (archive / "logs").mkdir()
    shutil.copyfile(proof / WEB / MANIFEST, archive / "logs/web-files.sha256")
    shutil.copytree(proof / WEB / SITE, archive / SITE)
    with tempfile.TemporaryDirectory(dir=archive.parent, prefix="seal-", ignore_cleanup_errors=True) as scratch:
        scratch = Path(scratch)
        generate(base, deps, scratch / "setup", archive)
        pins, pin = resources(archive, deps, bundle)
        shutil.copytree(record(archive, pins, pin, deps, bundle, scratch), archive / "golden")
        for folder, _, _ in os.walk(scratch):
            os.chmod(folder, 0o700)
    files = sorted(path for path in archive.rglob("*") if path.is_file())
    index = "".join(f"{digest(path)}  {path.relative_to(archive).as_posix()}\n" for path in files)
    (archive / "SHA256SUMS").write_text(index)
    seals = {"archive": sha256(index.encode()).hexdigest(), "resources": pin, "golden": golden_seal(archive / "golden"),
             "files": len(files), "frames": len(list((archive / "golden").glob("*.png")))}
    for root in filter(None, (LAB, args.sources)):
        pin_resources(root, pin)
        replaced(root / "gallery/src/golden.mjs", r"(export const seal=')[0-9a-f]{64}(')", seals["golden"])
        replaced(root / "gallery/src/restore.py", r'(SEAL = ")[0-9a-f]{64}(")', seals["archive"])
    print(json.dumps(seals, indent=2))


if __name__ == "__main__":
    os.umask(0o077)
    main()
