"""A second machine for comparisons, recaptures, type checks and named test files.

  second.py mirror            on the build server: bring the sealed tips over there
  second.py ask               on the build server: offer over there for the commands that wait here, and tell those that got one
  second.py offer TIP KIND [FILES|replay]  on the second machine: whether it can start a pair, a recapture, tests or types on this tip now
  second.py offers JSON       the same for a list of [TIP, KIND, FILES], the first in the line first: prints which of them can
  second.py close NAME        on the second machine: stop what runs in this place and delete it
  second.py looks|tips|adopt TIP|keep CURRENT TIP...   on the second machine, for the mirror

It holds the same files at the same paths, except what Cargo compiled: an edit of our Rust goes to the build server. Of that
it has only the test host. It also has the records and the landed history, because a test's verdict comes from both. Every
place there belongs to one command, so nothing there has to be updated, archived or recorded. Receipts are the client's.
"""

import contextlib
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
# Written at the end of a mirror that brought all that a test's verdict needs. Without news there is one an hour.
JUDGES = ROOT / "judges"
# Test files at once. With 6 the 8 processors were 59% busy and 63 files took 113 s; 8 took as long and 7 GiB instead of 4.
POOL = 6
INCOMING, UNFIT, PROMISES = ROOT / "incoming", ROOT / "unfit", worker.PROMISES
COMMIT = re.compile(r"[0-9a-f]{40}")
# From an offer until the command reserves its memory: it opens a place, sends files and bundles first.
PROMISE = 45
# So long after the line of the build server was refused room of a kind here, nobody else gets it: the line asks every few seconds,
# and who comes later or replays a landed pair must not pass it.
WANTED, LINE_FIRST = ROOT / "wanted", 10
# Except one replay after so many seconds without any.
REPLAYED, REPLAY_WAITS = ROOT / "replayed", 600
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

    def ask(self, *command, timeout=None):
        line = shlex.join(["sudo", "-n", "-u", os.environ.get("USER") or Path.home().name, "-H", "python3", "-B", str(ROOT / "kit/second.py"), *command])
        return subprocess.run([*self.ssh, self.host, line], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, check=True, timeout=timeout).stdout.decode().strip()

    def copy(self, source, target, *options):
        """A folder to the same machine-wide path or into `incoming`. As root there, because the files of a site are root's."""
        self.rsync("-H", "--numeric-ids", "--compress", "--compress-choice=zstd", *options, str(source), f"{self.host}:{target}")

    def rsync(self, *arguments):
        done = subprocess.run(["nice", "-n", "10", "rsync", "-a", "-e", shlex.join(self.ssh), "--rsync-path=sudo -n rsync", *arguments])
        if done.returncode not in (0, 24):  # 24: a file went away meanwhile, such as a temporary one.
            done.check_returncode()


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


# Of Cargo's output only the programs that run the tests go over, the terminal's from the same folder. 700 MB for each version of our Rust, the rest is 40 GB.
HOST, TERMINAL = Path(worker.TEST_HOST[0]), Path(build.TERMINAL_TESTS)
COMPILED = ["--exclude=/files/build", *(f"--include=/files/{folder}/" for folder in list(HOST.parents)[-2::-1]), f"--include=/files/{HOST}", f"--include=/files/{TERMINAL}",
            *(f"--exclude=/files/{folder}/*" for folder in list(HOST.parents)[:-1])]


def evidence():
    """What changes the verdict on a failed test while the tips stay the same."""
    results = ROOT / "test-results"
    return sorted([path.name, path.stat().st_mtime_ns] for path in results.glob("[!.]*") if path.is_file()) if results.is_dir() else []


