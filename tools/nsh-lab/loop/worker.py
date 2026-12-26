"""The worker's half of `loop`: one mounted checkout per author, on top of the sealed branch tip.

A tip is sealed once, by the landing: everything compiled, installed and generated, at the path Cargo
remembers. An author's place is an overlay over it, so it starts in a second and holds only what differs.
"""

import contextlib
import fcntl
import filecmp
import fnmatch
import gzip
import hashlib
from importlib.machinery import SourceFileLoader
import json
import lzma
import math
import os
from pathlib import Path
import random
import re
import shlex
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import admission
import literals
from probe import Session, scenario, told

KIT = Path(__file__).resolve().parent
# `loop --own-kit` runs the kit of an author's checkout from inside that author's place, work/COPY_ownkit/kit.
OWN = KIT.parents[1].name == "work"
ROOT = KIT.parents[2] if OWN else KIT.parent
TIPS, WORK, TOOLS, GONE = ROOT / "tips", ROOT / "work", ROOT / "tools", ROOT / "gone"
LAND = ROOT.parent / "nsh-land"
APP = "OpenChamber NSH Test"
MOVED = 93
ELSEWHERE = 95  # This machine cannot do it and the build server can.
LEFT = 97  # It waited for its turn to measure times on a base that has to go. The client moves the copy and sends it again.
TAKEN = 96  # It still waited here, and the second machine keeps room for it now.
IDLE = 2 * 3600
BESIDE_IDLE = 180
# Archives hold what an update moved aside. Without a shell in the place every edit in it came from the Mac.
SAVED_AGE = 24 * 3600
SAVED_SYNCED_AGE = 3 * 3600
# The most seconds that nsh-patches.sh takes to write one tree of patched sources. Of 124 on 26 December the slowest took 15.
MAKES_SOURCES = 30
# What a command ends with when the kernel or systemd took it down. The test runner ends a lost run with it too.
KILLED = 3
# How often a command starts in all when the lab stops it for memory.
TRIES = 3
# The server of a pair's pages stopped, and not for memory. The edit itself may have done that.
STOPPED = 12
# The page of a pair could not be built, so nothing was compared.
UNBUILT = 13
# Too little disk. The landing queue takes this as a fault of the machine, and tries again.
NO_ROOM = 75
OWN_KIT = "_ownkit"
# In the root of a place, beside whatever agents write to $LOOP_WORK.
ASIDE = ".cargo-aside-"
# What Cargo itself makes in a profile's folder.
CARGO_FOLDERS = ("build", "incremental", "deps", "examples", ".fingerprint")
CARGO_LOCKS = (".cargo-lock", ".cargo-build-lock", ".cargo-artifact-lock")
OWN_KIT_IDLE = 3 * 3600
# After so long the place of a copy goes, and with it the old tip and the gigabytes of layers that only it still stood on. The
# client knows this time too and moves the copy to a base that is ready before its next command.
AWAY = 12 * 3600
# Layers of compiled Rust, 3 to 7 GiB each, that only places and archives on older bases hold. Rust lands twice an hour on a busy
# day, and such layers once took 118 GiB. Under so many GiB of free disk each one goes that only resting places hold.
MOST_OLD_LAYERS, TIGHT = 5, 80
# Copies at work leave their base too when all layers together take more GiB than this, or when it is so many seconds old and holds
# layers that no newer one has. The client moves them before their next command, so layers go however many copies there are.
CEILING, OLD_BASE = 60, 4 * 3600
# Versions of compiled Rust that bases may keep, and how long a `--timing` may hold an older one. Compiled Rust took 75 GiB on 26 December, and one
# timing held 170 minutes what nobody else stood on any more.
KEPT_SETS, TIMING_HOLDS = 2, 90 * 60
# Under so many GiB of free disk that happens too, whatever the layers take. On 25 December, at 49 GiB free and just under CEILING, copies
# on older bases held 17 GiB that newer Rust no longer stood on. That comes with every third or fourth landing of Rust, when its layers become one.
# It was 60 until 26 December: then 30 GiB went in 85 minutes, and compiles were refused before the bases had left.
CROWDED = 70
# Then a place is closed after this rest instead of IDLE: a copy moves only with its next command, so resting ones would
# hold the layers. The client asks a little earlier whether its place is still there (AWAY in loop).
# It was 45 minutes until 26 December: Rust then landed every ten minutes with a layer of up to 6.5 GiB each, and 93 GiB of layers waited for copies at rest.
REST_OVER = 15 * 60
LEAVING = ROOT / "leaving.json"
# A place that belongs to one command. Without its client nobody comes back for it.
ONE_RUN = r"(?:before|bisect|replay|pair|recapture|test|types)_[a-f0-9]{32}"
ONE_RUN_IDLE = 3600
# A test run ends with that in tests/run.py when it has to know first how its failures end on the clean base.
ASKS = 6
# The most files that one run on the clean base takes.
ASKED_AT_ONCE = 100
# GiB of disk. Below FLOOR nobody compiles, so that the rest stays for landings and sealing, and below LEAST no command starts.
# Under ROOMY the places that rested longest give up what Cargo made there.
LEAST, FLOOR, ROOMY = 40, 50, 80
# The most one command compiles: on 25 December the engine took 2.5 GiB for the test host, 1.9 for `types` and 3.5 for the pages.
# Again is for our own Rust only: a new engine patch compiles the engine anew.
COMPILES, COMPILES_AGAIN = 5, 3
# GiB of the compiler's incremental output that one copy keeps. Each engine patch and each kind of build adds 0.3 to 0.8 per crate, and
# nothing took the old ones away: on 25 December copies with engine patches held 12 and 18 GiB in all, over half of that in here.
INCREMENTAL = 2.5
# GiB that Cargo's whole output of one copy may take, finished crates included. What is over that comes out of the incremental part whatever
# is free, down to LEAST_INCREMENTAL and the crate compiled last in each profile. Finished crates go only all together: a copy that is still
# over the cap gives them up under ROOMY after RESTED_FOR_OTHERS. On 26 December copies at work held 46 GiB, up to 8.6 each.
COPY_CAP, LEAST_INCREMENTAL = 4, 0.5
# While somebody waits for disk a shorter rest is enough: compiling again takes that agent a few minutes, and the other one could wait 15.
RESTED, RESTED_FOR_OTHERS = 25 * 60, 10 * 60
# The rooms that the second machine promised, until their commands take them. See second.py.
PROMISES = ROOT / "promised"
# Only on the second machine: the tips that the build server keeps there, without what Cargo compiled.
MIRRORED = ROOT / "mirrored.json"
# Test files one run has at once there, unless it asks for another number.
LENT_JOBS = 4
# How the unit of a session of `loop probe` ends. A copy named x-probe has a unit that ends with -probe.
PROBING = "_probing"
# The longest `sh` and `inspect`, and their exit code then, as `timeout` has it.
SHELL_MINUTES, STOPPED_LATE = 5, 124
# The most GiB one of them may hold. The line does not know them, so it stops others for what they take: on 25 December one script took
# 23 GiB five times in four minutes, and ten pairs, compiles and tests of six other copies were stopped for it.
SHELL_GIB = 10
# The most that any other unit may hold. The largest that was right, a seal, took 13. One that runs away ends here, before the machine is short of
# memory: then a landing round, which is outside the shared limit, would swap or be killed for it.
UNIT_GIB = 16
# The sweep ends itself after 80 minutes and gives way to others. No named command runs a test in an archive, or one of Rust.
SHELL_LONGER = {"nsh-lab/loop/sweep.py": 90, "nsh-lab/loop/tests/run.py": 30, "cargo test": 30}
# `cargo` in `sh` and `inspect`, for the tests of our own Rust. Without the settings of scripts/nsh they are another build, and Cargo
# compiled the whole engine for them: 1,750 to 1,960 processor seconds five times in 100 minutes on 25 December, 54 with them. A
# function and no program in PATH, because a changed PATH also makes Cargo compile again.
OWN_CARGO = r"""cargo() {
    local lean=$LOOP_REPO/packages/nsh/.nsh/lean-cargo/cargo ours= other= before= word
    if [[ ${1-} == test && -x $lean ]]; then
        for word in "${@:2}"; do
            case $before,$word in
                *,--) break ;;
                --manifest-path,*.nsh/rust/Cargo.toml | *,--manifest-path=*.nsh/rust/Cargo.toml) ours+=m ;;
                -p,openchamber-native | --package,openchamber-native | *,--package=openchamber-native) ours+=p ;;
                *,-p | *,--package | *,--manifest-path) ;;
                -p,* | --package,* | --manifest-path,* | *,-p* | *,--package=* | *,--manifest-path=*) other=1 ;;
                *,-r | *,-[qv]*r* | *,--release | *,--profile* | *,--config* | *,--target* | *,-F* | *,--features* | *,--all-features | *,--no-default-features | *,--workspace | *,--all) other=1 ;;
            esac
            before=$word
        done
        if [[ -z $other && ( -z $ours || $ours == p ) && $PWD/ == "$LOOP_REPO"/packages/nsh/ext/openchamber-native/* ]]; then
            # Without a package this tests the default members in the crate's Cargo.toml, so the terminal's crate too.
            [[ -n $ours ]] || set -- test -p openchamber-native -p ghostty-term "${@:2}"
            set -- test --manifest-path "$LOOP_REPO/packages/nsh/.nsh/rust/Cargo.toml" "${@:2}"
            ours=mp
        fi
        if [[ -z $other && ( $ours == mp || $ours == pm ) ]]; then
            NSH_PLAIN_CARGO=$(type -P cargo) NSH_PLAIN_PATH=$PATH "$lean" test -p nsh-app-openchamber-native-test "${@:2}"
            return
        fi
    fi
    command cargo "$@"
}"""
OWN_KIT_VERBS = ("start", "show", "bundle", "test", "engine-test", "types", "lint", "gate", "pair", "probe", "probed", "ports", "sh", "recapture", "inspect", "close", "pictures", "recaptured")
# In a sealed tip the queue's package, whose engine is optimized. In a place that package with the author's code, for `pair --timing`
# and `--profile`. The runtime that the queue cut this engine from has the names. It lies in a folder of its own: no page serves it,
# and `share` links only files in folders.
TIMED, SYMBOLS, ENGINE = "timed", "symbols", "engine.wasm.zst"
# Two landed packages, for `pair --timing --before`.
TIMED_BEFORE, TIMED_AFTER = "timed-before", "timed-after"
# One package with the settings that people get, for `pair --timing --engine release`. The queue's compile faster and run slower.
# release.sh makes it and keeps the one before it. `commit` in it says of which landing, `queue` is the queue's package of the same one.
RELEASE = LAND.parent / "nsh-release/package"
RELEASE_BEFORE = RELEASE.with_name("package.before")
FOUND = 10  # `gate` found something in the change. Every other failure ends with another code, most with 1, and blames nobody.
ARCHIVE = "packages/nsh/tools/test-layouts/react.jsonl.xz"
# The web runtime as Cargo linked it, before NSH cuts it into the files of the site. It has the names of all functions.
RUNTIME = ".nsh/rust-describe/web-runtime/nsh-browser.wasm"
RUNTIME_FOLDER = "repo/packages/nsh/.nsh/rust-describe/web-runtime"
TIP_TEST = "tests/chat/list-scroll-anchor.test.tsx"

os.environ["NSH_LOOP_PROFILE"] = "1"
# The kit of a rehearsal comes with a build of its own, which has to lie beside the one in use. A file and no variable, because
# this program also starts itself through systemd and sudo.
BUILD = Path((KIT / "build-path").read_text().strip()) if (KIT / "build-path").exists() else LAND / "build"
build = SourceFileLoader("build", str(BUILD)).load_module()
MOUNT = build.MOUNT
REPO = MOUNT / "repo"
NSH = REPO / "packages/nsh"


def compiler(name):
    """For a shell in a place: this program with the JSX compiler of the place's checkout. An older checkout knows only the released one."""
    script, released = f"{NSH}/scripts/nsh-compiler.sh", TOOLS / name
    return f'"$(if [ -f {script} ]; then sh {script} {released}; else echo {released}; fi)"'


MOUNT_AND_HOLD = '''mount -t overlay overlay -o "lowerdir=$1,upperdir=$2/files,workdir=$2/work" "$3" && shift 3 &&
exec setpriv --reuid "$1" --regid "$2" --init-groups "${@:3}"'''


# A pair gives each app a server of its own at the same paths: this hides the checkout's folder of made-up chats behind
# the app's own, in a mount that only its server and its player see. The seed is the tip's. OpenCode keeps files in the
# temporary folder too, so each has its own of that as well.
STAND = REPO / "tmp/ui-shots"
MOUNT_STAND = f'''mount --bind {STAND}/seed "$1/ui-shots/seed" && mount --rbind "$1/ui-shots" {STAND} && mount --bind "$1/tmp" {MOUNT}/tmp && shift && exec "$@"'''
SIDES = ("react", "nsh", "tip", "before")


def timed(place):
    """What measures time gets processors before builds and tests, or it measures the crowd. On 24 December, at a load of 23 to 49 on 32
    processors, four plays of four movements took 86 to 154 s with the usual weight of 100 and lost 3 of 16 movements to gaps. With 1000
    three of four took 28 to 31 s, and 1 of 16 was lost; with 300, 29 to 124 s and 1. On a small machine a few pairs want all
    processors, and with 1000 a test beside them could run out of its time. Nobody reads the movement of a replay. More than 1000 gives
    nothing: on 26 December 20 rounds of `bar` on equal code, at 1000 and 10000 in turn, had the same times and the same spread."""
    return () if place.name.startswith("replay_") else ("-p", f"CPUWeight={1000 if os.cpu_count() > 16 else 300}")


def user_env():
    return {**os.environ, "XDG_RUNTIME_DIR": f"/run/user/{os.getuid()}"}


def unit(name, *command):
    subprocess.run(["systemd-run", "--user", "--quiet", "--collect", "--expand-environment=no", f"--unit={name}", f"--slice={slice_for(name)}", "-p", f"MemoryMax={UNIT_GIB}G", *command],
                   env=user_env(), check=True)


def slice_for(name):
    match = re.match(r"nsh-loop-load-(\d+)-", name)
    return f"nshbuilds-load{match[1]}.slice" if match else "nshbuilds.slice"


def stop_unit(*names):
    subprocess.run(["systemctl", "--user", "stop", *(f"{name}.service" for name in names)], env=user_env(), stderr=subprocess.DEVNULL, check=False)


def leave_result(path):
    """systemd writes into this file how the unit ended: `oom-kill` once the kernel has killed any part of it for memory."""
    path.unlink(missing_ok=True)
    return "-p", f"ExecStopPost=/bin/sh -c 'echo $$SERVICE_RESULT > {path}'"


def killed_for_memory(path, wait=0):
    """A unit counts as stopped a moment before systemd has written how it ended: `wait` for that so many seconds."""
    end = time.time() + wait
    while not path.exists() and time.time() < end:
        time.sleep(0.1)
    with contextlib.suppress(FileNotFoundError):
        return path.read_text().strip() == "oom-kill"
    return False


def say_killed(what):
    print(f"KILLED FOR MEMORY: {what}, because the worker ran out of it. This is no failure and no DIFF, and it says nothing about your edit. "
          "Run the same command again, unless a line below says that it starts again by itself.", flush=True)


def spoiled(place, *how):
    """Why the lab itself is to blame for the end of this command, if so. `to_the_end` then starts it again."""
    why = line.no_result(place, *how)
    if why:
        place.spoiled = True
    return why


def wait_for(ready, what, limit, log=None):
    end = time.time() + limit
    while time.time() < end:
        value = ready()
        if value:
            return value
        time.sleep(0.2)
    sys.exit(f"{what} did not start in {limit}s" + (f"\n{log.read_text()[-3000:]}" if log and log.exists() else ""))


def bind(path, mode):
    return f"mount --bind {shlex.quote(str(path))} {shlex.quote(str(path))} && mount -o remount,bind,{mode} {shlex.quote(str(path))} &&"


def guard(folder):
    """Shell lines that leave an unlanded kit its own folder, its test reports, the pool of test processes
    and the queue for build places. What other people's work is made of and with is read-only. That includes the landing's
    cache and tools: their folders are named by a hash or a version, but nobody compares the contents with it again."""
    shared = [ROOT, LAND, LAND.parent / "nsh-proof", LAND.parents[1] / "swarm", *(build.SLOTS / name for name in ("layers", "keys", "runs", "declarations", "base"))]
    own = [folder, ROOT / "test-reports" / folder.name, ROOT / "test-pool"]
    return "\n".join([*(bind(path, "ro") for path in shared), *(bind(path, "rw") for path in own)])


def untouched(tree):
    """Whether nobody wrote here after packages/nsh/scripts/nsh-patches.sh made it. The kernel sets these times, so also a copy that keeps the
    file's own time or a moved file shows. Of a tree that came with the tip only what somebody changed lies here, and its folders keep the
    times they had there."""
    def refuse(error):
        raise error
    try:
        times = [os.lstat(os.path.join(folder, name)).st_ctime for folder, folders, files in os.walk(tree, onerror=refuse) for name in (*folders, *files)]
        times += [folder.stat().st_mtime for folder in (tree, tree / "crates")]
    except OSError:
        return False
    return max(times) - min(times) < MAKES_SOURCES


def cargo_made(root):
    """What to take from Cargo's output folder when a shell may have put files there: a list of paths. Only what Cargo makes,
    in profiles like `debug` or `wasm32-unknown-unknown/web`, which hold a lock file of Cargo's. A finished program or library
    has a list of its sources beside it, the same name with `.d`. A folder with nothing else goes whole, because the overlay
    hides the tip's folder of that name if somebody had deleted this one before. Never through a link: that leads to
    other people's output."""
    if root.parent.is_symlink() or root.is_symlink() or not root.is_dir():
        return []

    def look(folder, depth):
        """What Cargo made in here, and whether that is all there is."""
        kinds = {path: path.lstat().st_mode for path in folder.iterdir()}
        files = {path.name for path, mode in kinds.items() if stat.S_ISREG(mode)}
        profile, made, alone = files & set(CARGO_LOCKS), [], True
        listed = {name[:-2] for name in files if name.endswith(".d")}
        for path, mode in kinds.items():
            if stat.S_ISCHR(mode):
                continue  # The overlay's mark for a deleted file.
            if profile and (path.name in CARGO_FOLDERS if stat.S_ISDIR(mode) else path.name in files and (
                    path.name in CARGO_LOCKS or path.name.endswith(".d") or path.name in listed
                    or path.suffix in (".wasm", ".rlib", ".so", ".a") and path.stem in listed)):
                made.append(path)
            elif folder == root and path.name in files & {".rustc_info.json", "CACHEDIR.TAG"}:
                made.append(path)
            elif stat.S_ISDIR(mode) and depth:
                inner, only = look(path, depth - 1)
                made, alone = made + inner, alone and only
            else:
                alone = False
        if made and alone:
            return [folder], True
        # The locks go last: without one this is no profile any more, and an interrupted run could not go on.
        return sorted(made, key=lambda path: path.name in CARGO_LOCKS), alone

    return look(root, 2)[0]


