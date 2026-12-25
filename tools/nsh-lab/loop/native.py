"""NSH's own web package, without the compressed copies.
    native.py OUT NAME SEALED-SITE

`nsh package` spends most of its time compressing the site for a real web server. The loop serves its pages
uncompressed. Our patch of NSH (packages/nsh/patches/nsh-compiler/web-package-uncompressed.patch) leaves that out when asked.
An NSH without the patch is stopped once the site is whole and before all of it is compressed. It does not promise in which order it writes, so the first compressed file only says that the end may
be near. NSH is stopped when nothing is missing or cut short compared with the sealed tip's site, and nothing has
changed for a moment. Until then it goes on, and if that never happens it finishes the whole package by itself.
A landing verifies and opens a full package; its replay of the pair uses this one.
"""

import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import time

COMPRESSED = (".br", ".gz")
HASHED = re.compile(r"(.+)\.([0-9a-f]{10})\.\w+")
APP = re.compile(r'<script[^>]*id="nsh-app"[^>]*>([\s\S]*?)</script>')
# A file of the site as the page names it. Packaged drawings are inlined by the last step, and have a folder here.
FILE = re.compile(r'"(?:\./)?((?:[\w~-]+/)*[\w~.-]+\.[0-9a-f]{10}\.\w+)"')
# Loaded by path from other scripts, so the page does not name them.
UNNAMED = ("browser.", "facades/", "snippets.")
SIGNALS = (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)
STILL = 0.3
WHOLE = "NSH made the whole package"
PARSE = """for (const path of JSON.parse(await Bun.stdin.text())) {
  try { new Bun.Transpiler({ loader: "js" }).scan(await Bun.file(path).text()) } catch { console.log(path); break }
}"""


def plain(site):
    """{path: (size, time)} of everything but compressed copies and the finished page."""
    found = {}
    for path in site.rglob("*"):
        with contextlib.suppress(FileNotFoundError):
            if not path.name.endswith(COMPRESSED) and path.is_file():
                found[str(path.relative_to(site))] = (path.stat().st_size, path.stat().st_mtime_ns)
    return found


def lasting(path):
    """A path without the hashes that change with the content."""
    return re.sub(r"[.-][0-9a-f]{10}(?:[0-9a-f]{6})?(?=[./]|$)", "", path)


def problem(site, sealed, files):
    """Why the site is not whole, if so. A script's name does not tell its content: it has to equal the sealed one or to parse."""
    index = site / "index.html"
    html = index.read_text() if index.exists() else ""
    if not html.rstrip().endswith("</html>") or not APP.search(html):
        return "index.html is not complete"
    app = json.loads(APP.search(html)[1])
    named = set(FILE.findall(html))
    if not {app["wasm"], app["code"], *app["chunks"].values()} <= named:
        return "the page names files in a way this check does not know"
    if missing := sorted(name for name in named if name not in files):
        return f"{missing[0]} is missing"
    here = {lasting(name) for name in files}
    if missing := sorted(name for name in plain(sealed) if name.startswith(UNNAMED) and lasting(name) not in here):
        return f"{missing[0]} of the sealed site is missing"
    scripts = []
    for name in sorted(files):
        path = site / name
        match = HASHED.fullmatch(path.name)
        if not files[name][0] and not ((sealed / name).is_file() and not (sealed / name).stat().st_size):
            return f"{name} is empty"
        if path.suffix == ".wasm" and match and hashlib.sha256(path.read_bytes()).hexdigest()[:10] != match[2]:
            return f"{name} is not complete"
        if path.suffix == ".js" and not ((sealed / name).is_file() and (sealed / name).read_bytes() == path.read_bytes()):
            scripts.append(str(path))
    parsed = subprocess.run(["bun", "-e", PARSE], input=json.dumps(scripts), stdout=subprocess.PIPE, text=True, check=True).stdout.strip()
    return f"{Path(parsed).relative_to(site)} is not complete" if parsed else None


def package(command, site, sealed):
    """Runs NSH until the site is whole. Returns whether it was stopped, and what was missing last."""
    process = subprocess.Popen(command, start_new_session=True, env=dict(os.environ, OPENCHAMBER_NSH_UNCOMPRESSED="1"))

    def kill():
        with contextlib.suppress(ProcessLookupError):
            os.killpg(process.pid, signal.SIGKILL)

    def leave(*_):
        kill()
        sys.exit(130)

    before = {number: signal.signal(number, leave) for number in SIGNALS}
    seen, since, checked, missing = None, 0, None, "it never started to compress"
    try:
        while process.poll() is None:
            time.sleep(0.05)
            if seen is None and not any(site.rglob("*.br")) and not any(site.rglob("*.gz")):
                continue
            if (files := plain(site)) != seen:
                seen, since = files, time.time()
            elif files != checked and time.time() - since >= STILL:
                checked, missing = files, problem(site, sealed, files)
                if missing is None and plain(site) == files and process.poll() is None:
                    kill()
                    process.wait()
                    return True, None
        if process.returncode:
            sys.exit(process.returncode)
        return False, missing
    finally:
        # The number of a process that is gone can belong to somebody else on this server.
        for number, handler in before.items():
            signal.signal(number, handler)


def main():
    out, name, sealed = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
    arguments = ["package", "--target", "web", "--out", str(out)]
    # Files of an earlier edit would pass for this one's.
    if out.exists():
        shutil.rmtree(out)
    started = time.time()
    stopped, missing = package(["./scripts/nsh", *arguments], out / name, sealed)
    if not stopped and not any(path.name.endswith(COMPRESSED) for path in (out / name).rglob("*")):
        print(f"✓ the site was whole after {time.time() - started:.1f}s, and NSH did not compress it", flush=True)
        return
    if not stopped:
        print(f"{WHOLE}, because {missing or 'it was done before the check'}", flush=True)
        return
    if found := problem(out / name, sealed, plain(out / name)):
        print(f"{WHOLE} a second time, because it was stopped too early: {found}", flush=True)
        shutil.rmtree(out)
        sys.exit(subprocess.run(["./scripts/nsh", *arguments], check=False).returncode)
    for left in [path for path in (out / name).rglob("*") if path.name.endswith(COMPRESSED)]:
        left.unlink()
    subprocess.run(["bun", "scripts/web-package.mjs", *arguments], check=True)
    print(f"✓ the site was whole after {time.time() - started:.1f}s, so NSH did not compress it", flush=True)


if __name__ == "__main__":
    main()
