"""`loop try`: one step of a scenario on the author's page, seconds after an edit. `loop pair` plays its steps here too (`compare`).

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
MOST, WARM, RESTS = 14, 4, 20 * 60
# Servers that one pair plays on at the same time, servers that pairs leave to `loop try`, and GiB that must be free before a pair starts one more.
LANES, SPARE, ROOM = 4, 4, 8
# Another number after a change of how a server here is started.
MADE = b"3"
# What the server, React's page and the player are made of. An edit of these needs `loop pair`.
PARTS = ("packages/ui", "packages/web", "packages/sdk", "packages/account-core", "packages/extensions", "postcss.config.js", "bun.lock", "bun-patches", "scripts/design", "scripts/perf", "scripts/lib")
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
    return hashlib.sha256(MADE + parts.encode() + b"".join((w.KIT / name).read_bytes() for name in ("proxy.mjs", "pages.mjs"))).hexdigest()[:20]


def files_of(scenario):
    """The scenario with the files it imports."""
    seen, left = {}, [scenario]
    while left:
        path = left.pop()
        if path in seen or not path.is_file():
            continue
        seen[path] = text = path.read_bytes()
        left += [(path.parent / name).resolve() for name in re.findall(r"""["'](\.\.?/[^"']+\.mjs)["']""", text.decode())]
    return seen


def answer_key(w, tip, scenario, options):
    """React's answer depends on the scenario with its files, on the player and on React. Not on NSH."""
    seen = files_of(scenario)
    # The apps' clock stands at the last 8:42 UTC (`fixedNow`), and they show dates.
    day = int((time.time() - (8 * 60 + 42) * 60) // 86400)
    parts = [digest(w, tip).encode(), str(day).encode(), json.dumps(options).encode(), *((w.KIT / name).read_bytes() for name in PLAYER), *(seen[path] for path in sorted(seen))]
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

    def play(self, site, scenario, options, sides, answers, output, page=None, tip=None):
        """Its page is the author's for this one command. `page` is a file that says when that page is bundled, `tip` the branch to show as `tip`."""
        self.taken.touch()
        self.place.rest()
        w, own = self.w, self.place.folder / "site"
        own.unlink(missing_ok=True)
        beside = self.place.folder / "tip-site"
        beside.unlink(missing_ok=True)
        beside.symlink_to(w.TIPS / (tip or self.read()["tip"]) / "site")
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
def borrowed(w, tip, most=MOST, patience=180, starts=lambda: True):
    """A server that is ready, or a new one while there may be more. It is this command's until the end."""
    key, end, told = digest(w, tip), time.time() + patience, False
    stages = [Stage(w, number) for number in range(1, most + 1)]
    while True:
        for stage in stages:
            if stage.read().get("key") != key:
                continue
            with lock(w, stage) as free:
                if free and stage.fresh():
                    yield stage
                    return
        for stage in stages if starts() else ():
            known = stage.read()
            # One that never came back after a play, one of an older server, or a number nobody uses.
            if known.get("key") == key and stage.runs() and stage.idle() < 90 or known.get("key") not in (None, key) and stage.idle() < 60:
                continue
            with lock(w, stage) as free:
                if not free:
                    continue
                stage.start(tip)
                late = time.time() + 180
                while not (stage.stand / "stand.json").exists():
                    if not stage.runs() or time.time() > late:
                        break
                    time.sleep(0.1)
                else:
                    yield stage
                    return
        if time.time() >= end:
            break
        if not told and patience >= 180:
            told = True
            print("All servers for loop try are busy or starting. This takes the next one", flush=True)
        time.sleep(0.2)
    raise SystemExit(f"No server for loop try came up in {patience} s. See {w.WORK}/stage_*/stands/nsh/pages.log, or use loop pair")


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


def leave(w, name):
    """Ends what a command that was broken off still plays here, and lets the next one have the servers."""
    for stage in (Stage(w, number) for number in range(1, MOST + 1)):
        if stage.read().get("author") == name and (stage.place.folder / "stage.json").exists():
            w.stop_unit(f"{stage.place.unit}_command")
            with lock(w, stage) as free:
                if free and not stage.fresh():
                    stage.give_back()


def not_ours(place):
    """Edits of what the servers here, React's page or the player are made of."""
    return [path for path in json.loads((place.folder / "changes.json").read_text()) if path.startswith(tuple(part if "." in part else f"{part}/" for part in PARTS))]


def free_memory():
    return int(re.search(r"^MemAvailable:\s+(\d+)", Path("/proc/meminfo").read_text(), re.M)[1]) / 2**20


class Plays:
    """The plays of one pair, one step in one app each. Its servers take them from here, and those of the edit wait for its page."""
    def __init__(self, w, place, tip, scenario, options, wanted, page, most, again=False):  # `options` gives those of a step.
        self.most, self.again = most, again
        self.w, self.place, self.tip, self.scenario, self.options, self.page = w, place, tip, scenario, options, page
        self.left, self.change, self.code, self.said, self.tries, self.took = list(wanted), threading.Condition(), None, "", {}, []

    def folder(self, step, side):
        return self.place.folder / "plays" / hashlib.sha256(step.encode()).hexdigest()[:16] / side

    def tell(self, page=False, code=None):
        with self.change:
            self.page, self.code = self.page or page, self.code if code is None else code
            self.change.notify_all()

    def take(self):
        with self.change:
            while self.left and self.code is None:
                for one in self.left:
                    if self.page or one[1] != "nsh":
                        self.left.remove(one)
                        return one
                self.change.wait(1)
        return None

    def back(self, one, code=None):
        """A server that went away says nothing about the edit, so the step plays once more on another."""
        with self.change:
            self.left.insert(0, one)
            self.tries[one] = self.tries.get(one, 0) + 1
            if code is not None and self.tries[one] > 2:
                self.code = code
            self.change.notify_all()

    def lane(self, number):
        with contextlib.suppress(SystemExit):  # No server is free. The others play, or the pair starts its own.
            with borrowed(self.w, self.tip, MOST - SPARE, 0 if number else 20, lambda: free_memory() > ROOM) as stage:
                while one := self.take():
                    ready = time.time() + 60
                    while not stage.fresh():
                        if time.time() > ready or not stage.runs():
                            self.back(one)
                            return
                        time.sleep(0.05)
                    if not self.play(stage, *one):
                        return

    def play(self, stage, step, side):
        began, folder, log = time.time(), self.folder(step, side), stage.place.folder / "play.log"
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True)
        kept = answer_of(self.w, self.tip, self.scenario, step, self.options(step))
        with log.open("wb") as output:
            code = stage.play(self.place.folder / "site" if side == "nsh" else None, self.scenario, ["--only", step, *self.options(step), "--record"], [side], folder, output, tip=self.tip)
        if not (folder / f"{side}.json").exists() or code not in (0, 11) or code and not stage.runs():
            self.said = log.read_text(errors="replace")[-4000:]
            self.back((step, side), code or 11)
            return False
        # The day of the apps' clock or the player may have changed meanwhile.
        if side == "react" and not code and kept == answer_of(self.w, self.tip, self.scenario, step, self.options(step)):
            keep_answer(self.w, kept, folder, self.again)
        self.took.append((round(time.time() - began), side, step))
        return True

    def run(self, meanwhile=None):
        """Whether every play has its answer. `meanwhile` makes the page."""
        lanes = [threading.Thread(target=self.lane, args=(number,)) for number in range(min(self.most, len(self.left)))]
        for lane in lanes:
            lane.start()
        try:
            if meanwhile:
                meanwhile()
            self.tell(page=True)
        except BaseException:
            self.tell(code=11)
            raise
        finally:
            for lane in lanes:
                lane.join()
        return not self.left and self.code is None

    def together(self, steps, sides):
        """What each app answered to all steps, the way one play of the whole file would have left it."""
        whole = self.place.folder / "answers"
        shutil.rmtree(whole, ignore_errors=True)
        for side in sides:
            (whole / side).mkdir(parents=True)
            heard = {}
            for step in steps:
                heard |= json.loads((self.folder(step, side) / f"{side}.json").read_text())
                shutil.copytree(self.folder(step, side) / side, whole / side, dirs_exist_ok=True)
            self.w.build.write(whole / f"{side}.json", json.dumps(heard))
        return whole


