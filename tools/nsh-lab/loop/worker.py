"""The worker's half of `loop`: one mounted checkout per author, on top of the sealed branch tip.

A tip is sealed once, by the landing: everything compiled, installed and generated, at the path Cargo
remembers. An author's place is an overlay over it, so it starts in a second and holds only what differs.
"""

import contextlib
import fcntl
import hashlib
from importlib.machinery import SourceFileLoader
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import tarfile
import time

KIT = Path(__file__).resolve().parent
ROOT = KIT.parent
TIPS, WORK, TOOLS = ROOT / "tips", ROOT / "work", ROOT / "tools"
LAND = ROOT.parent / "nsh-land"
APP = "OpenChamber NSH Test"
MOVED = 93
IDLE = 2 * 3600
TIP_TEST = "tests/chat/list-scroll-anchor.test.tsx"

build = SourceFileLoader("build", str(LAND / "build")).load_module()
MOUNT = build.MOUNT
REPO = MOUNT / "repo"
NSH = REPO / "packages/nsh"
MOUNT_AND_HOLD = '''mount -t overlay overlay -o "lowerdir=$1,upperdir=$2/files,workdir=$2/work" "$3" && shift 3 &&
exec setpriv --reuid "$1" --regid "$2" --init-groups "${@:3}"'''


def user_env():
    return {**os.environ, "XDG_RUNTIME_DIR": f"/run/user/{os.getuid()}"}


def unit(name, *command):
    subprocess.run(["systemd-run", "--user", "--quiet", "--collect", f"--unit={name}", "--slice=nshbuilds.slice", *command],
                   env=user_env(), check=True)


def stop_unit(name):
    subprocess.run(["systemctl", "--user", "stop", f"{name}.service"], env=user_env(), stderr=subprocess.DEVNULL, check=False)


def wait_for(ready, what, limit, log=None):
    end = time.time() + limit
    while time.time() < end:
        value = ready()
        if value:
            return value
        time.sleep(0.2)
    sys.exit(f"{what} did not start in {limit}s" + (f"\n{log.read_text()[-3000:]}" if log and log.exists() else ""))


class Place:
    """An overlay over some layers, with a process that keeps it mounted."""

    def __init__(self, folder, name):
        self.folder, self.name, self.unit = folder, name, f"nsh-loop-{name}"
        self.state = folder / "state.json"

    def read(self):
        return json.loads(self.state.read_text())

    def save(self, **more):
        build.write(self.state, json.dumps({**(self.read() if self.state.exists() else {}), **more}))

    def layers(self):
        """Folders with `files`, the topmost first."""
        state = self.read()
        if "tip" in state:
            tip = TIPS / state["tip"]
            return [tip, *(build.LAYERS / layer for layer in json.loads((tip / "layers.json").read_text()))]
        return [build.LAYERS / layer for layer in state["below"]]

    def holder(self):
        with contextlib.suppress(FileNotFoundError, ValueError):
            pid = int((self.folder / "holder").read_text())
            if f"--hold\0{self.folder}" in Path(f"/proc/{pid}/cmdline").read_text():
                return pid
        return None

    def mount(self):
        if self.holder():
            (self.folder / "used").touch()
            return
        stop_unit(self.unit)
        (self.folder / "holder").unlink(missing_ok=True)
        for part in ("files", "work"):
            (self.folder / part).mkdir(parents=True, exist_ok=True)
        (self.folder / "used").touch()
        lower = ":".join(str(layer / "files") for layer in self.layers())
        unit(self.unit, "sudo", "-n", "unshare", "-m", "--propagation", "private", "bash", "-c", MOUNT_AND_HOLD, "_", lower, str(self.folder),
             str(MOUNT), str(os.getuid()), str(os.getgid()), sys.executable, "-B", str(KIT / "worker.py"), "--hold", str(self.folder), self.name)
        wait_for(self.holder, "The mounted checkout", 20)

    def hold(self):
        """Keeps the mount, and with it the layers, until nobody used it for two hours."""
        locks = [(layer / "lock").open("a") for layer in self.layers()]
        for lock in locks:
            fcntl.flock(lock, fcntl.LOCK_SH)
        build.write(self.folder / "holder", str(os.getpid()))
        while time.time() - (self.folder / "used").stat().st_mtime < IDLE:
            time.sleep(20)
        stop_unit(f"{self.unit}-pages")

    def inside(self, *command):
        (self.folder / "used").touch()
        return ["sudo", "-n", "nsenter", f"--mount=/proc/{self.holder()}/ns/mnt", "setpriv", "--reuid", str(os.getuid()), "--regid", str(os.getgid()),
                "--init-groups", "env", "-i", *(f"{key}={value}" for key, value in self.env().items()), *command]

    def env(self):
        # The folders at MOUNT exist in every tip, so the names alone are enough here.
        return {**build.environment(MOUNT, make=False), "LOOP_REPO": str(REPO), "LOOP_WORK": str(self.folder), "OPENCODE_BINARY": str(TOOLS / "opencode")}

    def run(self, command, cwd=REPO, **how):
        """One command in the checkout, under the limit all agent builds share."""
        scope = ["systemd-run", "--user", "--scope", "--quiet", "--collect", "--slice=nshbuilds.slice"]
        return subprocess.run([*scope, *self.inside("bash", "-c", f"cd {cwd} && {command}")], env=user_env(), stdin=subprocess.DEVNULL, **how).returncode

    def quiet(self, name, command, cwd=REPO):
        started, log = time.time(), self.folder / "logs" / f"{name}.log"
        log.parent.mkdir(exist_ok=True)
        with log.open("wb") as output:
            code = self.run(command, cwd, stdout=output, stderr=output)
        if code:
            print(f"FAILED {name}\n" + "\n".join(log.read_text(errors="replace").splitlines()[-60:]), flush=True)
            sys.exit(1)
        return time.time() - started

    def close(self):
        stop_unit(f"{self.unit}-pages")
        stop_unit(self.unit)
        wait_for(lambda: not self.holder(), "The end of the mounted checkout", 20)
        subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", str(self.folder)], check=True)


