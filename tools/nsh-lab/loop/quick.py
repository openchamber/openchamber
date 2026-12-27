"""`loop try`: one step of a scenario on the author's page, seconds after an edit.

A pair starts two servers for each command and plays React again. Here a few servers stay up for everybody, each on its own
place `stage_N`. A command borrows one, shows its own page there and gives it back; the server is put back to the made-up
chats after that, when nobody waits. What React answered is kept for as long as React, the server and the scenario stay the same.
"""

import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import threading
import time

# How many servers there may be (0.6 GiB each), how many stay without a request, and after how many seconds one of the others goes.
MOST, WARM, RESTS = 8, 2, 20 * 60
# What the server, React's page and the player are made of. An edit of these needs `loop pair`.
PARTS = ("packages/ui", "packages/web", "packages/sdk", "packages/account-core", "packages/extensions", "bun.lock", "bun-patches", "scripts/design", "scripts/perf", "scripts/lib")
PLAYER = ("play.mjs", "side.mjs", "driver.mjs", "motion.mjs", "page-kit.js", "held-clock.js", "proxy.mjs", "pages.mjs")
KEPT_DAYS = 4
# Where the client reads the pictures from. All words go to stderr meanwhile.
pictures = None
# The copy whose command this is, for `loop stop`.
author = None


def digest(w, tip):
    known = w.TIPS / tip / "parts-key"
    if known.exists():
        parts = known.read_text()
    else:
        made = subprocess.run(["git", "-C", str(w.LAND / "repo"), "rev-parse", *(f"{tip}:{part}" for part in PARTS)], stdout=subprocess.PIPE, check=True).stdout
        parts = hashlib.sha256(made).hexdigest()
        with contextlib.suppress(OSError):
            w.build.write(known, parts)
    return hashlib.sha256(parts.encode() + b"".join((w.KIT / name).read_bytes() for name in ("proxy.mjs", "pages.mjs"))).hexdigest()[:20]


def answer_key(w, tip, scenario, options):
    """React's answer depends on the scenario with the files it imports, on the player and on React. Not on NSH."""
    seen, left = {}, [scenario]
    while left:
        path = left.pop()
        if path in seen or not path.is_file():
            continue
        seen[path] = text = path.read_bytes()
        left += [(path.parent / name).resolve() for name in re.findall(r"""["'](\.\.?/[^"']+\.mjs)["']""", text.decode())]
    parts = [digest(w, tip).encode(), json.dumps(options).encode(), *((w.KIT / name).read_bytes() for name in PLAYER), *(seen[path] for path in sorted(seen))]
    return hashlib.sha256(b"\0".join(hashlib.sha256(part).digest() for part in parts)).hexdigest()[:32]


