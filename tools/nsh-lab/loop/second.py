"""A second machine for comparisons and recaptures, which need much memory and few cores.

  second.py mirror            on the build server: bring the sealed tips over there
  second.py offer TIP KIND    on the second machine: whether it can start a pair or a recapture on this tip now
  second.py close NAME        on the second machine: stop what runs in this place and delete it
  second.py looks|tips|adopt TIP|keep CURRENT TIP...   on the second machine, for the mirror

It holds the same files at the same paths, except what Cargo compiled: an edit of our Rust goes to the build server. Every
place there belongs to one command, so nothing there has to be updated, archived or recorded. Receipts are the client's.
"""

import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import time

import worker

ROOT, TIPS, LAND, build = worker.ROOT, worker.TIPS, worker.LAND, worker.build
TOOLS = LAND.parent / "nsh-proof/tools"
CHROME = TOOLS / "opt/google/chrome"
# {"ssh": [command and options], "host": "login@address"}. Without this file there is no second machine.
SETTINGS = ROOT / "second.json"
INCOMING, UNFIT, PROMISES = ROOT / "incoming", ROOT / "unfit", ROOT / "promised"
COMMIT = re.compile(r"[0-9a-f]{40}")
# From an offer until the command reserves its memory: it opens a place, sends files and bundles first.
PROMISE = 45
# A comparison draws in software and keeps about two cores busy. More of them starve each other's animations.
CORES_EACH = 2
# Copies nobody touched since then get no tip there. Their next command runs on the server and starts this time again.
RECENT = 24 * 3600


def looks():
    """What decides how a page is drawn: Chrome, the fonts and how they are chosen."""
    digest = hashlib.sha256()
    for top in (CHROME, Path("/usr/share/fonts"), Path("/etc/fonts")):
        for path in sorted(path for path in top.rglob("*") if path.is_file() and path.name != ".uuid"):
            digest.update(f"{path}\0".encode())
            with path.open("rb") as file:
                digest.update(hashlib.file_digest(file, "sha256").digest())
    for family in ("sans-serif", "serif", "monospace", "system-ui", "emoji"):
        digest.update(subprocess.check_output(["fc-match", family]))
    return digest.hexdigest()


class Other:
    """The second machine as the build server reaches it."""

    def __init__(self):
        settings = json.loads(SETTINGS.read_text())
        self.ssh, self.host = settings["ssh"], settings["host"]

    def ask(self, *command):
        line = shlex.join(["sudo", "-n", "-u", os.environ.get("USER") or Path.home().name, "-H", "python3", "-B", str(ROOT / "kit/second.py"), *command])
        return subprocess.run([*self.ssh, self.host, line], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, check=True).stdout.decode().strip()

    def copy(self, source, target, *options):
        """A folder to the same machine-wide path or into `incoming`. As root there, because the files of a site are root's."""
        subprocess.run(["nice", "-n", "10", "rsync", "-aH", "--numeric-ids", "--compress", "--compress-choice=zstd", "-e", shlex.join(self.ssh),
                        "--rsync-path=sudo -n rsync", *options, str(source), f"{self.host}:{target}"], check=True)


def wanted():
    """The newest tip, then those that copies work on, the latest used first."""
    used = {}
    for state in worker.WORK.glob("*/state.json"):
        try:
            tip, at = json.loads(state.read_text())["tip"], (state.parent / "used").stat().st_mtime
        except (FileNotFoundError, KeyError):
            continue
        if time.time() - at < RECENT:
            used[tip] = max(at, used.get(tip, 0))
    current = worker.current_tip()
    return [current, *(tip for tip in sorted(used, key=used.get, reverse=True) if tip != current and (TIPS / tip / "tip.json").exists())]


def send_tip(other, commit, there):
    started = time.time()
    layers = json.loads((TIPS / commit / "layers.json").read_text())
    for layer in layers:
        if layer not in there["layers"]:
            other.copy(f"{build.LAYERS / layer}/", f"{INCOMING}/layers/{layer}/", "--exclude=/files/build", "--exclude=/files/target")
    # Files equal to those of a tip that is there become links to it, as they are here.
    links = [f"--link-dest={TIPS / tip}" for tip in there["tips"][-3:]]
    other.copy(f"{TIPS / commit}/", f"{INCOMING}/tips/{commit}/", *links, "--delete", "--exclude=/files/build", "--exclude=/files/target",
               *(f"--exclude=/{name}" for name in ("work", "record.json", "skipped", "holder", "used")))
    other.ask("adopt", commit)
    there["tips"].append(commit)
    there["layers"] += layers
    print(f"{commit} is on the second machine after {time.time() - started:.0f}s", flush=True)


