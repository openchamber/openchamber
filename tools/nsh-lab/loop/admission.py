"""Lets the big commands of everybody in while the machine really has room for them.

Room is what the running commands leave of the memory and the processors right now, less what they will still take. How much
a command takes is learned from the last ones of its kind and from its own copy. A command that fits passes one that does not
fit yet; only after five minutes, 15 for short commands or one for a new base, room is kept for the one that waits. Every machine decides for itself.

`python3 -B admission.py [HOURS]` prints how long commands waited here."""

import atexit
import bisect
import collections
import contextlib
import fcntl
import json
import os
from pathlib import Path
import sys
import threading
import time

# Until a kind has a history: GiB at its peak, processors on average, seconds until the peak. Measured on BB on 23 December.
USUAL = dict(pair=(2.8, 2, 60), probe=(3, 2, 60), recapture=(2.5, 2, 120), rust=(5, 2, 300), bundle=(1.5, 2, 20), types=(3, 4, 30), types_ui=(6, 2, 60), gate=(4, 3, 40),
             test=(1.5, 1.5, 60), pages=(0.8, 1, 30), record=(8, 4, 600), tip=(4, 4, 30), seal=(8, 12, 300), release=(6, 8, 300), spec=(5, 4, 120))
KNOWN, ENOUGH = 60, 5
# GiB that a place reserves at least. The queue compiles crates of the whole engine a few times a day, so KNOWN runs of its kind are over in
# hours, and one that failed early took little.
LEAST = {"warm-engine": 7, "spec": 4}
# The same for a size of a kind. The engine for the page and for the tests at once took 6.9 in the queue, and runs from before it went side by
# side say less.
ENGINE_AT_ONCE = 5
LEAST_OF_SIZE = {("rust", ENGINE_AT_ONCE): 7, ("rust", 6): 5}
# GiB that all pairs reserve together: about nine. Without this they could keep compiles and tests out. One that waits for it holds nobody
# else up. A number in nsh-slots/pair-memory changes it at once.
PAIRS = 24
# Seconds in which others may pass one that does not fit. With a minute, on 24 December, commands of 3 GiB stood behind a compiler
# of 6 while half of the memory was free. Not without end: one after another they could keep it out.
PATIENCE = 300
# For a base or a landing that compiles. On 26 December each stood first for all of PATIENCE while others took what became free, and the branch ran five
# landings ahead of the base. From then on nobody else starts: its 8.5 GiB were together 23 and 44 s later. Not for a compile before its author submits.
SEAL_PATIENCE = 60
# A command that usually takes at most QUICK seconds may still pass until PATIENT. On 25 December a test run of 7 GiB stood first for 17
# minutes, because it never fitted, and 25 others stood behind it for 14 at the median, most of them pairs, types and single tests.
QUICK, PATIENT = 90, 900
# Long ones stand behind the short ones: an author's command and a replay for this long, records, clean-base runs in the background and
# tickets of older kits for PATIENT. The time counts from the command's first request. With PATIENT for all, on 25 December, compiles of
# the engine's Rust, which take 100 s, waited for 11 minutes at the median and made up 45% of all waiting, short commands 10 seconds each.
# Replays had PATIENT until that evening: each stood for all of its 15 minutes, 904 s at the median, and the oldest was 52 minutes behind.
YIELD = 240
# Ends of the parts of a command's curve, in seconds since its start.
PARTS = 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 420, 600, 900, 1200
# What a running command may still take counts in full for its first seconds. After that room is kept only for the one that may take
# most, and pauses are for the rest. On 26 December a part was kept for all of them, up to 5 GiB, and 3 more for the next short one: with
# nine or more in line for memory, the machine had 19 GiB available at the median of ten looks.
YOUNG = 20
# GiB that a command reserves at most. One that once took all the memory must still start again.
MOST = 8.5
# The speculative compile only learns from its own runs. One that took much would ask for so much that no later one starts and corrects it.
MOST_SPECULATIVE = 6.5
# A run of more than 10 test files starts with this many GiB and pages bundled at once, and gets more of both while nobody waits. Most of
# its peak is bundlers, and it is over sooner with a few of them than after a wait: on 25 December such runs reserved 4.3 to 7.9 GiB, took 3.9
# at the median and waited up to 15 minutes.
STEADY, BUNDLES, MOST_BUNDLES, BUNDLE = 3, 2, 4, 1
# Under TIGHT GiB the newest command pauses, and one more for each STEP below that. On 24 December memory rose by 1.5 GiB in a second
# at most. A pause gives nothing back, but the others end meanwhile, and Linux need not choose whom to kill. The oldest goes on
# once EASY is free, one every GAP seconds, and any after LONG: it may hold what a running one waits for. Under LAST the newest
# that pauses is stopped, which does give memory back.
TIGHT, STEP, EASY, LAST, GAP, LONG = 4, 0.3, 6, 1, 5, 120
# These watch the clock, so they pause after all others, and a failure after a pause is no result.
BY_THE_CLOCK = "pair", "probe", "recapture", "test"
# Open pages do nothing. A test record would keep a failure that only the pause made.
NEVER = "pages", "record"
# The processors of a command that has just started are not in the measured load yet.
FRESH = 15
# A new tip goes before all others: until it is there, everybody works on an old one. A replay of a landed pair and a record let
# others pass, but not for ever. Workers of an older kit stand in the same line for a while, so a number never gets another meaning.
TIP, ORDINARY, REPLAY, RECORD = -1, 0, 0.5, 1
# Seconds after which these no longer let everybody pass. Later records wait for a record, and a replay may have to take a landing back.
OVERDUE = {REPLAY: 60, RECORD: 1200}


