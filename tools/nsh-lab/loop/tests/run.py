"""NSH headless tests. Paths are relative to packages/nsh or the repository root."""

import argparse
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

from baseline import RUNNER, affected, borrow, category, cause, check_coverage, classify, clean_rate, disagree, fixed, incomplete, judge, lost, observe, outcome, pack, publish, racy, read, recall, recorded_ways, save, unpack, unsettled, write
from engine import NSH, ROOT, TOOLS, run
from pool import LANDING, RECORD, Pool


# A test that never passes can fail in a second way so rarely that five runs show it once. More runs cost only its own file.
ROUNDS, RARE_ROUNDS = 4, 12
# Clean runs of a file that races, over all tips with the same inputs. A failure counts once two runs showed it, so a test that fails
# in a fifth of its runs is then missed one time in 95.
ENOUGH = 30
# Above this the edit broke something general, and repeats would only take the pool from others.
REPEATED = 40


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


async def suite(files, jobs, timeout, journal=None):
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
                await turn(pool)
                file = left.pop(0)
            try:
                await one(file)
            finally:
                pool.give(min(jobs, pool.state["held"] - 1 + len(left)))

    async def one(file):
        start = time.monotonic()
        results, deps = await run(ROOT / file, timeout)
        report[file] = dict(results=results, deps=deps, seconds=round(time.monotonic() - start, 2))
        if journal is not None:
            journal.write(json.dumps([file, report[file]], ensure_ascii=False) + "\n")
            journal.flush()

    async def progress():
        """Says how far a long run is. A line that nobody confirms also shows a connection that broke without a word: the
        system then closes it after about 15 minutes, and `turn` stops the run."""
        while True:
            await asyncio.sleep(TOLD_EVERY)
            print(f"{len(report)} of {len(files)} files done", flush=True)

    with Pool(os.environ.get("NSH_TEST_POOL", TOOLS.parent / "test-pool"), copy, min(jobs, len(left))) as pool:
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


def repeat(report, baseline, args):
    """Runs files with failures the clean commit didn't show up to twice more, to tell steady failures from occasional ones."""
    runs, gone = {file: [row["results"]] for file, row in report.items()}, set()
    doubtful = sorted(file for file, row in report.items() if not incomplete(row) and not lost(baseline.get(file, row))
                      and any(not label for _, label in classify(row["results"], baseline.get(file, {}))))
    flaky = sorted({file for file, row in report.items() if any(label == "KNOWN-FLAKY" for _, label in classify(row["results"], baseline.get(file, {})))} - set(doubtful))
    if len(doubtful) > REPEATED:
        print(f"{len(doubtful)} files have new failures, too many to repeat; all of them count as NEW", flush=True)
        return runs, gone
    chosen = doubtful + flaky[:REPEATED - len(doubtful)]
    for _ in range(2 if chosen else 0):
        print(f"Running {len(chosen)} files again: {len(doubtful)} with new failures, {len(chosen) - len(doubtful)} with flaky ones", flush=True)
        rows, left = {}, chosen
        for attempt in range(2):
            killed = kills()
            rows.update(asyncio.run(suite(left, args.jobs, args.timeout)))
            # A kill that no file reports may have hit any of them.
            left = [file for file in left if lost(rows[file])] or (left if kills() > killed else [])
            if not left:
                break
            print(f"Repeating {', '.join(left)} lost a process{'; once more' if attempt == 0 else ''}", flush=True)
        gone.update(left)
        for file in rows.keys() - set(left):
            runs[file].append(rows[file]["results"])
    return runs, gone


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
        report[file] = recall(row, [row], [*unpack(old, "earlier"), *unpack(old)][-ENOUGH:])[0]
        kept += 1
    print(f"Only the runner changed for {len(alone)} files, and {kept} of them keep what earlier runs showed", flush=True)


def queued():
    """Another tip waits for its record."""
    return len(list((TOOLS.parent / "tips").glob("*/record.json"))) > 1