def rust_of(place):
    """Files that only a compiler turns into something a page shows, as this place has them."""
    listed = subprocess.run(place.inside("python3", "-B", str(KIT / "worker.py"), "--rust"), stdout=subprocess.PIPE, check=True).stdout
    return listed.decode().strip()


def current_tip():
    return (TIPS / "current").read_text().strip()


def open_place(name):
    place = Place(WORK / name, name)
    if not place.state.exists():
        place.folder.mkdir(parents=True)
        tip = current_tip()
        place.save(tip=tip, tree=json.loads((TIPS / tip / "tip.json").read_text())["tree"])
    place.mount()
    return place


def take(place):
    """The author's edits, from standard input."""
    incoming = place.folder / "incoming"
    shutil.rmtree(incoming, ignore_errors=True)
    incoming.mkdir()
    with tarfile.open(fileobj=sys.stdin.buffer, mode="r|") as tar:
        tar.extractall(incoming, filter="tar")
    request = json.loads((incoming / "request.json").read_text())
    if place.read()["tree"] != request["before"]:
        sys.exit(MOVED)
    if (incoming / "scenario").exists():
        shutil.rmtree(place.folder / "scenario", ignore_errors=True)
        (incoming / "scenario").rename(place.folder / "scenario")
    if request["before"] == request["after"]:
        prepare(place)
        return
    (incoming / "gone").write_text("".join(f"{path}\0" for path in request["gone"]))
    # New times, so that Cargo and the type checker see each change.
    copy = f"find {incoming}/files -type f -exec touch {{}} + 2>/dev/null; [ ! -d {incoming}/files ] || cp -a {incoming}/files/. .; xargs -0r rm -f < {incoming}/gone"
    place.quiet("take", copy)
    changed = [str(path.relative_to(incoming / "files")) for path in (incoming / "files").rglob("*") if path.is_file()] + request["gone"]
    place.save(tree=request["after"], unprepared=[*place.read().get("unprepared", []), *changed])
    prepare(place)


def prepare(place):
    """Generated things a change makes stale. What failed, or was cut short, is done again by the next command."""
    changed = place.read().get("unprepared", [])
    def touched(*starts):
        return any(path.startswith(starts) for path in changed)

    if touched("bun.lock", "package.json") or any(re.fullmatch(r"packages/[^/]+/package\.json", path) for path in changed):
        place.quiet("install", "bun install --frozen-lockfile --ignore-scripts")
    if touched("packages/sdk/", "packages/account-core/"):
        place.quiet("packages", "bun run --cwd packages/sdk build && bun run --cwd packages/account-core build")
    if touched("packages/ui/src/lib/i18n/", "packages/nsh/tools/i18n/"):
        place.quiet("translations", "bun tools/i18n/codegen.mjs --if-stale", NSH)
    if touched("packages/nsh/nsh-rust.lock"):
        place.quiet("rust-lock", "rm -f .nsh/rust/Cargo.lock .nsh/rust-describe/Cargo.lock", NSH)
    if changed:
        place.save(unprepared=[])


