"""Reads many React fixtures again and compares them with the archive, without crowding out builds. Stores no reference.

    loop inspect 'python3 -B tools/nsh-lab/loop/sweep.py [--again] [UNIT...]'   # all archived units if none is named
    loop inspect 'python3 -B tools/nsh-lab/loop/sweep.py --report'

Results are in LOOP_WORK/sweep/results.jsonl, one line per unit, so a repeated command goes on where the last one stopped.
Exit 0: every unit has a result. 75: time is up, run it again. 1: the reader does not work. 2: memory ran out, do not repeat it blindly.
"""

import argparse
import collections
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import time

import captures

GIB = 2**30
# Memory without file cache, which the kernel takes back by itself: below START to begin a reader, below STOP to go on.
START, STOP, READERS, BATCH, LONGEST = 18 * GIB, 24 * GIB, 2, 12, 80 * 60
SLICE = Path(f"/sys/fs/cgroup/user.slice/user-{os.getuid()}.slice/user@{os.getuid()}.service/nshbuilds.slice")
OUT = Path(os.environ["LOOP_WORK"]) / "sweep"
RESULTS = OUT / "results.jsonl"
BROKEN = re.compile("CDP connection closed")
STARTED = time.time()


def say(text):
    print(f"{time.strftime('%H:%M:%S')} {text}", flush=True)


def used():
    stat = dict(line.split() for line in (SLICE / "memory.stat").read_text().splitlines())
    return int((SLICE / "memory.current").read_text()) - int(stat["active_file"]) - int(stat["inactive_file"])


def shortages():
    """How often the slice itself had none left. Its count of kills has those of commands that went over a limit of their own too."""
    return int(re.search(r"^oom (\d+)", (SLICE / "memory.events.local").read_text(), flags=re.M)[1])


def record():
    """Whether a full baseline record runs. Then one reader works beside it, not two. A state that cannot be read counts as one."""
    units = subprocess.run(["systemctl", "--user", "list-units", "nsh-record-*", "nsh-loop-record_*", "--no-legend", "--plain"], capture_output=True, text=True, check=False)
    if units.returncode:
        return True
    if units.stdout.strip():
        # A record of a few files is no full record. One that has not said how many it runs counts as full.
        logs = sorted(Path(os.environ["LOOP_WORK"]).parents[1].glob("record-*.log"), key=lambda path: path.stat().st_mtime)
        counts = re.findall(r"^Running (\d+) of (\d+) files", logs[-1].read_text(errors="replace"), flags=re.M) if logs else []
        if not counts or int(counts[-1][0]) * 2 > int(counts[-1][1]):
            return True
    return False


def busy(limit=START):
    """Why nothing may be read now, or None."""
    held = used()
    return f"the slice holds {held / GIB:.1f} GiB without file cache" if held >= limit else None


def watches():
    count = 0
    for info in Path("/proc").glob("[0-9]*/fdinfo/*"):
        try:
            count += info.read_text().count("inotify wd:")
        except OSError:
            pass
    return count


def done():
    return {(row := json.loads(line))["unit"]: row for line in RESULTS.read_text().splitlines()} if RESULTS.exists() else {}


def tree():
    """What is in this checkout now. A result from other sources can be out of date."""
    return json.loads((OUT.parent / "state.json").read_text())["tree"]


def keep(row):
    row["tree"] = tree()
    with RESULTS.open("a") as results:
        results.write(json.dumps(row, ensure_ascii=False) + "\n")


def judge(folder, unit, lines, full):
    row = {"unit": unit, "fonts": "all" if full else "basic", "schemes": {}}
    for scheme in captures.SCHEMES:
        new, old = json.loads((folder / f"{unit}.{scheme}.json").read_text()), captures.stored(lines, unit, scheme)
        kind = "same" if new == old else "glyphs" if captures.only_glyphs(old, new) else "diff"
        row["schemes"][scheme] = {"kind": kind, "elements": [len(old["nodes"]), len(new["nodes"])]}
        if kind == "diff":
            row["schemes"][scheme].update(differences=captures.differences(old, new), otherFonts=captures.other_fonts(old, new),
                                          lacksWeight=[] if full else captures.between(old, new))
    return row