class Stage:
    def __init__(self, w, number):
        self.w, self.number, self.name = w, number, f"stage_{number}"
        self.place = w.Place(w.WORK / self.name, self.name)
        self.stand = self.place.folder / "stands/nsh"
        self.taken, self.about = self.place.folder / "taken", self.place.folder / "stage.json"

    def runs(self):
        return subprocess.run(["systemctl", "--user", "is-active", "--quiet", f"{self.place.unit}-stand-nsh.service"], env=self.w.user_env(), check=False).returncode == 0

    def read(self):
        with contextlib.suppress(OSError, ValueError):
            return json.loads(self.about.read_text())
        return {}

    def fresh(self):
        """Its server is up with chats nobody has touched: it wrote stand.json after the last command took it."""
        with contextlib.suppress(FileNotFoundError):
            return (self.stand / "stand.json").stat().st_mtime_ns > self.taken.stat().st_mtime_ns and self.runs()
        return False

    def idle(self):
        with contextlib.suppress(FileNotFoundError):
            return time.time() - self.taken.stat().st_mtime
        return 1e9

    def start(self, tip):
        if self.place.folder.exists():
            self.place.close()
        w = self.w
        with w.build.locked(w.ROOT / "publish.lock", fcntl.LOCK_SH):
            self.place = w.open_place(self.name, tip)
        w.build.write(self.place.folder / "changes.json", "[]")
        self.taken.touch()
        w.start_stands(self.place, ["nsh"])
        # An author waits for its answers, and builds beside it do not mind.
        subprocess.run(["systemctl", "--user", "set-property", "--runtime", f"{self.place.unit}-stand-nsh.service", "CPUWeight=500"], env=w.user_env(), check=True)
        w.build.write(self.about, json.dumps({"key": digest(w, tip), "tip": tip, "plays": 0}))

    def play(self, site, scenario, options, sides, answers, output, page=None):
        """Its page is the author's for this one command. `page` is a file that says when that page is bundled."""
        self.taken.touch()
        self.place.rest()
        w, own = self.w, self.place.folder / "site"
        own.unlink(missing_ok=True)
        own.symlink_to(site or w.TIPS / self.read()["tip"] / "site")
        w.build.write(self.about, json.dumps({**self.read(), "plays": self.read()["plays"] + 1, "author": author}))
        try:
            return self.place.run(f"node {w.KIT}/play.mjs {w.shlex.join([str(scenario), *options, '--sides', ','.join(sides), '--answers', str(answers), *(('--wait', str(page)) if page else ())])}", limits=w.timed(self.place),
                                  longest="10min", stdout=output, stderr=output)
        finally:
            self.give_back()

    def give_back(self):
        """The server begins anew by itself while this command already reports. `fresh` says when it is done."""
        # The play may have begun its server anew itself, and that one is no longer fresh.
        self.taken.touch()
        with contextlib.suppress(OSError, ValueError, KeyError):
            port = json.loads((self.stand / "ports.json").read_text())["nsh"]
            with socket.create_connection(("127.0.0.1", port), 2) as wire:
                wire.sendall(f"POST /__loop/reset HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{{}}".encode())
                wire.settimeout(0.2)
                with contextlib.suppress(TimeoutError):
                    wire.recv(1)


def lock(w, stage):
    return w.build.locked(w.WORK / f".{stage.name}.lock", fcntl.LOCK_EX | fcntl.LOCK_NB)


@contextlib.contextmanager
def borrowed(w, tip):
    """A server that is ready, or a new one while there may be more. It is this command's until the end."""
    key, end, told = digest(w, tip), time.time() + 180, False
    stages = [Stage(w, number) for number in range(1, MOST + 1)]
    while time.time() < end:
        for stage in stages:
            if stage.read().get("key") != key:
                continue
            with lock(w, stage) as free:
                if free and stage.fresh():
                    yield stage
                    return
        for stage in stages:
            known = stage.read()
            # One that never came back after a play, one of an older server, or a number nobody uses.
            if known.get("key") == key and stage.runs() and stage.idle() < 90 or known.get("key") not in (None, key) and stage.idle() < 60:
                continue
            with lock(w, stage) as free:
                if not free:
                    continue
                stage.start(tip)
                while not (stage.stand / "stand.json").exists():
                    if not stage.runs() or time.time() > end:
                        break
                    time.sleep(0.1)
                else:
                    yield stage
                    return
        if not told:
            told = True
            print("All servers for loop try are busy or starting. This takes the next one", flush=True)
        time.sleep(0.2)
    raise SystemExit(f"No server for loop try came up in 3 minutes. See {w.WORK}/stage_*/stands/nsh/pages.log, or use loop pair")


def tend(w):
    """Keeps WARM servers ready on the newest base while people work, and lets the others go after a rest."""
    tip = w.current_tip()
    key, warm = digest(w, tip), 0
    used = [state.with_name("used") for state in w.WORK.glob("*/state.json") if not state.parent.name.startswith(("stage_", "record_"))]
    working = any(time.time() - path.stat().st_mtime < RESTS for path in used if path.exists())
    for stage in (Stage(w, number) for number in range(1, MOST + 1)):
        with lock(w, stage) as free:
            if not free:
                warm += 1
                continue
            known = stage.read()
            good = working and known.get("key") == key and warm < WARM and stage.runs()
            # On an older base it would hold that base's files on the disk.
            if good and known["tip"] != tip and stage.idle() > 120 or not good and stage.place.folder.exists() and stage.idle() > (RESTS if known.get("key") == key else 120):
                stage.place.close()
                good = False
            if not good and working and warm < WARM and not stage.place.folder.exists():
                stage.start(tip)
                good = True
            warm += good or stage.place.folder.exists()
    for old in (w.ROOT / "react-answers").glob("*"):
        if time.time() - old.stat().st_mtime > KEPT_DAYS * 86400:
            shutil.rmtree(old, ignore_errors=True)


