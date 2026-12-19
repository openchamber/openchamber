"""Make the offline kit of a new sealed base on a Linux worker, from a landed commit.

  python3 -B bootstrap/make-kit.py --tree TREE --repo REPOSITORY --web FOLDER --nsh FOLDER \
      --previous OLD_KIT --opencode BINARY --output NEW_KIT

--repo is a clone that holds TREE. --web is the folder of a landing's build: the packaged site and
its web-files.sha256. --nsh is the generated `packages/nsh/.nsh` of the same build. The tools and the bundler helper
come from the previous kit: they change only with the NSH version. Prints the seal for `reseal.py`.

It downloads packages (`bun install --frozen-lockfile`) and builds the React app: allow 10 GB and ten minutes.
"""
import argparse
import gzip
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "integration"))
from compose import digest, encoded, scan
from kit import HELPER, SITE, inspect_tree, sha

INSTALL = ["install", "--frozen-lockfile", "--ignore-scripts"]


def writable_copy(base, target):
    shutil.copytree(base, target, symlinks=True)
    for folder, _, files in os.walk(target):
        os.chmod(folder, 0o700)
        for name in files:
            path = Path(folder, name)
            if not path.is_symlink():
                path.chmod(path.stat().st_mode | 0o200)


def pack(folder, archive):
    """The same bytes on every Linux worker: the sources pin the digest."""
    def plain(entry):
        entry.uid = entry.gid = entry.mtime = 0
        entry.uname = entry.gname = ""
        return entry

    with archive.open("wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0, compresslevel=6) as stream, \
            tarfile.open(fileobj=stream, mode="w", format=tarfile.PAX_FORMAT) as bundle:
        bundle.add(folder, folder.name, filter=plain)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--tree", required=True)
    for name in ("repo", "web", "nsh", "previous", "opencode", "output"):
        parser.add_argument("--" + name, required=True, type=lambda value: Path(value).resolve())
    args = parser.parse_args()
    label, out = args.tree[:8], args.output
    out.mkdir(mode=0o700)
    (out / "integration").mkdir()
    objects = subprocess.run(["git", "-C", args.repo, "rev-parse", "--path-format=absolute", "--git-path", "objects"],
                             check=True, capture_output=True, text=True).stdout.strip()
    exported, base, archive = out / f"base-{label}", out / "base", out / f"integration/base-{label}.tar.gz"
    subprocess.run([sys.executable, "-B", ROOT / "integration/export_base.py", args.tree, exported, objects], check=True, stdout=sys.stderr)
    pack(exported, archive)
    exported.rename(base)

    proof = out / "proof"
    shutil.copytree(args.previous / "proof/tools", proof / "tools", symlinks=True)
    (proof / "tools/bin").mkdir(exist_ok=True)
    shutil.copyfile(args.opencode, proof / "tools/bin/opencode")
    (proof / "tools/bin/opencode").chmod(0o700)
    (proof / HELPER).parent.mkdir(parents=True)
    shutil.copy2(args.previous / "proof" / HELPER, proof / HELPER)
    fixed = proof / f"inputs/seal-final/archive/{label}"
    shutil.copytree(args.web / SITE.name, fixed / SITE)
    (fixed / "logs").mkdir()
    shutil.copyfile(args.web / "web-files.sha256", fixed / "logs/web-files.sha256")

    work, bun = out / "work", proof / "tools/.bun/bin/bun"
    env = {"PATH": f"{bun.parent}:{proof}/tools/usr/bin:/usr/bin:/bin", "HOME": str(work), "TMPDIR": str(work), "LANG": "C.UTF-8",
           "BUN_INSTALL_CACHE_DIR": str(work / "cache")}

    def run(*command, cwd):
        subprocess.run(list(map(str, command)), cwd=cwd, env=env, check=True, stdout=sys.stderr)

    work.mkdir()
    app = proof / "react-ref"
    writable_copy(base, app)
    run(bun, *INSTALL, "--backend=copyfile", cwd=app)
    for package in ("sdk", "account-core"):
        run(bun, "run", "--cwd", f"packages/{package}", "build", cwd=app)
    # The dependencies alone, for the compiler, the gallery and the replay.
    deps = proof / f"inputs/seal-chat/proofs/ref-{label}"
    deps.mkdir(parents=True)
    shutil.copytree(app / "node_modules", deps / "node_modules", symlinks=True)
    for name in ("bun.lock", "package.json"):
        shutil.copyfile(base / name, deps / name)
    for package in sorted(path.name for path in (app / "packages").iterdir() if (path / "package.json").exists()):
        source, target = app / "packages" / package, deps / "packages" / package
        if package in ("sdk", "account-core"):
            shutil.copytree(source, target, symlinks=True)
            continue
        target.mkdir(parents=True)
        shutil.copyfile(source / "package.json", target / "package.json")
        if (source / "node_modules").exists():
            shutil.copytree(source / "node_modules", target / "node_modules", symlinks=True)
    for name in ("rust-describe/description.json", "tsconfig.json"):
        target = deps / "packages/nsh/.nsh" / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(args.nsh / name, target)
    run(bun, "run", "--cwd", "packages/web", "build", cwd=app)
    shutil.rmtree(work)
    dangling = [path for tree in (app, deps) for path in tree.rglob("*") if path.is_symlink() and not path.exists()]
    for path in dangling:
        path.unlink()
    for name in ("tools", "inputs", "react-ref"):
        for _ in inspect_tree(proof / name):
            pass
    manifest = scan(base)
    print(json.dumps({"tree": args.tree, "manifest": digest(encoded(manifest)), "archive": sha(archive),
                      "web": sha(fixed / "logs/web-files.sha256"), "description": sha(args.nsh / "rust-describe/description.json"),
                      "helper": sha(proof / HELPER), "lock": sha(base / "bun.lock"), "removedLinks": len(dangling)}, indent=2))


if __name__ == "__main__":
    os.umask(0o077)
    main()