def answer_of(w, tip, scenario, step, options):
    return w.ROOT / "react-answers" / answer_key(w, tip, scenario, ["--only", step, *options])


def keep_answer(w, kept, folder, newer=False):
    """`newer` after a difference: the kept answer may be the odd one, and everybody would compare with it for days."""
    with w.build.locked(kept.with_name(f".{kept.name}.lock")):
        if newer or not (kept / "react.json").exists():
            shutil.rmtree(part := kept.with_name(f".{kept.name}.part"), ignore_errors=True)
            shutil.copytree(folder, part)
            if kept.exists():  # A `loop try` may be reading it. `tend` deletes it.
                kept.rename(kept.with_name(f".{kept.name}.{time.time_ns()}"))
            part.rename(kept)


def steps_of(w, place, tip, scenario, arguments):
    """The steps that these arguments mean and whether each is a phone's, or the code of the player that did not take them."""
    known = w.ROOT / "react-answers" / f"{answer_key(w, tip, scenario, ['--names', *arguments])}-names/names.json"
    if known.exists():
        os.utime(known.parent)
        return json.loads(known.read_text())
    listed = place.folder / "names.log"
    with listed.open("wb") as output:
        code = place.run(f"node {w.KIT}/play.mjs {w.shlex.join([str(scenario), *arguments, '--names'])}", stdout=output)
    if code:
        return code
    known.parent.mkdir(parents=True, exist_ok=True)
    names = json.loads(listed.read_text().splitlines()[-1])
    w.build.write(known, json.dumps(names))
    return names