def ask_react(w, tip, scenario, options, answers, said):
    """React plays once for everybody. Authors who ask for the same meanwhile wait for this one."""
    with w.build.locked(answers.with_name(f".{answers.name}.lock")):
        if (answers / "react.json").exists():
            return
        with borrowed(w, tip) as stage:
            log = stage.place.folder / "react.log"
            with log.open("wb") as output:
                stage.play(None, scenario, options, ["react"], answers, output)
        if not (answers / "react.json").exists():
            said.append(log.read_text(errors="replace")[-4000:])


def bring(place, stage, scenario):
    """The pictures, before the next command plays there."""
    out = place.folder / "out/try"
    shutil.rmtree(out, ignore_errors=True)
    if (made := stage.place.folder / "out" / scenario.stem).exists():
        shutil.copytree(made, out)


def bundle_and_play(w, place, tip, scenario, options, answers, began):
    """The usual case, an edit. Chrome starts while the page is bundled."""
    page, code = place.folder / "try-page", []
    page.unlink(missing_ok=True)
    with borrowed(w, tip) as stage:
        waited = time.time() - began
        playing = threading.Thread(target=lambda: code.append(stage.play(place.folder / "site", scenario, options, ["react", "nsh"], answers, None, page)))
        playing.start()
        told = "no"
        try:
            place.at_once = True
            w.show(place, pages=False)
            told = "go"
        finally:
            ready = time.time()
            w.build.write(page, told)
            playing.join()
        bring(place, stage, scenario)
    print(f"{time.time() - began:.1f}s on the server: server {waited:.1f}, bundle {ready - began - waited:.1f}, play {time.time() - ready:.1f}", flush=True)
    return code[0] if code else 11


def played_for(w, name):
    """The units of the servers where this copy's command plays."""
    stages = [Stage(w, number) for number in range(1, MOST + 1)]
    return [f"{stage.place.unit}_command" for stage in stages if stage.read().get("author") == name]


def attempt(w, place, arguments):
    global author
    author = place.name
    shutil.rmtree(place.folder / "out/try", ignore_errors=True)
    file, *options = arguments
    changes = json.loads((place.folder / "changes.json").read_text())
    if other := [path for path in changes if path.startswith(tuple(f"{part}/" for part in PARTS if "." not in part) + ("bun.lock",))]:
        print(f"Your edit of {other[0]} changes React, the server or the player, and loop try runs on the ones that landed. Use loop pair.", flush=True)
        return 2
    if w.rust_waits(place):
        print("Your Rust or engine patches are not compiled yet, and that takes minutes. Run loop pair once. Then loop try shows further edits with that Rust.", flush=True)
        return 2
    began, tip, scenario = time.time(), place.read()["tip"], (place.folder / "scenario" / file).resolve()
    steps, said = {}, []

    @contextlib.contextmanager
    def step(name):
        started = time.time()
        yield
        steps[name] = time.time() - started
    answers = w.ROOT / "react-answers" / answer_key(w, tip, scenario, options)
    answers.parent.mkdir(exist_ok=True)
    asking = None
    bundled = place.read().get("shown") == place.read()["tree"]
    if (answers / "react.json").exists():
        os.utime(answers)
        if not bundled:
            return bundle_and_play(w, place, tip, scenario, options, answers, began)
    else:
        print("React has not played this scenario yet. It does now, once for everybody", flush=True)
        asking = threading.Thread(target=ask_react, args=(w, tip, scenario, options, answers, said))
        asking.start()
    try:
        if not bundled:
            with step("bundle"):
                place.at_once = True  # No turn in the line, and processors before builds: it is one bundler for a few seconds.
                w.show(place, pages=False)
    finally:
        if asking:
            with step("React"):
                asking.join()
    if said or not (answers / "react.json").exists():
        print("React did not finish this scenario, so there is nothing to compare with:", *said, sep="\n", flush=True)
        return 11
    waiting = time.time()
    with borrowed(w, tip) as stage:
        steps["server"] = time.time() - waiting
        with step("play"):
            code = stage.play(place.folder / "site", scenario, options, ["react", "nsh"], answers, None)
        bring(place, stage, scenario)
    print(f"{time.time() - began:.1f}s on the server: {', '.join(f'{name} {seconds:.1f}' for name, seconds in steps.items())}", flush=True)
    return code