@contextlib.contextmanager
def compiling(place):
    """Rust takes one of the places all builds share; everything else runs at once."""
    if place.read().get("rust", tip_rust(place)) == rust_of(place):
        yield False
        return
    print("Rust or engine patches changed, so this compiles what changed first", flush=True)
    limit = lambda: build.places("compile-places", build.COMPILE_PLACES)
    with build.take_place("compile", time.time(), limit, build.COMPILE_FREE_MEMORY_GIB, build.COMPILE_PAUSE):
        yield True


def tip_rust(place):
    return json.loads((TIPS / place.read()["tip"] / "tip.json").read_text())["rust"]


def show(place):
    with compiling(place) as compile_first:
        if compile_first:
            stage = place.folder / "stage"
            shutil.rmtree(stage, ignore_errors=True)
            seconds = place.quiet("check", "./scripts/nsh check", NSH)
            seconds += place.quiet("package", f"./scripts/nsh package --target web --out {stage}", NSH)
            print(f"Compiled in {seconds:.0f}s", flush=True)
            shutil.rmtree(place.folder / "site", ignore_errors=True)
            (stage / APP).rename(place.folder / "site")
            (place.folder / "template.html").unlink(missing_ok=True)
            place.save(rust=rust_of(place))
    site = place.folder / "site"
    if not site.exists():
        subprocess.run(["cp", "-al", str(TIPS / place.read()["tip"] / "site"), str(site)], check=True)
    template = place.folder / "template.html"
    if not template.exists():
        shutil.copy(site / "index.html", template)
    generation = f"r{time.time_ns() // 10**6:x}"
    output = site / generation
    seconds = place.quiet("bundle", f"{TOOLS}/live_bundle {NSH}/bundle.tsx {NSH}/.nsh/rust-describe/description.json {output}", NSH)
    publish(site, template.read_text(), generation)
    place.save(shown=place.read()["tree"])
    print(f"On your page after {seconds:.1f}s of bundling", flush=True)
    start_pages(place)
    for side, port in json.loads((place.folder / "ports.json").read_text()).items():
        print(f"  {side}: http://127.0.0.1:{port}/", flush=True)


def publish(site, template, generation):
    """The packaged page with this bundle in place of its own."""
    def tag(name):
        return re.compile(rf'(<script[^>]*id="{name}"[^>]*>)([\s\S]*?)(</script>)')

    bundle = json.loads((site / generation / "bundle.json").read_text())
    app = json.loads(tag("nsh-app").search(template)[2])
    fetches = json.loads(tag("nsh-fetch").search(template)[2])
    packaged = {app["code"], *app.get("chunks", {}).values()}
    app.update(code=f"{generation}/bundle.js", chunks={chunk: f"{generation}/{chunk}" for chunk in bundle["chunks"]},
               entryChunks=bundle["entryChunks"], nativeExports=bundle["nativeExports"])
    app.pop("linked", None)

    def put(text, name, value):
        body = json.dumps(value, separators=(",", ":")).replace("<", "\\u003c")
        return tag(name).sub(lambda match: match[1] + body + match[3], text, count=1)

    html = put(put(template, "nsh-app", app), "nsh-fetch", [url for url in fetches if url not in packaged])
    for suffix in (".br", ".gz"):
        (site / f"index.html{suffix}").unlink(missing_ok=True)
    build.write(site / "index.html", html)
    build.write(site / "swarm-build.json", json.dumps({"version": generation}))
    for old in sorted((path for path in site.glob("r*") if path.is_dir() and re.fullmatch(r"r[0-9a-f]{11}", path.name)), reverse=True)[2:]:
        shutil.rmtree(old)


def pages_run(place):
    state = subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"{place.unit}-pages.service"], env=user_env(), check=False)
    return state.returncode == 0 and (place.folder / "stand.json").exists()


