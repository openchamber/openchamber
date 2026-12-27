"""NSH headless tests. Paths are relative to packages/nsh or the repository root."""

import argparse
import contextlib
import functools
import gzip
import hashlib
import asyncio
import json
import os
import re
import select
import sys
from pathlib import Path
import time
import subprocess
from collections import Counter, defaultdict

from baseline import RUNNER, affected, borrow, category, cause, check_coverage, classify, clean_rate, closest, components, disagree, fixed, incomplete, judge, lost, naming, observe, outcome, pack, publish, racy, read, recall, recorded_ways, save, signature, unpack, unsettled, write
from engine import COMPILER, HOST, NSH, ROOT, TOOLS, cut_off, run
from pool import LANDING, RECORD, Pool


# A test that never passes can fail in a second way so rarely that five runs show it once. More runs cost only its own file.
ROUNDS, RARE_ROUNDS = 4, 12
# Clean runs of a file that races, over all tips with the same inputs. A failure counts once two runs showed it, so a test that fails
# in a fifth of its runs is then missed one time in 95.
ENOUGH = 30
# Above this the edit broke something general, and repeats would only take the pool from others.
REPEATED = 40
ARCHIVE = "packages/nsh/tools/test-layouts/react.jsonl.xz"
# The part of the processors that must be free before a record repeats what can wait, and how many files it repeats between two looks.
SPARE, BATCH = 0.6, 32
# Files that bundle their page at the same time. One takes up to 1.4 GiB for 8 to 17 seconds. On 24 December ten that started together
# took 13 GiB of the 34 that everybody shares, and the lab had to pause nine commands of others. After that a file needs 0.3 GiB.
BUNDLING = 4
# The file in which the worker says how many it may be now: fewer while others wait for memory.
BUNDLES_AT = "NSH_TEST_BUNDLES"
# This run ends with that when the clean base has to say something first. The worker asks it and starts the run again with `--answered`.
ASKS = 6
# Set for an author at work, who wants to know after one run what failed.
ONCE = "NSH_TEST_ONCE"
# In the report of a run whose verdict does not count: it lost files, or the worker says that the lab spoiled it.
BROKEN = "broken"
# More clean runs of a file that is known to race.
CLEAN_ROUNDS = 4
# And at most this many of one that comes and goes for an author. They end once the clean base has shown the same.
VERDICT_ROUNDS = 7
# What the time limits of the test host and of this runner say. On 25 December 32 of 45 such failures passed in a repeat.
# So does a wait for the first frame: in four days 268 tests in 108 copies failed with "the app rendered nothing in 5 s". A wait of the
# test's own does not, also with nothing "on screen": that lists only texts.
LIMIT = re.compile(r"^file exceeded \d|^((before|after)(Each|All): )?(((the test|(before|after)(Each|All)) did not end|the app rendered nothing) in \d"
                   r"|the (host|window|engine|app|app's (clock|engine)) (did not|took up) .*\bin \d+(\.\d+)? m?s\b)")
# A failure that both repeats don't show is the busy machine's if the file took this many times longer than in them, and this many seconds.
SLOWER, LONGER = 1.5, 5
# Below this nobody believes in chance. A test that fails every time runs again until it is below the second: a busy minute lasts for three
# runs. On 25 December three failures in a row were an edit's fault although the clean base had shown the same one in 1 of 5 runs.
RARE, SURE = 0.05, 0.001
# The processor weight of a file that runs again to find that out. Ordinary commands have 100, the servers of a pair 1000.
CALM = 1000
# Tests that came and went for authors. If they did for this many others within a week, nobody asks the clean base about them.
OTHERS, WEEK, FLAKES = 2, 7 * 86400, TOOLS.parent / "test-flakes.jsonl"
# Who saw it, if that was a run without anybody's edits.
CLEAN = "the clean base"


def discover():
    for folder, dirs, files in os.walk(NSH):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("node_modules", "target")]
        for name in files:
            if name.endswith((".test.ts", ".test.tsx")):
                yield str((Path(folder) / name).relative_to(ROOT))


def restore_layouts(changes):
    folder = NSH / "tools/test-layouts"
    stamp = NSH / ".nsh/react-layouts.digest"
    digest = hashlib.sha256((folder / "react.jsonl.xz").read_bytes()).hexdigest()
    if stamp.exists() and stamp.read_text() == digest and not any(p.endswith(".layout.json") for p in changes):
        return
    subprocess.run(["python3", "-B", str(folder / "unpack.py")], check=True)
    stamp.write_text(digest)


# Seconds between the lines that say how far a run is.
TOLD_EVERY = 60


def unread(output):
    """Whether nobody reads this output any more: `loop` was killed or lost its connection. A file always has room."""
    poll = select.poll()
    try:
        poll.register(output, select.POLLOUT)
    except (OSError, ValueError):  # No descriptor behind it, as in a test of this file.
        return False
    return any(event & (select.POLLERR | select.POLLHUP) for _, event in poll.poll(0))


async def turn(pool):
    """Waits for a place in the pool all copies share."""
    while True:
        if unread(sys.stdout):
            # Nobody will see the result, and for hours others would wait for its places.
            raise SystemExit("Stopped, because the loop command that asked for this run is gone")
        if not (wait := pool.take()):
            return
        waited = time.monotonic() - pool.idle_since
        # Only while nothing of this run runs, so silence would look like a hang.
        if wait["position"] and (pool.told is None or waited - pool.told >= 30):
            pool.told = waited
            print(f"Queued for {waited:.0f}s, not hung: number {wait['position']} of {wait['waiting']} waiting runs. "
                  f"Running now: {wait['busy']}. This run starts by itself.", flush=True)
        await asyncio.sleep(0.5)


@functools.cache
def content(path, inode, size, changed):
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        while part := file.read(1 << 20):  # The test host has 700 MB, so not as one piece in memory.
            digest.update(part)
    return digest.hexdigest()


def note_inputs(copy, file, row):
    """Keeps what this result was made of, to see how often a file runs again with nothing changed. Nothing reads it yet.
    Recorded fixtures are missing: a test opens them by path while it runs. So is the time limit."""
    made = []
    # The engine script writes a part of each bundle itself.
    for path in [HOST, COMPILER, NSH / ".nsh/rust/description.json", Path(__file__).with_name("engine.py"), *row["deps"]]:
        if isinstance(path, str) and "/.nsh/tmp" in path:
            continue  # The scratch folder of the run, which is gone.
        try:
            stat = os.stat(ROOT / path)
            digest = content(str(ROOT / path), stat.st_ino, stat.st_size, stat.st_mtime_ns)
        except OSError:
            digest = None  # An optional file. That it is missing is an input too.
        made.append([path.name if isinstance(path, Path) else path, digest])
    result = [[test["name"], test["status"], (test.get("failure") or {}).get("message")] for test in row["results"]]
    key, said = (hashlib.sha256(json.dumps(part).encode()).hexdigest()[:20] for part in (made, result))
    line = dict(t=round(time.time()), copy=copy, file=file, inputs=key, result=said, passed=all(test["status"] == "Passed" for test in row["results"]),
                seconds=row["seconds"])
    with contextlib.suppress(OSError), (TOOLS.parent / "test-inputs.jsonl").open("a") as log:  # A trial kit may not write there.
        log.write(json.dumps(line) + "\n")