def send_evidence(other, tips):
    """The records, and the landed history that finds the nearest one for a tip without its own."""
    user = ["sudo", "-n", "-u", os.environ.get("USER") or Path.home().name, "-H"]
    subprocess.run(["git", "-C", str(LAND / "repo"), "push", "-q", f"--receive-pack={shlex.join([*user, 'git-receive-pack'])}",
                    f"{other.host}:{LAND / 'repo'}", *(f"+{tip}:refs/heads/tip-{tip}" for tip in tips)],
                   env={**os.environ, "GIT_SSH_COMMAND": shlex.join(other.ssh)}, stdin=subprocess.DEVNULL, check=True)
    other.copy(f"{ROOT}/test-results/", f"{ROOT}/test-results/", "--delete", "--exclude=.*")
    # A test that came out differently there without a reason is news for the next record here.
    other.rsync("--prune-empty-dirs", "--remove-source-files", "--include=/*/", "--include=/*/*/", "--include=/*/*/racy.json", "--exclude=*",
                f"{other.host}:{ROOT}/test-reports/", f"{ROOT}/test-reports/")


def send_tip(other, commit, there):
    started = time.time()
    layers = json.loads((TIPS / commit / "layers.json").read_text())
    for layer in layers:
        if layer not in there["layers"]:
            # One made of many has the files of those, which are there already.
            known = [f"--link-dest={build.LAYERS / old}" for old in there["layers"][-20:]]
            other.copy(f"{build.LAYERS / layer}/", f"{INCOMING}/layers/{layer}/", *known, *COMPILED)
    # Files equal to those of a tip that is there become links to it, as they are here.
    links = [f"--link-dest={TIPS / tip}" for tip in there["tips"][-3:]]
    other.copy(f"{TIPS / commit}/", f"{INCOMING}/tips/{commit}/", *links, "--delete", *COMPILED,
               *(f"--exclude=/{name}" for name in ("work", "holder", "used", worker.TIMED, worker.SYMBOLS)))
    other.ask("adopt", commit)
    there["tips"].append(commit)
    there["layers"] += layers
    print(f"{commit} is on the second machine after {time.time() - started:.0f}s", flush=True)


def send_hosts(other, tips, there):
    """For layers that went over before they had the test host, or without it."""
    for layer in {layer for tip in tips if (TIPS / tip / "layers.json").exists() for layer in json.loads((TIPS / tip / "layers.json").read_text())}:
        if layer in there["layers"] and layer not in there["hosts"] and (build.LAYERS / layer / "files" / HOST).exists():
            other.copy(f"{build.LAYERS / layer}/", f"{build.LAYERS / layer}/", *COMPILED[1:-2], "--include=/files/", "--exclude=*")