def start_pages(place):
    """The tip's own server, with made-up sessions, behind one address per app."""
    if pages_run(place):
        return
    started = time.time()
    stop_unit(f"{place.unit}-pages")
    (place.folder / "stand.json").unlink(missing_ok=True)
    ports = {}
    with contextlib.ExitStack() as held:
        for side in ("nsh", "react", "tip"):
            free = held.enter_context(socket.socket())
            free.bind(("127.0.0.1", 0))
            ports[side] = free.getsockname()[1]
    build.write(place.folder / "ports.json", json.dumps(ports))
    tip_site = TIPS / place.read()["tip"] / "site"
    log = place.folder / "pages.log"
    log.unlink(missing_ok=True)
    (place.folder / "used-server").unlink(missing_ok=True)
    unit(f"{place.unit}-pages", "-p", f"StandardOutput=file:{log}", "-p", f"StandardError=file:{log}",
         *place.inside("node", str(KIT / "pages.mjs"), json.dumps({"ports": ports, "sites": {"nsh": str(place.folder / "site"), "tip": str(tip_site)}, "out": str(place.folder / "stand.json")})))
    wait_for((place.folder / "stand.json").exists, "The pages", 120, log)
    print(f"Server and pages started in {time.time() - started:.0f}s", flush=True)


def test(place, files):
    if not files:
        sys.exit("Name the test files")
    failed = 0
    with compiling(place) as compiled:
        for file in files:
            started = time.time()
            if file.startswith("packages/ui/"):
                code = place.run(f"timeout -k 5 300 bun test ./{file} 2>&1 | tail -60; exit ${{PIPESTATUS[0]}}")
            else:
                name = file.removeprefix("packages/nsh/")
                code = place.run(f"timeout -k 5 1500 ./scripts/nsh test {name} 2>&1 | grep -vE '^warn |^check-imports|is not in shared-modules|reaches |^ +at .*bundle.js' > /tmp/nsh-test.$$; code=${{PIPESTATUS[0]}}; head -c 12000 /tmp/nsh-test.$$; grep '^✗' /tmp/nsh-test.$$; rm /tmp/nsh-test.$$; exit $code", NSH)
            print(f"{'FAILED' if code else 'ok'} {file} {time.time() - started:.1f}s", flush=True)
            failed |= bool(code)
        if compiled and not failed:
            print("The page still has the old Rust until `loop show`", flush=True)
    return int(failed)


def types(place):
    started = time.time()
    with compiling(place):
        # The app reads packages/ui through its declarations. Both compilers keep their results, so a small edit takes seconds.
        code = place.run("node_modules/.bin/tsc -b packages/ui/tsconfig.build.json && node_modules/.bin/tsc -p packages/nsh/tools/web-api/tsconfig.json"
                         " && cd packages/nsh && ../../node_modules/.bin/tsc --noEmit --incremental --tsBuildInfoFile .nsh/loop.tsbuildinfo -p tsconfig.json")
    print(f"{'FAILED' if code else 'ok'} types {time.time() - started:.1f}s", flush=True)
    return int(bool(code))


def pair(place, arguments):
    if place.read().get("shown") != place.read()["tree"]:
        show(place)
    start_pages(place)
    return place.run(f"node {KIT}/play.mjs {place.folder}/scenario/{shlex.join(arguments)}")


def reuse(git, commit, stage):
    """React takes four minutes to build, so the last tip's is kept while nothing it is made of changed."""
    if not (TIPS / "current").exists():
        return
    last = current_tip()
    made = ["packages/web/dist", "packages/web/build", "packages/web/server/built-in-extensions", "packages/account-core/dist"]
    parts = ["packages/ui", "packages/web", "packages/sdk", "packages/account-core", "packages/extensions", "bun.lock"]
    same = subprocess.run([*git, "diff", "--quiet", last, commit, "--", *parts], check=False).returncode == 0
    for folder in (made if same else []) + ["tmp/ui-shots/seed"]:
        if (TIPS / last / "files/repo" / folder).exists() and not (stage / "files/repo" / folder).exists():
            (stage / "files/repo" / folder).parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(["cp", "-a", str(TIPS / last / "files/repo" / folder), str(stage / "files/repo" / folder)], check=True)