def share(values, part):
    values = sorted(values)
    return values[min(len(values) - 1, int(len(values) * part))]


def ticks():
    """Busy and all time of the processors since the start of the machine."""
    spent = [int(part) for part in Path("/proc/stat").read_text().split("\n", 1)[0].split()[1:9]]
    return sum(spent) - spent[3] - spent[4], sum(spent)


def holds_me(unit):
    """A new base is made in the unit that this very process runs in. Such a one could never let itself go on."""
    with contextlib.suppress(FileNotFoundError):
        return f"/{unit}.service" in Path("/proc/self/cgroup").read_text()
    return False


def limited(row):
    """Whether this one counts under PAIRS."""
    return row.get("kind") == "pair"


class Line:
    def __init__(self, build, left, held, used, freeze, stop):
        """`left` in GiB, `held` the GiB of a unit, `used` its processor seconds.
        `freeze` holds a unit where it is, or lets it go on. `stop` ends units."""
        self.freeze, self.stop = freeze, stop
        self.build, self.left, self.held, self.used = build, left, held, used
        self.reserved, self.waiting, self.history = build.SLOTS / "memory-reserved", build.LINE / "room", build.SLOTS / "used"
        self.live, self.load, self.log = build.SLOTS / "memory-live", build.SLOTS / "load.json", build.SLOTS / "waits.jsonl"

    def locked(self):
        return self.build.locked(self.build.SLOTS / "room.lock")

    def past(self, kind):
        with contextlib.suppress(OSError, ValueError):
            return json.loads((self.history / f"{kind}.json").read_text())
        return []

    def usual(self, kind, name, size=None):
        """GiB, processors and seconds to the peak that this command will probably take. An earlier run in the same copy counts
        most, but never for less than half of the others took: the next one may do more. One of the same `size` tells more: a pair
        with as many sides, a test run with as few files."""
        past = self.past(kind)
        def sized(row):  # A kit of before 24 December wrote the sides of a pair, or nothing.
            return row.get("size", row.get("sides")) or 0
        # Its own runs count whatever their size, unless they were larger.
        own = [row["peak"] for row in past if row["place"] == name and not (size and sized(row) > size)][-3:]
        rows = [row for row in past if not row.get("stood")]
        alike = [row for row in rows if size and sized(row) == size]
        rows = alike if len(alike) >= ENOUGH else rows
        peaks = sorted(row["peak"] for row in rows)
        if rows is alike and len(rows) <= 10:
            # Nine tenths of so few is all of them. One test run took 9 GiB, and all large ones then waited for as much.
            peaks.pop()
        least = max(LEAST.get(name, 0), LEAST_OF_SIZE.get((kind, size), 0))
        if len(rows) < ENOUGH:
            peak, *rest = USUAL[kind]
            return max(peak, least), *rest
        peak = max(least, *own, share(peaks, 0.5 if own else 0.9))
        # Never more than half of the processors, or a kind that once had the machine for itself waits until it is empty.
        return min(peak, MOST_SPECULATIVE if kind == "spec" else MOST), min(share([row["cores"] for row in rows], 0.5), os.cpu_count() / 2), share([row["at"] for row in rows], 0.9)

    def quick(self, kind, size=None):
        """None if too few of them are known."""
        seconds = [row["seconds"] for row in self.past(kind) if "seconds" in row and row.get("size") == size]
        return share(seconds, 0.5) <= QUICK if len(seconds) >= ENOUGH else None

    def running(self):
        """What the commands that were let in told about themselves. A file without a lock was left by a killed one."""
        rows = []
        for path in self.reserved.glob("[!.]*"):
            with contextlib.suppress(FileNotFoundError), path.open() as file:
                try:
                    fcntl.flock(file, fcntl.LOCK_SH | fcntl.LOCK_NB)
                except BlockingIOError:
                    rows.append({"using": 0, **json.loads(file.read()), **self.measured(path.name)})
                else:
                    # Killed during a pause it left its units standing, and nobody else would let them go on.
                    with contextlib.suppress(ValueError, KeyError):
                        self.go_on(json.loads(file.read())["units"])
                    path.unlink(missing_ok=True)
                    (self.live / path.name).unlink(missing_ok=True)
        return rows

    def go_on(self, units):
        for unit in units:
            self.freeze(unit, False)

    def paused(self, name, row):
        """Whether this command stands still for the next second. Everybody asks for themselves and finds the same answer."""
        was, now = "paused" in row, time.time()
        if not row["pauses"] or not was and self.left() >= TIGHT:
            return False
        with self.locked():
            left, rows = self.left(), self.running()
            going = [other for other in rows if "paused" not in other and other.get("kind") != "pages"]
            # Kits from before this one tell nothing about pauses.
            may = sorted((other for other in rows if other.get("pauses")), key=lambda other: (other["kind"] in BY_THE_CLOCK, -other["since"]))
            still = [other for other in may if "paused" in other]
            def mine(some):
                return bool(some) and (some[0]["place"], some[0]["since"]) == (row["place"], row["since"])
            newer = next((number for number in range(len(may)) if mine(may[number:])), len(may) + TIGHT / STEP)
            if was:
                lately = any(now - other.get("resumed", 0) < GAP for other in going)
                if not going or not lately and (now - row["paused"] > LONG or left >= EASY and mine(still[-1:])):
                    del row["paused"]
                    row["resumed"] = now
                elif left < LAST and mine(still):
                    row["stopped"] = True  # The next one waits until this one is gone and its memory back.
            elif len(going) > 1 and now - row.get("resumed", 0) >= GAP and left < TIGHT - STEP * newer:
                row["paused"] = now
            if was != ("paused" in row) or "stopped" in row:
                self.tell(name, row)
                with contextlib.suppress(OSError), self.log.with_name("pauses.jsonl").open("a") as log:
                    log.write(json.dumps(dict(t=round(now, 1), kind=row["kind"], place=row["place"], now="stopped" if "stopped" in row else "goes on" if was else "paused",
                                              left=round(left, 2), going=len(going), still=len(still))) + "\n")
        return "paused" in row

    def no_result(self, place, failed=True, cut=False):
        """Why the end of this command says nothing about the edit, if so. systemd reports success for one that was stopped,
        and a failure for one that a pause met at its very end: that one is `cut`, without a note of how it ended."""
        row = (getattr(place, "reserved", None) or (0, 0, {}))[2]
        if "stopped" in row:
            return "the lab stopped this command, the newest one"
        if failed and row.get("stood") and (cut or row["kind"] in BY_THE_CLOCK):
            return "this command stood still for a while and may have missed a time limit"

    def tell(self, name, row):
        with contextlib.suppress(OSError):  # A full disk must not end the measuring.
            self.build.write(self.live / name, json.dumps({"peak": round(row["peak"], 2), "using": round(row["using"], 2),
                                                           **{key: row[key] for key in ("pauses", "paused", "resumed", "grew", "past") if key in row},
                                                           **({"need": row["need"], "bundles": row["bundles"]} if row.get("grows") else {})}))

    def measured(self, name):
        with contextlib.suppress(FileNotFoundError):
            return json.loads((self.live / name).read_text())
        return {}

    def still_to_come(self, rows):
        """GiB. Those that started in one moment also peak in one, so they count in full. Of the others only the one that may take most."""
        now, later = 0, [0]
        for row in rows:
            left = max(0, row["need"] - sum(map(self.held, row["units"])))
            if "past" in row:
                left /= 4
            # One that stood still, or was just given more, has all of its growth before it.
            if "paused" in row or time.time() - max(row.get("since", time.time()), row.get("resumed", 0), row.get("grew", 0)) < YOUNG:
                now += left
            else:
                later.append(left)
        return now + max(later)

    def busy(self):
        """Processors in use over the last seconds, whoever uses them."""
        try:
            now, last = [time.time(), *ticks()], {}
            with contextlib.suppress(OSError, ValueError):
                last = json.loads(self.load.read_text())
            old = last.get("at")
            if old and now[0] - old[0] < 3 and "busy" in last:
                return last["busy"]
            if not old or not 0 <= now[0] - old[0] < 15 or now[2] == old[2]:
                old = now
                time.sleep(0.5)
                now = [time.time(), *ticks()]
            busy = os.cpu_count() * (now[1] - old[1]) / max(1, now[2] - old[2])
            self.build.write(self.load, json.dumps(dict(at=now, busy=busy)))
            return busy
        except FileNotFoundError:  # Not Linux: only tests run there.
            return 0

    def room(self):
        """GiB, processors and how many commands run. A record gives its processors up to everybody, so they count as free."""
        rows = self.running()
        fresh = sum(max(0, row["cores"] - row["using"]) for row in rows if "cores" in row and time.time() - row["since"] < FRESH)
        background = sum(row["using"] for row in rows if row.get("kind") == "record")
        # One that stands still goes on at EASY, so nobody takes that from it.
        spare = EASY if any("paused" in row for row in rows) else TIGHT
        return [self.left() - self.still_to_come(rows) - spare, os.cpu_count() - self.busy() - fresh + background, len(rows), self.for_pairs(rows)]

    def for_pairs(self, rows):
        """GiB that pairs may still reserve."""
        return self.pairs() - sum(row.get("need", 0) for row in rows if limited(row))

    def pairs(self):
        with contextlib.suppress(FileNotFoundError, ValueError):
            return float((self.build.SLOTS / "pair-memory").read_text())
        return PAIRS

    def in_need(self):
        """Who waits for memory or processors: the tickets without pairs that wait for other pairs. Giving something up does not help those."""
        pairs, found = self.for_pairs(self.running()), []
        for name, row in self.tickets():
            if limited(row) and row["need"] > pairs:
                pairs = 0 if row["rank"] == ORDINARY else pairs
            else:
                found.append((name, row))
        return found

    def tickets(self):
        """In the order of their turns."""
        found = []
        for path in self.waiting.glob("[!.]*"):
            with contextlib.suppress(FileNotFoundError), path.open() as file:
                try:
                    fcntl.flock(file, fcntl.LOCK_SH | fcntl.LOCK_NB)
                except BlockingIOError:
                    found.append((path.name, json.loads(file.read())))
                else:
                    path.unlink(missing_ok=True)
        def order(ticket):
            name, row = ticket
            late = time.time() - row["since"] > OVERDUE.get(row["rank"], float("inf"))
            rank = ORDINARY if late else row["rank"]
            # Short ones of authors go first. A long one that has waited for its `yields` stands before those that came later. They may
            # still pass it until PATIENT if it does not fit.
            return rank, rank == ORDINARY and not row.get("quick") and time.time() - row["since"] <= row.get("yields", PATIENT), row["since"], name
        return sorted(found, key=order)

    def turn(self, room, ahead, mine):
        """Whether `mine` starts now. Those ahead that fit are about to start. Everybody finds the same answer."""
        (gib, cores, running, *pairs), stand, now = room, [], time.time()
        pairs = pairs[0] if pairs else float("inf")
        for row in [*ahead, mine]:
            if limited(row) and row["need"] > pairs:
                # The next pair does not pass an author's, everybody else does.
                starts, pairs = False, 0 if row["rank"] == ORDINARY else pairs
                continue
            # Nobody passes a new tip that compiles nothing: it takes half a minute, and everybody works on an old one until then.
            # A new base that compiles keeps everybody on an old one as well, so nobody passes it for longer. Only the quick kind does.
            first = [other for other in stand if other.get("kind") == "tip"
                     or now - other["since"] > (
                         PATIENCE if other.get("early") or other.get("kind") == "seal" and row.get("kind") == "tip" else
                         SEAL_PATIENCE if other.get("kind") == "seal" else PATIENT if row.get("quick") else PATIENCE)]
            memory, processors = gib - sum(other["need"] for other in first), cores - sum(other["cores"] for other in first)
            # Alone it needs nothing left over for others: open pages can hold the rest for hours. A few always run, whoever keeps the
            # machine busy.
            starts = not running and memory + TIGHT >= row["need"] or memory >= row["need"] and (
                processors >= row["cores"] or running < max(2, os.cpu_count() // 8))
            if starts:
                gib, cores, running = gib - row["need"], cores - row["cores"], running + 1
                pairs -= row["need"] if limited(row) else 0
            else:
                stand.append(row)
        return starts

    def row(self, kind, name="", since=None, size=None):
        rank = ORDINARY
        if kind == "test" and name.startswith("record_"):
            kind, rank = "record", RECORD
        elif name.startswith("replay_"):
            rank = REPLAY
        elif kind == "release":  # Nobody waits for it.
            rank = RECORD
        elif kind in ("tip", "seal"):
            rank = TIP
        quick = rank == ORDINARY and self.quick(kind, size)
        need, cores, settles = self.usual(kind, name, size)  # Only older kits read `settles`.
        return dict(kind=kind, place=name, rank=rank, need=need, cores=cores, settles=settles, since=since or time.time(), size=size, quick=quick,
                    yields=YIELD if rank in (ORDINARY, REPLAY) else PATIENT)

    def enter(self, kind, place, units, disk=0, enough=lambda: True):
        """Waits for room and takes it until this process ends or asks for something else. Not when the `disk` GiB it was let in
        for are no longer `enough`: then it gives its turn up and returns False."""
        # Its last step is over. Commands that kept their part while they wait here could all wait for each other.
        self.leave(place)
        # A pair waits for its bundle and then for its apps. It keeps its turn, or it would go through the whole line twice.
        place.since = getattr(place, "since", None) or time.time()
        over = False  # Whether only other pairs hold it up.
        mine, waiting, looks = self.row(kind, place.name, place.since, getattr(place, "size", {}).get(kind)), self.build.Waiting(), []
        if kind == "test" and getattr(place, "grows", False):
            # One that a pause met in this copy took more than it was promised, and its next try would again.
            steady = max([STEADY, *(min(row["peak"], MOST) for row in self.past(kind) if row["place"] == place.name and row.get("stood"))])
            mine.update(grows=True, bundles=BUNDLES, need=steady, steady=steady)
        if getattr(place, "early", False):
            mine["early"] = True
        if getattr(place, "background", False):
            mine.update(quick=False, yields=PATIENT)
        name = f"{mine['rank']}-{place.since:017.3f}-{os.getpid()}"
        self.waiting.mkdir(parents=True, exist_ok=True)
        ticket, part = self.waiting / name, self.waiting / f".{name}"
        with part.open("w") as own:
            # Locked before anybody can see it: an unlocked one counts as left behind.
            fcntl.flock(own, fcntl.LOCK_EX)
            own.write(json.dumps(mine))
            own.flush()
            part.rename(ticket)
            try:
                while True:
                    with self.locked():
                        room, tickets = self.room(), self.tickets()
                        ahead = [row for _, row in tickets[:[other for other, _ in tickets].index(name)]]
                        if self.turn(room, ahead, mine):
                            if not enough():
                                return False
                            self.reserve(place, {**mine, "disk": disk}, units)
                            ticket.unlink(missing_ok=True)
                            self.note(mine, waiting.began, len(tickets), looks, over=over)
                            return True
                        over = kind == "pair" and name not in dict(self.in_need())
                        looks.append((1 - self.busy() / os.cpu_count(), room[0] < mine["need"], room[1] < mine["cores"]))
                    waiting.say(f"for other comparisons, which all together may reserve {self.pairs():.0f} GiB" if over else "for memory and processors", lambda: f"number {len(ahead) + 1} of {len(tickets)}; this needs {mine['need']:.1f} GiB and {mine['cores']:.1f} "
                                + (f"processors, and {max(0, room[3]):.1f} GiB are left for comparisons" if over else
                                   f"processors, and {max(0, room[0]):.1f} and {max(0, room[1]):.1f} are free. An open page that you no longer need takes memory until loop close"))
                    time.sleep(1 + len(ahead) / 20)
            finally:
                ticket.unlink(missing_ok=True)

    def has_room(self, kind, name):
        """Whether memory for this is free now and nobody waits for any. For what may only use what is left over."""
        with self.locked():
            return not self.in_need() and self.room()[0] >= self.row(kind, name)["need"]

    def enter_if_free(self, kind, place, units, disk=0):
        """Never waits. False when there is no room now."""
        mine = self.row(kind, place.name)
        with self.locked():
            if self.in_need() or self.room()[0] < mine["need"]:
                return False
            self.reserve(place, {**mine, "disk": disk}, units)
        return True

    def note(self, mine, began, waiting, looks, over=False):
        """What stands here proves that the line works, or that it does not."""
        waited, memory = time.time() - began, sum(short for _, short, _ in looks)
        turn = sum(not short and not slow for _, short, slow in looks)
        idle = sum(idle for idle, *_ in looks) / max(1, len(looks))
        if waited >= 2:
            print(f"Started after {waited:.0f}s of waiting, {100 * memory / max(1, len(looks)):.0f}% of it for memory and the rest for processors or a turn", flush=True)
        with contextlib.suppress(FileNotFoundError):
            if self.log.stat().st_size > 5e6:
                self.log.replace(self.log.with_name("waits-old.jsonl"))
        with self.log.open("a") as log:
            log.write(json.dumps(dict(t=round(time.time(), 1), kind=mine["kind"], place=mine["place"], waited=round(waited, 1), memory=round(memory / max(1, len(looks)), 2), turn=round(turn / max(1, len(looks)), 2), line=waiting, idle=round(idle, 2), size=mine["size"], need=round(mine["need"], 2), **({"pairs": True} if over else {}))) + "\n")

    def reserve(self, place, mine, units):
        self.reserved.mkdir(parents=True, exist_ok=True)
        path = self.reserved / f"{os.getpid()}-{place.name}"
        part = path.with_name(f".{path.name}")
        # The measurements are in a file of their own, replaced as a whole: this one has to stay the same file for its lock.
        row = {**mine, "units": units, "since": time.time()}
        held = part.open("w")
        fcntl.flock(held, fcntl.LOCK_EX)
        held.write(json.dumps(row))
        held.flush()
        self.live.mkdir(exist_ok=True)
        (self.live / path.name).unlink(missing_ok=True)
        part.replace(path)
        row.update(peak=0, using=0, pauses=row["kind"] not in NEVER and not any(map(holds_me, units)))
        over = threading.Event()
        thread = threading.Thread(target=self.watch, args=(self.live / path.name, row, over), daemon=True)
        place.reserved = held, path, row, over, thread
        if row.get("grows"):
            self.tell(path.name, row)
        thread.start()
        atexit.register(self.leave, place)

    def watch(self, path, row, over):
        """Measures the command while it runs."""
        def spent():
            return time.monotonic(), sum(map(self.used, row["units"]))
        first, held = spent(), False
        last = first
        while not over.wait(1):
            now = spent()
            # A unit that ended takes its count along.
            row["using"] = max(0, now[1] - last[1]) / (now[0] - last[0])
            row["total"] = row.get("total", 0) + max(0, now[1] - last[1])
            row["seconds"], last = now[0] - first[0], now
            memory = sum(map(self.held, row["units"]))
            if memory > row["peak"] * 1.1:
                row["at"] = row["seconds"]
            row["peak"] = max(row["peak"], memory)
            part = bisect.bisect(PARTS, row["seconds"])
            curve = row.setdefault("curve", [])
            curve += [0] * (part + 1 - len(curve))
            curve[part] = max(curve[part], memory)
            if row.get("grows"):
                with contextlib.suppress(OSError):
                    self.bundles(path.name, row)
            self.tell(path.name, row)
            still = False
            with contextlib.suppress(OSError):
                still = "stopped" in row or self.paused(path.name, row)
            if "stopped" in row:
                with contextlib.suppress(OSError):  # Without memory for one more process it is tried again in a second.
                    self.stop(*row["units"])
            elif still:
                for unit in row["units"]:  # Every second, for those that started since.
                    self.freeze(unit, True)
            elif held:
                self.go_on(row["units"])
            if still != held:
                with contextlib.suppress(OSError):  # Nobody may read it any more.
                    print("The machine has almost no memory left, so this command stands still until others end" if still else "This command goes on", file=sys.stderr, flush=True)
            held = still
            row["stood"] = row.get("stood", False) or still
            row["still"] = row.get("still", 0) + still

    def bundles(self, name, row):
        """How many pages a run that `grows` may bundle at once. More of them belong to its reservation. That changes under the lock of the
        line, so no two commands take the same room. Once somebody waits it ends the extra ones and starts no more."""
        with self.locked():
            waits = any(other["rank"] <= ORDINARY or time.time() - other["since"] > OVERDUE.get(other["rank"], float("inf")) for _, other in self.in_need())
            free = self.room()[0]
            more = row["bundles"] - BUNDLES
            if waits or free < 0:
                more = 0
            elif more < MOST_BUNDLES - BUNDLES and free >= BUNDLE:
                more += 1
                row["grew"] = time.time()
            row.update(bundles=BUNDLES + more, need=row["steady"] + more * BUNDLE)
            self.tell(name, row)

    def past_peak(self, place):
        """The command says that its large steps are behind it. From now on little is held back for it."""
        if reserved := getattr(place, "reserved", None):
            reserved[2]["past"] = True

    def leave(self, place):
        if not (reserved := getattr(place, "reserved", None)):
            return
        place.reserved = None
        atexit.unregister(self.leave)
        held, path, row, over, thread = reserved
        over.set()
        thread.join(5)
        if row.get("stood"):
            self.go_on(row["units"])
        # A pause is no part of a curve. But a command that took more than it was promised can have caused the pause, and the next one in
        # the same copy needs more: on 24 December test runs of 12 and 13 GiB had 5. Others don't pay for it: usual() leaves it out for them. A profile is no example for pairs that would reserve by it.
        if row["peak"] and row.get("seconds", 0) >= 2 and (not row.get("stood") or row["peak"] > row["need"]) and not (row["kind"] == "pair" and getattr(place, "no_example", False)):
            self.history.mkdir(parents=True, exist_ok=True)
            with self.locked():
                rows = self.past(row["kind"])[1 - KNOWN:]
                self.build.write(self.history / f"{row['kind']}.json", json.dumps([*rows, dict(
                    place=row["place"], peak=round(row["peak"], 2), at=round(row.get("at", 0)), cores=round(row["total"] / max(1, row["seconds"] - row.get("still", 0)), 2), size=row["size"], **({"stood": True} if row.get("stood") else {}),
                    need=round(row["need"], 2), seconds=round(row["seconds"]), curve=[] if row.get("stood") else [round(most, 2) for most in row["curve"]],  # The most in each of PARTS.
                    **({"sides": row["size"]} if row["kind"] == "pair" else {}))]))  # Kits of 24 December read this name.
        path.unlink(missing_ok=True)
        (self.live / path.name).unlink(missing_ok=True)
        held.close()


def main(hours):
    slots = Path(__file__).resolve().parents[2] / "nsh-slots"
    text = "".join(path.read_text() for path in (slots / "waits-old.jsonl", slots / "waits.jsonl") if path.exists())
    rows = [row for line in text.splitlines() if (row := json.loads(line))["t"] > time.time() - hours * 3600]
    kinds = collections.defaultdict(list)
    for row in rows:
        kinds[row["kind"]].append(row)
        kinds["all"].append(row)
    for kind, some in sorted(kinds.items()):
        waits, held_up = [row["waited"] for row in some], [row for row in some if row["waited"] >= 2]
        idle = sum(row["idle"] * row["waited"] for row in held_up) / max(1, sum(row["waited"] for row in held_up))
        print(f"{kind:10} {len(some):5} started, {len(held_up):4} waited, median {share(waits, 0.5):.0f} s, p90 {share(waits, 0.9):.0f} s, longest {max(waits):.0f} s, "
              f"at most {max(row['line'] for row in some)} in line, processors {100 * idle:.0f}% idle while they waited")


if __name__ == "__main__":
    main(float(sys.argv[1]) if len(sys.argv) > 1 else 1)