class Bundling:
    """A semaphore whose size changes while the run goes on. One file may always bundle, or runs that wait for each other's memory never end."""
    def __init__(self, most):
        self.most, self.now = most, 0

    def limit(self):
        if not (told := os.environ.get(BUNDLES_AT)):
            return self.most
        try:
            return max(1, min(self.most, json.loads(Path(told).read_text())["bundles"]))
        except (OSError, ValueError, KeyError):
            return 1

    async def acquire(self):
        while self.now >= self.limit():
            await asyncio.sleep(0.2)
        self.now += 1

    def release(self):
        self.now -= 1


PLAIN = []  # Set for a run on the clean base or a record: those have to say what a test really did.


def quarantined(file, results):
    """Failures of tests that came and went for several authors stop nobody: quarantine.json names each with the owner who repairs it.
    For whoever edits that test file they count, so a repair shows here."""
    if PLAIN:
        return results
    known = json.loads((Path(__file__).parent / "quarantine.json").read_text()).get(file, {})
    with contextlib.suppress(KeyError, OSError, ValueError):
        if file in json.loads(Path(os.environ["NSH_TEST_CHANGES"]).read_text()):
            known = {}
    for item in results:
        if item["failure"] and item["name"] in known:
            print(f"QUARANTINED {file} › {item['name']}: it failed and does not count. Owner: {known[item['name']]}", flush=True)
            item.update(status="Passed", failure=None)
    return results


async def suite(files, jobs, timeout, journal=None, first=False):
    report = {}
    left = list(files)
    # Only a landing runs outside the loop's places.
    copy = Path(os.environ["LOOP_WORK"]).name if "LOOP_WORK" in os.environ else LANDING
    if copy.startswith("record_"):
        copy = RECORD + copy[len("record_"):][:10]

    async def worker(pool, gate):
        while left:
            async with gate:
                if not left:
                    return
                await bundling.acquire()  # Before the turn: whoever waits here holds no place in the pool.
                try:
                    await turn(pool)
                except BaseException:
                    bundling.release()
                    raise
                file = left.pop(0)
            waits = [bundling]

            def opened():
                while waits:
                    waits.pop().release()
            try:
                await one(file, opened)
            finally:
                opened()
                pool.give(min(jobs, pool.state["held"] - 1 + len(left)))

    async def one(file, opened):
        start = time.monotonic()
        results, deps = await run(ROOT / file, timeout, opened)
        results = quarantined(file, results)
        report[file] = dict(results=results, deps=deps, seconds=round(time.monotonic() - start, 2))
        if "LOOP_WORK" in os.environ and deps:
            await asyncio.to_thread(note_inputs, copy, file, report[file])
        if journal is not None:
            journal.write(json.dumps([file, report[file]], ensure_ascii=False) + "\n")
            journal.flush()

    async def progress():
        """Says how far a long run is. A line that nobody confirms also shows a connection that broke without a word: the
        system then closes it after about 15 minutes, and `turn` stops the run."""
        while True:
            await asyncio.sleep(TOLD_EVERY)
            print(f"{len(report)} of {len(files)} files done", flush=True)

    with Pool(os.environ.get("NSH_TEST_POOL", TOOLS.parent / "test-pool"), copy, min(jobs, len(left)), first=first) as pool:
        # A landing has memory of its own, and everybody waits for it.
        bundling = Bundling(jobs if copy == LANDING else min(jobs, BUNDLING))
        gate, telling = asyncio.Lock(), asyncio.ensure_future(progress())
        try:
            await asyncio.gather(*(worker(pool, gate) for _ in range(min(jobs, len(left)))))
        finally:
            telling.cancel()
    return report


def kills():
    """How many processes of this command the kernel has killed for memory."""
    try:
        own = Path("/proc/self/cgroup").read_text().split("::", 1)[1].strip()
        events = Path(f"/sys/fs/cgroup{own}/memory.events").read_text()
        return int(dict(line.split() for line in events.splitlines())["oom_kill"])
    except (OSError, IndexError, KeyError):
        return 0


def limited(item):
    return bool(item["failure"] and LIMIT.search(item["failure"]["message"].split("\n")[0]))


@contextlib.contextmanager
def preferred(weight):
    """More processors for this command while the machine is full. systemd gave its group to this user."""
    path = before = None
    with contextlib.suppress(OSError, IndexError):
        path = Path(f"/sys/fs/cgroup{Path('/proc/self/cgroup').read_text().split('::', 1)[1].strip()}/cpu.weight")
        before = path.read_text()
        path.write_text(str(weight))
    try:
        yield
    finally:
        if before:
            with contextlib.suppress(OSError):
                path.write_text(before)