def settle(complete, report, baseline, args, folder, reports):
    """Repeats files of a clean commit to find the tests that only sometimes fail.

    `report` holds the files this record ran. Their inputs changed, so what earlier commits showed doesn't count: they repeat if they
    came out differently than before or are known to race. Of the others only the known races repeat, until they have ENOUGH clean
    runs, and only while no other tip waits. Those add to the runs of earlier commits, which had the same inputs."""
    start, (races, calm) = time.monotonic(), racy(folder, reports)
    before = {file: row for file, row in baseline.items() if not incomplete(row)}
    observed = {file: [row] for file, row in report.items() if not incomplete(row) and (
        file in races or file in before and (before[file].get("flaky") or before[file].get("ways") or outcome(before[file]) != outcome(row)))}
    always = {file for file in observed if file in races or before.get(file, {}).get("flaky") or before.get(file, {}).get("ways")}
    carried = {file: unpack(row) for file, row in complete.items() if (file in races or row.get("flaky")) and file not in report and not incomplete(row)}
    carried = {file: rows for file, rows in carried.items() if len(rows) < ENOUGH} if not queued() else {}
    observed.update(carried)
    left = sorted(observed)
    for number in range(RARE_ROUNDS):
        if not left:
            break
        print(f"Running {len(left)} files again: {len(carried.keys() & set(left))} known races with the same inputs, {len(set(left) - carried.keys())} that this record ran", flush=True)
        for file, row in asyncio.run(suite(left, args.jobs, args.timeout)).items():
            if not incomplete(row):
                observed[file].append(row)
        if queued():
            print("Another tip waits for its record, so the other repeats are left to later records", flush=True)
            break
        if number + 1 >= ROUNDS:
            left = [file for file in left if file not in carried and observe(observed[file])[2]]
        else:
            # A change that repeats is real. Only files that disagree with themselves need more runs.
            left = [file for file in left if (len(observed[file]) < ENOUGH if file in carried else file in always or disagree(observed[file]))]
    found = Counter()
    for file, rows in observed.items():
        earlier = unpack(complete[file], "earlier") if len(rows) < ENOUGH else []
        complete[file], extra, _ = recall(complete[file], rows, earlier)
        found.update({key: len(items) for key, items in extra.items()})
        if disagree(rows):
            races.add(file)
            calm.pop(file, None)
        elif len(rows) >= ENOUGH:
            races.discard(file)
            calm[file] = time.time()
    write(folder / "racy.json", dict(files=sorted(races & complete.keys()), calm=calm))
    print(f"{len(observed)} files repeated in {time.monotonic() - start:.0f}s, {len(carried)} of them with the same inputs as before: {found['flaky']} flaky failures, "
          f"{found['ways']} more ways that failing tests fail. {len(races & complete.keys())} files are known to race.", flush=True)


