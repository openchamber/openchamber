"""Results of clean commits, indexed by the inputs the NSH bundler actually read."""

import contextlib
import functools
import gzip
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from collections import Counter, defaultdict


def read(folder, revision):
    if not revision:
        return {}
    path = target(folder, revision)
    if not path.exists():
        return {}
    with gzip.open(path, "rt") as source:
        return json.load(source)


def target(folder, revision):
    if not re.fullmatch("[0-9a-f]{40}", revision):
        raise ValueError(f"Expected a full commit id: {revision}")
    return folder / f"{revision}.json.gz"


def save(path, report):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        try:
            with gzip.open(tmp, "wt", compresslevel=2) as out:
                json.dump(report, out, separators=(",", ":"), ensure_ascii=False)
            tmp.flush()
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


# Sync and transcripts do nothing until TypeScript calls them. The rest of the crate also changes the engine under every
# test: lib.rs registers it all, collation orders text and highlight colors it.
CALLED_NATIVE = re.compile(r"packages/nsh/ext/openchamber-native/src/(?:sync|transcript)/.+\.rs")
SCRIPTS = (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts")
NATIVE_IMPORT = re.compile(rb"""["'`]openchamber-native["'`/]""")
NATIVE_ALIAS = re.compile(rb""":\s*"openchamber-native["/]""")  # Another name for it in nsh.json. The dependency is a key there.


FIXTURES = "packages/nsh/tests/fixtures/"


def sources(baseline):
    """The text of every file that any test's bundle was made of. A deleted one is a change of its own."""
    for path in set().union(*(row["deps"] for row in baseline.values())):
        if path.endswith((*SCRIPTS, "nsh.json")):
            with contextlib.suppress(FileNotFoundError, IsADirectoryError):
                yield path, Path(path).read_bytes()


def fixture_readers(baseline, changed):
    """The files that may open these recorded fixtures. A test opens them by path while it runs, so the bundler doesn't
    see it. A path can be put together from parts, so naming the folder is enough. None if our Rust has one built in."""
    names = "|".join(sorted({re.escape(path.removeprefix(FIXTURES).split("/")[0]) for path in changed}))
    named = re.compile(rf"""fixtures/(?:{names})(?![\w-])""".encode())
    if any(named.search(path.read_bytes()) for path in Path("packages/nsh/ext").rglob("*.rs") if "target" not in path.parts):
        return None
    folder = re.compile(rb"""tests/fixtures|["'`]fixtures["'`]""")
    return {path for path, text in sources(baseline) if folder.search(text) or named.search(text)}


def native_importers(baseline):
    """The TypeScript files that import our Rust, of all that any test's bundle was made of. None if they may
    import it under another name."""
    found = set()
    for path, text in sources(baseline):
        config = path.endswith("nsh.json")  # Every test reads it, and it names the module as a dependency.
        if config and NATIVE_ALIAS.search(text):
            return None
        if not config and NATIVE_IMPORT.search(text):
            found.add(path)
    return found


# What runs the tests. It decides neither the code under a test nor what the test asks for.
RUNNER = {f"tools/nsh-lab/loop/tests/{name}" for name in ("baseline.py", "engine.py", "run.py", "pool.py", "install.sh", "test_bundle.rs")}

# How many files a change of the runner alone runs. If one of them comes out differently, the record runs them all.
SAMPLE = 48
# How many files `loop test` runs by itself. In 22 of 27 landings that broke a test, one of these 40 showed it.
CLOSEST = 40
# The same for shared code when the whole edit is `small`. The record after the landing runs all the others.
FEW = 8
# The own tests of edited components are not cut to that: 48 files took 6 seconds. Only an edit of the whole app has more than this.
OWN_TESTS = 200
# A source that more files than this import is shared code. Nineteen of twenty components have fewer.
IMPORTERS = 5
IMPORT = re.compile(r"""(?:from|import)\s*\(?\s*["'](\.[^"']+)["']""")
SRC = Path("packages/nsh/src")


def spread(files, number):
    """This many files, evenly from the whole list."""
    ordered = sorted(files)
    number = min(number, len(ordered))
    return [ordered[index * len(ordered) // number] for index in range(number)]


def importers():
    """Which sources of the app import a source, by its path without the ending."""
    found = defaultdict(set)
    for path in SRC.rglob("*.ts*"):
        for target in IMPORT.findall(path.read_text(errors="replace")):
            name = re.sub(r"(/index)?(\.[jt]sx?)?$", "", os.path.normpath(path.parent / target))
            found[name].add(str(path))
    return found


def aliased():
    """The sources that stand in for a package. Everybody imports them by its name, also packages/ui."""
    config = SRC.with_name("nsh.json")
    names = json.loads(config.read_text()).get("resolve", {}).get("alias", {}).values() if config.exists() else ()
    return {os.path.normpath(config.parent / name) for name in names if isinstance(name, str) and name.startswith("./")}


def components(files, changes):
    """The own tests of every changed path that belongs to one component: they have its name. A part of a component without a test
    has those of the files that import it. Shared code is not in the answer."""
    stem = lambda path: Path(path).name.split(".")[0]
    tests, used, stand_ins, found = defaultdict(set), None, aliased(), {}
    for file in files:
        tests[stem(file)].add(file)
    for path in changes:
        parts = Path(path).parts
        if path in files:
            found[path] = {path}
        elif parts[:3] == ("packages", "nsh", "units") and len(parts) > 4:
            found[path] = tests[parts[3]]
        elif parts[:4] == ("packages", "nsh", "harness", "fixtures"):
            found[path] = tests[stem(path)]
        elif Path(path).is_relative_to(SRC) and path not in stand_ins:
            used = importers() if used is None else used
            readers = used[re.sub(r"(/index)?\.tsx?$", "", path)] - {path}
            if len(readers) <= IMPORTERS:
                found[path] = tests[stem(path)] or set().union(*(tests[stem(reader)] for reader in readers))
    return {path: own for path, own in found.items() if own}


def small(changes):
    """Up to three component or style files with their own tests and references: looks, spacing, wording. Other kinds of files hold logic, and these
    folders hold state or the start of the app."""
    code = [path for path in changes if not path.endswith(".md") and not path.startswith(("packages/nsh/tests/", "packages/nsh/units/", "packages/nsh/harness/fixtures/", "tools/nsh-lab/"))]
    return 0 < len(code) <= 3 and all(path.startswith(f"{SRC}/") and path.endswith((".tsx", ".css"))
                                      and not path.startswith(tuple(f"{SRC}/{folder}/" for folder in ("web", "state", "stores", "session", "desktop"))) for path in code)


def closest(files, baseline, changes, number=None):
    """The files most likely to show what these changes broke. A component runs its own tests only, for looks it is `loop compare`
    that tells. The paths of shared code take turns, the one with the fewest tests first: its own test, the one of the same name,
    then those that read most of the edit and little else."""
    number = number or (FEW if small(changes) else CLOSEST)
    deps = {file: set(baseline.get(file, {}).get("deps", ())) for file in files}
    readers = {path: [file for file in files if file == path or path in deps[file]] for path in changes}
    readers = {path: found for path, found in readers.items() if found}
    own = components(files, changes)
    readers.update({path: sorted(tests) for path, tests in own.items()})
    weight = Counter()
    for found in readers.values():
        for file in found:
            weight[file] += 1 / len(found)
    stem = lambda path: Path(path).name.split(".")[0]
    turns = [sorted(found, key=lambda file: (file != path, stem(file) != stem(path), "/snapshots/" in file, -round(weight[file], 6), len(deps[file]), file))
             for path, found in sorted(readers.items(), key=lambda item: (len(item[1]), item[0]))]
    order = dict.fromkeys(row[place] for place in range(max(map(len, turns), default=0)) for row in turns if place < len(row))
    # Some changes, such as our Rust, reach tests that don't name them.
    others = set(changes) - own.keys()
    rest = affected({file for file in files if file in baseline and not incomplete(baseline[file])}, baseline, others)
    if any(path.startswith("packages/") and path.endswith(SCRIPTS) and path not in readers for path in others):
        rest |= files - baseline.keys()  # What landed since the record may be the only reader.
    order.update(dict.fromkeys(spread(rest - order.keys(), number)))
    named = set().union(*own.values())
    mine = [file for file in order if file in named][:OWN_TESTS]
    # Shared code and Rust keep a part of their places beside many components.
    return {*mine, *[file for file in order if file not in named][:max(number - len(mine), number // 2)]}


def affected(files, baseline, changes):
    if not baseline:
        return files
    paths = set(changes)
    if paths & RUNNER:
        return affected(files, baseline, paths - RUNNER) | set(spread(files, SAMPLE))
    called = {path for path in paths if CALLED_NATIVE.fullmatch(path)}
    if called:
        importers = native_importers(baseline)
        if not importers:
            return files
        paths = (paths - called) | importers
    opened = {path for path in paths if path.startswith(FIXTURES)}
    if opened:
        readers = fixture_readers(baseline, opened)
        if readers is None:
            return files
        paths |= readers
    global_inputs = ("packages/nsh/ext/", "packages/nsh/patches/", "packages/nsh/tools/",
                     "packages/ui/src/lib/i18n/")
    execution_inputs = {
        "bun.lock", "package.json", "packages/nsh/scripts/nsh-patches.sh", "packages/nsh/scripts/nsh-zod.sh",
    }
    if any(p.startswith(global_inputs) or p.endswith(("/package.json", "/nsh-rust.lock", "/nsh.json", "/scripts/nsh"))
           or p in execution_inputs for p in paths):
        return files
    return {file for file in files if file not in baseline or file in paths
            or (paths and not paths.isdisjoint(baseline[file]["deps"]))
            or incomplete(baseline[file])}


def naming(landed, changes):
    """The landed sources that may import an edited file: its name stands in them. The record doesn't know such a new import. One
    that leads there through a third file is left to the record after the landing."""
    names = set()
    for path in map(Path, changes):
        whole = f"{path.parent.name}/{path.name}"  # Every unit has a `react.dark.layout.json`.
        names.add(re.escape(whole if path.suffix not in SCRIPTS else path.parent.name if path.stem == "index" else path.name.split(".")[0]))
    named = re.compile(rf"""["'`/](?:{"|".join(sorted(names))})(?:\.\w+)*["'`]""") if names else None
    return {path for path in landed if named and path.endswith(SCRIPTS) and Path(path).is_file() and named.search(Path(path).read_text(errors="replace"))}


def borrow(files, recorded, landed, changes):
    """For a tip without a record, from the nearest recorded commit: the results that still hold on the tip, the tests that
    `changes` can reach, and the tests nothing is known about because what landed since changed something they read."""
    landed = landed - RUNNER
    rows = {file: recorded[file] for file in files - affected(files, recorded, landed)}
    own = {file for file in changes if file not in recorded and file not in landed}
    return rows, affected(files, recorded, changes) | affected(files, recorded, naming(landed, changes)), files - rows.keys() - own


def incomplete(row):
    return not row["results"] or any(item["name"] == "[file]" for item in row["results"])


def lost(row):
    """The worker killed this file's process, so nothing is known about its tests."""
    return any(item.get("lost") for item in row["results"])


def publish(folder, revision, report):
    # Tests that finished before the kill would pass for a complete list.
    report = {file: {**row, "results": [item for item in row["results"] if item.get("lost")]} if lost(row) else row for file, row in report.items()}
    if not report or any(incomplete(row) and not lost(row) for row in report.values()):
        raise ValueError("Incomplete run: no baseline published. See the report directory for failed files.")
    save(target(folder, revision), report)


def unsettled(folder, revision):
    """Exists while a published record still misses its repeats, so `flaky` and `ways` may be incomplete."""
    return target(folder, revision).with_name(f"{revision}.unsettled")


def cause(item):
    message = item["failure"]["message"].strip()
    if 'Uninitialized"uninitialized"' in message:
        for line in item.get("logs", []):
            if line.startswith("NSH mount: "):
                return line.removeprefix("NSH mount: ").strip()
    return message


def category(item):
    """Report related failures together. These labels never decide whether a failure is known."""
    message = cause(item)
    if "UNRESOLVED_IMPORT" in message and ".layout.json" in message:
        return "missing React reference"
    if item["name"] == "[file]":
        return "file did not complete"
    if "is not defined" in message:
        return "missing fixture binding or host API"
    if "must be used within" in message or "Runtime APIs are not available" in message:
        return "missing screen provider"
    if "the app threw" in message or 'Uninitialized"uninitialized"' in message:
        return "application exception"
    if any(field in message for field in ('"height":', '"width":', '"fill":', '"background":')):
        return "geometry or fill differs"
    if " to contain " in message and message.startswith("expected ["):
        return "missing visible text or list entry"
    if "never held" in message or "did not end" in message or "rendered nothing" in message:
        return "state did not arrive"
    if any(key in message for key in ("no pressable", "never happened", "no view", "no layout", " matches ")):
        return "view missing or ambiguous"
    return "assertion or interaction differs"


VOLATILE = [(re.compile(pattern), token) for pattern, token in (
    (r"\b[A-Z][a-z]{2} \d{1,2}(?=, \d{1,2}:[0-5]\d)", "<date>"),
    (r"(?<![\d:.])\d{1,2}:[0-5]\d(?::[0-5]\d)?(?: ?[AP]M\b)?(?![\d:])", "<time>"),
    (r"\b\d+d \d{1,2}h\b|\b\d+h \d{1,2}m\b|\b\d+m \d{1,2}s\b", "<duration>"),
)]
UI = Path(__file__).resolve().parents[4] / "packages/ui/src/lib"


@functools.cache
def relative_times():
    """The app's own wordings of a time from now. A lone `5m` or `12.3s` counts only as a whole text or between dots: sizes look alike."""
    path = UI / "i18n/messages/en.ts"
    texts = re.findall(r"^  '[\w.]*(?:\.relative(?:Time)?|common\.duration)\.\w+': '([^']+)'", path.read_text(), re.M) if path.exists() else []
    part = r"\d+(?:\.\d+)?[smhd]"
    lone, worded = {part}, set()
    for text in {*texts, "in {duration}", "{duration} ago"}:
        pattern = re.escape(text).replace(r"\{duration\}", rf"{part}(?: \d{{1,2}}[smh])?")
        pattern = re.sub(r"\\\{\w+\\\}", r"\\d+", pattern)
        (lone if re.fullmatch(r"\{\w+\}[a-z]+", text) else worded).add(pattern)
    worded = {text for text in worded if re.search("[a-z]{2}", text.replace(r"\d", ""))}
    longest = lambda patterns: "|".join(sorted(patterns, key=lambda text: (-len(text), text)))
    return [(re.compile(rf"(?<![\w.])(?:{longest(worded)})(?!\w)"), "<relative time>"),
            (re.compile(rf'(?:(?<=")|(?<=· ))(?:{longest(lone)})(?="| ·)'), "<short time>")]


@functools.cache
def phrases():
    """The lines the app picks at random, such as the composer's greeting, by the list they come from."""
    lists = {}
    for path in sorted((UI / "easter-eggs/copy").glob("*.ts")):
        section = None
        for line in path.read_text().splitlines():
            if start := re.match(r"  (\w+): [{\[]", line):
                section = start[1]
            for single, double in re.findall(r"'((?:[^'\\]|\\.)+)'|\"((?:[^\"\\]|\\.)+)\"", line):
                text = re.sub(r"\\(.)", r"\1", single or double)
                if section and " " in text:
                    lists.setdefault(section, set()).add(re.sub(r"\\\{\w+\\\}", '([^"]{1,80})', re.escape(text)))
    def token(section):
        # Chance picks the phrase. What the app put into it is a result.
        return lambda found: '"<' + ": ".join([section, *filter(None, found.groups())]) + '>"'
    return [(re.compile('"(?:' + "|".join(sorted(texts)) + ')"'), token(section)) for section, texts in lists.items()]


@functools.cache
def settled(message):
    """The message without what the clock or chance decides. Sizes, counts, colors and the rest of a list stay."""
    for pattern, token in (*phrases(), *relative_times(), *VOLATILE):
        message = pattern.sub(token, message)
    return message


def signature(item):
    failure = item["failure"]
    # Overlay and temporary paths vary by run. App bundles move when unrelated modules change.
    def stable(text):
        text = re.sub(r"/home/[^/]+/oc-workers/nsh-slots/\d+/repo/", "", text)
        text = re.sub(r"\.nsh/tmp[\w-]+/", ".nsh/tmp/", text)
        # A line added above moves the failures of every test below it, in the test's own file and in a shared helper. On 25 December one
        # new test in chat.test.tsx made three known failures of its file new. The test's full name and the message tell them apart.
        # Only in stack frames, which a message can hold too: the app itself shows labels such as `session.ts:12-18`.
        text = re.sub(r"\(bundle\.js:\d+:\d+\)", "(bundle.js)", text)
        return re.sub(r"^(\s*at .*?):\d+:\d+(?=\)?$)", r"\1", text, flags=re.M)
    return item["name"], settled(stable(cause(item))), stable(failure.get("stack") or "")


def classify(results, row):
    """Each failure with KNOWN when the clean commit fails this way too, KNOWN-FLAKY when it sometimes does, else None."""
    known = Counter(signature(item) for item in row.get("results", []) if item["failure"])
    known.update({signature(item): item["most"] for item in row.get("ways", [])})
    flaky = Counter({signature(item): item["most"] for item in row.get("flaky", [])})
    for item in results:
        if not item["failure"]:
            continue
        key, label = signature(item), None
        if item["name"] != "[file]":
            for name, left in (("KNOWN", known), ("KNOWN-FLAKY", flaky)):
                if left[key] > 0:
                    left[key] -= 1
                    label = name
                    break
        yield item, label


def judge(runs, row):
    """What the runs of one file say against its clean results: (item, label, runs that showed it).

    Repeats only name a failure. One that the clean commit didn't show is NEW or UNSTABLE, never nothing.
    For KNOWN-FLAKY the number counts the runs in which the test failed in any way."""
    shown, unexplained, first = Counter(), {}, []
    red = Counter(name for results in runs for name in {item["name"] for item in results if item["failure"]})
    for number, results in enumerate(runs):
        found = list(classify(results, row))
        shown.update({signature(item) for item, label in found if not label})
        for item, label in found:
            if number == 0:
                first.append((item, label))
            elif not label:
                unexplained.setdefault(signature(item), item)
    for item, _ in first:
        unexplained.pop(signature(item), None)
    for item, label in [*first, *((item, None) for item in unexplained.values())]:
        times = shown[signature(item)]
        yield item, label or ("NEW" if times == len(runs) else "UNSTABLE"), red[item["name"]] if label == "KNOWN-FLAKY" else times


def clean_rate(name, row):
    """How often a flaky test failed on the clean commit, and in how many runs."""
    return next((item["failed"], item["runs"]) for item in row["flaky"] if item["name"] == name)


def gate_failures(results, row):
    """How many failures a landing has to answer for: all but those the clean commit is recorded to show now and then."""
    return sum(label != "KNOWN-FLAKY" for _, label in classify(results, row))


def recorded_ways(name, row):
    """In how many ways this test fails on the clean commit."""
    return len({signature(item) for item in (*row.get("results", []), *row.get("ways", [])) if item["failure"] and item["name"] == name})


def fixed(results, row):
    """Tests that fail on the clean commit and passed here."""
    red = {item["name"] for item in row.get("results", []) if item["failure"]}
    failed = {item["name"] for item in results if item["failure"]}
    return sorted({item["name"] for item in results if item["status"] == "Passed"} & red - failed)


def outcome(row):
    """What a file's tests did, without the stacks: those move when a shared helper gains a line."""
    return Counter((item["name"], item["status"], signature(item)[1] if item["failure"] else "") for item in row["results"])


def observe(runs, earlier=()):
    """The clean result of one file from several runs of the same commit.

    A test that both passed and failed counts as passing, and its failures go to `flaky`. A test that never passed keeps its most
    frequent failure, and the others go to `ways`. Both need two runs that showed the failure, so one timeout on a busy worker
    never excuses a later one. `short` says that a test that never passed showed a failure only once so far.
    `earlier` are runs of the same code under an older runner. They only add failures to `flaky` and `ways`. If a test never passed
    in them and passes now, the runner was at fault and is repaired: then only a failure that the new runs show too counts."""
    def groups(results):
        found = {}
        for item in results:
            found.setdefault(item["name"], []).append(item)
        return found
    runs, earlier = ([groups(row["results"]) for row in rows] for rows in (runs, earlier))
    results, extra, short = [], dict(flaky=[], ways=[]), False
    for name in runs[0]:
        seen = [run[name] for run in runs if name in run]
        red = [group for group in seen if any(item["failure"] for item in group)]
        green = [group for group in seen if group not in red]
        if not red or not green:
            # Always failing: keep the way it failed most often.
            whole = [tuple(sorted(signature(item) for item in group if item["failure"])) for group in seen]
            chosen = seen[whole.index(Counter(whole).most_common(1)[0][0])]
        else:
            chosen = green[0]
        results += chosen
        kept = {signature(item) for item in chosen if item["failure"]}
        now = {signature(item) for group in red for item in group if item["failure"]}
        before = [run[name] for run in earlier if name in run]
        if green and all(any(item["failure"] for item in group) for group in before):
            before = [group for group in before if now & {signature(item) for item in group if item["failure"]}]
        seen = before + seen
        red = [group for group in seen if any(item["failure"] for item in group)]
        ways = [Counter(signature(item) for item in group if item["failure"]) for group in red]
        for key in dict.fromkeys(key for way in ways for key in way):
            times = sum(key in way for way in ways)
            short |= times == 1 and not green and len(seen) > 1
            if times >= 2 and key not in kept:
                item = next(item for group in red for item in group if item["failure"] and signature(item) == key)
                extra["flaky" if green else "ways"].append(dict(
                    name=name, status="Failed", failure=dict(message=cause(item), stack=item["failure"].get("stack")), times=times, failed=len(red), runs=len(seen), most=max(way[key] for way in ways)))
    return results, extra, short


def pack(rows):
    """The runs of one file for the baseline: equal ones once, with their number."""
    found = {}
    for row in rows:
        key = tuple(sorted((item["name"], item["status"], signature(item) if item["failure"] else ()) for item in row["results"]))
        found.setdefault(key, [0, row["results"]])[0] += 1
    return list(found.values())


def unpack(row, key="seen"):
    """Every clean run behind this row. A record that carries the file on keeps them, because its inputs are the same.
    With `earlier`: those under an older runner."""
    return [dict(results=results) for times, results in row.get(key, [] if key == "earlier" else [[1, row["results"]]]) for _ in range(times)]


def recall(row, runs, earlier):
    """The row of a file with what these runs showed, and whether more runs could tell more."""
    results, extra, short = observe(runs, earlier)
    row = {key: value for key, value in row.items() if key not in ("flaky", "ways", "earlier")}
    more = {**extra, "earlier": pack(earlier)}
    return dict(row, results=results, seen=pack(runs), **{key: items for key, items in more.items() if items}), extra, short


def disagree(rows):
    """Runs of the same inputs that came out differently: the file races."""
    return len({frozenset(outcome(row).items()) for row in rows}) > 1


def write(path, value):
    path.with_suffix(".new").write_text(json.dumps(value))
    path.with_suffix(".new").replace(path)


def racy(folder, reports):
    """The files known to race, and those that turned out calm with the time that was settled.

    They come from the list in Git, from earlier records and from what the runs of agents noted beside their reports. Only a note
    made later brings a calm file back."""
    found, calm = set((Path(__file__).parent / "racy.txt").read_text().split()), {}
    with contextlib.suppress(OSError, ValueError, TypeError, KeyError, AttributeError):
        state = json.loads((folder / "racy.json").read_text())
        found, calm = found | set(state["files"]), {file: float(at) for file, at in state["calm"].items()}
    found -= calm.keys()
    for path in reports.glob("*/*/racy.json"):
        # Anybody's run writes these. One that makes no sense must not stop the record.
        with contextlib.suppress(OSError, ValueError, TypeError):
            at, noted = path.stat().st_mtime, set(json.loads(path.read_text()))
            found |= {file for file in noted if calm.get(file, 0) < at}
    return found, {file: at for file, at in calm.items() if file not in found}


def inherit(previous, files, folder, parent, root="."):
    """Adds the recorded flaky failures of the nearest ancestor that has a baseline, when `parent` was skipped and has none.

    They count for a file only if nothing it depends on changed up to the parent, apart from the runner. A record carries them
    on by the same rule."""
    def git(*arguments):
        return os.fsdecode(subprocess.check_output(["git", *arguments], cwd=root))
    ancestor = next((commit for commit in git("rev-list", "--first-parent", "-n", "300", parent).split() if target(folder, commit).exists()), None)
    if not ancestor:
        return
    recorded = read(folder, ancestor)
    changes = set(git("diff", "--no-renames", "--name-only", "-z", ancestor, parent).split("\0")[:-1])
    for file in set(files) & previous.keys() & recorded.keys() - affected(set(recorded), recorded, changes - RUNNER):
        for key in ("flaky", "ways"):
            if recorded[file].get(key):
                previous[file][key] = recorded[file][key]
    print(f"The parent was never recorded; known flaky failures come from {ancestor[:10]}")


def check_coverage(results, previous, changed=False):
    """A focused test silently skips its neighbours in NSH."""
    if any(item["name"] == "[file]" for item in results):
        return
    inactive = {"Skipped", "Todo"}
    expected = Counter(item["name"] for item in previous if item["status"] not in inactive and item["name"] != "[file]")
    ran = Counter(item["name"] for item in results if item["status"] not in inactive)
    if changed:
        expected &= Counter(item["name"] for item in results)
    for name in (expected - ran).elements():
        results.append(dict(name="[file]", status="Failed", failure={"message": f"Test did not run: {name}"}))