def mirror():
    if not SETTINGS.exists() or not (TIPS / "current").exists():
        return
    with build.locked(ROOT / "second.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
        if not free:
            return
        tips, last = wanted(), ROOT / "second-done.json"
        waiting = [[tip, name] for tip in sorted(tips) for name in ("skipped", "record.json") if (TIPS / tip / name).exists()]
        state = [(ROOT / "desired").read_text().strip(), sorted(tips), waiting, evidence()]
        # The sweep asks every five minutes. Hourly everything is compared again, whatever happened to the other machine.
        if last.exists() and json.loads(last.read_text()) == state and time.time() - last.stat().st_mtime < 3600:
            return
        last.unlink(missing_ok=True)
        other = Other()
        other.copy(LAND / "build", LAND / "build")
        for folder in (ROOT / "tools", TOOLS, LAND / "cache/nsh"):
            other.copy(f"{folder}/", f"{folder}/", "--delete", "--exclude=/forge*", "--exclude=/sccache*")
        # After the tools, because a new kit may need a new one.
        other.copy(f"{worker.KIT}/", f"{ROOT}/kit/", "--delete", "--exclude=__pycache__")
        # Different fonts or another Chrome give other widths in both apps, and with them other verdicts.
        other.ask("fit", looks())
        other.ask("ready")
        there = json.loads(other.ask("tips"))
        failed = []
        try:
            send_evidence(other, tips)
            send_hosts(other, tips, there)
        except (OSError, subprocess.CalledProcessError) as error:
            # Pairs need only the tips.
            failed.append("records")
            print(f"What tests need did not arrive: {str(error)[-200:]}", flush=True)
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
        if "records" not in failed:
            other.ask("records", json.dumps(waiting))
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


def ready():
    """What the first run needs before it can bring anything."""
    for folder in (TIPS, worker.WORK, INCOMING / "tips", INCOMING / "layers", ROOT / "test-results", ROOT / "test-reports"):
        folder.mkdir(parents=True, exist_ok=True)
    if not (LAND / "repo").exists():
        subprocess.run(["git", "init", "-q", "--bare", str(LAND / "repo")], check=True)
    # The server's clone is shallow.
    subprocess.run(["git", "-C", str(LAND / "repo"), "config", "receive.shallowUpdate", "true"], check=True)


def records(waiting):
    """For which tips the server still makes a record or never will. Nothing here starts one."""
    waiting = {tuple(item) for item in json.loads(waiting)}
    for path in TIPS.glob("*/tip.json"):
        for name in ("skipped", "record.json"):
            mark = path.with_name(name)
            if (mark.parent.name, name) in waiting:
                mark.touch()
            else:
                mark.unlink(missing_ok=True)
    JUDGES.touch()


def tips():
    print(json.dumps({"tips": [path.parent.name for path in sorted(TIPS.glob("*/tip.json"), key=lambda path: path.stat().st_mtime) if COMMIT.fullmatch(path.parent.name)],
                      "layers": [path.name for path in build.LAYERS.iterdir() if whole(path)],
                      "hosts": [path.name for path in build.LAYERS.iterdir() if (path / "files" / HOST).exists()]}))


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


def ask():
    """Runs as long as one question. The first in the line starts the next one."""
    line = worker.line
    with build.locked(ROOT / "ask.lock", fcntl.LOCK_EX | fcntl.LOCK_NB) as free:
        if not free or not SETTINGS.exists():
            return
        line.moved.mkdir(parents=True, exist_ok=True)
        for path in line.moved.iterdir():
            with contextlib.suppress(FileNotFoundError):  # Its command takes it away.
                if time.time() - path.stat().st_mtime > PROMISE:
                    path.unlink()  # That one started here meanwhile, or is gone.
        with line.locked():
            waiting = [(name, row["offer"]) for name, row in line.tickets() if row.get("offer") and not (line.moved / name).exists()]
        if not waiting:
            return
        try:
            given = json.loads(Other().ask("offers", json.dumps([offer for _, offer in waiting]), timeout=20))
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            build.write(ROOT / "ask-failed", f"{time.strftime('%F %T')} {error!r}\n")  # They go on waiting here.
            return
        for number in given:
            if (line.waiting / waiting[number][0]).exists():
                (line.moved / waiting[number][0]).touch()


def offers(waiting):
    """For the line of the build server."""
    WANTED.mkdir(exist_ok=True)
    given = []
    for number, (tip, kind, files) in enumerate(json.loads(waiting)):
        if room_for(tip, kind, files):
            given.append(number)
        elif (TIPS / tip / "tip.json").exists():
            (WANTED / kind).touch()
    print(json.dumps(given))


def line_first(kind):
    with contextlib.suppress(FileNotFoundError):
        return time.time() - (WANTED / kind).stat().st_mtime < LINE_FIRST
    return False


def offer(tip, kind):
    """Commands that come at the same moment must not all get the same room, so each offer counts until its command reserves."""
    room = False
    if COMMIT.fullmatch(tip) and (TIPS / tip / "tip.json").exists() and worker.MIRRORED.exists() and not UNFIT.exists():
        PROMISES.mkdir(exist_ok=True)
        with build.locked(ROOT / "offer.lock"):
            for path in PROMISES.iterdir():
                with contextlib.suppress(FileNotFoundError):  # Its command took the room just now.
                    if time.time() - path.stat().st_mtime > PROMISE:
                        path.unlink()
            promised = [path.name.split("-")[1] for path in PROMISES.iterdir()]
            # Four pairs keep all processors there busy for minutes. A few tests, over in seconds, must still get in.
            room = worker.fits(kind, promised=[*promised, "test"] if kind in ("pair", "recapture") else promised)
            if room:
                (PROMISES / f"{time.time_ns()}-{kind}").touch()
    return room


def places(count):
    """Whether so many more test files find a place at once, and keeps them for the run that asks: the file that says so, or None.
    The pool itself would let 16 in, as many as the server carries."""
    tickets, kept = [], ROOT / "promised-places"
    kept.mkdir(exist_ok=True)
    with build.locked(ROOT / "places.lock"):
        for path in sorted((ROOT / "test-pool").glob("*.json")):
            with contextlib.suppress(OSError, ValueError), path.open() as ticket:
                try:
                    fcntl.flock(ticket, fcntl.LOCK_SH | fcntl.LOCK_NB)
                except BlockingIOError:
                    # What it still has to run, never more than its share.
                    tickets.append((int(path.name.split("-")[0]), json.load(ticket)["want"]))
        held, arrived = sum(want for _, want in tickets), [at for at, _ in tickets]
        for path in sorted(kept.iterdir()):
            at, promised = map(int, path.name.split("-"))
            if time.time() - at / 1e9 > PROMISE:
                path.unlink(missing_ok=True)
            elif own := next((ticket for ticket in arrived if ticket > at), None):
                arrived.remove(own)  # Its run has begun and counts already.
            else:
                held += promised
        if held + count > POOL:
            return None
        promise = kept / f"{time.time_ns()}-{count}"
        promise.touch()
        return promise


def judges():
    """Whether the test host and the records came over lately. Without them a run here would blame the author's edit."""
    with contextlib.suppress(FileNotFoundError):
        return time.time() - JUDGES.stat().st_mtime < 2 * 3600
    return False


def room_for(tip, kind, files):
    """An offer for a run of so many test files, or for anything else."""
    if kind != "test":
        return offer(tip, kind)
    promise = places(min(int(files), worker.LENT_JOBS)) if judges() else None
    if not promise:
        return False
    if not (room := offer(tip, kind)):
        promise.unlink(missing_ok=True)  # Or a line that asks every few seconds would keep the whole pool for nobody.
    return room


def asked(tip, kind, files="1"):
    replay = files == "replay"
    overdue = replay and not (REPLAYED.exists() and time.time() - REPLAYED.stat().st_mtime < REPLAY_WAITS)
    room = room_for(tip, kind, files) if overdue or not line_first(kind) else False
    if room and replay:
        REPLAYED.touch()
    print(json.dumps({"room": room}))


def close(name):
    """Its client may be gone while the command still runs, so that is stopped and not waited for."""
    if not re.fullmatch(r"(?:before|pair|recapture|replay|test|types)_[a-f0-9]{32}", name):
        sys.exit("Only places of one command are closed here")
    place = worker.Place(worker.WORK / name, name)
    if place.folder.exists():
        place.stop()
    with build.locked(worker.WORK / f".{name}.lock"):
        if place.folder.exists():
            place.close()
    (worker.WORK / f".{name}.lock").unlink(missing_ok=True)
    # The client has the reports. What they say about tests that race goes to the server with the next mirror.
    for report in (ROOT / "test-reports" / name).glob("*"):
        if (report / "racy.json").exists():
            for path in report.iterdir():
                if path.name != "racy.json":
                    path.unlink()
        else:
            shutil.rmtree(report)
    with contextlib.suppress(OSError):
        (ROOT / "test-reports" / name).rmdir()


def main():
    verb, *arguments = sys.argv[1:]
    if verb not in ("mirror", "looks", "ask") and SETTINGS.exists():
        # `keep` here would take the compiler away from everybody.
        sys.exit("This is the build server. Only the second machine does that.")
    if verb == "looks":
        print(looks())
    else:
        {"mirror": mirror, "fit": fit, "ready": ready, "records": records, "tips": tips, "adopt": adopt, "keep": keep, "ask": ask, "offer": asked, "offers": offers, "close": close}[verb](*arguments)


if __name__ == "__main__":
    os.umask(0o022)
    main()