def seal(commit):
    """Makes the branch tip ready for everybody who opens a place from now on."""
    TIPS.mkdir(parents=True, exist_ok=True)
    with build.locked(ROOT / "seal.lock"):
        target, stage = TIPS / commit, TIPS / f".{commit}"
        if not target.exists():
            git = ["git", "-C", str(LAND / "repo")]
            source = ROOT / f"source-{commit[:12]}"
            shutil.rmtree(source, ignore_errors=True)
            place = Place(stage, "seal")
            stop_unit(place.unit)
            if not (stage / "built").exists():
                if stage.exists():
                    place.close()
                source.mkdir()
                archive = subprocess.Popen([*git, "archive", commit], stdout=subprocess.PIPE)
                subprocess.run(["tar", "x", "-C", str(source)], stdin=archive.stdout, check=True)
                subprocess.run([str(LAND / "build"), str(source), "--keep", str(stage), "--out", str(stage / "out"), "check", "types", "package", f"test={TIP_TEST}"], check=True)
                shutil.rmtree(source)
                (stage / "built").touch()
            place.save(below=json.loads((stage / "layers.json").read_text()))
            place.mount()
            reuse(git, commit, stage)
            if (ROOT / "layouts").exists():
                # Measured React layouts that hundreds of component tests import and Git does not hold.
                units = stage / "files/repo/packages/nsh/units"
                units.mkdir(parents=True, exist_ok=True)
                subprocess.run(["cp", "-r", "--update=none", f"{ROOT}/layouts/.", str(units)], check=True)
            print(f"React {place.quiet('react', '[ -f packages/web/dist/index.html ] || bun run --cwd packages/web build'):.0f}s", flush=True)
            print(f"Sessions {place.quiet('sessions', f'node {KIT}/pages.mjs seed || node {KIT}/pages.mjs seed'):.0f}s", flush=True)
            print(f"Types {place.quiet('types', 'cd packages/nsh && ../../node_modules/.bin/tsc --noEmit --incremental --tsBuildInfoFile .nsh/loop.tsbuildinfo -p tsconfig.json || true'):.0f}s", flush=True)
            tree = subprocess.run([*git, "rev-parse", f"{commit}^{{tree}}"], stdout=subprocess.PIPE, check=True).stdout.decode().strip()
            build.write(stage / "tip.json", json.dumps({"tree": tree, "rust": rust_of(place)}))
            stop_unit(place.unit)
            (stage / "out" / APP).rename(stage / "site")
            for left in ("out", "work", "logs"):
                subprocess.run(["sudo", "-n", "rm", "-rf", str(stage / left)], check=True)
            (stage / "lock").touch()
            stage.rename(target)
        build.write(TIPS / "current", commit)
        used = {json.loads(state.read_text())["tip"] for state in WORK.glob("*/state.json")}
        for old in TIPS.iterdir():
            if old.is_dir() and old.name not in used | {commit}:
                subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", str(old)], check=True)
    print(f"sealed {commit}", flush=True)


def main():
    arguments = sys.argv[1:]
    if arguments[0] == "--hold":
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        Place(Path(arguments[1]), arguments[2]).hold()
        return 0
    if arguments[0] == "--rust":
        print(hashlib.sha256(json.dumps(build.rust_files(REPO), sort_keys=True).encode()).hexdigest())
        return 0
    if arguments[0] == "seal":
        seal(arguments[1])
        return 0
    name, verb, rest = arguments[0], arguments[1], arguments[2:]
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,60}", name):
        sys.exit("Use a checkout folder with a short name in small letters, digits and dashes")
    WORK.mkdir(parents=True, exist_ok=True)
    with build.locked(WORK / f".{name}.lock"):
        place = Place(WORK / name, name)
        if verb == "close":
            if place.folder.exists():
                place.close()
            return 0
        if verb == "pictures":
            subprocess.run(["tar", "c", "-C", str(place.folder / "out" / rest[0]), "."], check=True)
            return 0
        place = open_place(name)
        if verb == "start":
            print(json.dumps({"tree": place.read()["tree"], "tip": place.read()["tip"]}))
            return 0
        if verb == "ports":
            start_pages(place)
            print((place.folder / "ports.json").read_text())
            return 0
        take(place)
        if verb == "show":
            show(place)
            return 0
        if verb == "sh":
            return place.run(rest[0])
        return {"test": lambda: test(place, rest), "types": lambda: types(place), "pair": lambda: pair(place, rest)}[verb]()


if __name__ == "__main__":
    os.umask(0o022)
    sys.exit(main())
