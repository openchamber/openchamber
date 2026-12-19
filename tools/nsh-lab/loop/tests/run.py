"""NSH headless tests. Paths are relative to packages/nsh or the repository root."""

import argparse
import hashlib
import asyncio
import json
import os
from pathlib import Path
import time
import subprocess
from collections import Counter, defaultdict

from baseline import affected, category, cause, check_coverage, classify, publish, read, save
from engine import NSH, ROOT, TOOLS, run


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


async def suite(files, jobs, timeout, journal=None):
    slots = asyncio.Semaphore(jobs)
    report = {}

    async def one(file):
        async with slots:
            start = time.monotonic()
            results, deps = await run(ROOT / file, timeout)
            report[file] = dict(results=results, deps=deps, seconds=round(time.monotonic() - start, 2))
            if journal is not None:
                journal.write(json.dumps([file, report[file]], ensure_ascii=False) + "\n")
                journal.flush()

    await asyncio.gather(*(one(file) for file in files))
    return report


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
    files = set(discover())
    changes = set(json.loads(Path(args.changes).read_text())) if args.changes else set()
    if not files:
        parser.error("no NSH tests found; run from the repository root")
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
    save(directory / "results.json.gz", report)
    partial.unlink()
    counts = Counter()
    groups = defaultdict(set)
    for file, row in sorted(report.items()):
        results = row["results"]
        counts.update(item["status"] for item in results)
        if len(report) <= 20:
            print(f"{file}: {len(results)} tests in {row['seconds']}s")
        for item, old in classify(results, baseline.get(file, {}).get("results", [])):
            status = "KNOWN" if old else "NEW" if baseline else "FAILED"
            counts[status] += 1
            group = category(item)
            groups[group].add(file)
            print(f"{status} {file} › {item['name']} ({group})\n  {cause(item)}")
            if stack := item["failure"].get("stack"):
                print(stack)
    for group, members in sorted(groups.items()):
        print(f"{group}: {len(members)} files")
    print(f"{len(report)} files in {time.monotonic() - start:.1f}s: {dict(counts)}")
    if args.record:
        complete = {file: baseline[file] for file in files - selected}
        complete.update(report)
        publish(folder, args.record, complete)
        return 0
    return int(counts["Failed"] > counts["KNOWN"])


if __name__ == "__main__":
    raise SystemExit(main())