def lanes(w):
    """How many servers one pair plays on. A number in nsh-slots/pair-lanes changes it at once, and 0 or no such file brings back
    the pair on servers of its own."""
    try:
        return int((w.build.SLOTS / "pair-lanes").read_text())
    except (OSError, ValueError):
        return 0


def compare(w, place, arguments, settle=False, most=LANES):
    """`loop pair` on the servers that are up: the steps play at the same time, and React's kept answers count. The answers then go
    through the player's own comparison, so the receipt is the one of a pair on servers of its own. None: this pair needs those."""
    global author
    file, *rest = arguments
    at = rest.index("--receipt") if "--receipt" in rest else len(rest)
    options = rest[:at] + rest[at + 2:]
    # An unlanded kit may not write where the servers and answers of everybody are.
    if most < 1 or w.OWN or place.name.startswith("replay_") or place.read().get("shell") or not_ours(place) or {"--sides", "--before", "--held", "--profile"} & set(options):
        return None
    began, tip, scenario, author = time.time(), place.read()["tip"], (place.folder / "scenario" / file).resolve(), place.name
    steps = steps_of(w, place, tip, scenario, options)
    if isinstance(steps, int):
        return steps
    touch = dict(steps)
    steps = list(touch)
    # `--only` splits at a comma. And a scenario that leaves a file for the other app needs both on one server.
    if any("," in step for step in steps) or any(re.search(rb"\b(LOOP_)?WORK\b", text) for text in files_of(scenario).values()):
        return None
    theme = options[(at := options.index("--theme")):at + 2] if "--theme" in options else []

    def of(step):
        return [*theme, *(["--mouse"] if touch[step] and not all(touch.values()) else [])]
    shutil.rmtree(place.folder / "plays", ignore_errors=True)
    wanted, kept = [], 0
    stale = place.read().get("shown") != place.read()["tree"] or place.read().get("fast")
    plays = Plays(w, place, tip, scenario, of, [], not stale, most)
    for step in steps:
        answer = answer_of(w, tip, scenario, step, of(step))
        with w.build.locked(answer.with_name(f".{answer.name}.lock")):
            if found := (answer / "react.json").exists():
                os.utime(answer)
                shutil.copytree(answer, plays.folder(step, "react"))
        kept += found
        if not found:
            wanted.append((step, "react"))
    plays.left = wanted + [(step, "nsh") for step in steps]
    bundled = []

    def page():
        if stale:
            place.at_once = not compiles
            w.show(place, pages=False, proof=True)
        bundled.append(time.time() - began)
    # Cargo needs more memory than the servers leave, and takes minutes in which others can use them.
    compiles = stale and (w.rust_waits(place) or w.rust_of(place) != w.tip_rust(place))
    try:
        if compiles:
            page()
            plays.page = True
        done = plays.run(None if compiles else page)
    except SystemExit as error:
        if error.code != 1:
            raise
        return w.UNBUILT
    finally:
        place.at_once = False
    if not done:
        print(f"The shared servers did not play every step, so this pair starts its own.{chr(10) if plays.said else ''}{plays.said}", flush=True)
        return None
    w.build.write(place.folder / "compared", place.read()["tree"])
    played = time.time()

    def verdict(steps, sides, words):
        return place.run(f"node {w.KIT}/play.mjs {w.shlex.join([str(scenario), *words, '--verdict', '--answers', str(plays.together(steps, sides)), '--sides', ','.join(sides)])}", limits=w.timed(place))
    code = verdict(steps, ["react", "nsh"], rest)
    print(f"{time.time() - began:.0f}s on the server: page after {bundled[0]:.0f}, {len(plays.took)} plays until {played - began:.0f} (longest {max(plays.took)[0]}), {kept} of {len(steps)} answers of React were kept", flush=True)
    if code not in (0, 10, 11, w.KILLED):
        return None
    if code == 10 and settle:
        code = settled(w, place, plays, scenario, theme, verdict)
    return code