class Reader:
    def __init__(self, number, full, units):
        self.folder, self.full, self.units = OUT / f"reader-{number}", full, units
        self.folder.mkdir(parents=True, exist_ok=True)
        shutil.rmtree(self.folder / "reads", ignore_errors=True)  # The reader keeps an earlier read of a unit, whatever Chrome it came from.
        for unit in units:
            for scheme in captures.SCHEMES:
                (self.folder / f"{unit}.{scheme}.json").unlink(missing_ok=True)
        self.log = self.folder / "log"
        fonts = {} if full else {"FONTCONFIG_FILE": str(captures.KIT / "basic-fonts.conf")}
        with self.log.open("w") as log:
            self.process = subprocess.Popen(["node", str(captures.KIT / "recapture.mjs"), str(self.folder), *units], env={**os.environ, **fonts}, stdout=log, stderr=log, start_new_session=True)

    def stop(self):
        self.process.terminate()
        try:
            self.process.wait(30)
        except subprocess.TimeoutExpired:
            os.killpg(self.process.pid, signal.SIGKILL)
            self.process.wait()

    def collect(self, lines, stopped, broken):
        """Stores what was read or failed by itself. A unit whose Chrome went away is read again, and the third time counts.
        The units after it fail with it and are not to blame, nor is any of them when the reader was stopped."""
        text = self.log.read_text(errors="replace")
        failures = {part.split(":", 1)[0]: part.split(":", 1)[1].strip() for part in re.split(r"^FAILED ", text, flags=re.M)[1:]}
        failures = {unit: re.split(r"^(?:read|  again)", reason, flags=re.M)[0].strip() for unit, reason in failures.items()}
        read, gone = 0, False
        for unit in self.units:
            whole = all(f"read  {unit} {scheme}:" in text for scheme in captures.SCHEMES)
            if whole:
                keep(judge(self.folder, unit, lines, self.full))
            elif unit in failures and (not stopped or re.search(rf"^FAILED {re.escape(unit)}: .*^(?:read  |FAILED )", text, flags=re.M | re.S)):  # Another unit followed, so the stop did not cause it.
                if BROKEN.search(failures[unit]):
                    if stopped or gone:
                        continue
                    gone = True
                    broken[unit] += 1
                    if broken[unit] < 3:
                        continue
                keep({"unit": unit, "fonts": "all" if self.full else "basic", "failed": failures[unit][:3000]})
            else:
                continue
            read += 1
        if not read and not stopped:
            say("a reader ended without reading anything:\n" + text[-1500:])
        return read


def report():
    """What the results say, the same for both schemes only once."""
    rows, now = done().values(), tree()
    differ = [(row, next(s for s in row["schemes"].values() if s["kind"] == "diff")) for row in rows if any(s["kind"] == "diff" for s in row.get("schemes", {}).values())]
    failed = [row for row in rows if "failed" in row]
    print(f"{len(rows)} read, {len(differ)} differ, {len(failed)} failed, {sum(row.get('tree') != now for row in rows)} read from other sources than this checkout has now")
    for row, scheme in differ:
        found = scheme["differences"]
        print(f"DIFF   {row['unit']}: {len(found)} differences, {scheme['otherFonts']} texts in other fonts" + "".join(f"\n         {text[:200]}" for text in found[:4]))
    for row in failed:
        print(f"FAILED {row['unit']}: {' '.join(row['failed'].split())[:300]}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("units", nargs="*", metavar="UNIT")
    parser.add_argument("--again", action="store_true", help="forget the earlier results of these units first")
    parser.add_argument("--report", action="store_true", help="only print what the results say")
    args = parser.parse_args()
    os.chdir(os.environ["LOOP_REPO"])
    OUT.mkdir(exist_ok=True)
    if args.report:
        return report()
    lines = captures.read(captures.ARCHIVE)
    archived = list(dict.fromkeys(unit for unit, _ in lines))
    if unknown := set(args.units) - set(archived):
        sys.exit(f"Not in the archive: {', '.join(sorted(unknown))}. Read these with loop recapture --check.")
    units = list(dict.fromkeys(args.units)) or archived
    if args.again:
        kept = [row for unit, row in done().items() if unit not in units]
        RESULTS.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in kept))
    full = {unit: any(captures.all_fonts(json.loads(lines[unit, scheme])) for scheme in captures.SCHEMES if (unit, scheme) in lines) for unit in units}
    say(f"{len(units)} units, {len(done().keys() & set(units))} finished, {sum(full.values())} read with all fonts, {watches()} file watches in use")
    waited, empty, broken = None, 0, collections.Counter()
    while True:
        finished = done()
        left = [unit for unit in units if unit not in finished]
        if not left:
            say("every unit has a result")
            return 0
        if time.time() - STARTED > LONGEST:
            say(f"time is up, {len(left)} left")
            return 75
        if reason := busy():
            if reason.split(" holds")[0] != waited:
                say(f"waiting: {reason}")
                waited = reason.split(" holds")[0]
            time.sleep(20)
            continue
        waited = None
        readers, short = [], shortages()
        for number in range(1 if record() else READERS):
            taken = {unit for reader in readers for unit in reader.units}
            free = [unit for unit in left if unit not in taken]
            if number and free:
                time.sleep(15)  # The first one's Chrome counts before the second starts.
                if busy():
                    break
            if free:
                readers.append(Reader(number, full[free[0]], [unit for unit in free if full[unit] == full[free[0]]][:BATCH]))
        began, stopped, peak = time.time(), None, 0
        while any(reader.process.poll() is None for reader in readers):
            peak = max(peak, used())
            stopped = ("out of memory" if shortages() > short else None) or busy(STOP) or ("time is up" if time.time() - STARTED > LONGEST + 300 else None)
            if stopped:
                for reader in readers:
                    reader.stop()
                break
            time.sleep(3)
        read = sum(reader.collect(lines, stopped, broken) for reader in readers)
        rows = {unit: row for unit, row in done().items() if unit in full}
        failed, differ = sum("failed" in row for row in rows.values()), sum(any(s["kind"] == "diff" for s in row.get("schemes", {}).values()) for row in rows.values())
        say(f"{read} in {time.time() - began:.0f}s, peak {peak / GIB:.1f} GiB; {len(rows.keys() & set(units))}/{len(units)} finished, {differ} differ, {failed} failed{f'; stopped: {stopped}' if stopped else ''}")
        if shortages() > short:
            say("STOPPED FOR GOOD: the builds had no memory left while readers ran")
            return 2
        empty = 0 if read or stopped else empty + 1
        if empty == 3:
            say("three rounds without a result")
            return 1


if __name__ == "__main__":
    sys.exit(main())