def calmly(files, args):
    """Runs these before other files of anybody and next to few of their own, so that the machine decides as little as possible."""
    with preferred(100 if args.record else CALM):
        return asyncio.run(suite(files, min(args.jobs, 1 + len(files) // 4), args.timeout, first=not args.record))


def replaced(results, names, by):
    """These results with what another run of the file showed for some tests."""
    fresh, found = {name: [item for item in by if item["name"] == name] for name in names}, []
    for item in results:
        if not fresh.get(item["name"]):
            found.append(item)
        elif item["name"] in names:
            found += fresh[item["name"]]
            names = names - {item["name"]}
    return found


def unhurried(report, baseline, args):
    """Runs a file again in which a test failed only by a time limit. What the test does then counts, whether it passes or not. Returns how
    many processes the kernel killed for memory, if a file that lost one explains them."""
    late = {}
    for file, row in report.items():
        if names := {item["name"] for item, label in classify(row["results"], baseline.get(file, {})) if not label and limited(item)}:
            late[file] = names
    if not late:
        return 0
    if len(late) > REPEATED:
        print(f"Tests in {len(late)} files ran into a time limit, too many to run them again", flush=True)
        return 0
    print(f"Running {len(late)} files again, before anybody else's: a test in them ran into a time limit", flush=True)
    if other := sorted(file for file, names in late.items() if "[file]" in names and any(item["failure"] and not limited(item) for item in report[file]["results"])):
        print(f"Another test had failed in {len(other)} of them before. One that passes now fails sometimes: {' '.join(other)}", flush=True)
    killed = kills()
    rows = calmly(sorted(late), args)
    for file, again in rows.items():
        row, names = report[file], late[file]
        if lost(again) or incomplete(again) and "[file]" not in names:
            continue
        results = again["results"] if "[file]" in names else replaced(row["results"], names, again["results"])
        red = {item["name"] for item in results if item["failure"]}
        report[file] = dict(row, results=results, deps=sorted({*row["deps"], *again["deps"]}),
                            slow={name: [row["seconds"], again["seconds"]] for name in sorted(names - red)}, again=dict.fromkeys(sorted({item["name"] for item in again["results"]} if "[file]" in names else names), again["seconds"]))
    return kills() - killed if any(lost(row) for row in rows.values()) else 0


def excuse(report, runs, times, baseline):
    """Takes out what the busy machine did, as the repeats show it: a time limit that a test kept in another run, and what only the first
    run showed if that was much slower than both repeats."""
    for file, results in runs.items():
        if len(results) < 2:
            continue
        bad = defaultdict(dict)
        for number, found in enumerate(results):
            for item, label in classify(found, baseline.get(file, {})):
                if not label and item["name"] != "[file]":
                    bad[item["name"]].setdefault(number, []).append(item)
        for name, seen in bad.items():
            green = next((found for number, found in enumerate(results) if number not in seen and any(item["name"] == name for item in found)
                          and not any(item["name"] == name and item["failure"] for item in found)), None)
            if green is None:
                continue
            first = report[file].get("again", {}).get(name, times[file][0])  # In the run that this result comes from.
            once = list(seen) == [0] and len(results) > 2 and first >= max(SLOWER * max(times[file][1:]), LONGER + max(times[file][1:]))
            if once or all(limited(item) for items in seen.values() for item in items):
                for number in seen:
                    results[number] = replaced(results[number], {name}, green)
                report[file].setdefault("slow", {})[name] = [first, max(times[file][1:])]
        report[file]["results"] = results[0]


def unsteady(runs, baseline, files):
    """The failures that came and went here without the clean commit knowing them, by file."""
    found = {}
    for file in files:
        always = {item["name"] for item in runs[file][0] if all(broken(item["name"], results) for results in runs[file])}
        always -= {item["name"] for item in baseline.get(file, {}).get("results", []) if item["failure"]}
        if items := [item for item, label, _ in judge(runs[file], baseline.get(file, {})) if label == "UNSTABLE" and item["name"] not in {"[file]", *always}]:
            found[file] = items
    return found


def broken(name, results):
    return any(item["name"] == name and item["failure"] for item in results)


def came_and_went(item, runs):
    """The clean runs in which this test failed, if it did the same there or passed in others. One that always fails there in another
    way says nothing about this failure."""
    red = [run for run in runs if broken(item["name"], run["results"])]
    alike = any(one["failure"] and signature(one) == signature(item) for run in red for one in run["results"])
    return red if alike or len(red) < len(runs) else []


def author(copy):
    """Copies of one author often hold the same edit and differ in a number at the end."""
    return re.sub(r"[-_]?\d+$", "", copy)


def note_flakes(found, copy):
    with contextlib.suppress(OSError), FLAKES.open("a") as out:
        for file, items in found.items():
            for item in {item["name"]: item for item in items}.values():
                out.write(json.dumps(dict(t=round(time.time()), copy=copy, file=file, name=item["name"], sign=signs([item])[0])) + "\n")


def note_clean(clean):
    """What came and went on the clean base, for authors on other bases: alone enough, so it counts only for the same failure."""
    for file, runs in clean.items():
        red = [item for run in runs for item in run["results"] if item["failure"] and item["name"] != "[file]" and not limited(item)]
        if red := [item for item in red if not all(broken(item["name"], run["results"]) for run in runs)]:
            note_flakes({file: red}, CLEAN)


def elsewhere(found, copy):
    """Notes these failures, and names by file and test the other copies in which the same test came and went lately. The clean base is enough alone."""
    seen = defaultdict(set)
    with contextlib.suppress(OSError):
        for line in FLAKES.read_text().splitlines():
            with contextlib.suppress(ValueError, KeyError, TypeError):  # Any copy writes here, so one bad line stops nobody.
                row = json.loads(line)
                if row["copy"] == CLEAN and not any(item["name"] == row["name"] and signs([item])[0] == row["sign"] for item in found.get(row["file"], [])):
                    continue
                if time.time() - row["t"] < WEEK and author(row["copy"]) != author(copy):
                    seen[row["file"], row["name"]].add(author(row["copy"]))
    note_flakes(found, copy)
    return {key: sorted(copies) for key, copies in seen.items() if (len(copies) >= OTHERS or CLEAN in copies) and key[0] in found}


def by_chance(name, runs, row):
    """How likely a test that fails now and then on the clean commit fails in all these runs."""
    red, clean = clean_rate(name, row)
    return ((red + 1) / (clean + 2)) ** len(runs)


def undecided(runs, row):
    """Whether a test that failed every time here so far does so now and then on the clean commit too. One clean run that shows the same
    failure excuses nothing, but more runs here tell: one that passes makes it a failure that comes and goes."""
    def chance(item):
        clean = unpack(row)
        red = [run for run in clean if broken(item["name"], run["results"])]
        alike = any(one["failure"] and signature(one) == signature(item) for run in red for one in run["results"])
        return ((len(red) + 1) / (len(clean) + 2)) ** len(runs) if alike and len(red) < len(clean) and not limited(item) else 0
    return any(times == len(runs) and (by_chance(item["name"], runs, row) if label == "KNOWN-FLAKY" else chance(item) if label == "NEW" else 0) >= SURE
               for item, label, times in judge(runs, row))


def open_races(runs, baseline, files, copy, directory, others=()):
    """What the clean base has to say about failures that came and went here, and the tests that also came and went in other copies."""
    found = unsteady(runs, baseline, files)
    if not found:
        return {}, list(others)
    known = elsewhere(found, copy)
    others = [*others, *([*key, copies] for key, copies in known.items())]
    write(directory / "elsewhere.json", others)
    asked = {}
    for file, items in found.items():
        if items := [item for item in items if (file, item["name"]) not in known]:
            asked[file] = dict(flaky=True, rare=True, unsteady=True, results=items, signs=signs(items))
    return asked, others


def repeat(report, baseline, args):
    """Runs files with failures the clean commit didn't show up to twice more, to tell steady failures from occasional ones. Also returns
    how long each run took."""
    runs, gone = {file: [row["results"]] for file, row in report.items()}, set()
    times = {file: [row["seconds"]] for file, row in report.items()}
    doubtful = sorted(file for file, row in report.items() if not incomplete(row) and not lost(baseline.get(file, row))
                      and any(not label for _, label in classify(row["results"], baseline.get(file, {}))))
    flaky = sorted({file for file, row in report.items() if any(label == "KNOWN-FLAKY" for _, label in classify(row["results"], baseline.get(file, {})))} - set(doubtful))
    if len(doubtful) > REPEATED:
        print(f"{len(doubtful)} files have new failures, too many to repeat; all of them count as NEW", flush=True)
        return runs, gone, times
    chosen = doubtful + flaky[:REPEATED - len(doubtful)]
    for number in range(2 + VERDICT_ROUNDS if chosen else 0):
        if number > 1:  # One that failed every time so far, which chance alone could still do.
            chosen = [file for file in chosen if file not in gone and file in baseline and undecided(runs[file], baseline[file])]
            if not chosen:
                break
        print(f"Running {len(chosen)} files again: {len(doubtful)} with new failures, {len(chosen) - len(doubtful)} with flaky ones" if number < 2 else
              f"Running {len(chosen)} files again: a test failed every time here and now and then on the clean commit", flush=True)
        rows, left = {}, chosen
        for attempt in range(2):
            killed = kills()
            rows.update(calmly(left, args))
            # A kill that no file reports may have hit any of them.
            left = [file for file in left if lost(rows[file])] or (left if kills() > killed else [])
            if not left:
                break
            print(f"Repeating {', '.join(left)} lost a process{'; once more' if attempt == 0 else ''}", flush=True)
        gone.update(left)
        for file in rows.keys() - set(left):
            runs[file].append(rows[file]["results"])
            times[file].append(rows[file]["seconds"])
    excuse(report, runs, times, baseline)
    return runs, gone, times


def remember(report, baseline, changes, files):
    """Gives the files that this record ran only because the runner changed what earlier runs of the same code showed."""
    if not changes & RUNNER:
        return
    alone = report.keys() & baseline.keys() - affected(files, baseline, changes - RUNNER)
    kept = 0
    for file in alone:
        old, row = baseline[file], report[file]
        if incomplete(row) or incomplete(old) or not old.keys() & {"flaky", "ways", "seen", "earlier"}:
            continue
        # The newest last, so that they are the ones that stay when there are enough.
        report[file] = dict(recall(row, [row], [*unpack(old, "earlier"), *unpack(old)][-ENOUGH:])[0], **({"moved": True} if old.get("moved") else {}))
        kept += 1
    print(f"Only the runner changed for {len(alone)} files, and {kept} of them keep what earlier runs showed", flush=True)


def queued():
    """Another tip waits for its record."""
    return len(list((TOOLS.parent / "tips").glob("*/record.json"))) > 1


def idle(seconds=5):
    """Whether most of this machine's processors have nothing to do. Asked only while nothing of this run runs."""
    def times():
        found = [int(part) for part in Path("/proc/stat").read_text().split("\n", 1)[0].split()[1:9]]
        return sum(found), found[3] + found[4]
    total, free = times()
    time.sleep(seconds)
    later, still = times()
    return still - free >= SPARE * (later - total)


def spare(what):
    """Says why repeats that can wait stop here."""
    why = "Another tip waits for its record" if queued() else "" if idle() else "The machine is busy"
    if why:
        print(f"{why}, so {what} are left to later records", flush=True)
    return not why


def settle(complete, report, baseline, args, folder, reports):
    """Repeats files of a clean commit to find the tests that only sometimes fail.

    `report` holds the files this record ran. One that came out differently than before repeats at once: that decides whether the
    landing broke it. The files known to race repeat only while the machine is idle and no other tip waits, until they have ENOUGH
    clean runs. If their inputs are the same, the runs add to those of earlier commits. If not, the earlier ones still name the
    flaky failures until the file has had its repeats."""
    start, (races, calm) = time.monotonic(), racy(folder, reports)
    before = {file: row for file, row in baseline.items() if not incomplete(row)}
    evidence = {file for file, row in before.items() if row.keys() & {"flaky", "ways", "earlier"}}
    known = races | evidence
    # A file without an earlier result repeats too if it fails: one failure proves nothing against its author.
    differs = {file for file, row in report.items() if not incomplete(row)
               and (outcome(before[file]) != outcome(row) if file in before else baseline and unlabelled(row, {}))}
    observed = {file: [row] for file, row in report.items() if not incomplete(row) and (file in known or file in differs)}
    later = observed.keys() - differs
    borrowed = {file for file in observed.keys() & evidence if not complete[file].get("earlier")}
    for file in borrowed:
        old = before[file]
        complete[file] = dict(recall(complete[file], observed[file], [*unpack(old, "earlier"), *unpack(old)][-ENOUGH:])[0], moved=True)
    carried = {file: unpack(row) for file, row in complete.items() if (file in races or row.get("flaky")) and file not in report and not incomplete(row)}
    carried = {file: rows for file, rows in carried.items() if len(rows) < ENOUGH}
    observed.update(carried)
    repeated = Counter()

    def again(files, what):
        print(f"Running {len(files)} files again: {what}", flush=True)
        for file, row in asyncio.run(suite(sorted(files), args.jobs, args.timeout)).items():
            repeated[file] += 1
            if not incomplete(row):
                observed[file].append(row)

    left = differs
    for number in range(RARE_ROUNDS):
        if not left:
            break
        again(left, "they came out differently than before")
        if queued():
            break
        if number + 1 < ROUNDS:
            # A change that repeats is real. A file that disagrees with itself or did before needs more runs, and so does one whose repeat was lost.
            left = {file for file in left if file in known or len(observed[file]) == 1 or disagree(observed[file])}
        else:
            left = {file for file in left if observe(observed[file])[2]}
    waiting = later | carried.keys()
    for number in range(RARE_ROUNDS):
        if number < ROUNDS:
            left = {file for file in waiting if file in later or len(observed[file]) < ENOUGH}
        else:
            left = {file for file in later & repeated.keys() if observe(observed[file])[2]}
        ordered = sorted(left)
        for first in range(0, len(ordered), BATCH):
            if not spare(f"repeats of {len(ordered) - first} files that are known to race"):
                break
            again(ordered[first:first + BATCH], "known to race")
        else:
            continue
        break
    found = Counter()
    for file in repeated:
        rows = observed[file]
        # Runs of other code count only until the file has had its own.
        earlier = unpack(complete[file], "earlier") if len(rows) < (ROUNDS + 1 if complete[file].get("moved") else ENOUGH) else []
        if not earlier:
            complete[file].pop("moved", None)
        complete[file], extra, _ = recall(complete[file], rows, earlier)
        found.update({key: len(items) for key, items in extra.items()})
    for file, rows in observed.items():
        if disagree(rows):
            races.add(file)
            calm.pop(file, None)
        elif len(rows) >= ENOUGH:
            races.discard(file)
            calm[file] = time.time()
    write(folder / "racy.json", dict(files=sorted(races & complete.keys()), calm=calm))
    print(f"{len(repeated)} files repeated in {time.monotonic() - start:.0f}s, {len(carried.keys() & repeated.keys())} of them with the same inputs as before: {found['flaky']} flaky failures, "
          f"{found['ways']} more ways that failing tests fail. {len(races & complete.keys())} files are known to race.", flush=True)


def unlabelled(row, before):
    """The failures that the clean commit before didn't show."""
    return [item for item, label in classify(row["results"], before) if not label and not item.get("lost")]


def same(row, before):
    """Whether a runner did with this file what the runner before it did."""
    # Each run bundles its entry file from a temporary folder with a name of its own.
    sources = lambda found: {path for path in found["deps"] if "/.nsh/tmp" not in path}
    return not incomplete(row) and outcome(row) == outcome(before) and sources(row) == sources(before)


def sampled(report, baseline, changes, files, args, races):
    """For a landing that changed the runner: the files its sample left out, if a file of the sample came out differently twice."""
    alone = affected(files, baseline, changes) - affected(files, baseline, changes - RUNNER)
    odd = sorted(file for file in alone - races if file in baseline and not incomplete(baseline[file]) and not same(report[file], baseline[file]))
    if odd:
        print(f"The runner changed, and {len(odd)} of {len(alone)} files from its sample came out differently: running them again", flush=True)
        rows = asyncio.run(suite(odd, args.jobs, args.timeout))
        odd = [file for file in odd if not lost(rows[file]) and not same(rows[file], baseline[file])]
    return files - report.keys() if odd else set()


def tell(folder, args, complete, report, baseline, files):
    """Writes what this record found broken, for whoever tells the authors. A test that also passed on this commit is not in it."""
    landed = Path(args.changes).with_name("landed.json") if args.changes else None
    commits = json.loads(landed.read_text()) if landed and landed.exists() else []
    changes = json.loads(Path(args.changes).read_text()) if commits else []
    reached = []
    for commit, paths in commits:
        paths = set(paths)
        if ARCHIVE in paths and ARCHIVE not in changes:
            # The worker found out which captures of the archive changed.
            paths = paths - {ARCHIVE} | {path for path in changes if path.endswith(".layout.json")}
        reached.append((commit, affected(files, baseline, paths - RUNNER), paths))
    failures = []
    for file in sorted(report):
        row, before = complete[file], baseline.get(file, {})
        if lost(row) or before and lost(before):
            continue
        blamed = [commit for commit, tests, paths in reached if file in tests and (file in baseline or file in paths) or paths & set(row["deps"])]
        if not blamed or len(report) == len(files):
            blamed = [commit for commit, _, paths in reached if commit in blamed or paths & RUNNER]
        seen = sum(times for times, _ in row.get("seen", [[1, None]]))
        failures += [dict(file=file, name=item["name"], cause=cause(item), runs=seen, commits=blamed) for item in unlabelled(row, before)]
    write(folder / f"{args.record}.new.json", dict(commit=args.record, previous=os.environ.get("NSH_TEST_TIP"), failures=failures))
    print(f"{len(failures)} tests fail that did not fail in the record before", flush=True)


def note_races(runs, files, baseline, changes, directory):
    """Files that this edit doesn't reach and that still came out differently than on the clean commit. The next record repeats them."""
    if changes & RUNNER:
        return  # It reaches every file, and `affected` names only a sample of them.
    found = [file for file in runs.keys() & baseline.keys() - affected(files, baseline, changes)
             if disagree([baseline[file], *(row for row in (dict(results=results) for results in runs[file]) if not incomplete(row))])]
    if found:
        write(directory / "racy.json", sorted(found))


def progress(tip):
    """How far the clean record of this commit is."""
    log = TOOLS.parent / f"record-{tip}.log"
    total = re.findall(r"^Running (\d+) of", log.read_text(errors="replace"), re.M) if log.exists() else []
    journals = sorted((TOOLS.parent / "test-reports" / f"record_{tip}").glob("*/results.partial.jsonl"))
    if not total or not journals:
        return "Its record has not started yet, which can take up to six hours while many copies work"
    return f"Its record has finished {sum(1 for _ in journals[-1].open())} of {total[-1]} files"


def same_run(args):
    """What a later run must share with this one to take its passed files over: the files of the copy, and what the author asked for. None
    if nobody can tell, because a shell may have changed the checkout, and for a record, which has to see each file's failures as they come."""
    if args.record or os.environ.get("NSH_TEST_SHELL") != "0":  # Only the worker knows, so not in a run that a shell starts.
        return None
    with contextlib.suppress(KeyError, OSError, ValueError):
        place = json.loads((Path(os.environ["LOOP_WORK"]) / "state.json").read_text())
        bundler = COMPILER.stat() if COMPILER.exists() else None  # Installed for all copies at once, whatever their tree.
        return [place["tip"], place["tree"], sorted(args.files), [bundler.st_size, bundler.st_mtime_ns] if bundler else None]


def passed_before(folder, mark, selected):
    """The files that passed when this same run was made last, if it came to no verdict then, and the names of those that failed. On 25 December the lab threw a
    run of 1574 files away after 57 minutes, because it had stood still for three. A failure may come from that, so those run again."""
    same = [path.parent for path in folder.glob("*/run.json") if mark and path.read_text() == json.dumps(mark)]
    last, rows = max(same, key=lambda path: int(path.name), default=None), {}
    if not last or (last / "labels.json").exists() and not (last / BROKEN).exists():
        return {}, []
    with contextlib.suppress(OSError, ValueError):
        if (whole := last / "results.json.gz").exists():
            rows = json.loads(gzip.open(whole).read())
        else:
            for line in (last / "results.partial.jsonl").read_text().split("\n"):  # The last one can be cut off.
                file, row = json.loads(line)
                rows[file] = row
    rows = {file: row for file, row in rows.items() if file in selected and not lost(row)}
    failed = red(rows)
    return {file: row for file, row in rows.items() if file not in failed and not incomplete(row)}, sorted(failed)


def red(report):
    return {file for file, row in report.items() if any(item["failure"] for item in row["results"])}


def remembered(report, unknown, recorded, nearest, changes, tip):
    """What the clean base showed last for files whose own verdict no longer holds, because something they read has changed since the last
    record. A failure that is the same to the word is not the author's: on 24 December the clean base confirmed 646 of 653. A landing that
    worked on the component since may have repaired it. Such a file is `open`: the clean base runs it, and a landing waits for that."""
    folders = [(commit, TOOLS.parent / "test-answers" / commit) for commit in nearest.get("answers", [])] if nearest else []  # The newest first.
    there = {commit: {path.name for path in folder.glob("*.json")} for commit, folder in folders}
    def answered(file):
        name, rows = f"{hashlib.sha256(file.encode()).hexdigest()[:20]}.json", []
        for commit, folder in folders:
            if name in there[commit]:
                with contextlib.suppress(OSError, ValueError):
                    answer = json.loads((folder / name).read_text())
                    if not incomplete(answer) and not lost(answer):
                        rows.append(dict(answer, commit=commit))
        return rows
    def fewer(file):
        """Some of its tests did not run, which nothing in a file that passed says. A landing may have removed them: the clean base knows."""
        ran = list(report[file]["results"])
        check_coverage(ran, (answered(file) or [recorded[file]])[0]["results"], file in changes)
        return len(ran) > len(report[file]["results"])
    failed = red(report)
    found = {file: dict(recorded[file], commit=nearest["commit"]) for file in report.keys() & unknown & recorded.keys()
             if not incomplete(recorded[file]) and (file in failed or fewer(file))}
    if not found:
        return {}
    stem = lambda file: Path(file).name.split(".")[0]
    repaired = {stem(file) for tests in components(set(recorded), set(nearest["changes"])).values() for file in tests}
    for file, row in found.items():
        if answers := answered(file):
            last, *others = answers
            if last["commit"] != tip:
                # One red run can be a busy machine, so on other tips a failure counts once two of them showed it.
                twice = [item for item in last["results"] if not item["failure"] or any(label for one in (row, *others) for _, label in classify([item], one))]
                last = dict(last, results=twice)
            if last.get("short") and "flaky" in row:  # Too few runs to say that something no longer comes and goes.
                last = dict(last, flaky=row["flaky"])
            found[file] = last
        found[file]["open"] = stem(file) in repaired or any(stem(file).startswith(name + "-") for name in repaired)
        # A known failure doesn't hide that the edit keeps another test from running.
        check_coverage(report[file]["results"], found[file]["results"], file in changes)
    return found


def questions(report, unknown, recorded, known_racy, older={}):
    """The files with failures of which nobody knows whether the clean base has them, and what the worker needs to find out."""
    asked = {}
    for file in sorted(unknown & report.keys()):
        row = report[file]
        if not any(item["failure"] for item in row["results"]) or lost(row):
            continue
        if not older.get(file, {}).get("open") and all(label == "KNOWN" for _, label in classify(row["results"], older.get(file, {}))):
            continue
        # A failure that comes and goes: one clean run that passes would make it the author's.
        labels = {label for _, label in classify(row["results"], recorded.get(file, {}))}
        flaky = file in known_racy or bool(labels - {None})
        red = [item for item in row["results"] if item["failure"]]
        asked[file] = dict(flaky=flaky, rare="KNOWN-FLAKY" in labels, results=red, signs=signs(red))
    return asked


def signs(items):
    """Names each failure for the worker, which has no `signature`. The same failure twice gets two names."""
    count = Counter()
    for item in items:
        count[signature(item)] += 1
    return sorted(hashlib.sha256(json.dumps([key, number]).encode()).hexdigest()[:20] for key, most in count.items() for number in range(most))


def answer(asked, args, directory):
    """On the clean base: what these files do there. One that did not come to its end gives no answer. A file that races runs
    CLEAN_ROUNDS more times. Only one is enough if both runs end the same way and show all that was asked about: on 24 December every
    run did for 132 of 168 files. One run alone would hide an edit that makes a rare failure steady, and so would two if the record saw
    this failure come and go. Such an answer is `short`, and `shows` says for which failures it is enough. Others run the file again."""
    def whole(files):
        for _ in range(2):
            killed = kills()
            rows = asyncio.run(suite(files, args.jobs, args.timeout))
            others = {file: row for file, row in rows.items() if not asked[file].get("unsteady")}  # The rest asks how often it happens as things are.
            unhurried(others, {}, args)
            rows.update(others)
            # A kill that no file reports may have hit any of them.
            if kills() == killed or any(lost(row) for row in rows.values()):
                return {file: row for file, row in rows.items() if not incomplete(row) and not lost(row)}
        return {}
    rows = whole(sorted(asked))
    runs = {file: [row] for file, row in rows.items() if asked[file]["flaky"]}
    def steady(file):
        return (len(runs[file]) == 2 and not asked[file].get("rare") and not disagree(runs[file])
                and all(label == "KNOWN" for _, label in classify(asked[file]["results"], runs[file][0])))
    def shown(file):
        return all(came_and_went(item, runs[file]) for item in asked[file]["results"])
    left, short = sorted(runs), set()
    for number in range(max(CLEAN_ROUNDS, VERDICT_ROUNDS)):
        left = [file for file in left if (number < VERDICT_ROUNDS and not shown(file) if asked[file].get("unsteady") else number < CLEAN_ROUNDS)]
        if not left:
            break
        for file, row in whole(left).items():
            runs[file].append(row)
        if number == 0:
            short = {file for file in left if steady(file) or asked[file].get("unsteady") and shown(file)}
            left = [file for file in left if file not in short]
    found = {}
    for file, row in rows.items():
        found[file] = recall(row, runs[file], [])[0] if file in runs else row
        if file in short:
            # Those of the question too: an edit of `signature` would name them differently here.
            found[file].update(short=True, shows=sorted({*signs(item for item in row["results"] if item["failure"]), *asked[file].get("signs", [])}))
    write(directory / "answers.json", found)


def finish(folder, args, complete, report, baseline, files):
    """The second stage of a record: with the repeats, and with what it found broken."""
    # First, so that a record that is done always has it.
    if baseline:
        tell(folder, args, complete, report, baseline, files)
    publish(folder, args.record, complete)
    unsettled(folder, args.record).unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--all", action="store_true")
    mode.add_argument("--affected", action="store_true")
    mode.add_argument("--record")
    parser.add_argument("--clean", help="internal: the questions of another run, answered here on the clean base")
    parser.add_argument("--answered", help="internal: the report whose questions the clean base has answered")
    parser.add_argument("--wide", action="store_true", help="with --affected: every affected file, not only the closest")
    parser.add_argument("--changes", default=os.environ.get("NSH_TEST_CHANGES"))
    parser.add_argument("--jobs", type=int, default=10)
    parser.add_argument("--timeout", type=int, default=360)
    args = parser.parse_args()
    start = time.monotonic()
    if args.jobs < 1 or args.jobs > 16 or args.timeout < 1:
        parser.error("use 1 to 16 jobs and a positive timeout")
    tip = os.environ.get("NSH_TEST_TIP")
    folder = Path(os.environ.get("NSH_TEST_BASELINES", TOOLS.parent / "test-results"))
    # The worker replaces an overlay on a tip change. Keep evidence outside its lifetime.
    reports = Path(os.environ.get("NSH_TEST_REPORTS", TOOLS.parent / "test-reports"))
    PLAIN[:] = [True] if args.clean or args.record else []
    if args.clean:
        asked = json.loads(Path(args.clean).read_text())
        restore_layouts(set())
        directory = reports / Path(os.environ.get("LOOP_WORK", ROOT)).name / str(time.time_ns())
        directory.mkdir(parents=True)
        answer(asked, args, directory)
        return 0
    asks, answered = os.environ.get("NSH_TEST_ASK") == "1" and not args.answered and not args.record, Path(args.answered) if args.answered else None
    say = print if not answered and os.environ.get("NSH_TEST_CHOSEN") != "1" else lambda *_, **__: None  # The first part has said all this.
    baseline = read(folder, tip)
    # The landing gate runs outside the loop's folders, so this never stops it. It has its own answer to a skipped parent.
    waiting = tip and not baseline and not args.record and (TOOLS.parent / "tips" / tip / "record.json").exists()
    # Also for a commit that is unprepared or was passed over. The worker looks for this word before it names one that nothing has prepared.
    nearest = json.loads(Path(os.environ["NSH_TEST_NEAREST"]).read_text()) if tip and not baseline and not args.record and "NSH_TEST_NEAREST" in os.environ else None
    recorded = read(folder, nearest["commit"]) if nearest else {}
    if not recorded:
        say(f"Comparing with {tip[:10]}" if baseline else "No clean baseline for this revision. All failures count.", flush=True)
    if tip and not baseline and not recorded and not args.affected and not args.record:
        say(f"{progress(tip)}.", flush=True)
    if (baseline or recorded) and unsettled(folder, nearest["commit"] if recorded else tip).exists():
        say("Its record is still repeating files: some known flaky failures may show as NEW or UNSTABLE until it is done", flush=True)
    files = set(discover())
    changes = set(json.loads(Path(args.changes).read_text())) if args.changes else set()
    if not files:
        parser.error("no NSH tests found; run from the repository root")
    reached, unknown = None, set()
    if recorded:
        baseline, reached, unknown = borrow(files, recorded, set(nearest["changes"]), changes)
        state = f"{tip[:10]} has no record yet" if waiting else f"{tip[:10]} was never recorded"
        say(f"{state}. Comparing with {nearest['commit'][:10]}, the last record before it. "
              f"What landed in between changed something that {len(unknown)} of {len(files)} files read: "
              + ("a failure that the base showed before is KNOWN, the others run on the clean base too." if asks or answered else
                 "a failure that the base showed before is KNOWN, the others stay open: an unlanded kit may not ask the clean base."), flush=True)
    if args.affected and not baseline and not recorded and tip:
        say(f"The lab has no record at all that {tip[:10]} can be compared with, so the affected files are unknown. This is a fault of the lab, not of your edit: "
              "tell the lab's owner. Until then name the test files of what you changed: loop test tests/ui/button.test.tsx", flush=True)
        return 4
    if args.files:
        if args.all or args.affected or args.record:
            parser.error("name files or a selection, not both")
        selected = {f if f.startswith("packages/") else "packages/nsh/" + f.removeprefix("./") for f in args.files}
        if selected - files:
            parser.error("unknown NSH test: " + ", ".join(sorted(selected - files)))
    elif not args.all:
        if not args.record and not args.changes:
            parser.error("--affected requires the list of changes from loop")
        selected = reached if recorded else affected(files, baseline, changes) if args.changes else files
    else:
        selected = files
    if os.environ.get("NSH_TEST_NATIVE") == "1":
        subprocess.run(["./scripts/nsh", "test", "tests/chat/list-scroll-anchor.test.tsx", "--filter", "__prepare_host__"],
                       cwd=NSH, check=True)
    restore_layouts(changes)
    if args.record and unsettled(folder, args.record).exists() and (complete := read(folder, args.record)):
        # The first pass is published, but its repeats were interrupted.
        report = {file: row for file, row in complete.items() if row != baseline.get(file)}
        say(f"Resuming the repeats of {args.record[:10]}", flush=True)
        settle(complete, report, baseline, args, folder, reports)
        finish(folder, args, complete, report, baseline, files)
        return 0
    if args.affected and not args.wide:
        near = closest(selected, recorded or baseline, changes)
        if not near and recorded:
            # Only something that landed since the record leads from the edit to a test.
            near = closest(selected, recorded, naming(set(nearest["changes"]), changes))
        if near and len(near) < len(selected):
            say(f"Your edit reaches {len(selected)} files. This runs {len(near)}: the own tests of the components you edited, and for shared code the closest ones. "
                "The next record runs the others. To run them all now: loop test --wide", flush=True)
        selected = near
    if selected:
        say(f"Running {len(selected)} of {len(files)} files", flush=True)
    if choice := os.environ.get("NSH_TEST_CHOICE"):
        # The worker reserves memory for this many files, and then names them.
        write(Path(choice), sorted(selected))
        return 0
    # Start the longest files first so one chat test doesn't hold up the rest at the end.
    order = sorted(selected, key=lambda f: (-(recorded or baseline).get(f, {}).get("seconds", 0), "/tests/app/" not in f, f))
    copy = Path(os.environ.get("LOOP_WORK", ROOT)).name
    directory = answered or reports / copy / str(time.time_ns())
    if answered:
        report, repeats = (json.loads(gzip.open(path).read()) if path.exists() else {} for path in (directory / "results.json.gz", directory / "repeats.json.gz"))
        runs = {file: [row["results"], *repeats.get(file, [])] for file, row in report.items()}
        answers = {file: row for file, row in json.loads((Path(os.environ["LOOP_WORK"]) / "answers.json").read_text()).items() if file in report}
        # The tip's own record may be there by now, and it knows more than one run.
        answers = {file: row for file, row in answers.items() if file not in baseline or lost(baseline[file])}
        baseline = {**baseline, **answers}
        unknown -= answers.keys()
        questioned = json.loads((directory / "ask.json").read_text())
        clean = {file: unpack(row) for file, row in json.loads((Path(os.environ["LOOP_WORK"]) / "answers.json").read_text()).items() if file in runs}
        note_clean(clean)
        judged, killed = {file for file in questioned.keys() & baseline.keys() if len(runs[file]) == 1}, kills()
        for file in judged:
            check_coverage(report[file]["results"], baseline[file]["results"], file in changes)
        again, gone, _ = repeat({file: report[file] for file in judged if ONCE not in os.environ}, baseline, args)
        runs.update(again)
        save(directory / "results.json.gz", report)
        save(directory / "repeats.json.gz", {file: results[1:] for file, results in runs.items() if len(results) > 1})
        older = remembered(report, unknown, recorded, nearest, changes, tip)
        others = json.loads((directory / "elsewhere.json").read_text()) if (directory / "elsewhere.json").exists() else []
        if again and not gone and kills() == killed:
            more, others = open_races(runs, baseline, again.keys() - unknown, copy, directory, others)
            if more and os.environ.get("NSH_TEST_MORE") == "1":  # These came and went only now. The answers that are there already come again at once.
                write(directory / "ask.json", {**questioned, **more})
                return ASKS
        return tell_verdict(directory, args, report, runs, baseline, recorded, unknown, answers, gone, killed, start, older=older, since=nearest, clean=clean, others=others)
    mark = same_run(args)
    kept, failed = passed_before(directory.parent, mark, selected)
    directory.mkdir(parents=True)
    print(f"Report: {directory}", flush=True)
    if kept:
        print(f"{len(kept)} of these files passed on exactly these sources before this run was broken off, and they count. The other {len(order) - len(kept)} run now", flush=True)
    if failed:
        print(f"{len(failed)} files failed there and run again. One that passes now fails sometimes: {' '.join(failed[:20])}{' and more' if len(failed) > 20 else ''}", flush=True)
    partial = directory / "results.partial.jsonl"
    with partial.open("w") as journal:
        for file, row in kept.items():  # For the next run, if this one is broken off too.
            journal.write(json.dumps([file, row], ensure_ascii=False) + "\n")
        journal.flush()
        write(directory / "run.json", mark)
        rest = [file for file in order if file not in kept]
        report = kept | (asyncio.run(suite(rest, args.jobs, args.timeout, journal)) if rest else {})
        if args.record and changes & RUNNER and baseline and (rest := sampled(report, baseline, changes, files, args, racy(folder, reports)[0])):
            print(f"Running {len(files)} of {len(files)} files after all, because the new runner changes results", flush=True)
            report.update(asyncio.run(suite(sorted(rest), args.jobs, args.timeout, journal)))
            selected = files
            order += sorted(rest)
    gone, explained = {file for file in order if lost(report[file])}, 0
    if gone and (args.record or len(gone) <= REPEATED):
        # Without its record nobody can select affected tests, so that one is published even if a file is lost twice. An author would have
        # to give the whole command again: on 25 December 3 of 40 files gave up waiting for their bundle on a busy machine.
        print(f"Running {len(gone)} lost files again: the machine was too busy or short of memory for them", flush=True)
        if failed := sorted(file for file in gone if any(item["failure"] and not item.get("lost") for item in report[file]["results"])):
            print(f"A test had failed in {len(failed)} of them before. One that passes now fails sometimes: {' '.join(failed)}", flush=True)
        explained = kills()  # By these files. Only a kill from now on may have hit another one.
        report.update(asyncio.run(suite(sorted(gone), args.jobs, args.timeout)))
        gone = {file for file in gone if lost(report[file])}
    explained += unhurried(report, baseline or recorded, args)
    for file, row in report.items():
        if file in baseline:
            check_coverage(row["results"], baseline[file]["results"], file in changes)
    save(directory / "results.json.gz", report)
    partial.unlink()
    killed = kills() - explained
    runs = {file: [row["results"]] for file, row in report.items()}
    others = []
    if baseline and not args.record:
        again, more, _ = repeat({file: row for file, row in report.items() if file not in unknown and ONCE not in os.environ}, baseline, args)
        runs.update(again)
        gone |= more
        if any(len(results) > 1 for results in runs.values()):
            save(directory / "results.json.gz", report)  # Without what the repeats excused.
            save(directory / "repeats.json.gz", {file: results[1:] for file, results in runs.items() if len(results) > 1})
        # What a shell changed on the worker is not in the list of changes.
        if args.changes and not gone and not killed and os.environ.get("NSH_TEST_SHELL") != "1":
            note_races(runs, files, baseline, changes, directory)
    older, races = remembered(report, unknown, recorded, nearest, changes, tip), {}
    if baseline and not args.record and not gone and not killed and ONCE not in os.environ:
        races, others = open_races(runs, baseline, baseline.keys() & runs.keys() - unknown, copy, directory)
    if asks and not gone and not killed:
        asked = questions(report, unknown | {file for file, row in baseline.items() if lost(row)}, recorded, racy(folder, reports)[0], older)
        asked = {**races, **asked}
        # An edit of many components runs up to five times as many files, and as many more of them may fail without it.
        most = max(REPEATED, len(report) // 2)
        if len(asked) > most:
            print(f"{len(asked)} files failed of which nobody knows how they end on the clean base. More than {most} do not run there, so they stay UNKNOWN: "
                  "the edit breaks something general, or name fewer files", flush=True)
        elif asked:
            write(directory / "ask.json", asked)
            return ASKS
    return tell_verdict(directory, args, report, runs, baseline, recorded, unknown, {}, gone, killed, start, record=lambda: (files, selected, changes, folder, reports), older=older, since=nearest, others=others)


def tell_verdict(directory, args, report, runs, baseline, recorded, unknown, answers, gone, killed, start, record=None, older={}, since=None, clean={}, others=()):
    """Prints what each failure means and returns the exit code. A record is stored here too."""
    counts, steady = Counter(), 0
    groups = defaultdict(set)
    for file, row in sorted(report.items()):
        results = row["results"]
        counts.update(item["status"] for item in results)
        if len(report) <= 20:
            print(f"{file}: {len(results)} tests in {row['seconds']}s")
        unclear = file in unknown
        if file in baseline and lost(baseline[file]):
            unclear = True
            print(f"UNKNOWN {file}: the worker lost this file on the clean commit too, so nothing says which failures are yours")
        before = older.get(file, {}) if unclear else baseline.get(file, {})
        for item, label, times in judge(runs[file], before):
            # Not on the base as far as anybody saw, but nobody ran just this base either.
            races = came_and_went(item, clean.get(file, []))
            same = next((copies for name, test, copies in others if (name, test) == (file, item["name"])), None)
            if label == "UNSTABLE":
                # A test that no run here passes and the clean commit does is broken, even if it says so in several ways.
                always = all(broken(item["name"], results) for results in runs[file])
                label = "NEW" if always and not broken(item["name"], before.get("results", [])) else "RACES" if races or same and not always else label
            settled = label == "KNOWN" and not before.get("open") or ONCE in os.environ and label in ("KNOWN", "KNOWN-FLAKY")
            open_question = label if settled else "NEW?" if before and ONCE in os.environ and not cause(item).startswith("Test did not run") else "UNKNOWN"
            status = "LOST" if item.get("lost") else open_question if unclear else label if baseline or recorded else "FAILED"
            counts[status] += 1
            group = category(item)
            groups[group].add(file)
            ways = recorded_ways(item["name"], before) if status == "KNOWN" else 0
            often = f", {times} of {len(runs[file])} runs" if status == "UNSTABLE" else f", one of {ways} recorded ways" if ways > 1 else ""
            if status == "RACES":
                often = f", {times} of {len(runs[file])} runs. Not yours: " + (f"it failed in {len(races)} of {len(clean[file])} runs on the clean base too" if races else f"it came and went in {', '.join(same[:3])} too")
            elif status == "UNSTABLE" and clean.get(file):
                often += f", in none of {len(clean[file])} on the clean base, so it counts as yours"
            if status == "KNOWN":
                shown = before.get("commit") or (since["commit"] if since and file not in answers else os.environ.get("NSH_TEST_TIP"))
                often = f", fails on the base {shown[:10]} too" * bool(shown) + ", but its component landed since" * bool(before.get("open")) + often
            if status == "KNOWN-FLAKY":
                red, clean_runs = clean_rate(item["name"], before)
                often = f", failed in {times} of {len(runs[file])} runs, {red} of {clean_runs} on the clean commit"
            print(f"{status} {file} › {item['name']} ({group}{often})\n  {cause(item)}")
            if why := cut_off(cause(item)):
                print(f"  {why}")
            if status in ("NEW", "UNSTABLE") and file in answers and any(label for _, label in classify([item], recorded.get(file, {}))):
                print(f"  The last record shows this failure too, but {len(unpack(answers[file]))} clean runs on your base did not.")
            if stack := item["failure"].get("stack"):
                print(stack)
            if status == "KNOWN-FLAKY" and times == len(runs[file]) and ONCE not in os.environ:
                chance = by_chance(item["name"], runs[file], before)
                once = len(runs[file]) == 1  # More files than are repeated: nobody knows.
                steady += once or chance < RARE
                print("  It ran only once, because too many files failed. Name fewer files to settle it." if once else f"  It failed every time here. By chance alone that happens in about {100 * chance:.0f} of 100 cases, "
                      + ("so your edit most likely made it worse." if chance < RARE else "so it does not count against your edit."))
        for name, (first, alone) in row.get("slow", {}).items():
            counts["SLOW"] += 1
            print(f"SLOW UNDER LOAD {file} › {name}: it passed when the file ran again. The file took {first:.0f} s on the busy machine and {alone:.0f} s then. It counts as passed")
        for name in fixed(results, baseline.get(file, {})):
            counts["FIXED"] += 1
            print(f"FIXED {file} › {name}")
    for group, members in sorted(groups.items()):
        print(f"{group}: {len(members)} files")
    print(f"{len(report)} files in {time.monotonic() - start:.1f}s: {dict(counts)}")
    if not args.record:
        write(directory / "labels.json", dict(counts=counts, answered=sorted(answers)))
    if gone or killed:
        if gone:  # A kill that no file explains may have hit any of them, so then none counts.
            (directory / BROKEN).touch()
        print(f"INFRASTRUCTURE FAILURE: the worker killed or starved test processes ({killed} killed for memory). "
              f"Don't read this run as a result of your edit. Run these {len(gone)} files again:\n"
              f"  loop test {' '.join(sorted(gone)) or '(the same files)'}", flush=True)
        if not args.record:
            return 3
    if args.record:
        files, selected, changes, folder, reports = record()
        complete = {file: baseline[file] for file in files - selected}
        remember(report, baseline, changes, files)
        complete.update(report)
        # Others compare with the first pass meanwhile.
        folder.mkdir(parents=True, exist_ok=True)
        unsettled(folder, args.record).touch()
        publish(folder, args.record, complete)
        settle(complete, report, baseline, args, folder, reports)
        finish(folder, args, complete, report, baseline, files)
        return 0
    if counts["NEW"] + counts["NEW?"] + counts["FAILED"] + counts["UNKNOWN"]:
        return 1
    return 5 if counts["UNSTABLE"] or steady else 0


if __name__ == "__main__":
    if not COMPILER:
        raise SystemExit(2)  # The script that looks for it said what is missing.
    raise SystemExit(main())