def note_races(runs, files, baseline, changes, directory):
    """Files that this edit doesn't reach and that still came out differently than on the clean commit. The next record repeats them."""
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
        return "Its record has not started yet"
    return f"Its record has finished {sum(1 for _ in journals[-1].open())} of {total[-1]} files"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--all", action="store_true")
    mode.add_argument("--affected", action="store_true")
    mode.add_argument("--record")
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
    baseline = read(folder, tip)
    # The landing gate runs outside the loop's folders, so this never stops it. It has its own answer to a skipped parent.
    skipped = tip and not baseline and not args.record and (TOOLS.parent / "tips" / tip / "skipped").exists()
    waiting = tip and not baseline and not args.record and (TOOLS.parent / "tips" / tip / "record.json").exists()
    nearest = json.loads(Path(os.environ["NSH_TEST_NEAREST"]).read_text()) if (skipped or waiting) and "NSH_TEST_NEAREST" in os.environ else None
    recorded = read(folder, nearest["commit"]) if nearest else {}
    if skipped and not recorded:
        print(f"There is no baseline for {tip[:10]} and there will be none, because a newer tip replaced it before its record started: run loop update", flush=True)
        return 4
    if not recorded:
        print(f"Comparing with {tip[:10]}" if baseline else "No clean baseline for this revision. All failures count.", flush=True)
    if tip and not baseline and not recorded and not args.affected and not args.record:
        print(f"{progress(tip)}.", flush=True)
    if (baseline or recorded) and unsettled(folder, nearest["commit"] if recorded else tip).exists():
        print("Its record is still repeating files: some known flaky failures may show as NEW or UNSTABLE until it is done", flush=True)
    files = set(discover())
    changes = set(json.loads(Path(args.changes).read_text())) if args.changes else set()
    if not files:
        parser.error("no NSH tests found; run from the repository root")
    reached, unknown = None, set()
    if recorded:
        baseline, reached, unknown = borrow(files, recorded, set(nearest["changes"]), changes)
        state = f"{tip[:10]} has no record yet" if waiting else f"{tip[:10]} was never recorded"
        if args.affected and not baseline and reached == files:
            print(f"{state}, and since the last record, {nearest['commit'][:10]}, something landed that every test depends on. "
                  "The whole suite would run and give no verdict: " + (f"name the test files of what you changed, or wait. {progress(tip)}" if waiting else "run loop update"), flush=True)
            return 4
        print(f"{state}. Comparing with {nearest['commit'][:10]}, the last record before it. "
              f"What landed in between changed something that {len(unknown)} of {len(files)} files read: their failures are UNKNOWN until "
              + (f"the record is there. {progress(tip)}" if waiting else "loop update"), flush=True)
    if args.affected and not baseline and not recorded and tip:
        print(f"There is no baseline for {tip[:10]} yet, so the affected files are unknown. {progress(tip)}.\n"
              "Name the test files of what you changed: loop test tests/ui/button.test.tsx\n"
              "loop test --all runs the whole suite, and every failure counts as new.", flush=True)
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
        print(f"Resuming the repeats of {args.record[:10]}", flush=True)
        settle(complete, report, baseline, args, folder, reports)
        publish(folder, args.record, complete)
        unsettled(folder, args.record).unlink()
        return 0
    print(f"Running {len(selected)} of {len(files)} files", flush=True)
    # Start the longest files first so one chat test doesn't hold up the rest at the end.
    order = sorted(selected, key=lambda f: (-(recorded or baseline).get(f, {}).get("seconds", 0), "/tests/app/" not in f, f))
    copy = Path(os.environ.get("LOOP_WORK", ROOT)).name
    directory = reports / copy / str(time.time_ns())
    directory.mkdir(parents=True)
    print(f"Report: {directory}", flush=True)
    partial = directory / "results.partial.jsonl"
    with partial.open("w") as journal:
        report = asyncio.run(suite(order, args.jobs, args.timeout, journal))
    for file, row in report.items():
        if file in baseline:
            check_coverage(row["results"], baseline[file]["results"], file in changes)
    gone = {file for file in order if lost(report[file])}
    if gone and args.record:
        # Without this record nobody can select affected tests, so it is published even if a file is lost twice.
        print(f"Running {len(gone)} lost files again", flush=True)
        report.update(asyncio.run(suite(sorted(gone), args.jobs, args.timeout)))
        gone = {file for file in gone if lost(report[file])}
    save(directory / "results.json.gz", report)
    partial.unlink()
    killed = kills()
    runs = {file: [row["results"]] for file, row in report.items()}
    if baseline and not args.record:
        again, more = repeat({file: row for file, row in report.items() if file not in unknown}, baseline, args)
        runs.update(again)
        gone |= more
        if any(len(results) > 1 for results in runs.values()):
            save(directory / "repeats.json.gz", {file: results[1:] for file, results in runs.items() if len(results) > 1})
        # What a shell changed on the worker is not in the list of changes.
        if args.changes and not gone and not killed and os.environ.get("NSH_TEST_SHELL") != "1":
            note_races(runs, files, baseline, changes, directory)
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
        for item, label, times in judge(runs[file], baseline.get(file, {})):
            status = "LOST" if item.get("lost") else "UNKNOWN" if unclear else label if baseline or recorded else "FAILED"
            counts[status] += 1
            group = category(item)
            groups[group].add(file)
            ways = recorded_ways(item["name"], baseline.get(file, {})) if status == "KNOWN" else 0
            often = f", {times} of {len(runs[file])} runs" if status == "UNSTABLE" else f", one of {ways} recorded ways" if ways > 1 else ""
            if status == "KNOWN-FLAKY":
                red, clean = clean_rate(item["name"], baseline[file])
                often = f", failed in {times} of {len(runs[file])} runs, {red} of {clean} on the clean commit"
            print(f"{status} {file} › {item['name']} ({group}{often})\n  {cause(item)}")
            if stack := item["failure"].get("stack"):
                print(stack)
            if status == "KNOWN-FLAKY" and times == len(runs[file]):
                steady += 1
                print("  It failed every time here. Run the file several times and compare the rates: your edit may have made it worse.")
        for name in fixed(results, baseline.get(file, {})):
            counts["FIXED"] += 1
            print(f"FIXED {file} › {name}")
    for group, members in sorted(groups.items()):
        print(f"{group}: {len(members)} files")
    print(f"{len(report)} files in {time.monotonic() - start:.1f}s: {dict(counts)}")
    if gone or killed:
        print(f"INFRASTRUCTURE FAILURE: the worker killed or starved test processes ({kills()} killed for memory). "
              f"Don't read this run as a result of your edit. Run these {len(gone)} files again:\n"
              f"  loop test {' '.join(sorted(gone)) or '(the same files)'}", flush=True)
        if not args.record:
            return 3
    if args.record:
        complete = {file: baseline[file] for file in files - selected}
        remember(report, baseline, changes, files)
        complete.update(report)
        # Others compare with the first pass meanwhile.
        folder.mkdir(parents=True, exist_ok=True)
        unsettled(folder, args.record).touch()
        publish(folder, args.record, complete)
        settle(complete, report, baseline, args, folder, reports)
        publish(folder, args.record, complete)
        unsettled(folder, args.record).unlink()
        return 0
    if counts["NEW"] + counts["FAILED"] + counts["UNKNOWN"]:
        return 1
    return 5 if counts["UNSTABLE"] or steady else 0


if __name__ == "__main__":
    raise SystemExit(main())