def mirror():
    if not SETTINGS.exists() or not (TIPS / "current").exists():
        return
    with build.locked(ROOT / "second.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
        if not free:
            return
        tips, last = wanted(), ROOT / "second-done.json"
        state = [(ROOT / "desired").read_text().strip(), sorted(tips)]
        # The sweep asks every five minutes. Hourly everything is compared again, whatever happened to the other machine.
        if last.exists() and json.loads(last.read_text()) == state and time.time() - last.stat().st_mtime < 3600:
            return
        last.unlink(missing_ok=True)
        other = Other()
        other.copy(f"{worker.KIT}/", f"{ROOT}/kit/", "--delete", "--exclude=__pycache__")
        other.copy(LAND / "build", LAND / "build")
        for folder in (ROOT / "tools", TOOLS, LAND / "cache/nsh"):
            other.copy(f"{folder}/", f"{folder}/", "--delete", "--exclude=/forge*", "--exclude=/sccache*")
        # Different fonts or another Chrome give other widths in both apps, and with them other verdicts.
        other.ask("fit", looks())
        there = json.loads(other.ask("tips"))
        failed = []
        for commit in tips:
            if commit not in there["tips"]:
                try:
                    send_tip(other, commit, there)
                except (OSError, subprocess.CalledProcessError) as error:
                    # Perhaps the sweep deleted it here meanwhile. The others are still worth sending.
                    failed.append(commit)
                    print(f"{commit} did not arrive: {str(error)[-200:]}", flush=True)
            if commit == tips[0] and commit in there["tips"]:
                other.ask("keep", *tips)  # Now, because new copies start on this one. The others can take minutes.
        if failed:
            sys.exit(1)
        build.write(last, json.dumps(state))


def fit(expected):
    if looks() == expected:
        UNFIT.unlink(missing_ok=True)
        return
    build.write(UNFIT, expected)
    sys.exit("Chrome or the fonts of the second machine differ from the server's, so it takes no work")


def whole(layer):
    return (layer / "files").is_dir() and (layer / "lock").exists()


def tips():
    for folder in (TIPS, worker.WORK, INCOMING / "tips", INCOMING / "layers"):
        folder.mkdir(parents=True, exist_ok=True)
    print(json.dumps({"tips": [path.parent.name for path in sorted(TIPS.glob("*/tip.json"), key=lambda path: path.stat().st_mtime) if COMMIT.fullmatch(path.parent.name)],
                      "layers": [path.name for path in build.LAYERS.iterdir() if whole(path)]}))


def adopt(commit):
    """Whole or not at all: until the last rename nobody sees the tip."""
    source = INCOMING / "tips" / commit
    with build.locked(ROOT / "publish.lock"), build.locked(build.SLOTS / "index.lock"):
        for layer in json.loads((source / "layers.json").read_text()):
            if not whole(build.LAYERS / layer):
                shutil.rmtree(build.LAYERS / layer, ignore_errors=True)
                (INCOMING / "layers" / layer).rename(build.LAYERS / layer)
        source.rename(TIPS / commit)


def keep(current, *others):
    with build.locked(ROOT / "publish.lock"):
        build.write(worker.MIRRORED, json.dumps([current, *others]))
        build.write(TIPS / "current", current)
        worker.prune_tips(current)
    build.clean_up()


def offer(tip, kind):
    """Commands that come at the same moment must not all get the same room, so each offer counts until its command reserves."""
    room = False
    if COMMIT.fullmatch(tip) and (TIPS / tip / "tip.json").exists() and worker.MIRRORED.exists() and not UNFIT.exists():
        # Its holder waits for memory itself.
        with build.locked(build.SLOTS / "memory-queue.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
            if free:
                worker.RESERVED.mkdir(parents=True, exist_ok=True)
                PROMISES.mkdir(exist_ok=True)
                for path in PROMISES.iterdir():
                    if time.time() - path.stat().st_mtime > PROMISE:
                        path.unlink(missing_ok=True)
                promised = [int(path.name.split("-")[1]) for path in PROMISES.iterdir()]
                left = worker.memory_left() - worker.still_to_come() - worker.SPARE - sum(promised)
                running = len(list(worker.RESERVED.glob("[!.]*"))) + len(promised)
                room = left >= worker.NEEDS[kind] and (running + 1) * CORES_EACH <= os.cpu_count()
                if room:
                    (PROMISES / f"{time.time_ns()}-{worker.NEEDS[kind]}").touch()
    print(json.dumps({"room": room}))


def close(name):
    """Its client may be gone while the command still runs, so that is stopped and not waited for."""
    if not re.fullmatch(r"(?:before|pair|recapture|replay)_[a-f0-9]{32}", name):
        sys.exit("Only places of one command are closed here")
    place = worker.Place(worker.WORK / name, name)
    if place.folder.exists():
        place.stop()
    with build.locked(worker.WORK / f".{name}.lock"):
        if place.folder.exists():
            place.close()
    (worker.WORK / f".{name}.lock").unlink(missing_ok=True)


def main():
    verb, *arguments = sys.argv[1:]
    if verb not in ("mirror", "looks") and SETTINGS.exists():
        # `keep` here would take the compiler away from everybody.
        sys.exit("This is the build server. Only the second machine does that.")
    if verb == "looks":
        print(looks())
    else:
        {"mirror": mirror, "fit": fit, "tips": tips, "adopt": adopt, "keep": keep, "offer": offer, "close": close}[verb](*arguments)


if __name__ == "__main__":
    os.umask(0o022)
    main()
