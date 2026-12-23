"""NSH headless tests. Paths are relative to packages/nsh or the repository root."""

import argparse
import hashlib
import asyncio
import json
import os
import re
from pathlib import Path
import time
import subprocess
from collections import Counter, defaultdict

from baseline import affected, category, cause, check_coverage, classify, clean_rate, fixed, incomplete, judge, lost, observe, outcome, publish, read, recorded_ways, save, unsettled
from engine import NSH, ROOT, TOOLS, run
from pool import Pool


# A test that never passes can fail in a second way so rarely that five runs show it once. More runs cost only its own file.
ROUNDS, RARE_ROUNDS = 4, 12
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


async def turn(pool):
    """Waits for a place in the pool all copies share."""
    while wait := pool.take():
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
    copy = Path(os.environ.get("LOOP_WORK", ROOT)).name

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

    with Pool(os.environ.get("NSH_TEST_POOL", TOOLS.parent / "test-pool"), copy, min(jobs, len(left))) as pool:
        gate = asyncio.Lock()
        await asyncio.gather(*(worker(pool, gate) for _ in range(min(jobs, len(left)))))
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


def settle(report, baseline, args):
    """Repeats the files of a clean commit that came out differently than before, to find the tests that only sometimes fail."""
    before = {file: baseline[file] for file in report if file in baseline and not incomplete(baseline[file])}
    observed = {file: [report[file]] for file, row in before.items() if not incomplete(report[file])
                and (row.get("flaky") or row.get("ways") or outcome(row) != outcome(report[file]))}
    left = sorted(observed)
    for number in range(RARE_ROUNDS):
        if not left:
            break
        print(f"Running {len(left)} files again that differ from the previous baseline or between runs", flush=True)
        for file, row in asyncio.run(suite(left, args.jobs, args.timeout)).items():
            if not incomplete(row):
                observed[file].append(row)
        # A change that repeats is real. Only files that disagree with themselves need more runs.
        left = [file for file in left if observe(observed[file])[2]] if number + 1 >= ROUNDS else [
            file for file in left if before[file].get("flaky") or before[file].get("ways") or any(outcome(row) != outcome(observed[file][0]) for row in observed[file])]
    found = Counter()
    for file, rows in observed.items():
        report[file]["results"], extra, _ = observe(rows)
        for key, items in extra.items():
            report[file].pop(key, None)
            if items:
                report[file][key] = items
                found[key] += len(items)
    print(f"{len(observed)} files repeated: {found['flaky']} flaky failures, {found['ways']} more ways that failing tests fail", flush=True)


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
    baseline = read(folder, tip)
    print(f"Comparing with {tip[:10]}" if baseline else "No clean baseline for this revision. All failures count.", flush=True)
    if baseline and unsettled(folder, tip).exists():
        print("Its record is still repeating files: some known flaky failures may show as NEW or UNSTABLE until it is done", flush=True)
    files = set(discover())
    changes = set(json.loads(Path(args.changes).read_text())) if args.changes else set()
    if not files:
        parser.error("no NSH tests found; run from the repository root")
    if args.affected and not baseline and tip:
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
        selected = affected(files, baseline, changes) if args.changes else files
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
        settle(report, baseline, args)
        publish(folder, args.record, complete)
        unsettled(folder, args.record).unlink()
        return 0
    print(f"Running {len(selected)} of {len(files)} files", flush=True)
    # Start the longest files first so one chat test doesn't hold up the rest at the end.
    order = sorted(selected, key=lambda f: (-baseline.get(f, {}).get("seconds", 0), "/tests/app/" not in f, f))
    # The worker replaces an overlay on a tip change. Keep evidence outside its lifetime.
    reports = Path(os.environ.get("NSH_TEST_REPORTS", TOOLS.parent / "test-reports"))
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
        runs, more = repeat(report, baseline, args)
        gone |= more
        if any(len(results) > 1 for results in runs.values()):
            save(directory / "repeats.json.gz", {file: results[1:] for file, results in runs.items() if len(results) > 1})
    counts, steady = Counter(), 0
    groups = defaultdict(set)
    for file, row in sorted(report.items()):
        results = row["results"]
        counts.update(item["status"] for item in results)
        if len(report) <= 20:
            print(f"{file}: {len(results)} tests in {row['seconds']}s")
        unknown = file in baseline and lost(baseline[file])
        if unknown:
            print(f"UNKNOWN {file}: the worker lost this file on the clean commit too, so nothing says which failures are yours")
        for item, label, times in judge(runs[file], baseline.get(file, {})):
            status = "LOST" if item.get("lost") else "UNKNOWN" if unknown else label if baseline else "FAILED"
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
        complete.update(report)
        # Others compare with the first pass meanwhile.
        folder.mkdir(parents=True, exist_ok=True)
        unsettled(folder, args.record).touch()
        publish(folder, args.record, complete)
        settle(report, baseline, args)
        publish(folder, args.record, complete)
        unsettled(folder, args.record).unlink()
        return 0
    if counts["NEW"] + counts["FAILED"] + counts["UNKNOWN"]:
        return 1
    return 5 if counts["UNSTABLE"] or steady else 0


if __name__ == "__main__":
    raise SystemExit(main())