class Place:
    """An overlay over some layers, with a process that keeps it mounted."""

    def __init__(self, folder, name):
        self.folder, self.name, self.unit = folder, name, f"nsh-loop-{name}"
        self.state = folder / "state.json"
        # The name decides, and only main() can give it. A mark in the folder could be erased by the kit that runs there.
        self.own_kit = name.endswith(OWN_KIT)
        self.reports = ROOT / "test-reports" / name

    def read(self):
        return json.loads(self.state.read_text())

    def save(self, **more):
        build.write(self.state, json.dumps({**(self.read() if self.state.exists() else {}), **more}))

    def layers(self):
        """Folders with `files`, the topmost first."""
        state = self.read()
        if "tip" in state:
            tip = TIPS / state["tip"]
            beside = [WORK / state["beside"]] if state.get("beside") else []
            return [*beside, tip, *(build.LAYERS / layer for layer in json.loads((tip / "layers.json").read_text()))]
        return [build.LAYERS / layer for layer in state["below"]]

    def holder(self):
        with contextlib.suppress(FileNotFoundError, ValueError):
            pid = int((self.folder / "holder").read_text())
            if f"--hold\0{self.folder}" in Path(f"/proc/{pid}/cmdline").read_text():
                return pid
        return None

    def guarded(self):
        """Whether what runs here sees the tips read-only. A place mounted by an older kit does not."""
        try:
            return bool(os.statvfs(f"/proc/{self.holder()}/root{TIPS}").f_flag & os.ST_RDONLY)
        except OSError:
            return False

    def mount(self):
        sealing = self.folder.parent == TIPS
        if self.holder():
            if sealing or self.guarded():
                (self.folder / "used").touch()
                return
            print("This place could still write into the shared tips, so it is mounted again. Open pages stop: loop show starts them", file=sys.stderr, flush=True)
            self.stop()
        stop_unit(self.unit)
        (self.folder / "holder").unlink(missing_ok=True)
        for part in ("files", "work"):
            (self.folder / part).mkdir(parents=True, exist_ok=True)
        (self.folder / "used").touch()
        lower = ":".join(str(layer / "files") for layer in self.layers())
        script, log, output = MOUNT_AND_HOLD, None, []
        if self.own_kit:
            log = self.folder / "mount.log"
            output = ["-p", f"StandardError=file:{log}"]
            for shared in (ROOT / "test-reports" / self.name, ROOT / "test-pool"):
                shared.mkdir(parents=True, exist_ok=True)
            script = script.replace("exec ", f"{guard(self.folder)}\nexec ")
        elif not sealing:
            script = script.replace("exec ", f"{bind(TIPS, 'ro')}\nexec ")
        unit(self.unit, *output, "sudo", "-n", "unshare", "-m", "--propagation", "private", "bash", "-c", script, "_", lower, str(self.folder),
             str(MOUNT), str(os.getuid()), str(os.getgid()), sys.executable, "-B", str(KIT / "worker.py"), "--hold", str(self.folder), self.name)
        wait_for(self.holder, "The mounted checkout", 20, log)

    def hold(self):
        """Keeps the mount, and with it the layers, until nobody used it for two hours."""
        locks = [(layer / "lock").open("r") for layer in self.layers()]
        if beside := self.read().get("beside"):
            # Nothing may change what this stands on: neither another command of that copy nor whoever drops Cargo's output for room.
            locks.append((WORK / f".{beside}.lock").open("r"))
        for lock in locks:
            fcntl.flock(lock, fcntl.LOCK_SH)
        build.write(self.folder / "holder", str(os.getpid()))
        while self.is_used(beside):
            time.sleep(20)
        stop_unit(f"{self.unit}-pages", *self.stands())

    def is_used(self, beside):
        """A place beside another ends soon after its client is gone, because the author's next command waits for it."""
        idle = time.time() - (self.folder / "used").stat().st_mtime
        if not beside or idle < BESIDE_IDLE:
            return idle < IDLE
        with build.locked(WORK / f".{self.name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
            return not free

    def stands(self):
        """What a pair or a session of steps runs its apps on, and that session itself."""
        return [f"{self.unit}{PROBING}", *(f"{self.unit}-stand-{side}" for side in SIDES)]

    def inside(self, *command, through=()):
        """`through` runs as root and starts the rest."""
        (self.folder / "used").touch()
        return ["sudo", "-n", "nsenter", f"--mount=/proc/{self.holder()}/ns/mnt", *through, "setpriv", "--reuid", str(os.getuid()), "--regid", str(os.getgid()),
                "--init-groups", "env", "-i", *(f"{key}={value}" for key, value in self.env().items()), *command]

    def rest(self):
        """The idle time counts from the end of a command, however long it ran."""
        with contextlib.suppress(FileNotFoundError):  # Closed meanwhile.
            (self.folder / "used").touch()

    def env(self):
        # The folders at MOUNT exist in every tip, so the names alone are enough here.
        # Checkouts from before SHOTS_BUNDLED_OPENCODE run the stock OPENCODE_BINARY.
        return {**build.environment(MOUNT, make=False), "LOOP_REPO": str(REPO), "LOOP_WORK": str(self.folder), "OPENCODE_BINARY": str(TOOLS / "opencode"),
                "SHOTS_BUNDLED_OPENCODE": str(REPO / "packages/web/build/opencode-server")}

    def run(self, command, cwd=REPO, limits=(), longest="90min", killed=None, **how):
        """One command in the checkout, under the limit all agent builds share."""
        task, ended = f"{self.unit}_command", self.folder / "ended"
        scope = ["systemd-run", "--user", "--wait", "--pipe", "--expand-environment=no", "--quiet", "--collect", f"--unit={task}", f"--slice={slice_for(self.unit)}",
                 "-p", "TimeoutStopSec=4", "-p", f"RuntimeMaxSec={longest}", "-p", f"MemoryMax={UNIT_GIB}G", *leave_result(ended), *limits]
        try:
            code = subprocess.run([*scope, *self.inside("bash", "-c", f"cd {cwd} && {command}")], env=user_env(), stdin=subprocess.DEVNULL, **how).returncode
        finally:
            self.rest()
        if code and killed_for_memory(ended):
            print(f"KILLED FOR MEMORY: {killed}. This says nothing about your edit.", flush=True) if killed else say_killed("the kernel stopped this command")
            return KILLED
        if why := spoiled(self, bool(code), not ended.exists()):
            say_killed(why)
            return KILLED
        return code

    def quiet(self, name, command, cwd=REPO):
        started, log = time.time(), self.folder / "logs" / f"{name}.log"
        log.parent.mkdir(exist_ok=True)
        with log.open("wb") as output:
            # Everybody waits for a new base. On 26 December its React took 6 to 9 minutes at the usual weight, with 0.85 of a processor at a load of 44.
            # Less than what `timed` gives, and nobody waits for a rehearsal.
            code = self.run(command, cwd, ("-p", "CPUWeight=500") if self.folder.parent == TIPS and self.folder != REHEARSAL else (), stdout=output, stderr=output)
        if code == KILLED and (killed_for_memory(self.folder / "ended") or spoiled(self, True, not (self.folder / "ended").exists())):
            sys.exit(KILLED)
        if code:
            print(f"FAILED {name}\n" + "\n".join(log.read_text(errors="replace").splitlines()[-60:]), flush=True)
            sys.exit(1)
        return time.time() - started

    def stop(self):
        if self.own_kit:
            stop_unit(f"{self.unit}_kit")
        stop_unit(f"{self.unit}_command")
        stop_unit(f"{self.unit}-pages", *self.stands())
        stop_unit(self.unit)
        wait_for(lambda: not self.holder(), "The end of the mounted checkout", 20)

    def close(self):
        self.stop()
        if self.reports.is_symlink():
            self.reports.unlink()
        folder = self.folder
        # Out of the way first: whoever comes after an interruption must not take a half deleted place for a whole one.
        with contextlib.suppress(OSError):
            GONE.mkdir(exist_ok=True)
            folder = folder.rename(GONE / f"{time.time_ns()}")
        subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", str(folder)], check=True)

    def set_aside(self):
        """Takes what Cargo made here out of the checkout: gigabytes after an engine patch. The tip's own output shows through
        again, and `take` gave the sources newer times than that has, so the next build that needs Rust compiles the difference
        once more. Only renames. An interruption after a shell can leave a part of a build, and Cargo makes the rest again. `discard` deletes it. Whether anything was there."""
        roots = [path for name in ("build", "target") if (path := self.folder / "files" / name).exists()]
        # A shell may have written files of its own beside Cargo's, and nobody else has those.
        made = [path for root in roots for path in cargo_made(root)] if self.read().get("shell") else roots
        aside = self.folder / f"{ASIDE}{time.time_ns()}"
        if made:
            if self.state.exists():
                self.save(compiled=None)  # First: the base's old program shows through from here on.
            aside.mkdir()
        for number, path in enumerate(made):
            path.rename(aside / str(number))
        return bool(made)

    def discard(self):
        """Deletes what `set_aside` left here, now or in a run that was cut short. A failure costs only room."""
        for aside in self.folder.glob(f"{ASIDE}*"):
            if not re.fullmatch(r"\d+", aside.name[len(ASIDE):]):
                continue
            done = subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", str(aside)], stderr=subprocess.PIPE, check=False)
            if done.returncode:
                print(f"Could not delete {aside}: {done.stderr.decode(errors='replace').strip()[-300:]}", file=sys.stderr, flush=True)

    def compiled(self):
        """GiB of all that Cargo made here."""
        roots = [str(path) for name in ("build", "target") if (path := self.folder / "files" / name).is_dir()]
        counted = subprocess.run(["du", "-sck", *roots], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, check=False).stdout if roots else ""
        return int(counted.splitlines()[-1].split()[0]) / 2**20 if counted else 0

    def has_landed(self):
        """Whether nothing here differs from the newest landed commit any more. Then what Cargo made here is of no use: the next command
        starts from a base that has it."""
        if self.read().get("shell") or self.read().get("copying"):
            return False  # A shell's own edits stand in no list.
        changed = json.loads((self.folder / "changes.json").read_text())
        if not changed:
            return False  # Its author may have compiled before the first edit. It goes by its rest.
        rows = landed("ls-tree", "-r", "-z", current_tip(), "--", *changed).split("\0")
        there = {row.split("\t", 1)[1]: row.split()[2] for row in rows if row}
        def here(path):
            file = self.folder / "files/repo" / path
            if not os.path.lexists(file) or build.is_deleted(file.lstat()):
                return None
            if file.is_symlink() or not file.is_file():
                return "a link"
            data = file.read_bytes()
            return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()
        return all(here(path) == there.get(path) for path in changed)

    def trim(self):
        """Deletes the incremental output of the crates that were compiled longest ago, until INCREMENTAL is left, or less if the place is
        over COPY_CAP. The crate compiled last in each profile stays: it is the one being edited. That's safe at any time without a Cargo here: finished crates stay, and only one that is edited again compiles whole
        once. GiB that went."""
        root = self.folder / "files"
        # A shell may have files of its own there, and then only Cargo's own folders count.
        cargos = [path for name in ("build", "target") for path in cargo_made(root / name)]
        found = [path for name in ("build", "target") for pattern in ("*/incremental/*", "*/*/incremental/*") for path in (root / name).glob(pattern)
                 if "\n" not in str(path) and re.fullmatch(r"\w+-[0-9a-z]{8,}", path.name) and any(made == path or made in path.parents for made in cargos) and path.is_dir() and path.resolve() == root.resolve() / path.relative_to(root)]
        if not found:
            return 0
        written = {path: path.stat().st_mtime for path in found}
        counted = subprocess.run(["du", "-sk", *map(str, found)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, check=False).stdout
        sizes = {Path(name): int(size) / 2**20 for size, name in (line.split("\t", 1) for line in counted.splitlines())}
        left, gone = sum(sizes.values()), []
        most = max(LEAST_INCREMENTAL, min(INCREMENTAL, COPY_CAP - (self.compiled() - left)))
        newest = {max((path for path in sizes if path.parent == parent), key=written.get) for parent in {path.parent for path in sizes}}
        for path in sorted(sizes.keys() - newest, key=written.get):
            if left <= most:
                break
            left -= sizes[path]
            gone.append(path)
        if not gone:
            return 0
        # While it is mounted only through the mount, which may not lose files underneath it.
        holder = self.holder()
        inside = ["nsenter", f"--mount=/proc/{holder}/ns/mnt"] if holder else []
        paths = [str(MOUNT / path.relative_to(root)) if holder else str(path) for path in gone]
        done = subprocess.run(["sudo", "-n", *inside, "rm", "-rf", "--one-file-system", *paths], stderr=subprocess.PIPE, check=False)
        if done.returncode:
            print(f"Could not trim {self.name}: {done.stderr.decode(errors='replace').strip()[-300:]}", file=sys.stderr, flush=True)
            return 0
        return sum(sizes[path] for path in gone)

    def drop_generated(self):
        """The pages of an archive and what NSH described of its Rust. On 25 December they were 7 of the 12 GiB of all archives. After three
        hours without a reader also the patched sources of engines, a day later 10 of 17: until then an edit in the script's own seconds is safe."""
        if self.holder():
            return  # The mount may not lose files underneath it.
        # Never through a link that a shell made: this runs as root.
        here = lambda path: path.is_dir() and path.resolve() == self.folder.resolve() / path.relative_to(self.folder)
        made = [path for path in (self.folder / "site", self.folder / "files" / RUNTIME_FOLDER) if here(path)]
        if time.time() - last_read(self.folder) > SAVED_SYNCED_AGE:
            made += [path for path in (self.folder / "files/nsh").glob("*-patched*/*") if re.fullmatch(r"[0-9a-f]{64}", path.name) and here(path) and untouched(path)]
        if made:
            subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", *map(str, made)], check=False)

    def drop_layouts(self):
        """The React layouts that the place unpacked from the versioned archive; the next test there unpacks them again. If
        one was measured again all stay, because unpacking refuses to go on beside a layout that differs."""
        nsh = self.folder / "files/repo/packages/nsh"
        packed = next((path for layer in [self.folder, *self.layers()] if (path := layer / "files/repo" / ARCHIVE).is_file()), None)
        if not packed or not (nsh / "units").is_dir():
            return
        found = []
        with lzma.open(packed, "rt", encoding="utf-8") as lines:
            for line in lines:
                sample = json.loads(line)
                if not isinstance(sample, dict):
                    raise ValueError("a line of the archive is no layout")
                if not re.fullmatch(r"[a-z0-9-]+", sample["unit"]) or sample["scheme"] not in ("dark", "light"):
                    raise ValueError("a line of the archive names no layout")  # The rule of unpack.py. It must not lead out of units.
                path = nsh / "units" / sample["unit"] / f"react.{sample['scheme']}.layout.json"
                if path.is_symlink() or path.exists() and path.read_bytes() != line.encode():
                    return
                if path.exists():
                    found.append(path)
        # First, so that a half-finished deletion is unpacked again too.
        (nsh / ".nsh/react-layouts.digest").unlink(missing_ok=True)
        for path in found:
            path.unlink()

    def archive(self, saved):
        """Only renames, because the caller holds the lock that every other copy waits for. `slim` makes it small."""
        self.stop()
        try:
            self.set_aside()
        except OSError as error:
            print(f"Kept Cargo's output in the archive too: {error!r}", file=sys.stderr, flush=True)
        saved.mkdir(parents=True, exist_ok=True)
        key = f"{self.read()['tip'][:10]}-{time.time_ns()}"
        self.folder.rename(saved / key)
        return Place(saved / key, f"saved_{saved.name}")

    def slim(self):
        """Deletes from a new archive what can be made again, and says what was kept."""
        self.discard()
        self.drop_generated()
        try:
            self.drop_layouts()
        except (EOFError, ValueError, KeyError, TypeError, OSError, lzma.LZMAError) as error:
            print(f"Kept the unpacked React layouts in the archive too: {error!r}", file=sys.stderr, flush=True)
        hours = (expires(self.folder) - time.time()) / 3600
        roots = [self.folder / "files" / name for name in ("build", "target")]
        whole = any(self.folder.glob(f"{ASIDE}*")) or any(cargo_made(root) if self.read().get("shell") else root.exists() for root in roots)
        what = "the previous place" if whole else "the previous place without Cargo's output"
        print(f"Kept {what} for about {hours:.0f} h, or until this copy lands or is dropped. Read it with loop inspect {self.folder.name} 'COMMAND'")


def archives(name="*"):
    """The preserved places of a copy or of all, the oldest first. One without its state is what an interrupted deletion left."""
    found = (folder for folder in ROOT.glob(f"saved/{name}/*") if re.fullmatch(r"[0-9a-f]{10}-[0-9]+", folder.name))
    return sorted(found, key=lambda folder: int(folder.name.split("-")[1]))


def had_shell(folder):
    with contextlib.suppress(FileNotFoundError):
        return bool(json.loads((folder / "state.json").read_text()).get("shell"))
    return False


def last_read(folder):
    """When an archive was made or read."""
    used = [int(folder.name.split("-")[1]) / 1e9]
    with contextlib.suppress(FileNotFoundError):
        used.append((folder / "used").stat().st_mtime)
    return max(used)


def expires(folder):
    """When the sweep may delete an archive. Reading it starts the time again."""
    return last_read(folder) + (SAVED_AGE if had_shell(folder) else SAVED_SYNCED_AGE)


def delete_archive(folder):
    """The caller holds the lock of the copy, so nobody reads the archive."""
    Place(folder, f"saved_{folder.parent.name}").close()
    with contextlib.suppress(OSError):
        folder.parent.rmdir()


def saved_places(name, arguments):
    found = archives(name)
    if not arguments:
        for folder in found:
            size = subprocess.run(["sudo", "-n", "du", "-sm", str(folder)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout.decode().split()
            shell = "may hold files made in a shell" if had_shell(folder) else "only synced edits and output"
            print(f"{folder.name}  {size[0] + ' MB' if size else 'size unknown'}, {shell}, deleted in {max(0, expires(folder) - time.time()) / 3600:.1f} h  {folder}")
        return 0
    if len(arguments) != 2 or arguments[0] != "--delete":
        sys.exit("Use loop saved, loop saved --delete ID or loop saved --delete --all")
    chosen = found if arguments[1] == "--all" else [folder for folder in found if folder.name == arguments[1]]
    if not chosen and arguments[1] != "--all":
        sys.exit("Choose an id from loop saved")
    for folder in chosen:
        delete_archive(folder)
        print(f"Deleted {folder.name}")
    return 0


def rust_of(place):
    """Files that only a compiler turns into something a page shows, as this place has them."""
    listed = subprocess.run(place.inside("python3", "-B", str(KIT / "worker.py"), "--rust"), stdout=subprocess.PIPE, check=True).stdout
    return listed.decode().strip()


def compiled_files(place):
    """What must be in the place itself, or the base's would show through."""
    return {"host": place.folder / "files" / TEST_HOST[0], "page": place.folder / "site"}


def open_beside(name, other, tree):
    """A new place on what the place of a copy has compiled for these files, so that the steps of `land finish` share one compile and
    run at the same time. Until 26 December each waited for memory and asked Cargo again, one after the other: 45 minutes for one landing."""
    # Its own lock first: `end_left` tells by it that somebody is at work here.
    with build.locked(WORK / f".{name}.lock"), build.locked(WORK / f".{other}.lock", fcntl.LOCK_SH):
        under, place = Place(WORK / other, other), Place(WORK / name, name)
        state = under.read() if under.state.exists() else {}
        made = state.get("compiled") or {}
        there = compiled_files(under)
        if place.folder.exists() or state.get("shell") or state.get("copying") or state.get("unprepared") or state.get("tree") != tree or made.get("tree") != tree \
                or not all(there[one].exists() for one in made["made"] if one in there):
            sys.exit(f"{other} has nothing compiled for these files")
        try:
            place.folder.mkdir(parents=True)
            (under.folder / "lock").touch()
            (under.folder / "used").touch()
            if there["page"].exists():
                subprocess.run(["cp", "-a", "--reflink=auto", str(there["page"]), str(place.folder / "site")], check=True)
            if name.startswith("test_"):  # What passed in a run that broke off does not run again, so the reports are the copy's.
                (ROOT / "test-reports" / other).mkdir(parents=True, exist_ok=True)
                place.reports.symlink_to(other)
            # What names files that stay in the other place does not come along.
            place.save(**{key: value for key, value in state.items() if key not in ("package", "timed", "reference", "linted", "described")}, beside=other)
            with build.locked(ROOT / "publish.lock", fcntl.LOCK_SH):
                place.mount()
            place.save(described=description(place))
        except BaseException:
            place.close()  # Half open, the step would take it for a place of its own.
            raise
        print(json.dumps({"tree": state["tree"], "tip": state["tip"]}))
    return 0


def current_tip():
    return (TIPS / "current").read_text().strip()


def open_place(name, base=None):
    """An existing place stays on the tip it started from until `loop update`. A new one starts from `base` if that is still sealed."""
    place = Place(WORK / name, name)
    if place.state.exists() and place.read().get("copying"):
        why = "An interrupted transfer"
        if place.own_kit:
            sys.exit(f"{why}. Run loop --own-kit close, which deletes this place, and then the command again.")
        sys.exit(f"{why}. Kept {place.folder} intact. Use loop inspect 'COMMAND' to read your outputs, then loop update to archive this place.")
    if not place.state.exists():
        tip = base if base and re.fullmatch(r"[0-9a-f]{40}", base) and (TIPS / base / "tip.json").exists() else current_tip()
        tree = json.loads((TIPS / tip / "tip.json").read_text())["tree"]
        place.folder.mkdir(parents=True, exist_ok=True)
        if any(place.folder.iterdir()):
            sys.exit(f"Missing checkout metadata. Kept the existing files in {place.folder}.")
        place.save(tip=tip, tree=tree)
    place.mount()
    return place


def landed(*arguments):
    """Paths or lines from the landed history, which only the landing's clone has."""
    return os.fsdecode(subprocess.check_output(["git", "-C", str(LAND / "repo"), *arguments]))


def behind(place):
    """One line about the newer tip, or None. Nothing about the place changes until its owner runs `loop update`."""
    tip, now = own_base(place)[0], current_tip()
    if tip == now:
        return None
    try:
        try:
            landed("merge-base", "--is-ancestor", tip, now)
        except subprocess.CalledProcessError as error:
            if error.returncode != 1:
                raise
            if not int(landed("rev-list", "--count", f"{tip}..{now}")):
                return None  # What the files stand on is not prepared yet.
            return f"This place's base {tip[:10]} is not an ancestor of the newest tip {now[:10]}. Run loop update."
        count = int(landed("rev-list", "--count", "--first-parent", f"{tip}..{now}"))
        changes = set(landed("diff", "--no-renames", "--name-only", "-z", tip, now).split("\0")[:-1])
    except subprocess.CalledProcessError as error:
        # The files are already synced, and this line is no reason to stop the command.
        return f"How far this place is behind {now[:10]} is unknown: git ended with {error.returncode}. The command goes on."
    shared = sorted(changes & set(json.loads(own_base(place)[1].read_text())))
    names = ", ".join(shared[:5]) + (f" and {len(shared) - 5} more" if len(shared) > 5 else "")
    return (f"This place is {count} landing{'s' if count > 1 else ''} behind {now[:10]}. "
            f"{f'They changed {len(shared)} of the files you edited: {names}' if shared else 'None of them changed a file you edited'}. loop update moves it.")


def take(place):
    """The author's edits, from standard input."""
    incoming = place.folder / "incoming"
    shutil.rmtree(incoming, ignore_errors=True)
    incoming.mkdir()
    with tarfile.open(fileobj=sys.stdin.buffer, mode="r|") as tar:
        tar.extractall(incoming, filter="tar")
    request = json.loads((incoming / "request.json").read_text())
    if not (incoming / "complete").is_file() or (incoming / "complete").read_text() != request["after"]:
        sys.exit("Incomplete transfer. The checkout has not changed. Retry with the current loop client.")
    if place.read()["tree"] != request["before"] or request.get("tip") != place.read()["tip"]:
        sys.exit(MOVED)
    reference = request.get("reference")
    if reference and not re.fullmatch(r"before_[a-f0-9]{32}", reference):
        sys.exit("Invalid reference")
    place.save(reference=reference, base=request.get("base"))
    build.write(place.folder / "changes.json", json.dumps(request["changes"]))
    build.write(place.folder / "own-changes.json", json.dumps(request.get("own", request["changes"])))
    if (incoming / "scenario").exists():
        # Pictures of the last comparison don't belong to these files, and `pair` may fail before it takes new ones.
        build.write(place.folder / "compared", "")
        shutil.rmtree(place.folder / "scenario", ignore_errors=True)
        (incoming / "scenario").rename(place.folder / "scenario")
    if request["before"] == request["after"]:
        prepare(place)
        return
    put(place, incoming, request["gone"], request["after"])


def put(place, incoming, gone, tree):
    """Brings what `incoming` holds into the checkout, which is `tree` then."""
    (incoming / "gone").write_text("".join(f"{path}\0" for path in gone))
    changed = [str(path.relative_to(incoming / "files")) for path in (incoming / "files").rglob("*") if path.is_file() or path.is_symlink()] + gone
    if place.read().get("shell"):
        upper = place.folder / "files/repo"
        previous = [path for path in changed if (upper / path).exists() or (upper / path).is_symlink()]
        if previous:
            backup = place.folder / f"before-transfer-{time.time_ns()}.tar"
            subprocess.run(["tar", "cf", str(backup), "-C", str(upper), "--null", "-T", "-"],
                           input=b"".join(os.fsencode(path) + b"\0" for path in previous), check=True)
            print(f"Saved worker files before replacing them: {backup}", file=sys.stderr)
    # New times, so that Cargo and the type checker see each change.
    # A new archive of React layouts would meet the files the old one unpacked and refuse them as somebody's work.
    forget = f"python3 -B {KIT}/captures.py forget\n" if ARCHIVE in changed and (place.folder / "files/repo" / Path(ARCHIVE).parent.parent.parent / "units").is_dir() else ""
    copy = f"""set -e
{forget}xargs -0r rm -f -- < {incoming}/gone
if [ -d {incoming}/files ]; then
    find {incoming}/files -type f -exec touch {{}} +
    rsync -rlpt --ignore-times --force {incoming}/files/ ./
fi"""
    place.save(copying=True, compiled=None)
    place.quiet("take", copy)
    place.save(tree=tree, copying=False, unprepared=[*place.read().get("unprepared", []), *changed])
    prepare(place)


def own_base(place):
    """The landed commit under the author's edits, and the paths they edited. The place itself can stand on another commit, because the
    one under the edits is still being prepared. On 25 December its landed change counted as an author's then, and stopped their landing."""
    base, own = place.read().get("base"), place.folder / "own-changes.json"
    return (base, own) if base and own.exists() else (place.read()["tip"], place.folder / "changes.json")


def move_to(place, commit):
    """Makes an untouched place the checkout of another landed commit. Whether its Rust is compiled there."""
    tip, repo, incoming = place.read()["tip"], str(LAND / "repo"), place.folder / "incoming"
    shutil.rmtree(incoming, ignore_errors=True)
    incoming.mkdir()
    items = landed("diff-tree", "-r", "-z", "--no-renames", "--name-status", tip, commit).split("\0")
    changed, gone = [], []
    for status, path in zip(items[::2], items[1::2]):
        (gone if status == "D" else changed).append(path)
    env = {**os.environ, "GIT_INDEX_FILE": str(incoming / "index")}
    subprocess.run(["git", "-C", repo, "read-tree", commit], env=env, check=True)
    if changed:
        subprocess.run(["git", "-C", repo, "--work-tree", str(incoming), "checkout-index", "-z", "--stdin", f"--prefix={incoming}/files/"], env=env, input=b"".join(os.fsencode(path) + b"\0" for path in changed), check=True)
    put(place, incoming, gone, landed("rev-parse", f"{commit}^{{tree}}").strip())
    return not needs_cargo(place, *TEST_HOST)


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
    if touched("bun.lock", "package.json", "bun-patches/", "packages/nsh/tools/zod/", "packages/nsh/scripts/nsh-zod.sh"):
        # `loop bisect` and the search after a replay also play commits from before 25 December, which have no such step.
        place.quiet("zod", "[ ! -e scripts/nsh-zod.sh ] || sh scripts/nsh-zod.sh", NSH)
    if touched("packages/nsh/nsh-rust.lock"):
        place.quiet("rust-lock", "rm -f .nsh/rust/Cargo.lock .nsh/rust-describe/Cargo.lock", NSH)
    if touched("packages/nsh/ext/ghostty-term/"):  # The base's library stops the build of a checkout that pins another one.
        place.quiet("terminal-library", f"""python3 -B -c 'import runpy, sys; from pathlib import Path; runpy.run_path(sys.argv[1])["place_ghostty"](Path.cwd(), Path(sys.argv[2]))' {shlex.quote(build.__file__)} "$OPENCHAMBER_NSH_HOME" """)
    if changed:
        place.save(unprepared=[])


@contextlib.contextmanager
def compiling(place, *made):
    """Whether something has to be compiled first. Without `made` that is the page: it knows the Rust it was compiled from.
    Each overlay has independent Cargo locks and shares the tip's compiled dependencies."""
    if place.read().get("beside") and {(): "page", DECLARATIONS: "types", TEST_HOST: "host"}.get(made) in place.read()["compiled"]["made"]:
        stale = False  # In the place under this one, for these very files.
    elif made:
        stale = needs_cargo(place, *made)
    else:
        stale = place.read().get("rust", tip_rust(place)) != rust_of(place)
    if not stale:
        yield False
        return
    print("Rust or engine patches differ from the tip here, or did before, so Cargo first brings up to date what it made", flush=True)
    # On 24 December the declarations for a type check never took more than 3.3 GiB. A page or the test host took 3 at most with
    # only our own Rust edited and not its manifest, and up to 6.1 with the engine's. A type check that has more to do learns from all compiles.
    size = (1 if only_nsh(place) else None) if made == DECLARATIONS else 3 if own_engine(place) else 2
    place.size = {**getattr(place, "size", {}), "rust": size}
    room(place)
    yield True


def own_engine(place):
    """Whether Cargo may compile crates of the engine here and not only ours: this place has a file of its own among those that
    decide about them, also one that was edited back. The manifest of our crate chooses features of the engine's."""
    package = place.folder / "files/repo/packages/nsh"
    return any(os.path.lexists(package / path) for path in ("patches", "scripts", "nsh.json", "nsh-rust.lock")) or any(package.glob("ext/*/Cargo.toml"))


def only_nsh(place):
    """`nsh check` also runs tsc over packages/ui, packages/web and what they import. That has work as soon as this place has a
    file of its own there, also one that was edited back or in `loop sh`: changes.json names neither."""
    repo = place.folder / "files/repo"
    with contextlib.suppress(FileNotFoundError):
        if set(os.listdir(repo / "packages")) - {"nsh"}:
            return False
    return not any(os.path.lexists(repo / path) for path in ("bun.lock", "packages/nsh/tools/web-api"))


def room(place):
    if MIRRORED.exists():
        print("This edit needs a compiler for our Rust, which only the build server has.", flush=True)
        sys.exit(ELSEWHERE)
    # Most of it is there already when this place compiled before.
    need = COMPILES_AGAIN if any((place.folder / "files" / name).exists() for name in ("build", "target")) and not own_engine(place) else COMPILES
    line.leave(place)  # What it was promised for its last step is on the disk by now.
    with contextlib.suppress(OSError, ValueError):  # It only saves room.
        place.trim()
    def kept():
        # FLOOR is there for the layers of landings, so what one of them was promised only has to leave LEAST. On 25 December it was
        # subtracted from the rest once more, and compiles waited at 66 GiB free.
        return max(FLOOR, LEAST + sum(row.get("disk", 0) for row in line.running() if row.get("kind") in ("seal", "release")))
    def left():
        return shutil.disk_usage(ROOT).free / 2**30 - kept() - sum(row.get("disk", 0) for row in line.running() if row.get("kind") not in ("seal", "release"))
    def enough():
        return left() >= need
    trimmed = 0
    while True:
        waiting = build.Waiting()
        with contextlib.redirect_stdout(sys.stderr):
            while not enough():
                drop_rested(enough, RESTED_FOR_OTHERS)
                if time.time() - trimmed > 180:
                    trim_others(enough, place)
                    trimmed = time.time()
                if enough():
                    break
                if time.time() - waiting.began > 900:
                    print(f"Too little disk to compile Rust: {math.ceil(need - left())} GiB are missing after 15 minutes of waiting. Nothing ran, so this says nothing "
                          "about your change. Run it again later, or close loop places you do not need. If you took a Rust edit back in this copy, "
                          "loop close here helps too: the next command then uses the tip's build and compiles nothing.", flush=True)
                    sys.exit(NO_ROOM)
                waiting.say("for disk", lambda: f"{math.ceil(need - left())} GiB are missing on the build server. Compiling Rust takes up to {need}, and "
                            f"{kept()} stay free for landings, besides what others compile now")
                time.sleep(10)
        # Others may have been let in meanwhile.
        if wait_for_memory("rust", place, disk=need, enough=enough):
            return


def leave(place):
    """Nobody asked for this, so what only a shell or an interrupted transfer has stays as long as any archive. Returns that."""
    if place.read().get("shell") or place.read().get("copying"):
        with build.locked(ROOT / "publish.lock"):
            kept = place.archive(ROOT / "saved" / place.name)
        kept.slim()
        return kept
    place.close()


def layers_under(tip):
    with contextlib.suppress(FileNotFoundError, ValueError):
        return set(json.loads((TIPS / tip / "layers.json").read_text()))
    return set()


def ready_layers():
    """What the newest base and the next build stand on. `clean_up` in land/build and `forget_keys` bound these."""
    ready = {"empty", build.BASE.read_text() if build.BASE.exists() else "empty"} | layers_under(current_tip())
    for path in build.KEYS.glob("[!.]*"):
        ready |= set(json.loads(path.read_text())["layers"])
    return ready


def layers_size():
    """GiB of all layers together. They share files, so only one count over all is right. It takes a minute and layers don't change,
    so it is done once for each set of them."""
    known, names = ROOT / "layers-size.json", sorted(path.name for path in build.LAYERS.iterdir() if not path.name.startswith("."))
    with contextlib.suppress(FileNotFoundError, ValueError, KeyError):
        last = json.loads(known.read_text())
        if last["layers"] == names:
            return last["gib"]
    counted = subprocess.run(["sudo", "-n", "nice", "du", "-sxk", str(build.LAYERS)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True).stdout
    gib = int(counted.split()[0]) / 2**20 if counted else 0
    build.write(known, json.dumps(dict(layers=names, gib=round(gib, 1))))
    return gib


def forget_keys(say, too_much):
    """The Rust versions that `clean_up` keeps stand on layers too: ten of them once took 73 GiB, and moving copies freed none of it.
    Over CEILING the ones nobody built for longest go, but not the newest two and not what the newest base stands on."""
    held = {"empty", build.BASE.read_text() if build.BASE.exists() else "empty"} | layers_under(current_tip())
    with build.locked(build.SLOTS / "index.lock"):
        used = {path: path.stat().st_mtime for path in build.KEYS.glob("[!.]*")}
        all_under = {path: set(json.loads(path.read_text())["layers"]) for path in used}
    under, keys = dict(all_under), sorted(used, key=used.get, reverse=True)
    # A landing that asked early finds its Rust compiled for 90 minutes.
    gone = [path for path in keys[KEPT_SETS:] if not under[path] <= held and time.time() - used[path] > 90 * 60]
    for path in gone:
        del under[path]
    may_go = [path for path in keys[2:] if path in under and not under[path] <= held]
    # Not under the lock: every build needs it, and counting takes seconds.
    while too_much and may_go and gib_of(held.union(*under.values())) > CEILING:
        gone.append(may_go.pop())
        del under[gone[-1]]
    # Newer Rust often stands on the layers of older Rust. Forgetting that would free nothing.
    stays = held.union(*under.values())
    gone = [path for path in gone if not all_under[path] <= stays]
    if not gone:
        return
    with build.locked(build.SLOTS / "index.lock"):
        for path in gone:
            if path.exists() and path.stat().st_mtime == used[path] and not build.is_wanted(path.name):
                path.unlink()
                say(f"Forgot the Rust {path.name}, because {KEPT_SETS} newer versions stay and all together may take {CEILING} GiB")


def gib_of(layers):
    """They share files, so only one count over all is right."""
    folders = [str(build.LAYERS / name) for name in sorted(layers) if (build.LAYERS / name).exists()]
    if not folders:
        return 0
    counted = subprocess.run(["sudo", "-n", "nice", "du", "-sxkc", *folders], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True).stdout
    return int(counted.splitlines()[-1].split()[0]) / 2**20 if counted else 0


def recent_layers():
    """What the newest KEPT_SETS different versions of compiled Rust stand on. Most bases share one: on 26 December eight of ten stood on the
    same three layers, and the other two alone held about as many again."""
    tips = sorted((tip for tip in TIPS.glob("*/tip.json") if re.fullmatch(r"[0-9a-f]{40}", tip.parent.name)), key=lambda tip: (tip.parent.name == current_tip(), tip.stat().st_mtime), reverse=True)
    sets = list(dict.fromkeys(frozenset(layers_under(tip.parent.name)) for tip in tips))
    return set().union(*sets[:KEPT_SETS])


def too_old(tip, ready=None):
    """The layers that only this base and older ones stand on. Only a command at work may still hold them."""
    return layers_under(tip) - (ready_layers() if ready is None else ready) - recent_layers()


def bases_to_leave(crowded):
    ready, leaving = ready_layers(), []
    for tip in TIPS.glob("*/tip.json"):
        if re.fullmatch(r"[0-9a-f]{40}", tip.parent.name) and layers_under(tip.parent.name) - ready and (crowded or time.time() - tip.stat().st_mtime > OLD_BASE or too_old(tip.parent.name, ready)):
            leaving.append(tip.parent.name)
    return leaving


def let_layers_go(say):
    """Keeps few older layers: archives and the places that rested longest leave them. An archive keeps its own files and shows
    the newest base under them. A place is closed as after a long rest, and its copy comes back on a base that is ready.

    Under TIGHT older tips go the same way. Each keeps 2 GiB of Cargo output of its own: on 26 December, at 48 GiB free, 9 of 19
    tips were there for one to four archives each. `prune_tips` deletes them after this."""
    if MIRRORED.exists() or not (TIPS / "current").exists():
        return  # The second machine keeps what the build server tells it.
    size = layers_size()
    forget_keys(say, size > CEILING)
    ready = ready_layers()
    crowded = size > CEILING or shutil.disk_usage(ROOT).free < CROWDED * 2**30
    leaving = bases_to_leave(crowded)
    build.write(LEAVING, json.dumps(leaving))
    over = any(too_old(tip, ready) for tip in leaving)
    rest = REST_OVER if crowded or over else IDLE
    tight, newest = shutil.disk_usage(ROOT).free < TIGHT * 2**30, current_tip()
    spared = recent_layers() if over and not tight and size <= CEILING else set()
    def keeps(tip):
        """What stays on the disk for whoever stands on this tip, and only for them."""
        return layers_under(tip) - ready - spared | ({tip} - {newest} if tight else set())
    held, resting = set(), []
    for tip in TIPS.glob("*/record.json"):
        held |= keeps(tip.parent.name)
    for folder in [*(state.parent for state in WORK.glob("*/state.json")), *archives()]:
        with contextlib.suppress(FileNotFoundError, ValueError, KeyError):
            stored = folder.parent.parent.name == "saved"
            under = keeps(json.loads((folder / "state.json").read_text())["tip"])
            idle = rested(folder)
            looked_at = under and rest < idle <= IDLE and not stored and pages_run(Place(folder, folder.name))  # Somebody may be.
            if stored or idle > rest and not looked_at and not re.match(ONE_RUN, folder.name):
                resting.append((float("inf") if stored else idle, folder, under))
            else:
                held |= under
    most = 0 if tight or size > CEILING or over else MOST_OLD_LAYERS
    while True:
        layers = set().union(*(under for _, _, under in resting))
        # A layer goes only when all who rest on it leave. The one whose last user rested longest is first.
        groups = {layer: [row for row in resting if layer in row[2]] for layer in sorted(layers - held)}
        if not groups or len(layers | held) <= most:
            return
        # Of equals the smallest, because one archive that is being read keeps its whole group.
        group = max(groups.values(), key=lambda rows: (min(row[0] for row in rows), -len(rows)))
        resting = [row for row in resting if row not in group]
        with contextlib.ExitStack() as locks:
            # An archive has a lock of its own: its copy's is taken while the copy works, and that has nothing to do with the archive.
            names = {f"saved_{folder.parent.name}" if idle == float("inf") else folder.name for idle, folder, _ in group}
            free = all([locks.enter_context(build.locked(WORK / f".{name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB)) for name in sorted(names)])
            # A command can outlive the worker that held the lock for it, and `used` says nothing before its step ends.
            if not free or any(idle != float("inf") and (rested(folder) < rest or at_work(Place(folder, folder.name))) for idle, folder, _ in group):
                held |= set().union(*(row[2] for row in group))  # Somebody works there.
                continue
            for idle, folder, under in group:
                try:
                    if idle == float("inf"):
                        show_on_newest(Place(folder, f"saved_{folder.parent.name}"))
                        say(f"The archive {folder} shows the newest base now, because older ones have to go")
                        continue
                    with contextlib.redirect_stdout(sys.stderr):
                        place = Place(folder, folder.name)
                        # On 25 December one forgotten trial of a kit kept 17 GiB of layers that nobody else at work stood on.
                        if place.own_kit:
                            place.close()
                        elif kept := leave(place):
                            show_on_newest(kept)
                    say(f"Closed the place of {folder.name}, idle for {idle / 3600:.1f} h, because older bases have to go")
                except (Exception, SystemExit) as error:
                    held |= under
                    say(f"Could not free the base under {folder}: {error!r}")


def rested(folder):
    used = folder / "used"
    return time.time() - used.stat().st_mtime if used.exists() else 0


def show_on_newest(archive):
    """The files it changed stay as they are. The rest come from the base below, which goes with its layers."""
    archive.stop()
    with build.locked(ROOT / "publish.lock"):
        archive.save(tip=current_tip(), was=archive.read().get("was") or archive.read()["tip"])


def drop_rested(enough, least=RESTED):
    """What Cargo made in the places that rested longest, until `enough`. Their next command that needs Rust makes it again."""
    if OWN:
        return  # The guard of an unlanded kit keeps other places away from it.
    def rested(place):
        used = place.folder / "used"
        return time.time() - used.stat().st_mtime if used.exists() else 0
    places = [Place(state.parent, state.parent.name) for state in WORK.glob("*/state.json")]
    for place in sorted(places, key=rested, reverse=True):
        if enough():
            return
        with build.locked(WORK / f".{place.name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
            if not free or not place.state.exists() or rested(place) < min(least, RESTED_FOR_OTHERS) or not any((place.folder / "files" / name).exists() for name in ("build", "target")):
                continue
            try:
                if rested(place) < least and place.compiled() <= COPY_CAP:
                    continue
                for_minutes = rested(place) / 60
                if for_minutes * 60 < IDLE and pages_run(place):
                    continue  # Somebody may be looking at them.
                place.stop()
                try:
                    if place.set_aside():
                        print(f"Dropped the Cargo output of {place.name}, idle for {for_minutes:.0f} min", file=sys.stderr, flush=True)
                finally:
                    place.discard()
            except (Exception, SystemExit) as error:
                print(f"Could not drop the Cargo output of {place.name}: {error!r}", file=sys.stderr, flush=True)


def at_work(place):
    """Whether a command of this copy runs, also one whose worker is gone. If systemd doesn't say, it may."""
    state = subprocess.run(["systemctl", "--user", "is-active", f"{place.unit}_command.service", f"{place.unit}_kit.service"], env=user_env(),
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, check=False).stdout.split()
    return len(state) != 2 or any(one not in ("inactive", "failed", "unknown") for one in state)


def trim_others(enough, mine=None):
    """Copies in use keep what they compiled last, and give up what lies over INCREMENTAL or COPY_CAP."""
    if OWN:
        return
    for state in WORK.glob("*/state.json"):
        if enough():
            return
        place = Place(state.parent, state.parent.name)
        if mine and place.name == mine.name:
            continue
        with build.locked(WORK / f".{place.name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
            try:
                # A command can outlive the worker that held the lock for it.
                if free and place.state.exists() and not at_work(place) and (gib := place.trim()):
                    print(f"Dropped {gib:.1f} GiB of old incremental output of {place.name}", file=sys.stderr, flush=True)
            except (OSError, ValueError, subprocess.SubprocessError) as error:
                print(f"Could not trim {place.name}: {error!r}", file=sys.stderr, flush=True)


def share_tips():
    """A landing without Rust makes its tip from a copy of the last one (`refit`), 2.3 GiB each on 26 December, 1.5 of them the very same."""
    if OWN or MIRRORED.exists() or unguarded():  # As in `share`: a write into one tip would change the other.
        return
    alike = {}
    for layers in sorted(TIPS.glob("[0-9a-f]*/layers.json"), key=lambda path: path.stat().st_mtime):
        others = alike.setdefault(layers.read_text(), [])
        done = layers.with_name("shared")
        if others and not done.exists():
            aside = ROOT / ".sharing"
            aside.mkdir(exist_ok=True)
            tried = subprocess.run(["nice", sys.executable, "-B", str(BUILD), "--share", str(layers.parent / "files"), str(aside), *others[-2:]],
                                   stderr=subprocess.PIPE, text=True, check=False)
            if tried.returncode:  # It may have gone meanwhile. The next sweep comes back to it.
                print(f"Could not share the files of {layers.parent.name}: {tried.stderr.strip()[-200:]}", file=sys.stderr, flush=True)
                continue
        with contextlib.suppress(FileNotFoundError):
            done.touch()
        others.append(str(layers.parent / "files"))


def drop_landed():
    """What Cargo made in copies whose change is on the branch, without waiting for them to rest."""
    if OWN or MIRRORED.exists():
        return
    for state in WORK.glob("*/state.json"):
        place = Place(state.parent, state.parent.name)
        with build.locked(WORK / f".{place.name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
            try:
                if not free or not state.exists() or not any((place.folder / "files" / name).exists() for name in ("build", "target")):
                    continue
                if re.match(ONE_RUN, place.name) or at_work(place) or pages_run(place) or probing(place) or not place.has_landed():
                    continue
                place.stop()
                try:
                    if place.set_aside():
                        print(f"Dropped the Cargo output of {place.name}: its change has landed", file=sys.stderr, flush=True)
                finally:
                    place.discard()
            except (Exception, SystemExit) as error:
                print(f"Could not drop the Cargo output of {place.name}: {error!r}", file=sys.stderr, flush=True)


def slice_folder():
    user = os.getuid()
    return Path(f"/sys/fs/cgroup/user.slice/user-{user}.slice/user@{user}.service/nshbuilds.slice")


def memory_of(group):
    """GiB that a group of processes holds. The file cache doesn't count: the kernel takes it back."""
    used = dict(line.split() for line in (group / "memory.stat").read_text().splitlines())
    return (sum(int(used[key]) for key in ("anon", "shmem", "kernel")) - int(used["slab_reclaimable"])) / 2**30


def keep_limit():
    """After a restart of the machine nothing limits the slice until somebody builds, and a landing may change the limit."""
    with contextlib.suppress(FileNotFoundError):
        if (slice_folder() / "memory.max").read_text().strip() == str(build.MEMORY_GIB * 2**30):
            return
    build.limit_memory()


def memory_left():
    """GiB that everything under the shared limit can still take."""
    try:
        limit = (slice_folder() / "memory.max").read_text().strip()
        left = float("inf") if limit == "max" else int(limit) / 2**30 - memory_of(slice_folder())
    except (OSError, KeyError, ValueError):
        left = float("inf")  # No build has made the slice yet.
    return min(left, build.free_memory())


def unit_memory(name):
    folder = slice_folder() if slice_for(name) == "nshbuilds.slice" else slice_folder() / slice_for(name)
    with contextlib.suppress(OSError, KeyError, ValueError):
        return memory_of(folder / f"{name}.service")
    return 0  # It hasn't started yet or is over.


def unit_seconds(name):
    """Processor time a unit has used so far."""
    folder = slice_folder() if slice_for(name) == "nshbuilds.slice" else slice_folder() / slice_for(name)
    with contextlib.suppress(OSError, ValueError):
        return int((folder / f"{name}.service" / "cpu.stat").read_text().split()[1]) / 1e6
    return 0


def freeze(name, still):
    """Stops all processes of a unit where they are, or lets them go on. systemctl can stop such a unit too."""
    folder = slice_folder() if slice_for(name) == "nshbuilds.slice" else slice_folder() / slice_for(name)
    with contextlib.suppress(OSError):  # It hasn't started yet or is over.
        (folder / f"{name}.service" / "cgroup.freeze").write_text("1" if still else "0")


line = admission.Line(build, lambda: memory_left(), lambda name: unit_memory(name), lambda name: unit_seconds(name),
                      lambda name, still: freeze(name, still), lambda *names: stop_unit(*names))
line.lent = lambda: MIRRORED.exists()


ASKING = []


def ask_second():
    """Asks the second machine for everybody in the line who may go there, without holding up this command."""
    if not ASKING or ASKING[-1].poll() is not None:
        ASKING[:] = [subprocess.Popen([sys.executable, "-B", str(KIT / "second.py"), "ask"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]


def wait_for_memory(kind, place, **more):
    """Without this all big commands start at once, and the kernel then kills a hundred processes of everybody. Test files have a
    pool of their own. Says why it waits on stderr, because `ports` prints for the client."""
    units = [f"{place.unit}{part}" for part in {"pair": ("_command", *(f"-stand-{side}" for side in SIDES)), "pages": ("-pages",), "probe": ("_command", PROBING, *(f"-stand-{side}" for side in SIDES))}.get(kind, ("_command",))]
    if kind == "test" and not getattr(place, "once", False):  # The background asks the clean base under a ticket of its own.
        units.append(f"nsh-loop-{clean_name(place)}_command")
    # The client says what it would ask the second machine for, if its command may run there: "TIP KIND FILES".
    offer = os.environ.get("NSH_LOOP_OFFER", "").split()
    if len(offer) == 3 and offer[1] == kind and not OWN and (ROOT / "second.json").exists():
        more.update(offer=offer, ask=ask_second)
    with contextlib.redirect_stdout(sys.stderr):
        started = line.enter(kind, place, units, **more)
    if started is None:
        sys.exit(TAKEN)
    if started:
        arrived(kind, place)
    return started


def arrived(kind, place):
    """On the second machine: the room this command was promised is free for the next one, once for each command."""
    if getattr(place, "came", False):
        return
    for offer in sorted(PROMISES.glob(f"*-{kind}")):
        with contextlib.suppress(FileNotFoundError):  # Another command took this one just now.
            offer.unlink()
            place.came = True
            return


def fits(kind, place=None, promised=()):
    """Whether such a command would start at once here. `promised` are the kinds of those that were told so and are on their way."""
    return line.fits(kind, place.name if place else "", promised)


# What Cargo leaves in a place, from its `files`.
TEST_HOST = "target/debug/nsh-app-openchamber-native-test", "repo/packages/nsh/.nsh/rust/description.json"
DECLARATIONS = "repo/packages/nsh/.nsh/types/openchamber-native.d.ts",
# What the page's bundler takes our Rust to export. `nsh check` and `nsh package` write it, the tests have their own.
DESCRIPTION = "repo/packages/nsh/.nsh/rust-describe/description.json"


def needs_cargo(place, *made):
    """What the tip made fits the tip's Rust. Once a place has its own, only Cargo can tell which Rust that came from: the
    author may have taken the edit back since. Cargo goes by a file's time, and `take` gives each file it brings a new one.
    A file changed inside `loop sh` that keeps an old time (cp -p, tar x) escapes it."""
    return rust_of(place) != tip_rust(place) or any(os.path.lexists(place.folder / "files" / path) for path in made)


def check(place):
    """Writes the declarations and the description of the Rust exports. NSH would then check the TypeScript itself and keep
    nothing for the next time, so its compiler is a program that does nothing."""
    place.quiet("check", "NSH_TSC=/usr/bin/true ./scripts/nsh check", NSH)
    remember_description(place)


def description(place):
    """Which Rust the place has, and since when a description of its own, if any."""
    own = place.folder / "files" / DESCRIPTION
    return [rust_of(place), own.stat().st_mtime_ns if own.exists() else None]


def remember_description(place):
    place.save(described=description(place))


def described(place):
    """`loop types` may have described Rust that the author took back since."""
    return description(place) in (place.read().get("described"), [tip_rust(place), None])


def fit_description(place):
    if described(place):
        return
    print("The exports of our Rust were described for another version, so that is done again first", flush=True)
    room(place)
    check(place)


def old_page(place):
    if place.read().get("rust", tip_rust(place)) != rust_of(place):
        print("The page still has the old Rust until `loop show`", flush=True)


def tip_rust(place):
    return json.loads((TIPS / place.read()["tip"] / "tip.json").read_text())["rust"]


def make_page(place):
    """The whole page, with our Rust as this place has it."""
    stage = place.folder / "stage"
    shutil.rmtree(stage, ignore_errors=True)
    seconds = place.quiet("package", f"python3 -B {KIT}/native.py {stage} {shlex.quote(APP)} {TIPS / place.read()['tip'] / 'site'}", NSH)
    for line in (place.folder / "logs/package.log").read_text(errors="replace").splitlines():
        if line.startswith("NSH made the whole package"):
            print(f"{line}. Slower, but the page is right. If you see this every time, tell the lab's owner.", flush=True)
    print(f"Compiled in {seconds:.0f}s", flush=True)
    place.save(rust=None)  # Cut short here, the state would name the Rust of the page before.
    if (place.folder / "site").exists():
        shutil.rmtree(place.folder / "site")
    (stage / APP).rename(place.folder / "site")
    (place.folder / "template.html").unlink(missing_ok=True)
    place.save(rust=rust_of(place), level=build.PROFILE.get("CARGO_PROFILE_WEB_OPT_LEVEL"))
    remember_description(place)
    build.write(place.folder / "site/swarm-build.json", json.dumps({"version": str(time.time_ns())}))
    place.save(shown=place.read()["tree"], fast=False)


def compile_once(place, made):
    """What the steps of `land finish` need from Cargo, under one reservation. They then run at the same time, each `open_beside`."""
    tree, started = place.read()["tree"], time.time()
    had = place.read().get("compiled") or {}
    # On 26 December the output was dropped for room between two runs, and all three steps compiled for themselves.
    done = [one for one in had["made"] if one not in (there := compiled_files(place)) or there[one].exists()] if had.get("tree") == tree else []
    if missing := [one for one in ("types", "page", "host") if one in made and one not in done]:
        place.save(compiled=None)
        place.size = {**getattr(place, "size", {}), "rust": 3 if own_engine(place) else 2}
        room(place)
        for one in missing:
            {"types": check, "page": make_page, "host": prepare_host}[one](place)
    place.save(compiled={"tree": tree, "made": [*done, *missing]})
    print(f"ok compiled once for all steps, {time.time() - started:.0f}s with the waiting" if missing else "ok compiled already for these files", flush=True)
    return 0


def show(place, pages=True, proof=False):
    with compiling(place) as compile_first:
        if compile_first or (proof and rust_of(place) != tip_rust(place) and not place.read().get("beside")):
            make_page(place)
            if pages:
                start_pages(place)
                print((place.folder / "ports.json").read_text(), flush=True)
            return
    site = place.folder / "site"
    if not site.exists():
        # A hard link cannot leave a read-only mount, and an unlanded kit must not hold the tip's own files.
        # Linux lets only root link the files of root, which is what keeps everybody here from writing into them.
        subprocess.run([*(("cp", "-a", "--reflink=auto") if OWN else ("sudo", "-n", "cp", "-al")), str(TIPS / place.read()["tip"] / "site"), str(site)], check=True)
        if OWN:
            size = sum(path.stat().st_size for path in site.rglob("*") if path.is_file())
            print(f"This place holds its own copy of the site, {size / 2**20:.0f} MiB, until loop close or at most {OWN_KIT_IDLE // 3600} idle hours", flush=True)
    template = place.folder / "template.html"
    if not template.exists():
        shutil.copy(site / "index.html", template)
    generation = f"r{time.time_ns() // 10**6:x}"
    output = site / generation
    start = time.monotonic()
    changes = json.loads((place.folder / "changes.json").read_text())
    fast = not proof and literals.preview(TIPS / place.read()["tip"] / "template", place.folder / "files/repo/packages/nsh", output, changes)
    # A bundle made of the base's has the base's chunks, and its page says what they load, unless this place packaged a page of its own.
    mapped = fast and "rust" not in place.read()
    if not mapped:
        fit_description(place)
    if not fast:
        # A pair or a session is in already, with its servers.
        if not (reserved := getattr(place, "reserved", None)) or reserved[2]["kind"] not in ("pair", "probe"):
            wait_for_memory("bundle", place)
        place.quiet("bundle", f"{compiler('live_bundle')} {NSH}/bundle.tsx {NSH}/.nsh/rust-describe/description.json {output}", NSH)
    seconds = time.monotonic() - start
    publish(site, template.read_text(), generation, None if mapped else gates_for(place, site, generation))
    early(place, site)
    place.save(shown=place.read()["tree"], fast=fast)
    print(f"On your page after {seconds:.1f}s of bundling", flush=True)
    if not pages:
        return
    start_pages(place)
    for side, port in json.loads((place.folder / "ports.json").read_text()).items():
        print(f"  {side}: http://127.0.0.1:{port}/", flush=True)


def gates_of(place, *bundles, description=f"{NSH}/.nsh/rust-describe/description.json"):
    """What the chunks of each bundle need of the engine, as `nsh package` works it out (tests/chunk_gates.rs)."""
    place.quiet("gates", f"{compiler('chunk_gates')} {shlex.join(map(str, (description, *bundles)))}", NSH)
    return [json.loads(line) for line in (place.folder / "logs/gates.log").read_text().splitlines() if line.startswith("{")]


def exports(wasm):
    """The names that a wasm file exports."""
    data, at = wasm.read_bytes(), 8

    def number():
        nonlocal at
        value = shift = 0
        while True:
            byte, at = data[at], at + 1
            value, shift = value | (byte & 127) << shift, shift + 7
            if byte < 128:
                return value

    names = set()
    while at < len(data):
        section, at = data[at], at + 1
        size = number()
        end = at + size
        if section == 7:
            for _ in range(number()):
                length = number()
                names.add(data[at:at + length].decode())
                at += length + 1
                number()
        at = end
    return names


def gates_for(place, site, generation):
    """The same for the page's own bundle. NSH leaves out of an engine what its app did not name, so a part new to the app is missing."""
    [own] = gates_of(place, site / generation)
    app, needs = page_app(site), {"the start of the app": own["entry"], **own["chunks"]}
    there = {side.get("gate") for side in app["sides"].values()} | exports(site / app["wasm"])
    for gate in sorted({gate for gates in needs.values() for gate in gates} - there):
        print(f"The engine of this page lacks {gate}, which {', '.join([name for name, gates in needs.items() if gate in gates][:3])} needs. "
              "The page shows nothing of it; the landed one will", flush=True)
    return own


def publish(site, template, generation, gates=None):
    """The packaged page with this bundle in place of its own, and what the page loads of the engine before each of its chunks."""
    def tag(name):
        return re.compile(rf'(<script[^>]*id="{name}"[^>]*>)([\s\S]*?)(</script>)')

    bundle = json.loads((site / generation / "bundle.json").read_text())
    app = json.loads(tag("nsh-app").search(template)[2])
    fetches = json.loads(tag("nsh-fetch").search(template)[2])
    packaged = {app["code"], *app.get("chunks", {}).values()}
    app.update(code=f"{generation}/bundle.js", chunks={chunk: f"{generation}/{chunk}" for chunk in bundle["chunks"]},
               entryChunks=bundle["entryChunks"], nativeExports=bundle["nativeExports"])
    app.pop("linked", None)
    if gates:
        apart = {side["gate"] for side in app["sides"].values() if "gate" in side}
        app["chunkSides"] = {chunk: found for chunk, needs in gates["chunks"].items() if (found := [gate for gate in needs if gate in apart])}
        # A landing links these into the main module. Here they are files of their own, which the app cannot start without.
        app["entrySides"] = [gate for gate in gates["entry"] if gate in apart]
        if not app["entrySides"]:
            del app["entrySides"]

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


def early(place, site):
    """The page's list of what it requests beside its engine, for this bundle. A checkout from before the list has no script for it."""
    script = NSH / "scripts/web-start-site.mjs"
    place.quiet("early", f"[ ! -f {script} ] || node {script} {shlex.quote(str(site))}", NSH)


def pages_run(place):
    state = subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"{place.unit}-pages.service"], env=user_env(), check=False)
    return state.returncode == 0 and (place.folder / "stand.json").exists()


def free_ports(*names):
    """Not a port the system picks: it takes those from 32768 up, and gives them to any outgoing connection too, also in the
    seconds until the pages listen. Nor one that another command was given and may not have opened yet: a server gets 240 s to start."""
    ports, given = {}, build.SLOTS / "ports.json"
    build.SLOTS.mkdir(parents=True, exist_ok=True)
    with build.locked(build.SLOTS / ".ports.lock"), contextlib.ExitStack() as held:
        try:
            taken = {int(port): at for port, at in json.loads(given.read_text()).items() if time.time() - at < 300}
        except (OSError, ValueError, AttributeError, TypeError):
            taken = {}
        for port in random.sample(range(20000, 32000), 1000):
            if port in taken:
                continue
            free = held.enter_context(socket.socket())
            with contextlib.suppress(OSError):
                free.bind(("127.0.0.1", port))
                ports[names[len(ports)]] = port
                if len(ports) == len(names):
                    build.write(given, json.dumps({**taken, **dict.fromkeys(ports.values(), time.time())}))
                    return ports
    sys.exit("No free port for the pages")


def pages_command(place, ports, out, page="site"):
    before = place.folder / TIMED_BEFORE if page == TIMED_AFTER else WORK / (place.read().get("reference") or "_unused") / "site"
    return "node", str(KIT / "pages.mjs"), json.dumps({"ports": ports, "server": REACT_PARTS[1:], "sites": {
        "nsh": str(place.folder / page), "tip": str(TIPS / place.read()["tip"] / "site"), "before": str(before)
    }, "out": str(out), **({"prepacked": str(prepacked(place))} if getattr(place, "clocked", False) else {})})


def start_pages(place):
    """The tip's own server, with made-up sessions, behind one address per app."""
    if pages_run(place):
        return
    wait_for_memory("pages", place)
    started = time.time()
    stop_unit(f"{place.unit}-pages")
    (place.folder / "stand.json").unlink(missing_ok=True)
    ports = free_ports(*SIDES)
    build.write(place.folder / "ports.json", json.dumps(ports))
    log = place.folder / "pages.log"
    if log.exists():
        log.rename(place.folder / f"pages-{time.time_ns()}.log")
    project = place.folder / "files/repo/tmp/ui-shots/project"
    if project.is_dir():
        place.quiet("save-project", f"tar cf {place.folder}/project-{time.time_ns()}.tar -C tmp/ui-shots project")
    unit(f"{place.unit}-pages", *leave_result(place.folder / "pages-ended"), "-p", f"StandardOutput=file:{log}", "-p", f"StandardError=file:{log}",
         *place.inside(*pages_command(place, ports, place.folder / "stand.json")))

    def ready():
        if (place.folder / "stand.json").exists():
            return True
        if subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"{place.unit}-pages.service"], env=user_env(), check=False).returncode:
            if killed_for_memory(place.folder / "pages-ended", 10):
                say_killed("the kernel stopped the server of the pages while it started")
                sys.exit(KILLED)
            print(f"The pages stopped while starting\n{log.read_text()[-3000:] if log.exists() else ''}", flush=True)
            sys.exit(STOPPED)
        return False

    try:
        # shots.mjs gives its fixture, server and OpenCode 225 s together.
        wait_for(ready, "The pages", 240, log)
    except SystemExit:
        stop_unit(f"{place.unit}-pages")
        raise
    print(f"Server and pages started in {time.time() - started:.0f}s", file=sys.stderr, flush=True)


def layouts(place, tip, paths):
    """A new archive of React layouts changes only the tests that import a unit it changed, not the whole suite."""
    before = place.folder / "layouts-before.xz"
    old = subprocess.run(["git", "-C", str(LAND / "repo"), "show", f"{tip}:{ARCHIVE}"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=False)
    if old.returncode:
        return paths
    before.write_bytes(old.stdout)
    found = subprocess.run(place.inside("python3", "-B", str(KIT / "captures.py"), "changed", str(before)), stdout=subprocess.PIPE, check=True).stdout
    return [path for path in paths if path != ARCHIVE] + json.loads(found)


def nearest_record(place, tip):
    """For a tip without a record, which is most of them: the last recorded commit before it, and what landed in between."""
    if baseline(tip).exists():
        return None
    try:
        commit = next((commit for commit in landed("rev-list", "--first-parent", "-n", "3000", tip).split() if baseline(commit).exists()), None)
        if not commit:
            return None
        changes = landed("diff", "--no-renames", "--name-only", "-z", commit, tip).split("\0")[:-1]
    except subprocess.CalledProcessError:
        return None  # The runner then says that there is no baseline.
    if ARCHIVE in changes:
        changes = layouts(place, commit, changes)
    # Where the clean base of a landing in between answered for some files.
    answers = [folder for folder in landed("rev-list", "--first-parent", f"{commit}..{tip}").split() if (ROOT / "test-answers" / folder).is_dir()]
    return dict(commit=commit, changes=changes, answers=answers)


def finished(place, code, *files):
    """What the client fetches from the second machine. Without it nothing there counts: a run that broke off ends with the same
    codes as one that found an error."""
    build.write(place.folder / "verdict.json", json.dumps(dict(tree=place.read().get("tree"), code=code, files=list(map(str, files)))))


def prepare_host(place):
    took = place.quiet("host", "./scripts/nsh test tests/chat/list-scroll-anchor.test.tsx --filter __prepare_host__", NSH)
    print(f"Compiled the test host in {took:.0f}s", flush=True)


def terminal_tests(place):
    """The Rust tests of the terminal's crate, for a wide run. No file of the runner stands for them. 1 if they fail because of this
    place, KILLED if that says nothing."""
    def silent(why):
        print(f"The terminal's own Rust tests did not run: {why}", flush=True)
        return 0

    def run(name, command):
        log = place.folder / "logs" / f"{name}.log"
        log.parent.mkdir(exist_ok=True)
        with log.open("wb") as output:
            code = place.run(command, NSH, stdout=output, stderr=output)
        return code, log.read_text(errors="replace")

    if place.run("""test -e "$OPENCHAMBER_NSH_HOME/ghostty/$(sed -n 's/^const COMMIT: &str = "\\([0-9a-f]*\\)";$/\\1/p' ext/ghostty-term/build.rs)/x86_64-unknown-linux-gnu/libghostty-vt.a" """, NSH):
        return silent("this copy has no Ghostty library. If it is older than 26 December, loop update brings it")
    # What the base made, past the place's own files. The first layer that has the name decides: a deleted file is a device there.
    base = next((path for layer in place.layers() if os.path.lexists(path := layer / "files" / build.TERMINAL_TESTS)), None)
    base = base if base and base.is_file() else None
    program = f'"$CARGO_TARGET_DIR/{build.TERMINAL_TESTS.removeprefix("target/")}"'
    if own := needs_cargo(place, build.TERMINAL_TESTS):
        code, text = run("terminal-tests", build.COMPILE_TERMINAL_TESTS)
        if code == KILLED:
            return KILLED
        if code:
            print("\n".join(["FAILED: the terminal's own Rust tests do not compile", *text.splitlines()[-60:]]), flush=True)
            return 1 if base else silent("they did not compile on the clean base either, so this may not be yours")
    elif not base:
        return silent("they did not compile in what this copy stands on")

    def results(name, program):
        code, text = run(name, f"timeout -k 5 120 {program}")
        count = re.search(r"(\d+) passed; (\d+) failed", text)
        return code, text, count, set(re.findall(r"^test (\S+) .*\.\.\. FAILED$", text, re.M)) or ({"broke off"} if code else set())

    code, text, count, failed = results("terminal-run", program)
    if code == KILLED:
        return KILLED
    if not code and not (count and int(count[1])):
        return silent("the program has none")
    print(f"The terminal's own Rust tests: {count[0] if count else f'broke off with {code}'}", flush=True)
    if not failed:
        return 0
    print("\n".join(text.splitlines()[-60:]), flush=True)
    if own and base:
        known = results("terminal-base", shlex.quote(str(base)))
        if known[0] == KILLED:
            return KILLED
        if mine := failed - known[3]:
            print(f"The clean base passes {', '.join(sorted(mine))}", flush=True)
            return 1
    print("The clean base fails the same, so this is not yours." if base else "The clean base has no such program, so nothing tells whether this is yours.", flush=True)
    return 0


CHOOSES, BUNDLES_AT = "NSH_TEST_CHOICE", "NSH_TEST_BUNDLES"


def told_bundles(place):
    """For the runner: the file that says how many pages it may bundle at once, if this run takes more memory only while nobody waits."""
    _, path, row, *_ = getattr(place, "reserved", None) or (None, None, {})
    return [f"{BUNDLES_AT}={line.live / path.name}"] if row.get("grows") else []


def chosen(place):
    """The test files that belong to this edit, or the runner's code if it could not tell. Reading the record takes a second, so
    this waits for no memory."""
    choice = place.folder / "choice.json"
    choice.unlink(missing_ok=True)
    code = runner(place, ["--affected"], place.read()["tip"], False, choice)
    return code or json.loads(choice.read_text())


def runner(place, args, tip, native, choice=None, *more):
    changes = place.folder / "changes.json"
    if "--record" not in args:
        tip, changes = own_base(place)
    # An unlanded kit may write only in its own place.
    env = [f"NSH_TEST_ASK={int(not OWN)}", f"NSH_TEST_TIP={tip}", f"NSH_TEST_CHANGES={changes}", f"NSH_TEST_SHELL={int(bool(place.read().get('shell')))}"]
    # The launcher sources this script. Include the launcher in selection without
    # changing the exact Git paths passed in NSH_TEST_CHANGES.
    paths = json.loads(changes.read_text())
    selecting = "--record" in args or "--affected" in args
    given = paths
    if selecting and "packages/nsh/scripts/nsh-patches.sh" in paths:
        paths = [*paths, "packages/nsh/scripts/nsh"]
    if selecting and ARCHIVE in paths:
        paths = layouts(place, tip, paths)
    if paths != given:
        selection = place.folder / "selection.json"
        build.write(selection, json.dumps(paths))
        args = list(args)
        if "--changes" in args:
            args[args.index("--changes") + 1] = str(selection)
        else:
            args += ["--changes", str(selection)]
    if "--record" not in args and (nearest := nearest_record(place, tip)):
        # In the environment, because the runner is the place's own and an older one refuses arguments it doesn't know.
        build.write(place.folder / "nearest.json", json.dumps(nearest))
        env.append(f"NSH_TEST_NEAREST={place.folder / 'nearest.json'}")
    if native:
        # Here and not in the runner, where one killed test must not stop the others: this is under what `compiling` reserved.
        prepare_host(place)
    if MIRRORED.exists() and "--jobs" not in args:
        args = ["--jobs", str(LENT_JOBS), *args]
    if choice:
        return place.run(shlex.join([*env, f"{CHOOSES}={choice}", "python3", "-B", "tools/nsh-lab/loop/tests/run.py", *args]))
    env += more
    place.grows = "--record" not in args and getattr(place, "size", {}).get("test") == 3 and place.run(f"grep -q {BUNDLES_AT} tools/nsh-lab/loop/tests/run.py") == 0
    if "--answered" not in args or not getattr(place, "reserved", None):
        wait_for_memory("test", place)
    env += told_bundles(place)
    started = time.time()
    # Without OOMPolicy systemd stops the whole run when the kernel kills one test, and the report just ends.
    code = place.run(shlex.join([*env, "python3", "-B", "tools/nsh-lab/loop/tests/run.py", *args]), limits=("-p", "OOMPolicy=continue", *(("-p", "CPUWeight=10") if "--record" in args else ())),
                     # The whole suite needs five hours of one place in the pool, so a run that shares it can take three. Each file
                     # has a limit of its own, and the runner stops when nobody waits for it any more.
                     longest="6h")
    cut = sorted(path for path in (ROOT / "test-reports" / place.name).glob("*/results.partial.jsonl") if path.stat().st_mtime >= started)
    if code and cut:
        mark = cut[-1].with_name("run.json")
        kept = mark.exists() and mark.read_text() != "null"
        print(f"INFRASTRUCTURE FAILURE: the test run was stopped before it finished. This says nothing about your edit. "
              + ("The same command goes on from here if you edit nothing: files that passed do not run again.\n" if kept else "Run it again.\n") +
              f"Files finished until then: {cut[-1]}", flush=True)
    return code


def size_of(files):
    """Of a test run, for the memory it reserves. On 24 December up to 3 files took 0.9 GiB, up to 10 took 1.1 and more took 3.5:
    ten run at once. Units are compared one after another."""
    if any(file.startswith("--") for file in files):
        return 3
    named = sum(not file.startswith(("unit:", "native:")) for file in files)
    return 1 if named <= 3 else 2 if named <= 10 else 3


# With it `loop test` waits until each failure is known to be the author's or not.
SURE = "--sure"


def test(place, files):
    (place.folder / "verdict.json").unlink(missing_ok=True)
    # An author at work sees each failure after one run. Until 24 December every red run waited for the clean base and for two repeats,
    # 125 s at the median after a first pass of 26 s. What decides about a landing still does.
    # Every affected file is a run for a verdict, and nobody runs it a second time only to read what the clean base said meanwhile.
    sure, files = SURE in files or "--wide" in files, [file for file in files if file != SURE]
    whole, begun, more, asked = True, time.time(), [] if sure else ["NSH_TEST_ONCE=1"], []
    silent = []
    chose = False
    if (base := own_base(place)[0]) != place.read()["tip"]:
        if MIRRORED.exists():  # It has neither the landings nor the records for that.
            print("What this copy stands on is not prepared here, so only the build server can compare with it.", flush=True)
            return ELSEWHERE
        if not (TIPS / base).exists() and place.run("grep -q unprepared tools/nsh-lab/loop/tests/run.py"):
            print(f"Your copy's test runner is too old to compare with {base[:9]}, which is not prepared yet. It compares with {place.read()['tip'][:9]}, so a failure from a landing in between "
                  "counts as yours. Run loop update --latest", flush=True)
            place.save(base=None)
    if not sure and place.run("grep -q NSH_TEST_ONCE tools/nsh-lab/loop/tests/run.py"):
        sure, more = True, []  # An older checkout repeats failures anyway.
    place.once = not sure
    if not files and place.run(f"grep -q {CHOOSES} tools/nsh-lab/loop/tests/run.py") == 0:
        files, more, chose = chosen(place), [*more, "NSH_TEST_CHOSEN=1"], True
        if not isinstance(files, list):
            return files
        if not files:
            edited = json.loads(own_base(place)[1].read_text())
            print(f"NO TEST RAN: no NSH test reads what you changed ({', '.join(edited[:5])}{f' and {len(edited) - 5} more' if len(edited) > 5 else ''}). "
                  "If one checks it all the same, name it: loop test FILE, or land finish --test FILE", flush=True)
            finished(place, 0)
            return 0
    elif not files or files == ["--wide"]:
        files = ["--affected", *files]
    place.size = {"test": size_of(files)}
    failed = 0
    units = [file.removeprefix("unit:") for file in files if file.startswith("unit:")]
    if units:
        with compiling(place, *TEST_HOST) as compiled:
            if compiled:
                prepare_host(place)
            wait_for_memory("test", place)
            code = differences(place, *units)
        if code not in (0, 10, 11):  # It broke off. As for a test run, KILLED then says that this is no result.
            return KILLED if code == 1 else code
        finished(place, int(bool(code)))
        return int(bool(code))
    if native := [file.removeprefix("native:") for file in files if file.startswith("native:")]:
        code = compare_native(place, native)
        if code not in (0, 10, 11):
            return KILLED if code == 1 else code
        finished(place, int(bool(code)))
        return 1 if code == 10 else code
    nsh = [file for file in files if not file.startswith("packages/ui/")]
    with compiling(place, *TEST_HOST) if nsh else contextlib.nullcontext(False) as compiled:
        if nsh and place.run("test -f tools/nsh-lab/loop/tests/run.py") == 0:
            failed = runner(place, nsh, place.read()["tip"], compiled, None, *more)
            for more in ["NSH_TEST_MORE=1"], []:  # The repeats after an answer can show a failure that comes and goes, and that is one more question.
                if failed != ASKS:
                    break
                [*_, report] = sorted(reports(place, begun))
                if sure:
                    clean_answers(place, report)
                else:
                    asked, silent = answers_so_far(place, report)
                failed = runner(place, [*nsh, "--answered", str(report)], place.read()["tip"], False, None, *(more if sure else ["NSH_TEST_ONCE=1"]))
            if failed == KILLED and spoiled(place):  # The next try takes over what passed. A run that lost files says so itself.
                for report in (ROOT / "test-reports" / place.name).glob("*/run.json"):
                    if int(report.parent.name) >= begun * 1e9:
                        (report.parent / "broken").touch()
            if spoiled(place):  # What came out differently is no race then, and the next record would take it for one.
                for note in (ROOT / "test-reports" / place.name).glob("*/racy.json"):
                    note.unlink(missing_ok=True)
            whole = failed in (0, 1, 5) and bool(reports(place, begun))
            if whole and "--wide" in nsh and (code := terminal_tests(place)):
                whole, failed = code != KILLED, KILLED if code == KILLED else failed or 1
            # A test stops at its first wrong box. The author gets them all at once, also those of a known failure.
            if whole and (chose or len(nsh) <= 3) and (red := failures(reports(place, begun))) and differences(place, "--tests", *red) == KILLED:
                print("Only the table of differences is missing. The test results above are complete.", flush=True)
            if failed in (1, 5) and not sure:
                print("Every file ran once. " + (f"{len(asked)} of them are not settled for a landing. NEW? means that the base has not shown the failure so far, so it is most likely yours: "
                                                 "the clean base runs them in the background to make sure. You need not run them there yourself. " if asked else "") + (f"{len(silent)} of these gave no answer there before. " if silent else "") + f"loop test {SURE} FILE waits for the clean base and repeats new failures, as land finish does.", flush=True)
            files = [file for file in files if file not in nsh]
        arrived("test", place)  # Tests of packages/ui take a second and wait for no room.
        for file in files:
            started = time.time()
            if file.startswith("packages/ui/"):
                code = place.run(f"timeout -k 5 300 bun test ./{shlex.quote(file)} 2>&1 | tail -60; exit ${{PIPESTATUS[0]}}")
            else:
                if file.startswith("--"):
                    sys.exit("This checkout predates the test runner. Run loop update or name a test file.")
                name = shlex.quote(file.removeprefix("packages/nsh/"))
                code = place.run(f"timeout -k 5 1500 ./scripts/nsh test {name} 2>&1 | grep -vE '^warn |^check-imports|is not in shared-modules|reaches |^ +at .*bundle.js' > /tmp/nsh-test.$$; code=${{PIPESTATUS[0]}}; head -c 12000 /tmp/nsh-test.$$; grep '^✗' /tmp/nsh-test.$$; rm /tmp/nsh-test.$$; exit $code", NSH)
            whole = whole and code in (0, 1)
            print(f"{'KILLED' if code == KILLED else 'FAILED' if code else 'ok'} {file} {time.time() - started:.1f}s", flush=True)
            failed = max(failed, KILLED if code == KILLED else int(bool(code)))
        if not failed:
            old_page(place)
    if whole:
        finished(place, int(failed), *reports(place, begun))
    return int(failed)


GTK_HOST = "nsh-app-openchamber-native-linux-host"
KEPT_HOSTS = 4


def gtk_host(place):
    """The app's real Linux window, for this place's Rust. No tip has it, because only `compare --native` needs it, so the first
    one with new Rust compiles it: the crates are the test host's, and what is left is a few and the link."""
    rust = rust_of(place)
    kept = [folder / rust / GTK_HOST for folder in (ROOT / "gtk-hosts", place.folder / "gtk-hosts")]
    for host in kept:
        if host.exists():
            with contextlib.suppress(OSError):  # An unlanded kit may only read there.
                os.utime(host.parent)
            return host
    print("Nobody has compiled the Linux window for this Rust yet, so that comes first", flush=True)
    with compiling(place, *TEST_HOST) as own:
        if own:
            prepare_host(place)  # It also writes the Cargo workspace and the patched engine that the window is made from.
        else:
            place.size = {**getattr(place, "size", {}), "rust": 2}
            room(place)
        # Named together with the test program, it shares the crates that were compiled for that one.
        took = place.quiet("gtk-host", f'NSH_PLAIN_CARGO="$(type -P cargo)" NSH_PLAIN_PATH="$PATH" .nsh/lean-cargo/cargo build --offline --locked --manifest-path .nsh/rust/Cargo.toml '
                                       f"-p nsh-app-openchamber-native-test -p {GTK_HOST} --bin {GTK_HOST}", NSH)
    host = kept[1 if OWN else 0]
    part = host.parent.with_name(f".{rust}.{os.getpid()}")
    part.mkdir(parents=True)
    shutil.copy(place.folder / "files/target/debug" / GTK_HOST, part / GTK_HOST)
    with contextlib.suppress(OSError):  # Somebody else can have been first.
        part.rename(host.parent)
    shutil.rmtree(part, ignore_errors=True)
    for old in sorted((path for path in host.parent.parent.iterdir() if not path.name.startswith(".")), key=lambda path: path.stat().st_mtime, reverse=True)[KEPT_HOSTS:]:
        shutil.rmtree(old, ignore_errors=True)
    print(f"Compiled the Linux window in {took:.0f}s", flush=True)
    return host


def compare_native(place, units):
    """The units on page DOM against the same units in the GTK window. Both draw one generated entry: tests/native_entry.py."""
    out = place.folder / "out/compare-native"
    # First, so that a run that breaks off does not hand out the pictures of the last one.
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    (place.folder / "scenario").mkdir(exist_ok=True)  # `pictures` packs it too.
    host = gtk_host(place)
    if rust_of(place) != tip_rust(place):
        show(place, False)  # The page's engine has to be of the same Rust. It stays as it is if that is there already.
        base, template = place.folder / "site", place.folder / "template.html"
        template = template if template.exists() else base / "index.html"
    else:
        base = TIPS / place.read()["tip"] / "site"
        template = base / "index.html"
        fit_description(place)
    wait_for_memory("recapture", place)
    if code := place.run(shlex.join(["python3", "-B", f"{KIT}/tests/native_entry.py", *(unit for unit in units if unit != "--all")])):
        return code
    site, generation = place.folder / "native-site", f"r{time.time_ns() // 10**6:x}"
    shutil.rmtree(site, ignore_errors=True)
    subprocess.run([*(("cp", "-a", "--reflink=auto") if OWN else ("sudo", "-n", "cp", "-al")), str(base), str(site)], check=True)
    entry = f"{NSH}/compare-native.tsx"
    try:
        place.quiet("native-page", f"{compiler('live_bundle')} {entry} {NSH}/.nsh/rust-describe/description.json {site / generation}", NSH)
        publish(site, template.read_text(), generation, gates_for(place, site, generation))
        early(place, site)
        place.quiet("native-app", f"./scripts/nsh build {entry} --out .nsh/layout-dump", NSH)
    finally:
        (place.folder / "files/repo/packages/nsh/compare-native.tsx").unlink(missing_ok=True)
    try:
        return place.run(shlex.join(["node", f"{KIT}/native-compare.mjs", str(host), str(site), str(out), *units]), longest="20min")
    finally:
        shutil.rmtree(site, ignore_errors=True)


def differences(place, *arguments):
    """Every difference between units and their React readings, by tests/compare.py of this kit: an older checkout has none."""
    return place.run(shlex.join(["python3", "-B", f"{KIT}/tests/compare.py", *arguments]), longest="20min")


def failures(folders):
    """The test files in which a test failed, whatever the clean commit does."""
    found = set()
    for folder in folders:
        with gzip.open(folder / "results.json.gz", "rt") as report:
            found |= {file for file, row in json.load(report).items() if any(item["failure"] for item in row["results"])}
    return sorted(found)[:3]


def kept_answers(tip, asked):
    """Where the answers of the clean base to these files are, and those that are there."""
    folder, rows = ROOT / "test-answers" / tip, {}
    folder.mkdir(parents=True, exist_ok=True)
    kept = {file: folder / f"{hashlib.sha256(file.encode()).hexdigest()[:20]}.json" for file in sorted(asked)}
    for file, path in kept.items():
        with contextlib.suppress(FileNotFoundError, ValueError):
            row = json.loads(path.read_text())
            # Runs that were killed can leave a file that races with too few to call a failure flaky.
            enough = set(asked[file].get("signs", [None])) <= set(row["shows"]) if row.get("short") else sum(times for times, _ in row.get("seen", [])) > 2
            if enough or not asked[file]["flaky"] and not row.get("short"):
                rows[file] = row
    return kept, rows


def answers_so_far(place, report):
    """Gives the author at work the answers that are there, and lets the clean base run the other files meanwhile. Returns these, and
    which of them did not come to an end there before."""
    tip, asked = own_base(place)[0], json.loads((report / "ask.json").read_text())
    kept, rows = kept_answers(tip, asked)
    build.write(place.folder / "answers.json", json.dumps(rows))
    if missing := {file: row for file, row in asked.items() if file not in rows}:
        questions = ROOT / "test-answers" / tip / f".{clean_name(place)}-{time.time_ns()}.ask"
        build.write(questions, json.dumps(missing))
        for _ in range(3):
            try:
                unit(f"{place.unit}_asking", sys.executable, "-B", str(KIT / "worker.py"), "--ask-clean", place.name)
                break
            except subprocess.CalledProcessError:  # It still works, and takes these too, unless it was about to end.
                time.sleep(1)
                if not questions.exists():
                    break
    return sorted(missing), sorted(file for file in missing if kept[file].with_suffix(".silent").exists())


def ask_clean(name):
    """The background part. In the line it stands for itself, under the name of the clean place: the author's own command is over."""
    place = Place(WORK / name, name)
    while waiting := sorted((ROOT / "test-answers").glob(f"*/.{clean_name(place)}-*.ask"), key=lambda path: path.name):
        asked = json.loads(waiting[-1].read_text())  # The newest: the author may have moved on.
        tip = waiting[-1].parent.name
        for path in waiting:
            if path.parent.name == tip:
                asked = {**json.loads(path.read_text()), **asked}
            path.unlink()
        holder = Place(WORK / clean_name(place), clean_name(place))
        holder.background = True
        holder.size, holder.came = {"test": size_of(asked)}, True  # It was promised no room on the second machine.
        try:
            rows = ask_base(place, tip, asked, holder)
        finally:
            line.leave(holder)
        for file, path in kept_answers(tip, asked)[0].items():
            if file not in rows and (TIPS / tip / "tip.json").exists():  # Else it may only have waited for that commit's Rust.
                path.with_suffix(".silent").touch()


def clean_answers(place, report):
    """Runs the files that failed for the author on the clean base, unless somebody did on this base already. Without an answer they
    stay UNKNOWN. A whole record per base would cost five processor hours, and a run asks about one file, seldom more than six."""
    tip, asked = own_base(place)[0], json.loads((report / "ask.json").read_text())
    races = sum(bool(row.get("unsteady")) for row in asked.values())
    print(f"{len(asked)} of your files failed or ran fewer tests than before, and nothing says yet how they end on the clean base {tip[:9]}. They run there now, without your edits, "
          "or their answer is there from somebody else" + (f". In {races} of them a test came and went, so they run there up to 8 times. Make no repeats by hand" if races else ""), flush=True)
    rows = ask_base(place, tip, asked)
    build.write(place.folder / "answers.json", json.dumps(rows))
    if len(rows) < len(asked):  # No verdict, so the same command takes over what passed and asks only for the rest.
        (report / "broken").touch()


def ask_base(place, tip, asked, holder=None):
    os.environ.pop("NSH_LOOP_OFFER", None)  # The second machine would start the whole command again.
    kept, _ = kept_answers(tip, asked)
    with contextlib.ExitStack() as locks:
        for path in kept.values():
            # In one order, so that nobody waits in a circle. Who has to wait for another copy's run gives its room up.
            lock = path.with_suffix(".lock")
            with build.locked(lock, fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
                if not free:
                    line.leave(place)
            locks.enter_context(build.locked(lock))
        _, rows = kept_answers(tip, asked)
        missing = {file: asked[file] for file in asked if file not in rows}
        # In parts, so that a run which breaks off after an hour keeps the answers it had.
        for start in range(0, len(missing), ASKED_AT_ONCE):
            found = {}
            try:
                found = clean_run(place, tip, dict(sorted(missing.items())[start:start + ASKED_AT_ONCE]), *([holder] if holder else []))
            except (SystemExit, OSError, subprocess.SubprocessError) as error:
                print(f"The clean base could not be asked: {error}", flush=True)
            for file, row in found.items():
                build.write(kept[file], json.dumps(row))
                rows[file] = row
            if not found:
                break
    print(f"{len(asked) - len(missing)} answers were there, {len(missing)} files ran on the clean base" + (f", {len(asked) - len(rows)} of them gave no answer" if len(rows) < len(asked) else ""), flush=True)
    return rows


def clean_name(place):
    """The place on the clean base that belongs to a copy's test run. Its name is known before, so that its memory counts from the start."""
    return f"test_{hashlib.md5(place.name.encode()).hexdigest()}"


def clean_run(place, tip, asked, holder=None):
    """In the room that the author's run has already, because that one is over, or in that of `holder`."""
    name = clean_name(place)
    lock = WORK / f".{name}.lock"
    with build.locked(lock, fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
        if not free:
            line.leave(place)  # Its background run may wait for this very room.
    with build.locked(lock):
        clean = Place(WORK / name, name)
        if clean.folder.exists():
            clean.close()  # A run that was killed left it.
        try:
            with build.locked(ROOT / "publish.lock", fcntl.LOCK_SH):
                clean = open_place(name, tip if (TIPS / tip / "tip.json").exists() else place.read()["tip"])
            if clean.read()["tip"] != tip and not move_to(clean, tip):
                print(f"The Rust of {tip[:9]} is not compiled yet, so the clean base has no answer. Run the same command again in some minutes", flush=True)
                return {}
            build.write(clean.folder / "ask.json", json.dumps(asked))
            holder = holder or place
            if not getattr(holder, "reserved", None):
                wait_for_memory("test", holder)
            jobs = LENT_JOBS if MIRRORED.exists() else 10
            # Its output goes to the author: the runner stops when nobody reads that any more.
            code = clean.run(shlex.join([*told_bundles(holder), "python3", "-B", "tools/nsh-lab/loop/tests/run.py", "--clean", str(clean.folder / "ask.json"), "--jobs", str(jobs)]),
                             limits=("-p", "OOMPolicy=continue"))
            found = sorted((ROOT / "test-reports" / name).glob("*/answers.json"))
            if code or not found or spoiled(holder):  # Everybody on this base would get the answer.
                print("The run on the clean base broke off", flush=True)
                return {}
            return json.loads(found[-1].read_text())
        finally:
            if clean.folder.exists():
                clean.close()
            shutil.rmtree(ROOT / "test-reports" / name, ignore_errors=True)
            (WORK / f".{name}.lock").unlink(missing_ok=True)


def reports(place, since):
    """The folders of the test runs that ended properly."""
    return [path.parent for path in (ROOT / "test-reports" / place.name).glob("*/results.json.gz") if path.stat().st_mtime >= since]


def types(place):
    (place.folder / "verdict.json").unlink(missing_ok=True)
    started = time.time()
    with compiling(place, *DECLARATIONS) as changed:
        if changed:
            check(place)
        shared = any(path.startswith("packages/ui/") for path in json.loads((place.folder / "changes.json").read_text()))
        wait_for_memory("types_ui" if shared else "types", place)
        # The app reads packages/ui through its declarations. Both compilers keep their results, so a small edit takes seconds.
        code = place.run("node_modules/.bin/tsc -b packages/ui/tsconfig.build.json && node_modules/.bin/tsc -p packages/nsh/tools/web-api/tsconfig.json"
                         " && cd packages/nsh && ../../node_modules/.bin/tsc --noEmit --incremental --tsBuildInfoFile .nsh/loop.tsbuildinfo -p tsconfig.json")
    if code == KILLED:
        return code
    print(f"{'FAILED' if code else 'ok'} types {time.time() - started:.1f}s", flush=True)
    if code in (0, 1, 2):  # The compiler's own codes for no errors and for errors.
        finished(place, int(bool(code)))
    return int(bool(code))


# The published crates are no workspace, so one is made around a copy of the patched sources. Only bytes that differ are written, and Cargo
# compiles no more than those. The folder lies outside packages/nsh, whose own Cargo settings name the same crates at another path.
ENGINE_TESTS = """set -e
sh scripts/nsh-patches.sh
tree=$(sed -n 's|^nsh-js = { path = "\\(.*\\)/crates/nsh-js" }|\\1|p' .cargo/config.toml)
to=$TMPDIR/engine-tests
mkdir -p "$to"
rsync -rlpc --delete --exclude /Cargo.toml --exclude /Cargo.lock --exclude /app.lock "$tree/" "$to/"
{ echo '[workspace]'; echo 'resolver = "2"'; echo "members = [\\"crates/$CRATE\\"]"; echo '[patch.crates-io]'
  for each in "$to"/crates/*/; do name=$(basename "$each"); echo "$name = { path = \\"crates/$name\\" }"; done; } > "$to/Cargo.toml"
# Cargo leaves tests' dependencies on NSH's own crates out of a published crate when they have only a path.
for each in $(grep -rhoE '\\bnsh_[a-z_]+::' "$to/crates/$CRATE/tests" 2>/dev/null | tr -d : | tr _ - | sort -u); do
  [ "$each" = "$CRATE" ] || [ ! -d "$to/crates/$each" ] || grep -qE "dependencies\\.$each\\]" "$to/crates/$CRATE/Cargo.toml" ||
    printf '\\n[dev-dependencies.%s]\\npath = "../%s"\\ndefault-features = false\\n' "$each" "$each" >> "$to/crates/$CRATE/Cargo.toml"
done
# Cargo cuts the lock down to what this crate needs, so another crate starts from the app's again.
{ echo "# $CRATE"; cat nsh-rust.lock; } | cmp -s - "$to/app.lock" || { cp nsh-rust.lock "$to/Cargo.lock"; { echo "# $CRATE"; cat nsh-rust.lock; } > "$to/app.lock"; }
cd "$to"
"""
# The JSX compiler is in no crate that the app compiles, so its tests take the engine's own workspace with the other list of patches.
COMPILER_TESTS = f"""set -e
machine_home={shlex.quote(str(Path.home()))} package=$PWD work=$TMPDIR/compiler-sources
rm -rf "$work" && mkdir -p "$work"
source {KIT}/compiler-source.sh
rsync -rlpc --delete "$work/engine/" "$TMPDIR/engine-tests-compiler/"
cd "$TMPDIR/engine-tests-compiler"
rm -rf "$work"
"""
COMPILER_CRATE = "nsh-bundler"


def left_out(place, crate, rest, text):
    """The test targets that Cargo passed over without a word, because they need features that nobody asked for."""
    if {"--lib", "--doc", "--no-run", "--list"} & set(rest) or any(re.match(r"--(test|bin|bins|bench|benches|example|examples)(=|$)", word) for word in rest):
        return []
    tree = "engine-tests-compiler" if crate == COMPILER_CRATE else "engine-tests"
    manifest = (place.folder / f"files/tmp/{tree}/crates/{crate}/Cargo.toml").read_text()
    ran, missing = set(re.findall(r"^ +Running (\S+) \(", text, re.M)), []
    # Cargo writes the manifests of published crates in one way, and the Python of a Mac has no reader for them.
    for table in re.findall(r"^\[\[test\]\]\n(.*?)(?=^\[|\Z)", manifest, re.M | re.S):
        needs = re.search(r"^required-features = \[(.*?)\]", table, re.M | re.S)
        path = re.search(r'^path = "(.*)"', table, re.M)
        if needs and path and path[1] not in ran:
            features = ",".join(re.findall(r'"([^"]+)"', needs[1]))
            missing.append(f"{path[1]} (add --features {features})")
    return missing


def engine_test(place, arguments):
    """An engine crate's own Rust tests, on the engine as this copy patches it."""
    # Quiet, Cargo names no target, and nobody could tell what ran.
    crate, *rest = [word for word in arguments if word not in ("-q", "--quiet")]
    started, log = time.time(), place.folder / "logs/engine-test.log"
    place.size = {**getattr(place, "size", {}), "rust": 4}  # Not the size of an app build, whose time and memory differ.
    room(place)
    log.parent.mkdir(exist_ok=True)
    print(f"Compiling and running the tests of {crate}. The first time in a copy takes minutes", flush=True)
    with log.open("wb") as output:
        prepare, how = (COMPILER_TESTS, "--offline --locked ") if crate == COMPILER_CRATE else (f"export CRATE={shlex.quote(crate)}\n{ENGINE_TESTS}", "")
        code = place.run(f"{prepare}cargo test {how}-p {shlex.join([crate, *rest])}", NSH, longest="30min", stdout=output, stderr=output)
    if code == KILLED:
        return code
    text = log.read_text(errors="replace")
    ended = place.folder / "ended"
    started_tests = re.search(r"^ +Running ", text, re.M)
    # A compiler that stood still has lost nothing, a test may have missed a time limit.
    if code and started_tests and (why := spoiled(place, True, True)):
        say_killed(why)
        return KILLED
    # The engine's own warnings fill hundreds of lines before the first test.
    shown = text[started_tests.start():] if started_tests else text
    if code and ended.exists() and ended.read_text().strip() == "timeout":
        print("STOPPED after 30 minutes. The last lines may name the test that hangs.", flush=True)
    said = [line for line in shown.splitlines() if not re.match(r"\s*(Compiling|Adding|Locking|Downloading|Downloaded|Updating|Blocking) |warning: [Pp]atch `", line)]
    print("\n".join(said[-400:]), flush=True)
    ran = sum(int(passed) + int(failed) for passed, failed in re.findall(r"^test result: .*?(\d+) passed; (\d+) failed", text, re.M))
    if not code and not ran and not {"--no-run", "--list"} & set(rest):
        print("NO TEST RAN: nothing has that name. This proves nothing.", flush=True)
        code = 1
    if not code and (missing := left_out(place, crate, rest, text)):
        print(f"NOT RUN: {'; '.join(missing)}. So this does not prove the whole crate.", flush=True)
        code = 1
    print(f"{'FAILED' if code else 'ok'} {crate}: {ran} tests in {time.time() - started:.0f}s. The whole output: {log}", flush=True)
    return int(bool(code))


# No other package reads these, so a change of nothing else leaves the types and the lint of the others as they were on the tip.
# On 24 December each of the last 150 landings was such a change, and the whole check took 150 processor seconds every time.
ALONE = "packages/nsh/", "tools/nsh-lab/"


def reaches_others(paths):
    return not paths or not all(path.startswith(ALONE) or path.endswith(".md") for path in paths)


def gate(place, typed=False):
    """What the landing queue would refuse this change for by itself: its types, unless the second machine compared them, and the
    findings, comments and file sizes it adds. The checkout has no Git, so the checks get a folder of their own that borrows the
    landing's objects."""
    wrong = 0 if typed else types(place)
    if wrong == KILLED:
        return wrong
    if reaches_others(json.loads((place.folder / "changes.json").read_text())):
        wait_for_memory("gate", place)
        code = changed_files(place, "--fast")
    else:
        code = lint(place)
    return code if code == KILLED or not wrong else FOUND


def lint(place):
    """The findings, comments and file sizes that this change adds, and what `check:changed` always looks at: translation keys
    and the lint of the server. It needs 0.4 GB, so it does not wait in the line. `land finish` asks before the gate does."""
    this = [own_base(place)[0], place.read()["tree"]]
    if place.read().get("linted") == this and not place.read().get("shell"):
        print("ok check:changed, as before on these files", flush=True)
        return 0
    code = changed_files(place, "--ratchet-only")
    if not code:
        place.save(linted=this)
    return code


def changed_files(place, how):
    tip, borrowed, log = own_base(place)[0], place.folder / "gate.git", place.folder / "logs/gate.log"
    log.parent.mkdir(exist_ok=True)
    started = time.time()
    with log.open("wb") as output:
        code = place.run(f"""rm -rf {borrowed} && export GIT_DIR={borrowed} GIT_WORK_TREE={REPO} && git init -q &&
            echo {LAND}/repo/.git/objects > {borrowed}/objects/info/alternates && git update-ref HEAD {tip} && git read-tree {tip} &&
            bun run check:changed -- {how} --base {tip}""", stdout=output, stderr=output)
    shutil.rmtree(borrowed, ignore_errors=True)
    if code == KILLED:
        return code
    if code:
        subprocess.run([sys.executable, "-B", str(KIT / "findings.py"), str(log)])
        if "✗ Failed: " not in log.read_text(errors="replace"):
            print("check:changed broke off, which says nothing about the change", flush=True)
            return 1
    print(f"{'FAILED' if code else 'ok'} check:changed {time.time() - started:.1f}s", flush=True)
    return FOUND if code else 0


def recapture(place, arguments):
    """Reads the units' React fixtures again. The checkout keeps its archive; the author's client takes the new one."""
    out = place.folder / "recapture"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir()
    wait_for_memory("recapture", place)
    code = place.run(f"python3 -B {KIT}/captures.py record {out} {shlex.join(arguments)}")
    for left in ("reads", "node_modules"):
        shutil.rmtree(out / left, ignore_errors=True)
    if not code and (out / "not-read").exists() and not OWN and "NSH_LOOP_PARTLY" not in os.environ:
        print("Your loop client is older than this kit and would not tell you which units were left out, so nothing was stored. Run loop update --latest, or name only the units that were read.", flush=True)
        return 2
    if not code:
        build.write(out / "complete", place.read()["tree"])
    return code


def start_stands(place, sides, page="site"):
    """A fresh server for each app of a pair. They need only the place's checkout, so they start while its page is bundled."""
    if place.read().get("shell") or any(path.startswith(("scripts/", "packages/web/")) for path in json.loads((place.folder / "changes.json").read_text())):
        # The seed may no longer fit, and two servers cannot both make a new one.
        try:
            place.quiet("sessions", f"node {KIT}/pages.mjs seed")
        except SystemExit as error:
            if error.code == KILLED:
                raise
            print("The server could not make its chats, so there is no comparison. If that happens again, your edit may be the cause", flush=True)
            sys.exit(STOPPED)
    folder = place.folder / "stands"
    shutil.rmtree(folder, ignore_errors=True)
    # All at once, or a server could get a port that another has not opened yet.
    free = free_ports(*((side, app) for side in sides for app in SIDES))
    for side in sides:
        stand = folder / side
        (stand / "ui-shots/seed").mkdir(parents=True)
        (stand / "tmp").mkdir()
        ports, log = {app: free[side, app] for app in SIDES}, stand / "pages.log"
        build.write(stand / "ports.json", json.dumps(ports))
        # From the evening of 25 December on, 3965 servers ended within 6 s and 84 not within 90, and each of those held its command that long.
        unit(f"{place.unit}-stand-{side}", *timed(place), *leave_result(stand / "ended"), "-p", "TimeoutStopSec=15", "-p", f"StandardOutput=file:{log}", "-p", f"StandardError=file:{log}",
             *place.inside(*pages_command(place, ports, stand / "stand.json", page), through=("unshare", "-m", "--propagation", "private", "bash", "-c", MOUNT_STAND, "_", str(stand))))


def lost_stand(place, sides):
    """What a pair ends with if one of its servers stopped by itself, else None."""
    for side in sides:
        stand = place.folder / "stands" / side
        if subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"{place.unit}-stand-{side}.service"], env=user_env(), check=False).returncode == 0:
            continue
        if why := spoiled(place):
            say_killed(why)
            return KILLED
        if killed_for_memory(stand / "ended", 10):
            say_killed(f"the kernel stopped the server of {side}")
            return KILLED
        print(f"The server of {side} stopped before the comparison was over, and not for memory, so there is no comparison. If it stops again, your edit may do that. "
              f"See {stand}/pages.log", flush=True)
        return STOPPED
    return None


def stands_ready(place, sides):
    """None once each app has its server, else what the pair ends with."""
    # shots.mjs gives its fixture, server and OpenCode 225 s together.
    started, end = time.time(), time.time() + 240
    while not all((place.folder / "stands" / side / "stand.json").exists() for side in sides):
        if lost := lost_stand(place, sides):
            return lost
        if time.time() > end:
            if why := spoiled(place):
                say_killed(why)
                return KILLED
            sys.exit(f"The servers did not start in 240s. See {place.folder}/stands/*/pages.log")
        time.sleep(0.1)
    print(f"Waited {time.time() - started:.0f}s more for the servers", file=sys.stderr, flush=True)
    return None


# The package's own page, beside the one with the author's code.
PACKED = "package.html"


def copy_package(commit, target):
    """The queue's package of a landing as the loop serves it, without compressed files. False if the queue has it no more: it keeps
    the newest five. Raises when files go away or differ on the way."""
    package = LAND / "builds" / commit
    if not (package / "web-files.sha256").is_file():
        return False
    part = target.with_name(f".{target.name}")
    shutil.rmtree(part, ignore_errors=True)
    for listed in (package / "web-files.sha256").read_text().splitlines():
        digest, name = listed.split("  ", 1)
        if name.endswith((".br", ".gz")):
            continue
        content = (package / APP / name).read_bytes()
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError(f"{name} is not what the queue verified")
        (part / name).parent.mkdir(parents=True, exist_ok=True)
        (part / name).write_bytes(content)
    shutil.rmtree(target, ignore_errors=True)
    part.rename(target)
    return True


# The queue's packages on both sides of a landing with new Rust, for `pair --timing --before`. The queue deletes its own after five
# landings. Each takes 90 MB, and 13 when it has the engine of the one before. All of the last day stay: on 26 December, with 12 kept,
# five landings lost the package from before them while they waited four to seven hours for their timing.
LANDINGS, KEPT_LANDINGS, KEPT_HOURS = ROOT / "landings", 12, 24
# What else decides how a package starts. On 26 December a landing cut the start into parts with the same engine, and its package was not kept.
STARTS = ("packages/nsh/patches/nsh-compiler/*.patch", "packages/nsh/patches/nsh-compiler/series", "packages/nsh/nsh.json",
          *(f"packages/nsh/scripts/web-{name}.mjs" for name in ("early", "package", "start", "start-site")))


# And of the app's own code: the entry, what stands beside boot.ts, and what the page runs before the engine is there.
STARTING = re.compile(r"packages/nsh/((bundle|App|AppContent)\.tsx|src/app/[^/]+\.tsx?|src/web/page/start/.+)")


def asks_much(place, scenario, changed):
    """Why this timing is about the start or the whole scenario, if it is. Plays of those differ by more than such a change wins or loses."""
    if starting := [path for path in changed if STARTING.fullmatch(path) or any(fnmatch.fnmatch(path, start) for start in STARTS)]:
        return f"what it measures touches the start of the page ({', '.join(starting[:3])}{' and more' if len(starting) > 3 else ''})"
    folder, texts, names = place.folder / "scenario", {}, [scenario]
    while names:  # With the helpers beside it that it imports.
        name = names.pop()
        if name not in texts and (folder / name).is_file():
            texts[name] = (folder / name).read_text()
            names += re.findall(r"""["']\./([^"'/]+\.mjs)["']""", texts[name])
    if texts and not any(re.search(r"\.timed\(", text) for text in texts.values()):
        return "the scenario marks no step, so only its whole time answers"


def engine_parts(site):
    """The files of the engine in this package, its own JavaScript too. The app's code is not among them."""
    app = page_app(site)
    return json.dumps([app["wasm"], *(app.get(part) for part in ("glue", "runtime", "sides", "data"))], sort_keys=True)


def keep_landed(commit):
    """With the newest landing as the tip, whatever this seal is of: an older one would not know the newer packages and delete them."""
    try:
        with build.locked(ROOT / "landings.lock"):
            desired = ROOT / "desired"
            keep_landings(desired.read_text().strip() if desired.exists() else commit)
    except (OSError, ValueError, TypeError, KeyError, subprocess.CalledProcessError) as error:
        print(f"The packages of the last landings were not kept for pair --timing --before: {error!r}", file=sys.stderr, flush=True)


def keep_landings(tip):
    """Whoever changed Rust measures it after it landed, against the engine from before it. `tip` is the newest landing."""
    LANDINGS.mkdir(exist_ok=True)
    known, times = {}, dict(line.split() for line in landed("log", "--first-parent", "--max-count=1000", "--format=%H %ct", tip).splitlines())
    order = list(times)  # The newest first.
    for commit in order:
        for folder in (LANDINGS / commit, TIPS / commit / TIMED, LAND / "builds" / commit / APP):
            with contextlib.suppress(OSError, ValueError, TypeError, KeyError):
                known[commit] = engine_parts(folder)
                break
    have, keep = [commit for commit in order if commit in known], []
    hours = KEPT_HOURS if shutil.disk_usage(ROOT).free >= FLOOR * 2**30 else 0  # They give way when compiling has no room.
    recent = sum(time.time() - int(times[commit]) < hours * 3600 for commit in have)
    for after, before in zip(have, have[1:]):
        if len(keep) >= KEPT_LANDINGS:
            break
        if known[after] != known[before] or landed("diff", "--name-only", before, after, "--", *STARTS):
            keep += [commit for commit in (after, before) if commit not in keep]
    keep = {*keep[:KEPT_LANDINGS], *have[:recent and recent + 1]}  # One more, which is from before the oldest of the day.
    for commit in reversed(have):
        if commit in keep and not (LANDINGS / commit).exists():
            part = LANDINGS / f".new-{commit}"
            if landed_package(commit, part):
                share_package(part, next((LANDINGS / older for older in have[have.index(commit) + 1:] if (LANDINGS / older).exists()), None))
                part.rename(LANDINGS / commit)
    for path in LANDINGS.iterdir():
        if path.name not in keep:
            gone = path.with_name(f".gone-{path.name}")  # Whoever copies it notices.
            path.rename(gone)
            shutil.rmtree(gone)


def share_package(package, other):
    """Links what the other one has just the same. Nobody writes into these, and whoever plays one copies it first."""
    for path in package.rglob("*") if other else ():
        same = other / path.relative_to(package)
        if path.is_file() and same.is_file() and filecmp.cmp(path, same, shallow=False):
            path.unlink()
            os.link(same, path)


def copied(target, *folders):
    """The first of these packages that is there, as `target`. Whether there was one."""
    for kept in folders:
        shutil.rmtree(target, ignore_errors=True)
        with contextlib.suppress(OSError, shutil.Error):
            shutil.copytree(kept, target)
            if (kept / "index.html").exists():  # Else it was deleted meanwhile.
                return True
    shutil.rmtree(target, ignore_errors=True)
    return False


def landed_package(commit, target, *more):
    """The queue's package of this landing, as the preview had it. Whether anybody still has it."""
    if copied(target, LANDINGS / commit, TIPS / commit / TIMED, *more):
        return True
    try:
        return copy_package(commit, target)
    except (OSError, ValueError):
        shutil.rmtree(target.with_name(f".{target.name}"), ignore_errors=True)
        return False


def keep_package(commit, stage):
    """For `pair --timing` on this tip. Everybody waits for the seal, so without a package it goes on."""
    try:
        if not copy_package(commit, stage / TIMED):
            print("The queue has no package of this commit, so pair --timing cannot start on this tip", flush=True)
    except (OSError, ValueError) as error:
        print(f"The queue's package was not kept for pair --timing: {error!r}", flush=True)
        for left in (TIMED, f".{TIMED}"):
            shutil.rmtree(stage / left, ignore_errors=True)
    try:
        copy_runtime(commit, stage / SYMBOLS)  # Without it --profile takes the loop's own engine and says so.
    except OSError as error:
        print(f"The queue's runtime was not kept for pair --profile: {error!r}", flush=True)
        for left in (SYMBOLS, f".{SYMBOLS}"):
            shutil.rmtree(stage / left, ignore_errors=True)


def copy_runtime(commit, target):
    """The compressed runtime of the queue's package, which has the names. False if the queue has none."""
    kept, part = LAND / "builds" / commit / ENGINE, target.with_name(f".{target.name}")
    if not kept.is_file():
        return False
    shutil.rmtree(part, ignore_errors=True)
    part.mkdir()
    try:
        shutil.copyfile(kept, part / ENGINE)
    except FileNotFoundError:  # The queue deleted it just now.
        shutil.rmtree(part)
        return False
    shutil.rmtree(target, ignore_errors=True)
    part.rename(target)
    return True


def kept_runtime(place):
    tip = place.read()["tip"]
    for folder in (place.folder / SYMBOLS, TIPS / tip / SYMBOLS):
        if (folder / ENGINE).is_file():
            return folder / ENGINE
    return place.folder / SYMBOLS / ENGINE if copy_runtime(tip, place.folder / SYMBOLS) else None


def rust_digest(files):
    """`files` as build.rust_files lists them."""
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()


def take_engine(place, own, release=False):
    """The package that the queue compiled for this Rust before it landed (`land engine`), or the release one of this Rust, for this
    place. False if there is none."""
    for kept in [RELEASE] if release else (LAND / "engines").glob("[0-9a-f]*"):
        part = place.folder / ".engine"
        shutil.rmtree(part, ignore_errors=True)
        try:
            if rust_digest(json.loads((kept / "rust.json").read_text())) != own:
                continue
            one = kept.stat().st_ino
            shutil.copytree(kept, part)
            if kept.stat().st_ino != one:
                raise FileNotFoundError(kept)
        except (OSError, ValueError, shutil.Error):  # The queue replaced it just now.
            shutil.rmtree(part, ignore_errors=True)
            continue
        if not release:
            with contextlib.suppress(OSError):
                os.utime(kept)  # The ones used last stay.
        drop_package(place)
        (place.folder / SYMBOLS).mkdir()
        for name in (ENGINE, "description.json", "assets.json"):
            (part / name).rename(place.folder / SYMBOLS / name)
        (part / TIMED).rename(place.folder / TIMED)
        shutil.rmtree(part)
        place.save(package=f"release {one} {own}" if release else own)
        return True
    return False


def drop_package(place):
    place.save(package=None, timed=None)  # First, or a kill in between would leave one package under the name of another.
    for folder in (TIMED, SYMBOLS):
        shutil.rmtree(place.folder / folder, ignore_errors=True)


def ahead_of_landing(place):
    """Whether this place times the engine that the queue compiled for its own Rust, and not the one of its tip."""
    return place.read().get("package", "tip") != "tip"


def queues_engine(place):
    """Puts the queue's package with the engine of this place's Rust where it is timed. Why that cannot be, or None."""
    own = rust_of(place)
    if own != tip_rust(place) and (place.read().get("package") == own or take_engine(place, own)):
        return None
    if ahead_of_landing(place):  # Also from the release engine.
        drop_package(place)
        place.save(package="tip")
    if why := own_scripts(place):
        return (f"{why}. Land it and measure after that, with the engine from before it beside it: loop pair SCENARIO --timing --before COMMIT^ --after COMMIT. "
                "Only if the numbers decide whether it may land: run ~/.openchamber-nsh/land/land engine in this copy, in the background, "
                "and the same command again when it is ready. It takes minutes of 10 processors and can wait long for its turn")
    return None


def release_engine(place):
    """The same with the package that release.sh made. There is one, so it fits only copies with its Rust."""
    own, had = rust_of(place), place.read().get("package") or ""
    try:
        now, commit, made_of = RELEASE.stat().st_ino, (RELEASE / "commit").read_text().strip(), rust_digest(json.loads((RELEASE / "rust.json").read_text()))
    except FileNotFoundError:
        now = None
    if had.startswith("release ") and had.endswith(f" {own}") and now in (None, int(had.split()[1])) or take_engine(place, own, release=True):
        return None
    if now is None:
        return "there is no release engine yet. The lab's owner builds it when somebody asks"
    if made_of == own:
        return "the release engine could not be copied here. If it was just being replaced, the same command works now"
    return (f"the release engine is of {commit[:10]}, and the Rust of this copy differs from it. Use a new copy without edits of Rust: "
            f"land copy NAME, and before the first loop command there: git checkout -q --detach {commit}")


def prepacked(place):
    """NSH's files by content as `prepack.mjs` packs them, for `pair --timing`. All places share them, but a kit that has not landed keeps its own."""
    return (place.folder if place.own_kit else WORK.parent) / "prepacked"


def timing_page(place):
    """The queue's package in this place, or None if nobody has it any more."""
    site, tip = place.folder / TIMED, place.read()["tip"]
    if (site / "index.html").exists():
        return site
    if (kept := TIPS / tip / TIMED).is_dir():
        # As for `site`: links to the files of root, and for an unlanded kit a copy.
        part = site.with_name(f".{TIMED}")
        for left in (part, site):  # Of a run that was cut short.
            shutil.rmtree(left, ignore_errors=True)
        subprocess.run([*(("cp", "-a", "--reflink=auto") if OWN else ("sudo", "-n", "cp", "-al")), str(kept), str(part)], check=True)
        part.rename(site)
        return site
    try:
        return site if copy_package(tip, site) else None
    except FileNotFoundError:  # The queue deleted it just now.
        return None


def engine_of(site, level):
    """What the page has to run, for the player to check and the author to read."""
    file = page_app(site)["wasm"]
    content = (site / file).read_bytes()
    return dict(file=file, sha256=hashlib.sha256(content).hexdigest(), megabytes=round(len(content) / 1e6, 1), level=level)


def said(engine):
    level = "opt-level not certain" if engine["level"] is None else f"opt-level {engine['level']}"
    return f"Engine {engine['file']}, {engine['megabytes']} MB, {level}"


PATCH = re.compile(r"packages/nsh/patches/nsh/(?:series|.*\.patch)")
SCRIPT = re.compile(r"crates/nsh-platform-web/web/[\w./-]+\.m?js")


def engine_sources(source):
    """What the compiler and NSH's packer read here: every file but the engine's patches with its hash, and for each file of the
    engine what the patches do to it, in their order. A patch moved, split or renamed changes nothing by itself."""
    package = source / "packages/nsh"
    made = {file: digest for file, digest in build.rust_files(source).items() if not PATCH.fullmatch(f"packages/nsh/{file}")}
    # As the shell reads it, which skips a last line without its end and trims the others.
    for name in filter(None, (line.strip(" \t") for line in (package / "patches/nsh/series").read_text().split("\n")[:-1])):
        try:
            text = (package / "patches/nsh" / name).read_bytes().decode("latin-1")  # Every byte counts, also \r.
        except OSError:
            made[f"patches/nsh/{name} is missing"] = True
            continue
        starts = [*re.finditer(r"^--- (\S+).*\n\+\+\+ (\S+).*\n(?=@@)", text, re.M)]
        for start, end in zip(starts, [*(start.start() for start in starts[1:]), len(text)]):
            path = (start[1] if start[2] == "/dev/null" else start[2]).split("/", 1)[1]
            # Without what Git writes between two files.
            made.setdefault(path, []).append([line for line in text[start.start():end].split("\n") if line[:1] in tuple("+-@\\ ")])
        for line in re.findall(r"^(?:old mode|new mode|deleted file|rename|copy|GIT binary|Binary files) .*", text, re.M):
            made.setdefault("what no line shows", []).append(text if "inary" in line else line)
    return made


def landed_sources(commit):
    """The same of a landed commit. A tip's folder holds only what its seal wrote, so they come from the landing's clone."""
    with tempfile.TemporaryDirectory() as folder:
        archive = subprocess.check_output(["git", "-C", str(LAND / "repo"), "archive", commit, *(f"packages/nsh/{path}" for path in ("nsh.json", "scripts", "nsh-rust.lock", "ext", "patches")), *build.TEXTS])
        subprocess.run(["tar", "x", "-C", folder], input=archive, check=True)
        return engine_sources(Path(folder))


def own_scripts(place):
    """Why the queue's compiled engine is not the one of this copy, or None if at most the engine's JavaScript differs. That needs
    no optimizer: NSH minifies it the same way at every level, so the loop's own page of this copy has the files that the queue
    would make. The sources decide and not the compiled engine: the loop's can be the same where the queue's is not, as after an
    `#[inline(never)]` or another setting for the queue."""
    if rust_of(place) == tip_rust(place):
        return None
    listed = subprocess.run(place.inside("python3", "-B", str(KIT / "worker.py"), "--engine-sources"), stdout=subprocess.PIPE, check=True).stdout
    mine, landed_ones = json.loads(listed), landed_sources(place.read()["tip"])
    if others := sorted(path for path in {*mine, *landed_ones} if mine.get(path) != landed_ones.get(path) and not SCRIPT.fullmatch(path)):
        return f"it changes what only the landing queue compiles with an optimizer ({', '.join(others[:3])}{' and more' if len(others) > 3 else ''})"
    if place.read().get("rust", tip_rust(place)) != rust_of(place):
        show(place, pages=False)
    own, theirs = place.folder / "site", TIPS / place.read()["tip"] / "site"

    def compiled(site):
        app = page_app(site)
        return {part: app.get(part) for part in ("wasm", "glue", "sides", "data")}

    def around(site):
        """The page without what publish(), early() and scripts_of() write into it."""
        html = re.sub(r'(id="nsh-(?:app|fetch)"[^>]*>)[\s\S]*?(</script>)', r"\1\2", (site / "index.html").read_text())
        html = re.sub(r'<link rel="(?:modulepreload|preload)" data-start[^>]*>\n', "", html)
        return html.replace(page_app(site)["runtime"], "")
    if compiled(own) != compiled(theirs):
        return ("with its TypeScript the page needs other parts of the engine than the page of its base, and the engine's own scripts have to fit them")
    if around(own) != around(theirs):
        return "it changes the page around the engine, and only the landing queue builds that for its optimized engine"
    return None


def scripts_of(place, site, html):
    """The queue's page with the engine's JavaScript of this copy, whose files go into the package."""
    if ahead_of_landing(place) or rust_of(place) == tip_rust(place):
        return html
    own, runtime = place.folder / "site", page_app(place.folder / "site")["runtime"]
    script = (own / runtime).read_text()
    for name in {Path(runtime).name, *re.findall(r"browser\.[0-9a-f]{10}(?=/)", script)}:
        if not (site / name).exists():
            part = site / f".{name}"
            shutil.rmtree(part, ignore_errors=True)
            (shutil.copytree if (own / name).is_dir() else shutil.copyfile)(own / name, part)
            part.rename(site / name)
    return html.replace(page_app(site, PACKED)["runtime"], runtime)


def hashes_of(place, assets):
    """The hash of each of these files as the place's checkout has it, edited or not. Those that it lacks are left out."""
    code = "import hashlib, json, sys; from pathlib import Path; print(json.dumps({name: hashlib.sha256(path.read_bytes()).hexdigest() for name in json.load(sys.stdin) if (path := Path(sys.argv[1], name)).is_file()}))"
    return json.loads(subprocess.run(place.inside("python3", "-c", code, str(NSH)), input=json.dumps(assets).encode(), stdout=subprocess.PIPE, check=True).stdout)


def put_in_package(place, site):
    """The author's code in the queue's package, and what the author has to know about it. None if the code does not bundle."""
    tip, ahead = place.read()["tip"], ahead_of_landing(place)
    description = place.folder / SYMBOLS / "description.json" if ahead else f"{NSH}/.nsh/rust-describe/description.json"
    if place.read().get("timed") != place.read()["tree"]:
        generation = f"r{time.time_ns() // 10**6:x}"
        try:
            place.quiet("bundle", f"{compiler('live_bundle')} {NSH}/bundle.tsx {description} {site}/{generation}", NSH)
        except SystemExit as error:
            if error.code != 1:
                raise
            return None
        if not (site / PACKED).exists():  # publish() writes over what the package says it has.
            build.write(site / PACKED, (site / "index.html").read_text())
        lacks = new_parts(site, generation, PACKED)
        publish(site, scripts_of(place, site, (site / PACKED).read_text()), generation, *gates_of(place, site / generation, description=description))
        early(place, site)
        place.save(timed=place.read()["tree"], lacks=lacks)
    own, theirs = place.folder / "files/repo/packages/nsh", TIPS / tip / "files/repo/packages/nsh"

    packed = json.loads((place.folder / SYMBOLS / "assets.json").read_text()) if ahead else {}

    def edited(asset):
        """A file that was edited back is here too, the same as the tip's."""
        if not os.path.lexists(own / asset):
            return False
        if ahead:
            return not (own / asset).is_file() or hashlib.sha256((own / asset).read_bytes()).hexdigest() != packed.get(asset)
        return not ((own / asset).is_file() and (theirs / asset).is_file() and filecmp.cmp(own / asset, theirs / asset, shallow=False))

    release, assets = (place.read().get("package") or "").startswith("release "), page_app(site, PACKED)["assets"]
    if release:  # Of another landing than the base of this copy, so also what nobody edited here can be older in it.
        now = hashes_of(place, assets)
        old = [asset for asset in assets if asset in packed and now.get(asset) != packed[asset]]
    lacks = [*place.read().get("lacks", []), *(old if release else filter(edited, assets))]
    settings = (subprocess.run(place.inside("cat", f"{NSH}/scripts/nsh"), stdout=subprocess.PIPE, check=True).stdout.decode() if ahead
                else landed("show", f"{tip}:packages/nsh/scripts/nsh"))
    level = re.search(r"CARGO_PROFILE_WEB_OPT_LEVEL=(\w+)", settings)
    engine = engine_of(site, "z" if release else level[1] if level else None)
    source = "set in packages/nsh/scripts/nsh for the queue" if level else "because packages/nsh/scripts/nsh does not name it"
    if release:
        source = "with link-time optimization, as NSH sets it for what people get"
    package = "the release engine" if release else "the engine that the landing queue compiled for the Rust of this copy" if ahead else f"the landing queue's package of {tip[:9]}"
    print(f"On the build server. NSH is {package} with the code of this copy.\n"
          f"{said(engine)}, {source}\nsha256 {engine['sha256']}", flush=True)
    if not ahead and rust_of(place) != tip_rust(place):
        print(f"The engine's JavaScript is this copy's own: {Path(page_app(site)['runtime']).name}. The Rust is the base's", flush=True)
    if lacks:
        print(f"NOT IN THESE TIMES: your code uses parts that the package lacks or has in an older version: {', '.join(lacks[:8])}"
              f"{f' and {len(lacks) - 8} more' if len(lacks) > 8 else ''}. Steps that need them may show wrong times.", flush=True)
    return engine


def time_landed(place, arguments):
    """React and two landed packages as the queue made them, in one reservation. This copy brings only the scenario."""
    asked = {}
    for name in ("--before", "--after"):
        at = arguments.index(name)
        asked[name[2:]], arguments = arguments[at + 1], arguments[:at] + arguments[at + 2:]
    line_of = landed("rev-list", "--first-parent", "--max-count=2000", current_tip()).split()
    if missing := [commit[:10] for commit in asked.values() if commit not in line_of]:
        print(f"--timing --before cannot start: {' and '.join(missing)} is not among the landings that are ready here. A landing is, a few minutes after it", flush=True)
        return 2
    first, last = line_of.index(asked["before"]), line_of.index(asked["after"])
    if first < last:
        print("--timing --before cannot start: the commit after --before has to be older than the other one, or the same one to see the noise", flush=True)
        return 2
    folders, found = {"before": place.folder / TIMED_BEFORE, "after": place.folder / TIMED_AFTER}, {}
    try:
        # Several changes land together and only the last of them has a package. So the nearest one before, and the nearest one that holds the change.
        for name, commits in (("before", line_of[first:first + 40]), ("after", line_of[last::-1])):
            commits = [found["before"]] if first == last and found.get("before") else commits
            found[name] = next((commit for commit in commits if landed_package(commit, folders[name])), None)
        if None in found.values():
            gone = " and ".join(asked[name][:10] for name, commit in found.items() if commit is None)
            print(f"--timing --before cannot start: nobody has the package of {gone} or of a landing near it any more. The packages of the last {KEPT_HOURS} hours and around the last {KEPT_LANDINGS // 2} landings with a new engine or start "
                  f"are kept: {' '.join(sorted(path.name[:10] for path in LANDINGS.glob('[0-9a-f]*'))) or 'none yet'}", flush=True)
            return 2
        for name, commit in found.items():
            if commit != asked[name]:
                print(f"NOT THE PACKAGE YOU ASKED FOR: {asked[name][:10]} has none here. It landed together with others, or its {KEPT_HOURS} hours are over. "
                      f"{'before' if name == 'before' else 'nsh'} is the nearest one, {commit[:10]}", flush=True)
        if first == last:
            print(f"before and nsh are both the package of {found['before'][:10]}, so every difference between them is noise.", flush=True)
            return play_packages(place, folders, arguments, {}, same=True)
        subjects = landed("log", "--first-parent", "--format=%h %s", f"{found['before']}..{found['after']}").splitlines()
        print(f"Two packages of the landing queue as the preview had them. before: {found['before'][:10]}. nsh: {found['after'][:10]}.\n"
              f"Between them landed {len(subjects)}:\n  " + "\n  ".join([*subjects[:20], *([f"and {len(subjects) - 20} more"] if len(subjects) > 20 else [])]), flush=True)
        return play_packages(place, folders, arguments, {}, changed=landed("diff", "--name-only", found["before"], found["after"]).splitlines())
    finally:
        for folder in folders.values():
            shutil.rmtree(folder, ignore_errors=True)


def time_release(place, arguments):
    """React, and beside it the engine that people get. In the middle the queue's engine of the same landing, or the release one before it."""
    at = arguments.index("--release")
    previous = arguments[at + 1:at + 2] == ["previous"]
    arguments = arguments[:at] + arguments[at + 1 + previous:]  # Not in place: after a memory stop the same list comes again.
    folders = {"before": place.folder / TIMED_BEFORE, "after": place.folder / TIMED_AFTER}
    try:
        for _ in range(2):  # The next one can take its place meanwhile.
            commits = [(kept / "commit").read_text().strip() if (kept / "commit").exists() else None for kept in (RELEASE, RELEASE_BEFORE)]
            whole = commits[0] and copied(folders["after"], RELEASE / TIMED)
            if previous:
                whole = whole and commits[1] and copied(folders["before"], RELEASE_BEFORE / TIMED)
            else:
                whole = whole and landed_package(commits[0], folders["before"], RELEASE / "queue")
            if whole and (RELEASE / "commit").exists() and (RELEASE / "commit").read_text().strip() == commits[0]:
                break
        else:
            lacks = "release engine yet" if not commits[0] else "release engine before this one" if previous else f"package of the queue any more for {commits[0][:10]}, which the release engine is of"
            print(f"--timing --release cannot start: there is no {lacks}. The lab's owner builds the next one when somebody asks", flush=True)
            return 2
        minutes = (time.time() - (RELEASE / "commit").stat().st_mtime) / 60
        behind = landed("rev-list", "--count", "--first-parent", f"{commits[0]}..{current_tip()}").strip()
        print(f"release: the engine with the settings that people get, of {commits[0][:10]}, {minutes:.0f} min old and {behind} landings behind.\n"
              + (f"previous: the one before it, of {commits[1][:10]}." if previous else "queue: the landing queue's engine of the same landing, opt-level 1. The app's code is the same in both."), flush=True)
        return play_packages(place, folders, arguments, {"before": "previous" if previous else "queue", "nsh": "release"},
                             changed=landed("diff", "--name-only", commits[1], commits[0]).splitlines() if previous else ())
    finally:
        for folder in folders.values():
            shutil.rmtree(folder, ignore_errors=True)


def play_packages(place, folders, arguments, names, same=False, changed=()):
    """`names` are the columns of the table for the player's sides."""
    engine = {**engine_of(folders["after"], None), "before": engine_of(folders["before"], None), "names": names, "same": same}
    alike = engine_parts(folders["before"]) == engine_parts(folders["after"])
    print(f"On the build server. {names.get('before', 'before')} runs {engine['before']['file']}, {engine['before']['megabytes']} MB; {names.get('nsh', 'nsh')} runs {engine['file']}, {engine['megabytes']} MB."
          + (" It is the same engine, so only the other code differs." if alike and not same else "")
          + "\nThe app's code of this copy is not in these times. Its servers are.", flush=True)
    build.write(place.folder / "timing.json", json.dumps(engine))
    return play_timing(place, ["react", "before", "nsh"], TIMED_AFTER, lambda: engine, arguments, changed=changed)


def timing(place, arguments):
    """Both apps several times in one reservation, NSH on the engine that the queue built for this tip, or on the release one."""
    tip, release = place.read()["tip"], "--engine" in arguments
    if release:  # The client lets only `release` through.
        at = arguments.index("--engine")
        arguments = arguments[:at] + arguments[at + 2:]
    try:
        why = release_engine(place) if release else queues_engine(place)
    except SystemExit as error:
        if error.code != 1:
            raise
        return UNBUILT
    if why:
        print(f"--timing cannot measure this copy yet: {why}.", flush=True)
        return 2
    if not (site := timing_page(place)):
        print(f"--timing cannot start: the queue's package of this copy's base {tip[:9]} is gone. Run loop update, then this command again.", flush=True)
        return 2

    edits = place.folder / "changes.json"

    def code():
        if engine := put_in_package(place, site):
            build.write(place.folder / "timing.json", json.dumps(engine))
        return engine
    return play_timing(place, ["react", "nsh"], TIMED, code, arguments, describe=not ahead_of_landing(place), changed=json.loads(edits.read_text()) if edits.exists() else ())  # Else it came with the package.


def scenarios(place, file, only):
    """About how many scenarios this plays, for the line: the file may make some in a loop."""
    if only:
        return len(only.split(","))
    path = place.folder / "scenario" / file
    return max(1, len(re.findall(r"""\bname:\s*["'`]""", path.read_text()))) if path.is_file() else 1


def held_too_long(place):
    """Whether this timing has held its base for TIMING_HOLDS since that had to go, waiting in the line or playing. None while nobody needs the room."""
    with contextlib.suppress(OSError, ValueError, KeyError):
        if too_old(place.read()["tip"]):
            place.old_since = getattr(place, "old_since", None) or time.time()
            return time.time() - place.old_since > TIMING_HOLDS
    return None


@contextlib.contextmanager
def let_go_in_time(place):
    """After TIMING_HOLDS on a base that has to go, timing.mjs ends with the round it plays and reports those that it has."""
    time_up, done = place.folder / "time-up", threading.Event()
    time_up.unlink(missing_ok=True)

    def watch():
        while not done.wait(30):
            with contextlib.suppress(OSError):
                if held_too_long(place):
                    return time_up.touch()
    threading.Thread(target=watch, daemon=True).start()
    try:
        yield time_up
    finally:
        done.set()


def waits_on_old(place, moves):
    """What a timing asks while it waits for its turn, about twice a minute. A base that has to go is not held by one that only waits:
    the client moves the copy, and it comes back to its old place in the line. A copy that has to stay has TIMING_HOLDS in all."""
    asked = [0]

    def look():
        if time.time() - asked[0] < 30:
            return
        asked[0] = time.time()
        over = held_too_long(place)
        if moves and over is not None:
            print("The base of this copy has to make room on the build server, so the copy moves to a newer one if it can. It keeps its place in this line.", flush=True)
            sys.exit(LEFT)
        if over:
            print("NOT TIMED: a timing may hold an old base for 90 minutes, and they went by in this line. This copy could not move by itself. Run loop update and then this command again.", flush=True)
            sys.exit(2)
    return look


def play_timing(place, sides, page, code, arguments, describe=False, changed=()):
    if why := asks_much(place, arguments[0], changed):
        arguments = [*arguments, *(() if "--plays" in arguments else ("--plays", str(admission.MANY))), "--enough", str(admission.MANY_ENOUGH)]
        print(f"{arguments[arguments.index('--plays') + 1]} plays of each app, and a verdict from {admission.MANY_ENOUGH} on: {why}.", flush=True)
    stop_unit(f"{place.unit}-pages", *place.stands())
    place.size, place.no_example, place.clocked = {"pair": len(sides)}, True, True
    try:
        words = dict(zip(arguments, arguments[1:]))
        plays, only = int(words.get("--plays", admission.PLAYS)), words.get("--only", "")
        if plays >= (admission.MANY_ENOUGH if why else admission.ENOUGH_PLAYS):
            waited, _, how = os.environ.get("NSH_LOOP_TIMING", "").partition(" ")  # Seconds, because the clock of the client is another one.
            since = time.time() - float(waited or 0)
            line.timing_turn(place, " ".join([arguments[0], only]).strip(), plays * len(sides) * scenarios(place, arguments[0], only), since,
                             waits_on_old(place, how == "moves" and not ahead_of_landing(place)))  # On another base its own engine fits nothing.
        else:
            print(f"{plays} plays give no verdict, so this waits for no turn to measure times: it runs as an ordinary pair, beside others.", flush=True)
        if describe:
            fit_description(place)
        wait_for_memory("pair", place)
        line.timing_began(place)
        start_stands(place, sides, page)
        if not code():
            return UNBUILT
        folders = [place.folder / page, *([place.folder / TIMED_BEFORE] if "before" in sides else [])]
        if packed := place.run(shlex.join(["node", f"{KIT}/prepack.mjs", str(prepacked(place)), *map(str, folders)])):
            return packed
        print("Packed as people get it: NSH's files with brotli 11, as its package brings them; React's as its own server packs them. The page itself with brotli 4 in both.", flush=True)
        if lost := stands_ready(place, sides):
            return lost
        with let_go_in_time(place) as time_up:
            code = place.run(f"node {KIT}/play.mjs {place.folder}/scenario/{shlex.join(arguments)}", limits=timed(place), longest="280min")  # 20 plays of three apps in each scenario of a file.
        if code != KILLED and spoiled(place):
            # A pause is in the times and nothing in them shows it.
            print("THESE TIMES DO NOT COUNT: the machine ran out of memory and this command stood still for a while. Run the same command again.", flush=True)
            return KILLED
        if code not in (0, KILLED) and (lost := lost_stand(place, sides)):
            return lost
        if not code and not time_up.exists():
            line.timing_done(place)
        return code
    finally:
        stop_unit(*place.stands())


def pair(place, arguments):
    if "--timing" in arguments:
        return (time_release if "--release" in arguments else time_landed if "--before" in arguments else timing)(place, arguments)
    sides = arguments[arguments.index("--sides") + 1].split(",") if "--sides" in arguments[:-1] else ["react", "nsh"]
    if not set(sides) <= set(SIDES) or len(set(sides)) < len(sides):
        sys.exit(f"Sides are {', '.join(SIDES)}, each once at most")
    stop_unit(f"{place.unit}-pages", *place.stands())
    place.size = {"pair": len(sides)}
    place.profiled = place.no_example = "--profile" in arguments
    try:
        page, runtime, slow = optimized(place, sides) if place.profiled and set(sides) != {"react"} else (None, None, None)
    except SystemExit as error:
        if error.code != 1:
            raise
        return UNBUILT
    sites, quick = {}, ""
    if slow:
        print(slow, flush=True)
    try:
        if page and not ahead_of_landing(place):
            fit_description(place)
        stale = not page and (place.read().get("shown") != place.read()["tree"] or place.read().get("fast"))
        # Cargo needs more memory than the servers leave, so it goes first and alone.
        compiles = stale and (rust_of(place) != tip_rust(place) or place.read().get("rust", tip_rust(place)) != rust_of(place) or not described(place))
        if not compiles:
            wait_for_memory("pair", place)
            start_stands(place, sides, *([TIMED] if page else []))
        if page and not (engine := put_in_package(place, page)):
            return UNBUILT
        if stale:
            try:
                show(place, pages=False, proof=True)
            except SystemExit as error:
                if error.code != 1:
                    raise
                return UNBUILT
        if compiles:
            wait_for_memory("pair", place)
            start_stands(place, sides)
        if slow:
            sites, quick = quick_engines(place, sides)
            print(quick, flush=True)
        if lost := stands_ready(place, sides):
            return lost
        build.write(place.folder / "compared", place.read()["tree"])
        code = place.run(f"node {KIT}/play.mjs {place.folder}/scenario/{shlex.join(arguments)}", limits=timed(place))
        if place.profiled and code != KILLED:
            if spoiled(place):
                print("THIS PROFILE DOES NOT COUNT: the machine ran out of memory and this command stood still for a while. Run the same command again.", flush=True)
                return KILLED
            if page:
                name_profile(place, arguments[0], runtime, {"nsh": page}, f"NSH ran the landing queue's engine. {said(engine)}. "
                             f"{'It was compiled for this copy' if ahead_of_landing(place) else 'It is the file of the preview'}, but a profile costs time itself: for how long something takes use --timing")
            else:
                name_profile(place, arguments[0], NSH / RUNTIME, sites, f"{slow}\n{quick}\nThe loop builds this engine to compile fast. "
                             "The published app is optimized, so compare functions with each other here and not with the app")
        if code not in (0, KILLED) and (lost := lost_stand(place, sides)):
            # An app lost its server on the way, so every difference may come from that.
            return lost
        return code
    finally:
        stop_unit(*place.stands())


def optimized(place, sides):
    """The queue's package and the runtime with its names for `pair --profile`, or why the loop's own engine has to do."""
    tip, why = place.read()["tip"], None
    if others := [side for side in sides if side not in ("react", "nsh")]:
        why = f"only react and nsh can play on that one, not {' or '.join(others)}"
    elif differs := queues_engine(place):
        why = f"this copy cannot use the landing queue's: {differs}"
    else:
        why = f"the queue's package of this copy's base {tip[:9]} is gone or came without the names of its functions"
        try:
            if (runtime := kept_runtime(place)) and (page := timing_page(place)):
                return page, runtime, None
        except (OSError, ValueError, subprocess.CalledProcessError) as error:
            why = f"the queue's package of this copy's base {tip[:9]} could not be copied here: {error}"
        if ahead_of_landing(place):  # Only half of it is here, so the next command takes it again.
            drop_package(place)
        for left in (TIMED, SYMBOLS):
            shutil.rmtree(place.folder / f".{left}", ignore_errors=True)
        newest = current_tip()
        helps = newest != tip and (TIPS / newest / SYMBOLS / ENGINE).is_file() and (TIPS / newest / TIMED).is_dir()
        why += ". loop update moves the copy to a base that has both" if helps else ""
    return None, None, f"UNOPTIMIZED ENGINE: this profile is of the loop's own engine and not of the one that people get, because {why}."


def quick_engines(place, sides):
    """Which app runs which of the loop's own engines: {app: its site, or None if its Rust is not that of this place}, and the same
    to read. The names come from the runtime that Cargo linked for the Rust of this place. An app with other Rust gets none of them."""
    state, rust, sites, lines = place.read(), rust_of(place), {}, []
    for side in sides:
        if side == "react":
            continue
        of = place if side == "nsh" else None
        if side == "before":
            of = Place(WORK / state["reference"], state["reference"])
            site, made_of = of.folder / "site", of.read().get("rust", tip_rust(of))
        else:
            site = place.folder / "site" if side == "nsh" else TIPS / state["tip"] / "site"
            made_of = state.get("rust", tip_rust(place)) if side == "nsh" else tip_rust(place)
        engine = engine_of(site, opt_level(place, of, rust) if made_of == rust else None)
        sites[side] = site if made_of == rust else None
        lines.append(f"{side}: {said(engine)}")
    return sites, "\n".join(lines)


def name_profile(place, file, runtime, sites, about):
    out = place.folder / "out" / Path(file).stem
    silent = tuple(f"{side}: " for side in sites if not [*out.glob(f"*.{side}.cpuprofile")])
    if len(silent) < len(sites):  # Nothing can be said of the engine of an app that did not play.
        print("\n" + "\n".join(line for line in about.splitlines() if not line.startswith(silent)), flush=True)
    given = [f"{side}={site or ''}" for side, site in sites.items()]
    if place.run(shlex.join(["node", f"{KIT}/profile.mjs", str(out), str(runtime), *given])):
        print("The CPU profiles are there, but putting names into them failed", flush=True)


def opt_level(place, of, rust):
    """What the engine of the place `of`, or of the tip itself without one, was built with, or None. Its Rust is that of `place`.
    `show` notes it for Rust that a place compiled itself. The name of a layer has the settings of its build in it, so it tells
    whether those of today are the same."""
    state = (of or place).read()
    if of and state.get("rust") == rust and "level" in state:
        return state["level"]
    if rust != tip_rust(of or place) or of and (of.folder / "files/repo/packages/nsh" / RUNTIME).exists():
        return None
    key = subprocess.run(place.inside("python3", "-B", str(KIT / "worker.py"), "--rust-key"), stdout=subprocess.PIPE, check=True).stdout.decode().strip()
    layers = json.loads((TIPS / state["tip"] / "layers.json").read_text())
    return build.PROFILE.get("CARGO_PROFILE_WEB_OPT_LEVEL") if layers and layers[0].split("-")[0] == key[:12] else None


# Sessions of `loop probe` at a time, each with two servers and two browsers, and the seconds without a step after which one ends:
# at once if somebody has waited so long for memory, else later. Its steps stay, so starting it again costs its author a minute.
PROBES, YIELDS, FORGOTTEN = 2, 60, 240


def probing(place):
    return subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"{place.unit}{PROBING}.service"], env=user_env(), check=False).returncode == 0


def too_many_probes(place):
    units = subprocess.run(["systemctl", "--user", "list-units", "--plain", "--no-legend", "--state=active,activating", f"nsh-loop-*{PROBING}.service"],
                           env=user_env(), stdout=subprocess.PIPE, text=True, check=True).stdout
    others = [line.split()[0].removeprefix("nsh-loop-").removesuffix(f"{PROBING}.service") for line in units.splitlines() if line.strip()]
    others = [name for name in others if name != place.name]
    if len(others) >= PROBES:
        print(f"{len(others)} sessions are open already, by {' and '.join(others)}, and there is memory for no more. One ends {FORGOTTEN // 60} minutes after its last step, "
              "often sooner. Your steps are kept: try again then, or play a pair.", flush=True)
        return True
    return False


def page_for(place):
    """Bundles the author's files if the page is of others. What the command ends with if that fails."""
    try:
        show(place, pages=False, proof=True)
    except SystemExit as error:
        if error.code != 1:
            raise
        return UNBUILT
    return None


def session_of(place):
    # An unlanded kit may write only in its own place.
    return Session(place.folder, None if OWN else ROOT / "probe-steps" / f"{place.name}.json")


def probe(place, arguments):
    """Starts a session of steps in both apps, or plays its steps again on fresh chats with the author's files of now."""
    how, given = arguments[0], json.loads(arguments[1])
    session = session_of(place)
    session.home.mkdir(exist_ok=True)
    with build.locked(session.home / "busy"):
        stale = place.read().get("shown") != place.read()["tree"] or place.read().get("fast")
        if how == "again":
            if not probing(place):
                return ended(session)
            if stale:
                wait_for_memory("bundle", place)
                if failed := page_for(place):
                    return failed
            try:
                session.both({"again": True})
            except (OSError, ValueError):
                stop_unit(*place.stands())
                session.save(ended="an app stopped or gave no answer for 2 minutes")
                return ended(session)
        else:
            if given.pop("new", False) or not session.read():
                session.save(options={}, steps=[])
            session.save(options={**session.read()["options"], **given}, ended=None)
            session.moved()
            cancelled = session.home / "cancelled"
            cancelled.unlink(missing_ok=True)
            if too_many_probes(place):
                return 1
            stop_unit(f"{place.unit}-pages", *place.stands())
            (session.home / "bundled").unlink(missing_ok=True)
            compiles = stale and (rust_of(place) != tip_rust(place) or place.read().get("rust", tip_rust(place)) != rust_of(place) or not described(place))
            if compiles and (failed := page_for(place)):
                return failed
            wait_for_memory("probe", place)
            try:
                with build.locked(build.SLOTS / "probes.lock"):  # Others may have come while this one waited.
                    if too_many_probes(place):
                        return 1
                    if cancelled.exists():
                        print("loop probe stop ended this start", flush=True)
                        return 1
                    start_stands(place, ["react", "nsh"])
                    log = place.folder / "logs/probe.log"
                    log.parent.mkdir(exist_ok=True)
                    unit(f"{place.unit}{PROBING}", *timed(place), *leave_result(session.home / "ended"), "-p", "TimeoutStopSec=4", "-p", f"StandardOutput=file:{log}", "-p", f"StandardError=file:{log}",
                         *place.inside(sys.executable, "-B", str(KIT / "worker.py"), "--probe", str(place.folder), place.name))
                if stale and not compiles and (failed := page_for(place)):
                    stop_unit(*place.stands())
                    return failed
                build.write(session.home / "bundled", "")
                if lost := stands_ready(place, ["react", "nsh"]):
                    stop_unit(*place.stands())
                    return lost
            except BaseException:
                stop_unit(*place.stands())
                raise
        try:
            first = session.opened(lambda: probing(place))
        except (TimeoutError, OSError):
            first = None
        if not first:
            stop_unit(*place.stands())
            print(f"The apps did not open. See loop inspect 'tail -40 {place.folder}/logs/probe.log'", flush=True)
            return STOPPED
        session.save(tree=place.read()["tree"])
        try:
            worked, last = session.play(session.read()["steps"])
        except (OSError, ValueError):
            stop_unit(*place.stands())
            session.save(ended="an app stopped or gave no answer for 2 minutes while the steps were played")
            return ended(session)
        last = last or first
        session.save(last=last)
        session.moved()
        lines, opened = told({side: {**last[side], "notes": [], "error": None} for side in last})
        print("The screen now:", *lines, sep="\n", flush=True)
        return 0 if worked else 1


def ended(session):
    known = session.read()
    if not known:
        # Not on stdout, which `save` writes into the file.
        print("There is no session here. loop probe start opens one.", file=sys.stderr, flush=True)
    else:
        print(f"The session is over: {known.get('ended') or 'it was stopped'}. `loop probe start` brings it back with its {len(known['steps'])} kept steps, `loop probe start --new` without them.", flush=True)
    return 1


def probed(place, arguments):
    """What takes no turn in the line and does not wait for other commands of the same copy, such as a long test run."""
    verb, *rest = arguments
    session = session_of(place)
    known = session.read()
    if not known:
        return ended(session)
    if verb == "pictures":
        subprocess.run(["tar", "c", "-C", str(place.folder / "out/probe"), "."], check=True)
        return 0
    if verb == "save":
        if not any(re.search(r"\bnote\(", step) for step in known["steps"]):
            print("No kept step notes anything, so a pair of them would compare nothing. Take a step such as: note(\"open menus\", await side.count({ role: \"menu\" }))", file=sys.stderr, flush=True)
            return 1
        print(scenario(rest[0], known["options"], known["steps"]), flush=True)
        return 0
    if verb == "stop":
        if not place.folder.exists() or not probing(place):
            # The servers may be those of a pair. A start that waits in the line or compiles looks at this file.
            session.home.exists() and (session.home / "cancelled").touch()
            print("No session runs here now. If one is starting, it ends before it opens the apps. The steps are kept.", flush=True)
            return 0
        session.save(ended="you stopped it")
        stop_unit(*place.stands())
        print("Stopped. Its steps are kept: loop probe save FILE, or loop probe start.", flush=True)
        return 0
    if not place.folder.exists():
        return ended(session)
    session.home.mkdir(exist_ok=True)
    with build.locked(session.home / "busy"):
        known = session.read()
        if verb in ("steps", "drop"):
            if verb == "drop":
                session.save(steps=known["steps"][:-int(rest[0])])
            print(*(f"{number}. {step.strip()}" for number, step in enumerate(session.read()["steps"], 1)), sep="\n", flush=True)
            if verb == "drop":
                print("The apps stay as they are. loop probe again plays these from the start.", flush=True)
            return 0
        if not probing(place):
            return ended(session)
        place.rest()
        tree, *steps = rest
        session.moved()
        if tree != known.get("tree"):
            print("Your files changed since this page was bundled: it shows the older ones until loop probe again.", flush=True)
        last, code = known.get("last"), 0
        for step in steps or [None]:
            try:
                answers, step = (session.both({"code": "await side.still()"}), None) if step is None else session.step(step, last)
            except (OSError, ValueError) as error:
                stop_unit(*place.stands())
                if not session.read().get("ended"):
                    session.save(ended=f"an app stopped or gave no answer for 2 minutes ({error})")
                return ended(session)
            lines, worked = told(answers, last if step else None, everything=not step)
            last = answers
            # Before the output, which nobody may read any more.
            session.save(last=last, **(dict(steps=[*session.read()["steps"], step]) if step and worked else {}))
            session.moved()
            print(*([f"> {step.strip()}"] if step else []), *lines, sep="\n", flush=True)
            if not worked:
                print("Not kept. What it did in an app stays done there. If it should work in both, correct the app: loop probe again plays the kept steps on your files of now.", flush=True)
                code = 1
                break
        return code


def watch_probe(place):
    """The session's own process: the player with its browsers, until nobody takes steps or somebody else needs the memory."""
    session, why = Session(place.folder), None  # In the place's mount, where the second file cannot be written.
    player = subprocess.Popen(place.inside("bash", "-c", f"cd {REPO} && until [ -e {session.home}/bundled ] && [ -e {place.folder}/stands/react/stand.json ] && [ -e {place.folder}/stands/nsh/stand.json ]; "
                                           f"do sleep 0.2; done; exec node {KIT}/play.mjs {KIT}/probe.mjs"), stdin=subprocess.DEVNULL)
    while not why:
        time.sleep(1)
        with build.locked(session.home / "busy", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
            if not free:
                session.moved()
            elif player.poll() is not None:
                why = "its apps stopped by themselves"
            elif session.quiet() > FORGOTTEN:
                why = f"nobody took a step for {FORGOTTEN // 60} minutes"
            elif session.quiet() > YIELDS and any(time.time() - row["since"] > YIELDS for _, row in line.in_need()):
                why = "no step for a minute while others waited for its memory"
            if why and not session.read().get("ended"):
                session.save(ended=why)
    stop_unit(*(name for name in place.stands() if not name.endswith(PROBING)))


# What React's page and, but for the first, the server are made of.
REACT_PARTS = "packages/ui", "packages/web", "packages/sdk", "packages/account-core", "packages/extensions", "bun.lock", "bun-patches"


def reuse(git, commit, stage):
    """React takes four minutes to build, so the last tip's is kept while nothing it is made of changed."""
    if not (TIPS / "current").exists():
        return
    last = current_tip()
    made = ["packages/web/dist", "packages/web/build", "packages/web/server/built-in-extensions", "packages/account-core/dist"]
    same = subprocess.run([*git, "diff", "--quiet", last, commit, "--", *REACT_PARTS], check=False).returncode == 0
    for folder in (made if same else []) + ["tmp/ui-shots/seed"]:
        if (TIPS / last / "files/repo" / folder).exists() and not (stage / "files/repo" / folder).exists():
            (stage / "files/repo" / folder).parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(["cp", "-a", str(TIPS / last / "files/repo" / folder), str(stage / "files/repo" / folder)], check=True)


def lock_shared(stage):
    """Places and their archives hold hard links to these files, outside the read-only tips. Root owns the files, so that
    nobody writes through such a link; the folders stay ours, so a place can still replace a file of its site."""
    folders = [str(stage / name) for name in ("site", "template", TIMED) if name != TIMED or (stage / name).exists()]
    subprocess.run(["sudo", "-n", "find", *folders, "-type", "f", "-exec", "chown", "root:root", "{}", "+"], check=True)


def unguarded():
    """Mounted places that can write into any tip. The next command in each of them mounts it again."""
    places = [Place(state.parent, state.parent.name) for state in [*WORK.glob("*/state.json"), *ROOT.glob("saved/*/*/state.json")]]
    return [place.name for place in places if place.holder() and not place.guarded()]


def share(last, stage):
    """Tips differ by a few megabytes of 900, so a file equal to the last tip's becomes a hard link to it.

    Nothing may write into the stage after this: it would write into the older tips as well. Runs as root, for the files of root.
    A linked file gets the last tip's time, which is never the newer one. For a source that is right: what was made of it
    is still younger. An output can now look older than an input that changed without changing it. Cargo and `tsc -b` go by such
    times and would do that work again in every new place, so Cargo's output and the type checker's records keep their own files."""
    saved = 0
    # A stage begins as a copy of the last tip, so most files have its times to the nanosecond, and those are not read. Whole seconds prove nothing: Git writes them.
    for folder, folders, names in os.walk(stage):
        inside = Path(folder).relative_to(stage)
        if inside == Path("files"):
            folders[:] = [name for name in folders if name not in ("build", "target")]
        if inside == Path() or not (last / inside).is_dir():
            continue
        times, linked = os.stat(folder), Path(folder, ".linked")
        for name in names:
            if name.endswith(".tsbuildinfo"):
                continue
            new, old = Path(folder, name), last / inside / name
            # A file that cannot be read or linked keeps its own copy.
            with contextlib.suppress(OSError):
                here, there = new.lstat(), old.lstat()
                same = all(getattr(here, part) == getattr(there, part) for part in ("st_size", "st_mode", "st_uid", "st_gid"))
                if not (same and here.st_size and stat.S_ISREG(here.st_mode) and here.st_ino != there.st_ino
                        and there.st_mtime_ns <= here.st_mtime_ns and (
                        there.st_mtime_ns == here.st_mtime_ns and here.st_mtime_ns % 10**9 or filecmp.cmp(new, old, shallow=False))):
                    continue
                linked.unlink(missing_ok=True)
                os.link(old, linked)
                linked.replace(new)
                saved += here.st_blocks * 512
        linked.unlink(missing_ok=True)
        # Cargo's build scripts can watch a whole folder.
        with contextlib.suppress(OSError):
            os.utime(folder, ns=(times.st_atime_ns, times.st_mtime_ns))
    filecmp.clear_cache()
    return saved


# What a place takes over from its author without a build. Everything else, such as packages/ui, needs the whole one.
PLAIN = re.compile(r"(?:tools/nsh-lab|scripts/reference|docs|\.agents)/.+|(?:[^/]+/)*[^/]+\.md"
                   r"|packages/nsh/(?:src|harness|tools)/.+\.(?:tsx?|m?js|json|py|xz)|packages/nsh/(?:tests|snapshots|units|reference)/.+")
# What makes the translations, and what our Rust takes into itself.
COMPILED = ("packages/nsh/tools/i18n/", "packages/nsh/tests/fixtures/transcript-small/")


def plain_changes(git, last, commit):
    """What landed between two tips, or None if some of it has to be compiled or generated."""
    paths = subprocess.run([*git, "diff", "--no-renames", "--name-only", "-z", last, commit], stdout=subprocess.PIPE, check=True).stdout
    paths = os.fsdecode(paths).split("\0")[:-1]
    # Cargo knows the folder of our Rust by these names too, but nobody compiles a document.
    if all(PLAIN.fullmatch(path) and not path.startswith(COMPILED) and not path.endswith("package.json") for path in paths):
        return paths
    return None


def refit(git, commit, stage, place, source, units, at=lambda step: None):
    """Makes the stage from the last tip and what landed since, as a place does with an edit. Most landings change no Rust, and a
    package of the same Rust takes minutes that nothing here needs. Whether that was possible."""
    if not (TIPS / "current").exists():
        return False
    last = current_tip()
    paths = plain_changes(git, last, commit)
    if paths is None:
        return False
    at("waiting for memory")
    line.enter("tip", place, units)
    at("the last base with the new files")
    old = TIPS / last
    stage.mkdir()
    # A copy: the overlay would write through a link into the last tip. As root, for the marks of deleted files.
    subprocess.run(["sudo", "-n", "cp", "-a", "--reflink=auto", str(old / "files"), str(stage / "files")], check=True)
    # Its files belong to root, are replaced and never written, so here links are safe. A place takes them the same way.
    subprocess.run(["sudo", "-n", "cp", "-al", str(old / "site"), str(stage / "site")], check=True)
    shutil.copy(old / "layers.json", stage / "layers.json")
    place.save(below=json.loads((stage / "layers.json").read_text()))
    place.mount()
    there = set(os.fsdecode(subprocess.run([*git, "ls-tree", "-r", "--name-only", "-z", commit], stdout=subprocess.PIPE, check=True).stdout).split("\0"))
    files = source / "files"
    files.mkdir(parents=True)
    brought = [path for path in paths if path in there]
    if brought:
        # Through a list, because a landing can change more files than a command line holds.
        (source / "index").unlink(missing_ok=True)
        own = {**os.environ, "GIT_INDEX_FILE": str(source / "index")}
        subprocess.run([*git, "read-tree", commit], env=own, check=True)
        subprocess.run([*git, "--work-tree", str(files), "checkout-index", "-f", "-z", "--stdin"], input=b"".join(os.fsencode(path) + b"\0" for path in brought), env=own, check=True)
    (source / "gone").write_bytes(b"".join(os.fsencode(path) + b"\0" for path in paths if path not in there))
    place.quiet("take", f"""set -e
xargs -0r rm -f -- < {source}/gone
xargs -0r dirname -z -- < {source}/gone | sort -zu | xargs -0r rmdir -p --ignore-fail-on-non-empty -- 2>/dev/null || true
find {files} -type f -exec touch {{}} +
rsync -rlpt --ignore-times --force {files}/ ./""")
    site, generation = stage / "site", f"r{time.time_ns() // 10**6:x}"
    # The types use one processor and the bundle a few, so they go together.
    seconds = place.quiet("bundle", f"""{TYPES} & types=$!
{compiler('live_bundle')} {NSH}/bundle.tsx {NSH}/.nsh/rust-describe/description.json {site}/{generation} || {{ wait $types; exit 1; }}
wait $types""")
    if new := new_parts(site, generation) or sorted(set(paths) & {f"packages/nsh/{asset}" for asset in page_app(site)["assets"]}):
        print(f"The last tip's package lacks {', '.join(new[:5])}", flush=True)
        place.close()
        return False
    publish(site, (site / "index.html").read_text(), generation, *gates_of(place, site / generation))
    early(place, site)
    template(place, stage)
    for path in site.glob("r*"):
        if path.is_dir() and re.fullmatch(r"r[0-9a-f]{11}", path.name) and path.name != generation:
            subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", str(path)], check=True)
    print(f"From the last tip with {len(paths)} changed files, nothing compiled. Bundle and types {seconds:.0f}s", flush=True)
    return True


# NSH links into a page's runtime only what the app names. These words count besides its imports (NativeUse in nsh-bundler).
NAMED = re.compile(r"""["'`.](shader|shadereffect|shadertransition|screeneffect|screentransition|transitionShader|scrollbar|webview|video|image|onFileDrop)\b|"""
                   r"""\b(transitionShader|scrollbar|onFileDrop|WebSocket|crypto|Crypto|CryptoKey|SubtleCrypto)\b""")


def page_app(site, page="index.html"):
    return json.loads(re.search(r'<script[^>]*id="nsh-app"[^>]*>([\s\S]*?)</script>', (site / page).read_text())[1])


def new_parts(site, generation, page="index.html"):
    """What the new bundle needs and the package it goes into may lack."""
    app, bundle = page_app(site, page), json.loads((site / generation / "bundle.json").read_text())

    def parts(exports, scripts):
        words = {word for script in scripts for match in NAMED.finditer((site / script).read_text()) for word in match.groups() if word}
        return words | {f"{name} of {module}" for module, names in exports.items() for name in names}

    code = [path for path in map(str, bundle["watchFiles"]) if "/packages/nsh/src/" in path and not path.endswith((".ts", ".tsx", ".js", ".mjs", ".json"))]
    return sorted(parts(bundle["nativeExports"], [f"{generation}/{name}" for name in ("bundle.js", *bundle["chunks"])])
                  - parts(app["nativeExports"], [app["code"], *app["chunks"].values()])
                  | {asset for asset in (path.split("/packages/nsh/", 1)[1] for path in code) if asset not in app["assets"]})


# React's web build for a new base. Everybody waits for it, and on 26 December each base put the whole interface through the React Compiler
# again: 518 s, and 151 s with what the last base left in this cache, with the very same files. An entry names only four
# packages by version, so any other bun.lock or patch starts a cache of its own. What nobody used for a week goes. A checkout whose build does more than this, or that has no such configuration, builds as its package says.
REACT_BUILD = '"build": "bun run build:server && NODE_OPTIONS=--max-old-space-size=6144 vite build",'
REACT = f"""[ -f packages/web/dist/index.html ] && [ -f packages/web/build/opencode-server/serve.mjs ] || if [ -f tools/nsh-lab/loop/react.config.ts ] && grep -qF {shlex.quote(REACT_BUILD)} packages/web/package.json; then
home={ROOT}/react-home-$(cat bun.lock bun-patches/* packages/web/vite-react-babel-cache.ts tools/nsh-lab/loop/react.config.ts | sha256sum | cut -c1-16) && mkdir -p $home && touch $home &&
find {ROOT} -maxdepth 1 -name 'react-home-*' -mtime +7 -exec rm -rf {{}} + && cd packages/web && bun run build:server && HOME=$home NODE_OPTIONS=--max-old-space-size=6144 bun x --no-install vite build --config ../../tools/nsh-lab/loop/react.config.ts
else bun run --cwd packages/web build; fi"""


def template(place, stage):
    shutil.rmtree(stage / "template", ignore_errors=True)
    place.quiet("template", f"python3 -B {KIT}/literals.py {compiler('live_bundle')} {stage}/template", NSH)


TYPES = f"(cd {NSH} && ../../node_modules/.bin/tsc --noEmit --incremental --tsBuildInfoFile .nsh/loop.tsbuildinfo -p tsconfig.json || true)"


# GiB of a new layer of compiled Rust, when the whole engine compiles and when it stands on the same engine. Of the second kind twelve
# took 0.8 to 6.7 on 25 December. All were promised 14 then, so beside two of them a first compile of 5 GiB needed 73 free.
LAYER, SMALL_LAYER = 14, 8
MEASURED = {**os.environ, "NSH_BUILD_SCOPE": "1"}


def ahead(commit):
    """Compiles the Rust of a landing that is still being verified, so that its seal finds it done. If the landing fails, the next
    try has the same Rust or most of it."""
    source, stage = ROOT / f"ahead-{commit[:12]}", ROOT / f"ahead-{commit[:12]}.stage"
    with build.locked(ROOT / "ahead.lock"):
        subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", *map(str, ROOT.glob("ahead-*"))], check=False)  # Of a run that was killed.
        if shutil.disk_usage(ROOT).free < 50 * 2**30:
            print("Too little disk to compile ahead; the seal does it", flush=True)
            return 0
        return compile_ahead(commit, source, stage)


def compiled_rust(source):
    """The key of the Rust in this folder, and whether it is compiled for a tip."""
    key = build.rust_key(build.rust_files(source))
    return key, {"check", "package", "test"} <= set(build.read_key(key)["steps"])


def layer_room(source):
    """GiB for compiling the Rust in this folder. Small if a kept layer has every step of a tip, compiled from the same crates and
    settings. One of a build that failed early has fewer. A new compiler on the machine is not noticed."""
    files = build.rust_files(source)
    for path in build.KEYS.glob("[!.]*"):
        with contextlib.suppress(OSError, ValueError, KeyError):
            known = json.loads(path.read_text())["files"]
            same = all(known.get(name) == files.get(name) for name in ("nsh.json", "nsh-rust.lock", "scripts/nsh"))
            kept = build.read_key(path.name)
            if same and build.rust_key(known) == path.name and {"check", "package", "test"} <= set(kept["steps"]) and len(kept["layers"]) < build.MOST_BELOW:
                return SMALL_LAYER
    return LAYER


def forget(commit):
    """The landing did not pass, so nobody waits for its Rust. What is compiled goes first when the disk needs room: the author
    often lands the same Rust an hour later."""
    stop_unit(f"nsh-loop-ahead_{commit}", f"nsh-loop-rehearse_{commit}")
    drop_rehearsal()
    with build.locked(ROOT / "ahead.lock"):
        subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", *map(str, ROOT.glob("ahead-*"))], check=False)
        with contextlib.suppress(FileNotFoundError):
            made = json.loads((ROOT / "ahead.json").read_text())
            if made["commit"] == commit:
                os.utime(build.KEYS / made["key"], (0, 0))
    build.clean_up()


def wait_for_ahead(commit):
    """Before the seal takes room for a build of its own. Once let in, a build gets half an hour for a step."""
    end = time.time() + 2400
    while time.time() < end and not subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"nsh-loop-ahead_{commit}"], env=user_env(), check=False).returncode:
        time.sleep(2)


def compile_ahead(commit, source, stage):
    try:
        unpack(["git", "-C", str(LAND / "repo")], commit, source)
        key, compiled = compiled_rust(source)
        if (TIPS / commit).exists() or compiled:
            if compiled:
                # A landing that failed can have left it as the first to go.
                build.write(ROOT / "ahead.json", json.dumps({"commit": commit, "key": key}))
                os.utime(build.KEYS / key)
            print("This Rust is compiled already", flush=True)
            return 0
        build.write(ROOT / "ahead.json", json.dumps({"commit": commit, "key": key}))
        line.enter("seal", Place(stage, "ahead"), [f"nsh-loop-ahead_{commit}"], disk=layer_room(source))
        # What the build makes besides the layer of compiled Rust is of no use yet.
        return subprocess.run([str(LAND / "build"), str(source), "--keep", str(stage), "--out", str(stage / "out"), "check", "package", f"test={TIP_TEST}"], env=MEASURED, check=False).returncode
    finally:
        subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", str(source), str(stage)], check=False)


def unpack(git, commit, source):
    shutil.rmtree(source, ignore_errors=True)
    source.mkdir()
    archive = subprocess.Popen([*git, "archive", commit], stdout=subprocess.PIPE)
    subprocess.run(["tar", "x", "-C", str(source)], stdin=archive.stdout, check=True)


def now_at(commit, step):
    """For `land status`: what the preparing of a base does. A base that takes 20 minutes looked from there like one that nobody prepares."""
    with contextlib.suppress(OSError):
        build.write(ROOT / "making.json", json.dumps({"commit": commit, "step": step, "since": time.time()}))


def being_made():
    """The step of the base that is being prepared and its seconds. None if nothing prepares one."""
    with build.locked(ROOT / "seal.lock", fcntl.LOCK_SH | fcntl.LOCK_NB) as free:
        if free:
            return None
    with contextlib.suppress(OSError, ValueError, KeyError):
        made = json.loads((ROOT / "making.json").read_text())
        return {"commit": made["commit"], "step": made["step"], "seconds": time.time() - made["since"]}
    return {"commit": "", "step": "its start", "seconds": 0}


def make_tip(commit, stage, cleanup, name, unit_name):
    """Makes the stage of a tip, up to its publishing."""
    git = ["git", "-C", str(LAND / "repo")]
    source = ROOT / f"source-{name}-{commit[:12]}"
    cleanup.callback(shutil.rmtree, source, ignore_errors=True)
    shutil.rmtree(source, ignore_errors=True)
    place = Place(stage, name)
    cleanup.callback(lambda: place.close() if stage.exists() else None)
    stop_unit(place.unit)
    # The build and what runs in the mounted stage. The build makes no scope of its own, so that it is measured here.
    units = [unit_name, f"{place.unit}_command"]
    fitted = False
    at = (lambda step: now_at(commit, step)) if name == "seal" else lambda step: None
    if not (stage / "built").exists():
        if stage.exists():
            place.close()
        try:
            fitted = refit(git, commit, stage, place, source, units, at)
        except (Exception, SystemExit) as error:
            print(f"The last tip could not be brought up to date, so this one is built whole: {error!r}", flush=True)
            if stage.exists():
                place.close()
    if not fitted and (stage / "built").exists():
        at("waiting for memory")
        line.enter("seal", place, units)
    elif not fitted:
        unpack(git, commit, source)
        at("waiting for its Rust, which compiles since before the landing")
        wait_for_ahead(commit)
        at("waiting for memory")
        cleanup.enter_context(build.wanted(compiled_rust(source)[0]))  # Or a cleanup could delete it while this waits.
        line.enter("seal", place, units, disk=0 if compiled_rust(source)[1] else layer_room(source))
        at("Rust, package and types")
        subprocess.run([str(BUILD), str(source), "--keep", str(stage), "--out", str(stage / "out"), "check", "types", "package", f"test={TIP_TEST}"], env=MEASURED, check=True)
        shutil.rmtree(source)
        (stage / "built").touch()
    if not fitted:
        place.save(below=json.loads((stage / "layers.json").read_text()))
        place.mount()
        reuse(git, commit, stage)
        template(place, stage)
    if (ROOT / "layouts").exists() and not has_runner(commit):
        # Measured React layouts that hundreds of component tests import and Git does not hold.
        units = stage / "files/repo/packages/nsh/units"
        units.mkdir(parents=True, exist_ok=True)
        subprocess.run(["cp", "-r", "--update=none", f"{ROOT}/layouts/.", str(units)], check=True)
    if not fitted:
        at("React's own web build")
        print(f"React {place.quiet('react', REACT):.0f}s", flush=True)
        line.past_peak(place)  # Rust and React are built, and those take the most.
        at("sessions and types")
        print(f"Sessions {place.quiet('sessions', f'node {KIT}/pages.mjs seed || node {KIT}/pages.mjs seed'):.0f}s", flush=True)
        print(f"Types {place.quiet('types', TYPES):.0f}s", flush=True)
    tree = subprocess.run([*git, "rev-parse", f"{commit}^{{tree}}"], stdout=subprocess.PIPE, check=True).stdout.decode().strip()
    build.write(stage / "tip.json", json.dumps({"tree": tree, "rust": rust_of(place)}))
    stop_unit(place.unit)
    at("sharing files with the last base")
    if not fitted:
        (stage / "out" / APP).rename(stage / "site")
    for left in ("out", "work", "logs"):
        subprocess.run(["sudo", "-n", "rm", "-rf", str(stage / left)], check=True)
    (stage / "lock").touch()
    # An interrupted seal goes on in its stage and writes there. Without this mark it starts from nothing.
    (stage / "built").unlink(missing_ok=True)
    keep_package(commit, stage)
    lock_shared(stage)
    if not (TIPS / "current").exists():
        print("There is no last tip to share files with", flush=True)
    elif open_places := unguarded():
        print(f"Shared nothing with the last tip: older mounts can still write into it: {' '.join(open_places)}", flush=True)
    else:
        subprocess.run(["sudo", "-n", sys.executable, "-B", str(KIT / "worker.py"), "--share", str(TIPS / current_tip()), str(stage)], check=True)


def seal(commit):
    """Makes the branch tip ready for everybody who opens a place from now on."""
    started = time.time()
    TIPS.mkdir(parents=True, exist_ok=True)
    keep_landed(commit)  # Before the wait for another seal: the queue keeps only its newest five. Never for a rehearsal, whose kit may never land.
    with build.locked(ROOT / "seal.lock"), contextlib.ExitStack() as cleanup:
        if (ROOT / "desired").exists() and (ROOT / "desired").read_text().strip() != commit:
            return
        stage = TIPS / f".{commit}"
        now_at(commit, "its start")
        if not (TIPS / commit).exists():
            failed = ROOT / "seal-failed.json"
            tries = json.loads(failed.read_text())["tries"] if failed.exists() else 0
            try:
                make_tip(commit, stage, cleanup, "seal", f"nsh-loop-tip_{commit}")
            except (Exception, SystemExit) as error:
                build.write(failed, json.dumps({"commit": commit, "tries": tries + 1, "why": str(error)}))
                raise
            failed.unlink(missing_ok=True)
        now_at(commit, "publishing and deleting old bases")
        publish_tip(commit, stage)
    print(f"sealed {commit} in {time.time() - started:.0f}s", flush=True)
    mirror()


REHEARSAL = TIPS / ".rehearsal"


def rehearse(commit):
    """Prepares the tip of a round that changes how tips are prepared, with the kit of that round and before it is pushed. On
    25 December such a change landed broken, and for 50 minutes nobody got a new base. What this makes goes again: the seal after
    the landing makes its own. worker.sh reads the lines that this prints."""
    print(f"Rehearsing {commit}", flush=True)
    TIPS.mkdir(parents=True, exist_ok=True)
    try:
        with build.locked(ROOT / "rehearse.lock"), build.locked(KEEP_TIPS, fcntl.LOCK_SH), contextlib.ExitStack() as cleanup:
            if REHEARSAL.exists():
                Place(REHEARSAL, "rehearse").close()
            make_tip(commit, REHEARSAL, cleanup, "rehearse", f"nsh-loop-rehearse_{commit}")
    except (Exception, SystemExit) as error:
        code = error.code if isinstance(error, SystemExit) else 1
        if code not in (KILLED, NO_ROOM) and not killed_here() and shutil.disk_usage(ROOT).free > 20 * 2**30:
            print(f"This change breaks the preparing of a base: {error!r}", flush=True)
        raise
    print(f"A base of {commit} can be prepared", flush=True)


def killed_here():
    """Whether the kernel took a process of this unit for memory. A build then ends like one that found a mistake."""
    with contextlib.suppress(OSError, StopIteration, ValueError):
        own = next(line for line in Path("/proc/self/cgroup").read_text().splitlines() if line.startswith("0::"))[3:]
        events = dict(line.split() for line in Path("/sys/fs/cgroup" + own, "memory.events").read_text().splitlines())
        return int(events.get("oom_kill", 0)) > 0
    return False


def drop_rehearsal():
    """What a rehearsal left that was broken off."""
    with build.locked(ROOT / "rehearse.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
        if free and REHEARSAL.exists():
            Place(REHEARSAL, "rehearse").close()


def sweep():
    """Its lines go to stderr: it also runs inside `start` and `ports`, whose output the client parses."""
    def say(text):
        print(text, file=sys.stderr, flush=True)

    if GONE.exists():
        subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", *map(str, GONE.iterdir())], check=False)
    compared = set()
    for state in WORK.glob("pair_*/state.json"):
        with contextlib.suppress(OSError, ValueError):
            compared.add(json.loads(state.read_text()).get("reference"))
    for state in WORK.glob("*/state.json"):
        place = Place(state.parent, state.parent.name)
        with build.locked(WORK / f".{place.name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
            if not free or not state.exists():
                continue
            # The records and the next seal come below. One bad place or archive must not hold up everybody.
            try:
                used = place.folder / "used"
                idle = time.time() - used.stat().st_mtime if used.exists() else 0
                if place.own_kit and idle > OWN_KIT_IDLE or re.match(ONE_RUN, place.name) and idle > ONE_RUN_IDLE and place.name not in compared or MIRRORED.exists() and idle > IDLE:
                    # Its client is gone.
                    place.close()
                    continue
                if idle > AWAY and not re.match(ONE_RUN, place.name):
                    with contextlib.redirect_stdout(sys.stderr):
                        leave(place)
                    say(f"Closed the place of {place.name}, idle for {idle / 3600:.0f} h")
                    continue
                try:
                    if idle > IDLE:
                        place.stop()
                        if place.set_aside():
                            say(f"Dropped the Cargo output of {place.name}, idle for {idle / 3600:.1f} h")
                finally:
                    place.discard()  # Also what it had moved before it failed, or that would pile up.
            except (Exception, SystemExit) as error:
                say(f"Could not clean up the place {place.name}: {error!r}")
    def roomy():
        return shutil.disk_usage(ROOT).free >= ROOMY * 2**30
    try:
        drop_rehearsal()
    except (Exception, SystemExit) as error:
        say(f"Could not clean up after a rehearsal: {error!r}")
    if not roomy():
        drop_landed()
    trim_others(lambda: False)
    drop_rested(roomy, RESTED_FOR_OTHERS if shutil.disk_usage(ROOT).free < CROWDED * 2**30 else RESTED)
    for folder in archives():
        with build.locked(WORK / f".{folder.parent.name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
            try:
                if free and expires(folder) < time.time():
                    delete_archive(folder)
                    say(f"Deleted the archive {folder}")
                elif free:
                    kept = Place(folder, f"saved_{folder.parent.name}")
                    kept.discard()
                    kept.drop_generated()
            except (Exception, SystemExit) as error:
                say(f"Could not delete the archive {folder}: {error!r}")
    try:
        let_layers_go(say)
    except (OSError, ValueError, KeyError) as error:
        say(f"Could not count the layers: {error!r}")
    # After the archives: they kept their tips.
    with build.locked(ROOT / "publish.lock"):
        if (TIPS / "current").exists():
            schedule_record()
            prune_tips(current_tip())
    try:
        share_tips()
    except (Exception, SystemExit) as error:
        say(f"Could not share what tips have alike: {error!r}")
    build.clean_up()
    desired = ROOT / "desired"
    if desired.exists() and shutil.disk_usage(ROOT).free < FLOOR * 2**30:
        keep_landed(desired.read_text().strip())
    if desired.exists():
        commit = desired.read_text().strip()
        if re.fullmatch(r"[0-9a-f]{40}", commit) and (not (TIPS / "current").exists() or current_tip() != commit):
            name = f"nsh-loop-tip_{commit}"
            if subprocess.run(["systemctl", "--user", "is-active", "--quiet", name], env=user_env()).returncode:
                unit(name, "-p", f"StandardOutput=append:{ROOT}/seal.log", "-p", "StandardError=inherit",
                     sys.executable, "-B", str(KIT / "worker.py"), "seal", commit)
    try:
        mirror()
    except (OSError, subprocess.CalledProcessError) as error:
        say(f"Could not start the mirror: {error!r}")


def mirror():
    """Brings the tips to the second machine, if there is one. See second.py."""
    name = "nsh-mirror"  # Not nsh-loop-*, which are the places.
    if (ROOT / "second.json").exists() and subprocess.run(["systemctl", "--user", "is-active", "--quiet", name], env=user_env()).returncode:
        unit(name, "-p", f"StandardOutput=append:{ROOT}/mirror.log", "-p", "StandardError=inherit", "-p", "RuntimeMaxSec=2h",
             sys.executable, "-B", str(KIT / "second.py"), "mirror")


# Held while a round prepares its tip from the last one, because the branch can move on meanwhile.
KEEP_TIPS = ROOT / "keep-tips.lock"


def prune_tips(commit):
    with build.locked(KEEP_TIPS, fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
        if free:
            prune_free_tips(commit)


def prune_free_tips(commit):
    # On the second machine these only say that a record is still to come.
    used = set() if MIRRORED.exists() else {task.parent.name for task in TIPS.glob("*/record.json")}
    with contextlib.suppress(FileNotFoundError):
        used |= set(json.loads(MIRRORED.read_text()))
    for state in [*WORK.glob("*/state.json"), *ROOT.glob("saved/*/*/state.json")]:
        with contextlib.suppress(FileNotFoundError):
            used.add(json.loads(state.read_text())["tip"])
    for old in TIPS.iterdir():
        if old.is_dir() and re.fullmatch(r"(\.gone-)?[a-f0-9]{40}", old.name) and old.name not in used | {commit}:
            # Renamed first: what an interrupted deletion leaves must not pass for a tip.
            if not old.name.startswith("."):
                old = old.rename(TIPS / f".gone-{old.name}")
            subprocess.run(["sudo", "-n", "rm", "-rf", "--one-file-system", str(old)], check=True)
    for answers in (ROOT / "test-answers").glob("*"):
        # A base that is still being prepared has answers too: see `move_to`.
        if not (TIPS / answers.name).exists() and time.time() - answers.stat().st_mtime > 3 * 3600:
            shutil.rmtree(answers, ignore_errors=True)
    for steps in (ROOT / "probe-steps").glob("*"):
        with contextlib.suppress(FileNotFoundError):
            if time.time() - steps.stat().st_mtime > 2 * 86400:
                steps.unlink()


def baseline(commit):
    return ROOT / "test-results" / f"{commit}.json.gz"


def recorded(commit):
    """Published with its repeats. Between the two stages run.py leaves a marker beside the baseline."""
    return baseline(commit).exists() and not baseline(commit).with_name(f"{commit}.unsettled").exists()


def has_runner(commit):
    return subprocess.run(["git", "-C", LAND / "repo", "cat-file", "-e", f"{commit}:tools/nsh-lab/loop/tests/run.py"],
                          stderr=subprocess.DEVNULL).returncode == 0


def skip_superseded():
    """Drops the records that a newer tip replaced before they started. Its own record then covers their changes too."""
    tasks = sorted(TIPS.glob("*/record.json"), key=lambda path: json.loads(path.read_text())["queued"])
    skipped = {}
    for task in tasks:
        commit, job = task.parent.name, json.loads(task.read_text())
        previous = skipped.get(job["previous"], job["previous"])
        if task != tasks[-1] and not job["attempts"] and not baseline(commit).exists():
            skipped[commit] = previous
        elif previous != job["previous"]:
            build.write(task, json.dumps({**job, "previous": previous}))
    # Last, so that an interruption leaves a record too many and never a gap.
    for commit in skipped:
        build.write(TIPS / commit / "skipped", tasks[-1].parent.name)
        (TIPS / commit / "record.json").unlink()


# A record takes five processor hours and 8 GiB for most of an hour. Back to back they took a sixth of the machine while a third
# of the authors' commands waited for longer than 30 s. The next one starts once nobody waited so long for QUIET seconds, or
# when at most FEW wait like that and the last is RECORD_AGE old: until there is one, tests can say UNKNOWN about what landed since. Past
# LATEST it starts whoever waits, or a busy day has none. On 26 December one that was 3 hours late ran through the busiest hour.
RECORD_AGE, LATEST, QUIET, LONG_WAIT, FEW = 3 * 3600, 6 * 3600, 900, 30, 2


def time_for_record():
    # Nobody waits for the clean base in the background, whose place is called test_.
    ages = [time.time() - path.stat().st_mtime for path in baseline("x").parent.glob("*.json.gz")]
    if not ages or min(ages) > LATEST:
        return True
    waits = sum(row["rank"] == admission.ORDINARY and not row.get("place", "").startswith("test_") and time.time() - row["since"] > LONG_WAIT for _, row in line.in_need())
    if waits or min(ages) > RECORD_AGE:
        return waits <= FEW and min(ages) > RECORD_AGE
    for log in (line.log, line.log.with_name("waits-old.jsonl")):
        for text in log.read_text().splitlines() if log.exists() else ():
            with contextlib.suppress(ValueError):
                row = json.loads(text)
                if row["t"] > time.time() - QUIET and row["waited"] > LONG_WAIT and not row.get("pairs") and row["kind"] not in ("tip", "seal", "record", "release") and not row["place"].startswith(("replay_", "test_")):
                    return False
    return True


def schedule_record():
    """Called under publish.lock. Only the head can run, even after a reboot."""
    if MIRRORED.exists():
        return  # Records are made on the build server.
    skip_superseded()
    for task in sorted(TIPS.glob("*/record.json"), key=lambda path: json.loads(path.read_text())["queued"]):
        commit = task.parent.name
        job = json.loads(task.read_text())
        # Repeats that keep failing must not hold up the records of later tips. The first pass stays usable.
        if recorded(commit) or baseline(commit).exists() and job["attempts"] >= 3 and time.time() >= job.get("retry", 0):
            task.unlink()
            continue
        if time.time() < job.get("retry", 0) or shutil.disk_usage(ROOT).free < 46 * 2**30:
            return
        if not job["attempts"] and not time_for_record():
            return
        name = f"nsh-record-{commit}"
        if not subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"nsh-loop-record_{commit}_command"], env=user_env()).returncode:
            return
        if subprocess.run(["systemctl", "--user", "is-active", "--quiet", name], env=user_env()).returncode:
            unit(name, "-p", f"StandardOutput=append:{ROOT}/record-{commit}.log",
                 "-p", "StandardError=inherit", sys.executable, "-B", str(KIT / "worker.py"), "record", commit)
        return


def changes_by_commit(previous, commit):
    """Each commit after `previous` with the paths it changed. The record names those that can have broken a test."""
    git = lambda *arguments: os.fsdecode(subprocess.check_output(["git", "-C", LAND / "repo", *arguments]))
    commits = git("rev-list", "--reverse", "--first-parent", f"{previous}..{commit}").split()
    return [[each, git("diff", "--no-renames", "--name-only", "-z", f"{each}^", each).split("\0")[:-1]] for each in commits]


def record(commit):
    task = TIPS / commit / "record.json"
    name = f"record_{commit}"
    with build.locked(ROOT / "record.lock"), build.locked(WORK / f".{name}.lock"):
        with build.locked(ROOT / "publish.lock"):
            if not task.exists() or recorded(commit):
                return 0
            job = json.loads(task.read_text())
            previous = job["previous"]
            job["attempts"] += 1
            job["retry"] = time.time() + min(3600, 60 * 2 ** min(job["attempts"], 6))
            build.write(task, json.dumps(job))
        place = Place(WORK / name, name)
        if place.folder.exists():
            place.close()
        if recorded(commit):
            return 0
        try:
            place = open_place(name, commit)
            changes = subprocess.check_output(["git", "-C", LAND / "repo", "diff", "--no-renames", "--name-only", "-z", previous, commit])
            build.write(place.folder / "changes.json", json.dumps(os.fsdecode(changes).split("\0")[:-1]))
            build.write(place.folder / "landed.json", json.dumps(changes_by_commit(previous, commit)))
            if runner(place, ["--record", commit, "--changes", str(place.folder / "changes.json")], previous, False) or not recorded(commit):
                sys.exit(f"No complete baseline for {commit}. See the report above.")
        finally:
            place.close()
        with build.locked(ROOT / "publish.lock"):
            schedule_record()
    mirror()
    return 0


def publish_tip(commit, stage):
    WORK.mkdir(parents=True, exist_ok=True)
    with build.locked(ROOT / "publish.lock"):
        if stage.exists():
            stage.rename(TIPS / commit)
        if not (TIPS / commit / "tip.json").exists():
            sys.exit("The sealed tip is missing")
        previous = current_tip() if (TIPS / "current").exists() else commit
        task = TIPS / commit / "record.json"
        if has_runner(commit) and not task.exists() and not baseline(commit).exists():
            (TIPS / commit / "skipped").unlink(missing_ok=True)
            build.write(task, json.dumps({"previous": previous, "queued": time.time_ns(), "attempts": 0}))
        build.write(TIPS / "current", commit)
        schedule_record()
        prune_tips(commit)


def own_kit(place, verb, rest):
    """This checkout's kit does the command, inside the guarded mount. The installed kit has mounted it and taken the files."""
    kit = place.folder / "kit"
    shutil.rmtree(kit, ignore_errors=True)
    subprocess.run(place.inside("cp", "-r", f"{REPO}/tools/nsh-lab/loop", str(kit)), check=True)
    if "OWN = " not in (kit / "worker.py").read_text():
        sys.exit("This checkout predates loop --own-kit. Run loop update.")
    print(f"UNLANDED KIT from tree {place.read()['tree'][:10]}: what follows is for developing the loop and proves nothing about the app.", file=sys.stderr, flush=True)
    # A unit like all other work, so that close can end it and the builds' memory limit counts it.
    name = f"{place.unit}_kit"
    try:
        return subprocess.run(["systemd-run", "--user", "--wait", "--pipe", "--expand-environment=no", "--quiet", "--collect", f"--unit={name}", f"--slice={slice_for(name)}",
                               "-p", "TimeoutStopSec=4", "-p", f"RuntimeMaxSec={5 if '--timing' in rest else 2}h", *place.inside(sys.executable, "-B", str(kit / "worker.py"), place.name, verb, *rest)],
                              env=user_env(), stdin=subprocess.DEVNULL, check=False).returncode
    finally:
        place.rest()


def close_own_kit(name):
    own = Place(WORK / f"{name}{OWN_KIT}", f"{name}{OWN_KIT}")
    if not own.folder.exists():
        return
    # A command there holds the lock for hours. Its place is about to go, so it is stopped instead.
    own.stop()
    end = time.time() + 30
    while True:
        with build.locked(WORK / f".{own.name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
            if free:
                own.close()
                return
        if time.time() > end:
            print(f"{own.folder} is still in use, so it stays. The sweep deletes it after {OWN_KIT_IDLE // 3600} idle hours.", flush=True)
            return
        time.sleep(0.5)


def pictures(place, scenario):
    """An unlanded kit's verdict stays here: without pair.json no client, however edited, can make a landing receipt of it."""
    # Another command of the same copy can bring newer files before the client asks for these.
    compared = place.folder / "compared"
    build.write(place.folder / "complete", compared.read_text() if compared.exists() else place.read()["tree"])
    without = ["--exclude=pair.json"] if place.own_kit else []
    subprocess.run(["tar", "c", *without, "-C", str(place.folder / "out" / scenario), ".", "-C", str(place.folder), "scenario", "complete"], check=True)


def verdict(place):
    """The result of `test` or `types` with its reports, for the client that ran it on the second machine."""
    said = place.folder / "verdict.json"
    if not said.exists():
        sys.exit("There is no finished run here")
    folders = [Path(path) for path in json.loads(said.read_text())["files"]]
    subprocess.run(["tar", "c", "-C", str(said.parent), said.name, *(part for path in folders for part in ("-C", str(path.parent), path.name))], check=True)


def recaptured(place):
    """What an unlanded kit measured can be looked at, but it is not handed out for storing."""
    out, without = place.folder / "recapture", []
    if place.own_kit:
        files = sorted(str(path.relative_to(out / "files")) for path in (out / "files").rglob("*") if path.is_file())
        build.write(out / "differs", "".join(f"{path}\n" for path in files))
        # Beside `files` the reader leaves each reading as UNIT.THEME.json, from which the same bytes could be made.
        without = ["--exclude=./files", "--exclude=./*.json"]
    subprocess.run(["tar", "c", *without, "-C", str(out), "."], check=True)


def command(place, verb, rest):
    if verb == "ports":
        start_pages(place)
        print((place.folder / "ports.json").read_text())
        return 0
    if verb == "show":
        show(place)
        return 0
    if verb in ("bundle", "reference"):
        show(place, False, proof=verb == "reference")
        return 0
    if verb == "sh":
        place.save(shown=None, timed=None, shell=True)
        return shell(place, rest[0])
    return {"test": lambda: test(place, rest), "engine-test": lambda: engine_test(place, rest), "types": lambda: types(place), "pair": lambda: pair(place, rest),
            "recapture": lambda: recapture(place, rest), "gate": lambda: gate(place, "--typed" in rest), "lint": lambda: lint(place), "compile": lambda: compile_once(place, rest),
            "probe": lambda: probe(place, rest), "probed": lambda: probed(place, rest)}[verb]()


def to_the_end(place, verb, rest):
    """Again after the lab stopped or paused it for memory. On 25 December six commands were stopped in half an hour, and each cost its
    author a new round of 15 to 30 minutes. It keeps its turn, and Cargo keeps the crates that are done."""
    for left in reversed(range(TRIES if verb in ("test", "engine-test", "types", "pair", "recapture", "gate", "bundle", "reference", "compile") else 1)):
        place.spoiled = False
        try:
            code = command(place, verb, rest)
        except SystemExit as end:
            if end.code != KILLED:
                raise
            code = KILLED
        if code != KILLED or not left or not place.spoiled:
            return code
        # A stopped reservation would stop every step before the next one.
        line.leave(place)
        print("IT STARTS AGAIN BY ITSELF once there is room, so you need not run it again. What stands above does not count.", flush=True)


def shell(place, command):
    """Any command of the author's. On 24 December a `find -L . /` kept a copy's place and a whole processor busy for 79 minutes.
    What the README sends here for longer work gets longer."""
    longest = next((minutes for part, minutes in SHELL_LONGER.items() if part in command), SHELL_MINUTES)
    ended = place.folder / "ended"
    code = place.run(f"{OWN_CARGO} && {command}" if "cargo" in command else command, limits=("-p", f"MemoryMax={SHELL_GIB}G", "-p", "MemorySwapMax=0"), longest=f"{longest}min",
                     killed=f"it went over the {SHELL_GIB} GiB that one command in sh or inspect may hold, or the whole worker had none left. If it holds that much by itself, "
                            "the same happens again: make it work on less at a time, or use a command that gets room of its own, such as loop test, or loop engine-test for the engine's crates")
    if code and ended.exists() and ended.read_text().strip() == "timeout":
        print(f"STOPPED after {longest} minutes, the longest that sh and inspect may take: this holds your copy and a processor. "
              "Search in narrower folders (`find .` without -L, never /), or use a named command such as loop test", file=sys.stderr, flush=True)
        return STOPPED_LATE
    return code


def end_left(place):
    """A pair that its client broke off still waits or plays here, because the connection's end tells it nothing, and it holds the
    place. Only for the places of one command: nobody else works there."""
    with build.locked(WORK / f".{place.name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
        if free:
            return
    for process in Path("/proc").glob("[0-9]*"):
        with contextlib.suppress(OSError):
            words = (process / "cmdline").read_bytes().decode(errors="replace").split("\0")
            if len(words) > 3 and words[-1] == "" and place.name in words and "close" not in words and any(word.endswith("/worker.py") for word in words):
                os.kill(int(process.name), signal.SIGTERM)
    if place.folder.exists():
        place.stop()


def end_commands(name):
    """For `loop stop`: every command in this copy's place, also one that waits or whose client is gone. Its pages, a session of steps and the
    clean base's run in the background go on, and so does the place."""
    ended = 0
    for process in Path("/proc").glob("[0-9]*"):
        with contextlib.suppress(OSError):
            words = (process / "cmdline").read_bytes().decode(errors="replace").split("\0")
            if len(words) > 4 and words[3] == name and words[4] != "stop" and words[2].endswith("/worker.py"):
                os.kill(int(process.name), signal.SIGTERM)
                ended += 1
    place, own = Place(WORK / name, name), Place(WORK / f"{name}{OWN_KIT}", f"{name}{OWN_KIT}")
    units = [f"{place.unit}_command", f"{own.unit}_kit", f"{own.unit}_command", f"nsh-loop-saved_{name}_command"]
    for one in (place, own):
        if not probing(one):
            units += one.stands()
    if ended and subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"{place.unit}_asking.service"], env=user_env(), check=False).returncode:
        units.append(f"nsh-loop-{clean_name(place)}_command")
    stop_unit(*units)
    print(f"Ended {ended} commands of {name} on {'the second machine' if MIRRORED.exists() else 'the build server'}" if ended else
          f"Nothing of {name} ran on {'the second machine' if MIRRORED.exists() else 'the build server'}", flush=True)
    return 0


def main():
    arguments = sys.argv[1:]
    if arguments[0] == "--hold":
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        Place(Path(arguments[1]), arguments[2]).hold()
        return 0
    if arguments[0] == "--probe":
        watch_probe(Place(Path(arguments[1]), arguments[2]))
        return 0
    if arguments[0] == "--share":
        started = time.time()
        print(f"Shared {share(*map(Path, arguments[1:])) / 2**20:.0f} MiB with the last tip in {time.time() - started:.0f}s", flush=True)
        return 0
    if arguments[0] == "--rust":
        print(rust_digest(build.rust_files(REPO)))
        return 0
    if arguments[0] == "--engine-sources":
        print(json.dumps(engine_sources(REPO)))
        return 0
    if arguments[0] == "--rust-key":
        print(build.rust_key(build.rust_files(REPO)))
        return 0
    if OWN:
        if arguments[0] != KIT.parent.name:
            sys.exit("A copy's own kit works only in its own place")
        return command(Place(KIT.parent, KIT.parent.name), arguments[1], arguments[2:])
    if arguments[0] == "rehearse" and re.fullmatch(r"[0-9a-f]{40}", "".join(arguments[1:])):
        rehearse(arguments[1])  # Before the limit is set: this kit has not landed, and the limit is everybody's.
        return 0
    keep_limit()  # Also for the timer's sweep, which starts records.
    if arguments[0] == "--ask-clean":
        ask_clean(*arguments[1:])
        return 0
    if arguments == ["sweep"]:
        sweep()
        return 0
    if arguments[0] == "seal":
        seal(arguments[1])
        return 0
    if arguments[0] == "ahead" and re.fullmatch(r"[0-9a-f]{40}", "".join(arguments[1:])):
        return ahead(arguments[1])
    if arguments[0] == "forget" and re.fullmatch(r"[0-9a-f]{40}", "".join(arguments[1:])):
        forget(arguments[1])
        return 0
    if arguments[0] == "record":
        return record(arguments[1])
    name, *arguments = arguments
    own = arguments[:1] == ["--own-kit"]
    verb, *rest = arguments[own:] or [""]
    if not verb:
        sys.exit("Name a command")
    if name.endswith(OWN_KIT):
        sys.exit(f"A copy cannot be called *{OWN_KIT}: that is where loop --own-kit works")
    if not re.fullmatch(rf"[a-z0-9][a-z0-9-]{{0,70}}|{ONE_RUN}", name) or name in ("tip", "seal", "ahead", "forget", "rehearse"):
        sys.exit("Use a checkout folder with a short name in small letters, digits and dashes")
    if verb == "stop":
        return end_commands(name)
    if verb == "tips":
        sealed = sorted((tip for tip in TIPS.glob("*/tip.json") if re.fullmatch(r"[0-9a-f]{40}", tip.parent.name)), key=lambda tip: tip.stat().st_mtime, reverse=True)
        coming = ROOT / "desired"
        there = (WORK / name / "state.json").exists()
        if there and rest == ["here"]:
            (WORK / name / "used").touch()  # Its author works, perhaps only on the second machine.
        leaving, failed = False, {}
        with contextlib.suppress(FileNotFoundError, ValueError):
            failed = json.loads((ROOT / "seal-failed.json").read_text())
        with contextlib.suppress(FileNotFoundError, ValueError, KeyError):
            leaving = there and json.loads((WORK / name / "state.json").read_text())["tip"] in json.loads(LEAVING.read_text())
        print(json.dumps({"place": there, "leave": leaving, "crowded": shutil.disk_usage(ROOT).free < CROWDED * 2**30, "sealed": [tip.parent.name for tip in sealed], "coming": coming.read_text().strip() if coming.exists() else current_tip(),
                          "failed": failed.get("tries", 0), "making": being_made(), "age": time.time() - coming.stat().st_mtime if coming.exists() else 0}))
        return 0
    WORK.mkdir(parents=True, exist_ok=True)
    if own:
        if verb not in OWN_KIT_VERBS:
            sys.exit(f"--own-kit does not work with {verb}")
        if verb == "recapture":
            if "--check" not in rest:
                sys.exit("Only a landed kit may store references. Use loop --own-kit recapture --check.")
            rest.remove("--check")
        if verb == "close":
            close_own_kit(name)
            return 0
        name += OWN_KIT
    if verb not in ("close", "pictures", "recaptured", "verdict", "inspect", "saved", "advance") and shutil.disk_usage(ROOT).free < LEAST * 2**30:
        sweep()
        if shutil.disk_usage(ROOT).free < LEAST * 2**30:
            print(f"Under {LEAST} GiB free after sweeping. Close unused loop copies.", file=sys.stderr, flush=True)
            sys.exit(NO_ROOM)
    if verb == "probed" and (not own or rest[0] in ("save", "pictures")):  # These two only read what the session wrote.
        return probed(Place(WORK / name, name), rest)
    if verb == "beside" and re.fullmatch(ONE_RUN, name) and re.fullmatch(r"[a-z0-9][a-z0-9-]{0,70}", rest[0]):
        return open_beside(name, rest[0], rest[1])
    if verb == "close" and re.fullmatch(r"(pair|test)_[a-f0-9]{32}", name):
        end_left(Place(WORK / name, name))
    with build.locked(WORK / f".{name}.lock"), contextlib.ExitStack() as archive_lock:
        place = Place(WORK / name, name)
        saved = ROOT / "saved" / name
        if verb == "saved":
            return saved_places(name, rest)
        if verb == "inspect":
            if len(rest) == 2:
                if not re.fullmatch(r"[0-9a-f]{10}-[0-9]+", rest[0]):
                    sys.exit("Choose an id from loop saved")
                place = Place(saved / rest[0], f"saved_{name}")
                archive_lock.enter_context(build.locked(WORK / f".saved_{name}.lock"))
            if not place.state.exists():
                sys.exit("No such place")
            if was := place.read().get("was"):
                print(f"The base {was[:9]} of this archive is gone. The files changed here are as they were, all others come from {place.read()['tip'][:9]}.", file=sys.stderr, flush=True)
            place.mount()
            try:
                if len(rest) == 1:
                    place.save(shown=None, timed=None, shell=True)
                return shell(place, rest[-1])
            finally:
                if len(rest) == 2:
                    place.stop()
        if verb == "advance":
            kept = None
            with build.locked(ROOT / "publish.lock"):
                if not re.fullmatch(r"[0-9a-f]{40}", rest[0]) or rest[1:] not in ([], ["--archive"], ["--keep-own-kit"]) or not (TIPS / rest[0] / "tip.json").exists():
                    sys.exit("The new base is still being prepared. Your files are intact. Repeat loop update after sealing.")
                if place.state.exists() and (place.read()["tip"] != rest[0] or place.read().get("copying") or "--archive" in rest):
                    kept = place.archive(saved)
            if kept:
                kept.slim()
            if "--keep-own-kit" not in rest:
                close_own_kit(name)
            return 0
        if verb == "preserve" and name.startswith("pair_") and re.fullmatch(r"[a-z0-9][a-z0-9-]{0,70}", rest[0]):
            if place.read().get("beside"):
                place.save(beside=None, compiled=None)
                print("The archive has the pictures and logs of this pair. The files are in your copy, and here only those of its base.", flush=True)
            with build.locked(ROOT / "publish.lock"):
                kept = place.archive(ROOT / "saved" / rest[0])
            kept.slim()
            return 0
        if verb == "close":
            if rest == ["--landed"]:
                if place.state.exists():
                    leave(place)
                elif place.folder.exists():
                    place.close()
                return 0
            if place.folder.exists():
                place.close()
            close_own_kit(name)
            return 0
        if verb == "recaptured":
            recaptured(place)
            return 0
        if verb == "pictures":
            pictures(place, rest[0])
            return 0
        if verb == "verdict":
            verdict(place)
            return 0
        with build.locked(ROOT / "publish.lock", fcntl.LOCK_SH):
            place = open_place(name, rest[0] if verb == "start" and rest else None)
        if verb in ("pair", "reference", "gate", "lint", "compile") and place.read().get("shell") and not place.own_kit:
            print("Preserving shell work. Working in a separate place.", file=sys.stderr)
            return 94
        if verb == "start":
            print(json.dumps({"tree": place.read()["tree"], "tip": place.read()["tip"], "shell": bool(place.read().get("shell"))}))
            return 0
        if verb != "ports":
            take(place)
            if (place.own_kit or "_" not in name) and (line := behind(place)):
                print(line, file=sys.stderr, flush=True)
        return own_kit(place, verb, rest) if place.own_kit else to_the_end(place, verb, rest)


if __name__ == "__main__":
    os.umask(0o022)
    sys.exit(main())