def settled(w, place, plays, scenario, theme, verdict):
    """Plays only the steps that differ once more, in React, with the edit and on the branch without it. That tells chance and what the
    branch shows too from what the edit does."""
    out, first = place.folder / "out" / scenario.stem, place.folder / "out/first"
    proof = json.loads((out / "pair.json").read_text())
    steps = [step for step in proof["scenarios"] if any(row[0] == step for row in proof["differences"]) or any(row[0] == step and row[4] != "same" for row in proof["motion"])]
    print(f"\nOnly what differs plays once more, with the branch beside it: {', '.join(steps)}", flush=True)
    sides = ["react", "nsh", "tip"]
    again = Plays(w, place, plays.tip, scenario, plays.options, [(step, side) for step in steps for side in sides], True, plays.most, True)
    if not again.run():
        return 10  # `land finish` then plays the whole pair with the branch.
    shutil.rmtree(first, ignore_errors=True)
    out.rename(first)
    code = verdict(steps, sides, ["--only", ",".join(steps), *theme])
    made = json.loads((out / "pair.json").read_text()) if code in (0, 10) else None
    for path in first.iterdir():
        if made is None or not (out / path.name).exists():
            path.replace(out / path.name)
    shutil.rmtree(first)
    if code not in (0, 10, 11):
        return code
    if made is None:
        # A step can fail on the branch alone, such as a click on what this change adds.
        proof["alone"] = True
        (out / "broke.json").unlink(missing_ok=True)
    else:
        for key in ("differences", "motion"):
            proof[key] = [row for row in proof[key] if row[0] not in steps] + made[key]
        proof |= {"differs": made["differs"], "again": steps, "sides": sides if made["differs"] else ["react", "nsh"]}
        proof["motion"] = [row for row in proof["motion"] if row[3] in proof["sides"]]
    w.build.write(out / "pair.json", json.dumps(proof))
    return 10 if proof["differs"] else 0


def attempt(w, place, arguments):
    global author
    author = place.name
    shutil.rmtree(place.folder / "out/try", ignore_errors=True)
    file, *options = arguments
    if other := not_ours(place):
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
