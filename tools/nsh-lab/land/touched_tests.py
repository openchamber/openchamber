"""Whether the test files a landing touches fail more than they did before it. Runs in the checkout of the landing.

  touched_tests.py known LOGS RECORDS PARENT OUT FILE...            what they did before, without running them on the parent
  touched_tests.py guess BEFORE KNOWN REPORTS PARENT COMMIT OPEN FILE...  prints what got worse and writes those files to OPEN
  touched_tests.py judge ...                                              the same, when BEFORE is a run on the parent

A test file only changes in a landing, and that landing ran it. So its newest report among the landings up to the parent says what
it did then, and a record of the clean branch knows all files. Code that landed in between can have moved a result, so nobody is
blamed on this alone: the caller runs the files in OPEN on the parent and compares once more. It can also hide that a test which
such code had repaired fails again. The record after the landing finds that, as it does for every test the landing did not touch."""

from collections import Counter
import gzip
import json
from pathlib import Path
import re
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "loop/tests"))
from baseline import gate_failures, inherit

SKIPPED = ("Skipped", "Todo")


def load(path):
    try:
        with gzip.open(path) as source:
            return json.load(source)
    except (OSError, EOFError, ValueError):
        return {}


def git(*arguments):
    return subprocess.check_output(["git", *arguments], text=True)


def reported(folder):
    return [load(path) for path in Path(folder).glob("*/*/results.json.gz")]


def known(logs, records, parent, files):
    found, left = {}, set(files)
    for commit in git("rev-list", "--first-parent", "-n", "300", parent).split():
        record = load(records / f"{commit}.json.gz")
        # A file that failed once and then passed twice: its last run counts, or the next landing could break one test in it.
        for report in (record, *reported(logs / commit / "again2"), *reported(logs / commit / "reports")):
            for file in left & report.keys():
                found[file] = report[file]
            left -= found.keys()
        if record or not left:
            break  # What a record doesn't have did not exist then, and no landing since then ran it.
    if found and not (records / f"{parent}.json.gz").exists():
        inherit(found, files, records, parent)
    return found


def active(rows):
    return Counter(row["name"] for row in rows if row["status"] not in SKIPPED)


def retitled(name, removed):
    """Whether a removed line held this title: in quotes, or as a template whose ${...} stand for any text."""
    title = name.split(" › ")[-1]
    for line in removed:
        if any(quote + title + quote in line for quote in ("'", '"', "`")):
            return True
        for template in re.findall(r"`([^`]*)`", line):
            fixed = re.split(r"\$\{[^{}]*\}", template)
            # A template without words of its own would match every title.
            if len(fixed) > 1 and re.search(r"\w", "".join(fixed)) and re.fullmatch(".*".join(map(re.escape, fixed)), title, re.DOTALL):
                return True
    return False


def worse(file, now, before, parent, commit):
    """Why this file may not land, in lines."""
    results, old = now["results"], before.get("results", [])
    # A file that could not be built before has no known failures. It has to pass.
    if any(item["name"] == "[file]" for item in old):
        old = []
    lines = []
    if missing := active(old) - active(results):
        removed = [line for line in git("diff", "-U0", parent, commit, "--", file).splitlines() if line.startswith("-") and not line.startswith("---")]
        lines += [f"missing case {name}" for name in missing.elements() if not retitled(name, removed)]
    ran, expected = (sum(active(rows).values()) for rows in (results, old))
    # Taking a commit back also takes the cases that it added. They are looked for by name above.
    reverted = git("log", "--format=%H", "--extended-regexp", "--grep=^This takes back [0-9a-f]{40}\\.", f"{parent}..{commit}", "--", file)
    if ran < expected and not reverted:
        lines.append(f"ran {ran} cases, {expected} on the parent")
    failed, allowed = gate_failures(results, before if old else {}), sum(item["status"] == "Failed" for item in old)
    if not results or any(item["name"] == "[file]" for item in results) or failed > allowed:
        lines.append(f"{failed} failed, {allowed} on the parent")
    return lines


def main():
    verb, *arguments = sys.argv[1:]
    if verb == "known":
        logs, records, parent, out, *files = arguments
        with gzip.open(out, "wt") as target:
            json.dump(known(Path(logs), Path(records), parent, files), target)
        return 0
    before, recorded, reports, parent, commit, unsettled, *files = arguments
    previous, (current,) = load(before), reported(reports)
    if missing := set(files) - current.keys():
        print(f"No report for {' '.join(sorted(missing))}")
        return 1
    for file, row in load(recorded).items():
        # One run on the parent does not show what fails now and then.
        previous.get(file, {}).update({key: row[key] for key in ("flaky", "ways") if key in row and file in previous})
    existed = set(git("ls-tree", "-r", "--name-only", parent, "--", *files).splitlines())
    left = []
    for file in files:
        lines = worse(file, current[file], previous.get(file, {}), parent, commit)
        # The caller has the parent's results at last. Until then a file nobody knows is open, and so is one that got worse.
        if lines or file in existed and file not in previous:
            left.append(file)
        for line in lines:
            # Only a verdict may look like one: the queue takes the files it names for the culprits.
            print(f"FAILED TEST {file}: {line}" if verb == "judge" else f"Goes to the parent: {Path(file).name}, {line}")
    Path(unsettled).write_text("".join(f"{file}\n" for file in left))
    return 0


if __name__ == "__main__":
    sys.exit(main())
