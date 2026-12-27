import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path

from baseline import affected, check_coverage, classify, closest, fixed, gate_failures, inherit, judge, observe, outcome, publish, read, recorded_ways, save, target


def failure(text, name="press"):
    return dict(name=name, status="Failed", failure=dict(message=text))


class BaselineTests(unittest.TestCase):
    def test_focus_does_not_hide_a_failure(self):
        now = [dict(name="press", status="Skipped", failure=None)]
        check_coverage(now, [failure("broken")], changed=True)
        self.assertEqual(now[-1]["failure"]["message"], "Test did not run: press")

    def test_the_closest_tests_come_first_and_every_changed_file_gets_some(self):
        rows = {f"tests/app/wide{number}.test.tsx": dict(results=[dict(name="case")], deps=["src/button.tsx", "src/chat.tsx", *map(str, range(50))]) for number in range(100)}
        rows["tests/ui/button.test.tsx"] = dict(results=[dict(name="case")], deps=["src/button.tsx"])
        rows["tests/ui/chat.test.tsx"] = dict(results=[dict(name="case")], deps=["src/chat.tsx", "1"])
        found = closest(set(rows), rows, {"src/button.tsx", "src/chat.tsx", "tests/ui/edited.test.tsx"}, 4)
        self.assertLessEqual({"tests/ui/button.test.tsx", "tests/ui/chat.test.tsx"}, found)
        self.assertEqual(len(found), 4)
        # An edited test itself is always in, also one without a record.
        files = {*rows, "tests/ui/edited.test.tsx"}
        self.assertIn("tests/ui/edited.test.tsx", closest(files, rows, {"src/button.tsx", "tests/ui/edited.test.tsx"}, 2))
        # Nothing names our Rust, so the choice is spread over the whole suite.
        self.assertEqual(len(closest(set(rows), rows, {"packages/nsh/ext/a.rs"}, 40)), 40)
        self.assertEqual(closest(set(rows), rows, {"src/button.tsx"}, 500), set(rows) - {"tests/ui/chat.test.tsx"})

    def test_a_component_runs_its_own_tests_and_shared_code_the_closest(self):
        self.addCleanup(os.chdir, os.getcwd())
        with tempfile.TemporaryDirectory() as folder:
            os.chdir(folder)
            ui = Path("packages/nsh/src/ui")
            ui.mkdir(parents=True)
            texts = {"card": 'import { Row } from "./card-row";\nimport { Button } from "./button";', "card-row": "", "button": "",
                     **{f"page{number}": 'import { Button } from "./button"; const Card = import("./card");' for number in range(6)}}
            for name, text in texts.items():
                (ui / f"{name}.tsx").write_text(text)
            test = lambda name: f"packages/nsh/tests/ui/{name}.test.tsx"
            source = lambda name: str(ui / f"{name}.tsx")
            rows = {test(name): dict(results=[dict(name="case")], deps=[*map(source, texts), f"packages/nsh/units/{name}/react.layout.json", f"packages/nsh/harness/fixtures/{name}.tsx"])
                    for name in texts if name != "card-row"}
            files = {*rows, test("landed-since")}
            own = lambda *changes: closest(affected(files, rows, set(changes)), rows, set(changes))
            self.assertEqual(own(source("page1")), {test("page1")})
            self.assertEqual(own(source("page1"), test("page1"), "packages/nsh/units/page2/react.layout.json", "notes.md"), {test("page1"), test("page2")})
            self.assertEqual(own("packages/nsh/harness/fixtures/page3.tsx"), {test("page3")})
            # Part of a component. It has no test of its own.
            self.assertEqual(own(source("card-row")), {test("card")})
            # Seven files import the button and six the card.
            self.assertLessEqual(set(rows), own(source("button")))
            self.assertLessEqual(set(rows), own(source("card")))
            # A small edit of shared code runs the few closest. One of a state file, or of many files, runs more.
            rows.update({test(f"wide{number}"): dict(results=[dict(name="case")], deps=[*rows[test("card")]["deps"], "packages/nsh/src/state/theme.tsx"]) for number in range(60)})
            files.update(rows)
            self.assertEqual(len(own(source("button"), "packages/nsh/units/none/react.layout.json")), 8)
            self.assertIn(test("button"), own(source("button")))
            self.assertEqual(len(own(source("button"), "packages/nsh/src/state/theme.tsx")), 40)
            for number in range(60):
                del rows[test(f"wide{number}")]
                files.discard(test(f"wide{number}"))
            # A test that one helper reaches brings no others along.
            rows[test("page4")]["deps"].append("packages/nsh/tests/helpers/one.ts")
            self.assertEqual(own(source("page1"), "packages/nsh/tests/helpers/one.ts"), {test("page1"), test("page4")})
            # Nothing knows who reads a file that landed after the record.
            (ui / "fresh.tsx").write_text("")
            self.assertEqual(own(source("fresh")), {test("landed-since")})
            self.assertEqual(own("notes.md"), set())
            # Everybody imports this one by the name of a package.
            Path("packages/nsh/nsh.json").write_text(json.dumps(dict(resolve=dict(alias=dict(sonner="./src/ui/page2.tsx")))))
            self.assertLessEqual(set(rows), own(source("page2")))
            # Our Rust is under every test.
            self.assertLessEqual(set(rows), own(source("page1"), "packages/nsh/ext/a.rs"))
            # Many components do not push out each other's tests, nor those that stand for our Rust.
            many = [f"part{number}" for number in range(60)]
            for name in many:
                (ui / f"{name}.tsx").write_text("")
                for file in (test(name), f"packages/nsh/snapshots/ui/{name}.snapshot.test.tsx"):
                    rows[file] = dict(results=[dict(name="case")], deps=[source(name)])
            files = set(rows)
            found = own(*map(source, many), "packages/nsh/ext/a.rs")
            self.assertLessEqual({file for file in files if "/part" in file}, found)
            self.assertGreaterEqual(len(found), 120 + len(texts) - 1)

    def test_failures_are_per_case_and_cause_with_multiplicity(self):
        previous = [failure("clicked"), failure("error", "[file]")]
        now = previous + [failure("clicked"), failure("different"), failure("clicked", "another")]
        self.assertEqual([label for _, label in classify(now, dict(results=previous))], ["KNOWN", None, None, None, None])

    def test_startup_exception_survives_disposal(self):
        a = failure('Uninitialized"uninitialized"')
        b = a.copy()
        a["logs"] = ["NSH mount: Error: missing provider"]
        b["logs"] = ["NSH mount: Error: broken button"]
        self.assertEqual(list(classify([b], dict(results=[a]))), [(b, None)])

    def test_affected_includes_deletions_and_new_tests(self):
        files = {"button", "composer", "new"}
        report = {k: dict(deps=[k + ".tsx"], results=[failure("assertion")]) for k in ("button", "composer", "deleted")}
        self.assertEqual(affected(files, report, ["button.tsx", "deleted"]), {"button", "new"})
        self.assertEqual(affected(files, report, ["packages/nsh/ext/src/lib.rs"]), files)
        self.assertEqual(affected(files, {}, []), files)

    def test_only_execution_inputs_invalidate_the_suite(self):
        report = {k: dict(deps=[k + ".tsx"], results=[failure("assertion")]) for k in ("button", "composer")}
        files = set(report)
        folder = "tools/nsh-lab/loop/tests/"
        for name in ("README.md", "visual_backlog.py", "test_visual_backlog.py", "test_baseline.py", "test_captures.py"):
            self.assertEqual(affected(files, report, [folder + name]), set(), name)
            self.assertEqual(affected(files, report, [folder + name, "button.tsx"]), {"button"}, name)
        for name in ("baseline.py", "engine.py", "run.py", "pool.py", "install.sh", "test_bundle.rs"):
            self.assertEqual(affected(files, report, [folder + name]), files, name)
        self.assertEqual(affected(files, report, ["packages/nsh/scripts/nsh-patches.sh"]), files)

    def test_sync_and_transcript_edits_select_what_imports_the_crate(self):
        native = "packages/nsh/ext/openchamber-native/src/"
        with tempfile.TemporaryDirectory() as folder:
            bridge, button, comment = (str(Path(folder) / name) for name in ("bridge.ts", "button.tsx", "comment.ts"))
            config = str(Path(folder) / "nsh.json")
            Path(config).write_text('{"dependencies": {"openchamber-native": {}}}')
            Path(bridge).write_text('import { Data } from "openchamber-native";')
            Path(button).write_text('import { View } from "nsh";')
            Path(comment).write_text("// openchamber-native has this too")
            rows = {"chat": [bridge, button], "button": [button, comment, config], "gone": [str(Path(folder) / "deleted.ts")]}
            report = {name: dict(deps=deps, results=[failure("assertion")]) for name, deps in rows.items()}
            files = set(report)
            for path in ("sync/inbox.rs", "sync/rows/new.rs", "transcript/view.rs"):
                self.assertEqual(affected(files, report, [native + path]), {"chat"}, path)
            self.assertEqual(affected(files, report, [native + "sync/inbox.rs", button]), {"chat", "button"})
            self.assertEqual(affected(files | {"new"}, report, [native + "sync/inbox.rs"]), {"chat", "new"})
            for path in ("lib.rs", "collation/mod.rs", "highlight/mod.rs", "download.rs", "transcript/stream_commit.cases.json", "../Cargo.toml"):
                self.assertEqual(affected(files, report, [native + path]), files, path)
                self.assertEqual(affected(files, report, [native + path, native + "sync/inbox.rs"]), files, path)
            self.assertEqual(affected({"button"}, {"button": report["button"]}, [native + "sync/inbox.rs"]), {"button"})

    def test_a_recorded_fixture_selects_the_tests_that_may_open_it(self):
        fixtures = "packages/nsh/tests/fixtures/"
        texts = {"literal.test.tsx": 'open({ fixtures: "tests/fixtures/transcript-patches" })', "built.test.tsx": "`tests/fixtures/${name}`",
                 "joined.test.tsx": 'join("tests", "fixtures", name)', "relative.test.tsx": 'read("../fixtures/transcript-patches/a")',
                 "harness.test.tsx": 'import { A } from "./fixtures/button"', "other.test.tsx": 'read("../fixtures/transcript-patches-old/a")'}
        with tempfile.TemporaryDirectory() as folder:
            self.addCleanup(os.chdir, os.getcwd())
            os.chdir(folder)
            rust = Path("packages/nsh/ext/crate/src/source.rs")
            rust.parent.mkdir(parents=True)
            rust.write_text('include_str!("../../../../tests/fixtures/transcript-small/stream.jsonl")')
            for name, text in texts.items():
                Path(name).write_text(text)
            report = {name: {"results": [dict(name="ok", status="Passed", failure=None)], "deps": [name]} for name in texts}
            opened = {"literal.test.tsx", "built.test.tsx", "joined.test.tsx", "relative.test.tsx"}
            self.assertEqual(affected(set(texts), report, [fixtures + "transcript-patches/session.json"]), opened)
            self.assertEqual(affected(set(texts), report, [fixtures + "transcript-patches/session.json", "other.test.tsx"]), opened | {"other.test.tsx"})
            self.assertEqual(affected(set(texts) | {"new"}, report, [fixtures + "shot.png"]), opened - {"relative.test.tsx"} | {"new"})
            # The default conversation is compiled into the crate.
            self.assertEqual(affected(set(texts), report, [fixtures + "transcript-small/stream.jsonl"]), set(texts))
            os.chdir("/")

    def test_every_way_to_import_the_crate_counts(self):
        change = ["packages/nsh/ext/openchamber-native/src/sync/inbox.rs"]
        with tempfile.TemporaryDirectory() as folder:
            def selected(name, text):
                path = Path(folder) / name
                path.write_text(text)
                report = {test: dict(deps=deps, results=[failure("assertion")]) for test, deps in {"chat": [str(path)], "button": []}.items()}
                return path, report, affected(set(report), report, change)
            for name, text in {"a.mjs": 'export * from "openchamber-native"', "b.ts": 'await import("openchamber-native")',
                               "c.tsx": "import { Data } from 'openchamber-native'", "d.ts": "await import(`openchamber-native`)",
                               "e.cjs": 'require("openchamber-native/x")', "f.mts": 'import "openchamber-native"'}.items():
                self.assertEqual(selected(name, text)[2], {"chat"}, name)
            alias = '{"dependencies": {"openchamber-native": {"path": "ext/openchamber-native"}}, "resolve": {"alias": {"@native": "openchamber-native"}}}'
            self.assertEqual(selected("nsh.json", alias)[2], {"chat", "button"})
            path, report, _ = selected("g.ts", 'import "openchamber-native"')
            with mock.patch.object(Path, "read_bytes", side_effect=PermissionError), self.assertRaises(PermissionError):
                affected(set(report), report, change)

    def test_host_errors_are_retried_and_never_published(self):
        report = {"button": dict(deps=[], results=[failure("host exited", "[file]")])}
        self.assertEqual(affected({"button"}, report, []), {"button"})
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaises(ValueError):
                publish(Path(folder), "a" * 40, report)
            self.assertEqual(read(Path(folder), "a" * 40), {})

    def test_baselines_are_revision_specific(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            report = {"button": {"results": [failure("failed")]}}
            save(target(root, "b" * 40), report)
            self.assertEqual(read(root, "b" * 40), report)
            self.assertEqual(read(root, "a" * 40), {})
            with self.assertRaises(ValueError):
                read(root, "../old")



def failed(message, name="press", stack="at x.ts:1:2", **more):
    return dict(name=name, status="Failed", failure=dict(message=message, stack=stack), **more)


def passed(name="press"):
    return dict(name=name, status="Passed", failure=None)


def labels(runs, **row):
    return [(item["name"], label) for item, label, _ in judge(runs, row)]


class VerdictTests(unittest.TestCase):
    def known(self, before, now):
        return next(classify([failed(now)], dict(results=[failed(before)])))[1] == "KNOWN"

    def test_only_the_clock_and_random_lines_may_differ(self):
        for before, now in (
            ('gone; on screen: ["5:39 AM", "Save"]', 'gone; on screen: ["6:02 PM", "Save"]'),
            ('expected "Opened at 08:18 PM" to be "Copied"', 'expected "Opened at 03:06 AM" to be "Copied"'),
            ('expected ["Dec 21, 04:18 AM","499445h 49m"] to equal []', 'expected ["Dec 22, 11:18 AM","499446h 2m"] to equal []'),
            ('gone; on screen: ["What are we working on in App?"]', 'gone; on screen: ["Bugs sleep too. Shall we catch them in App?"]'),
            ('expected ["Suspiciously clean."] to contain "x"', 'expected ["Spotless. Time to make a mess."] to contain "x"'),
            ('expected ["5min ago","3h","fix · 1.2s · Agent"] to equal []', 'expected ["2w ago","5d","fix · 14s · Agent"] to equal []'),
            ('expected "in <1m" to be ""', 'expected "in 1d 4h" to be ""'),
        ):
            self.assertTrue(self.known(before, now), now)
        for before, now in (
            ('gone; on screen: ["Projects", "Save"]', "gone; on screen: []"),
            ("expected [1000,1001] to contain 4", "expected [] to contain 4"),
            ('expected ["First tab","Second tab"] to contain "Select"', 'expected [] to contain "Select"'),
            ('expected ["a"] to contain "b"', 'expected ["c"] to contain "b"'),
            ('expected ["5:39 AM","Save"] to contain "b"', 'expected ["5:39 AM"] to contain "b"'),
            ('expected {"height":749} to equal {}', 'expected {"height":724} to equal {}'),
            ('expected {"fill":"#111"} to equal {}', 'expected {"fill":"#112"} to equal {}'),
            ('expected ["Docs: 412 lines retired."] to equal []', 'expected ["Docs: 5 lines retired."] to equal []'),
            ('gone; on screen: ["What are we working on in App?"]', 'gone; on screen: ["What are we working on in Other?"]'),
            ('expected ["12 MB"] to equal []', 'expected ["13 MB"] to equal []'),
            ("never held in 5000ms", "never held in 100ms"),
            ("expected 16:9 to be 4:3", "expected 16:8 to be 4:3"),
            ('gone; on screen: ["Suspiciously clean."]', 'gone; on screen: ["What are we working on in App?"]'),
        ):
            self.assertFalse(self.known(before, now), now)

    def test_a_line_added_above_keeps_failures_known(self):
        stack = "    at toEqual (native)\n    at box (tests/helpers/react-box.ts:{}:42)\n    at <anonymous> (tests/ui/a.test.tsx:{}:53)\n"
        before = dict(results=[failed("a", stack=stack.format(36, 22))])
        self.assertEqual([next(classify([failed("a", stack=stack.format(*at))], before))[1] for at in ((99, 22), (36, 23))], ["KNOWN", "KNOWN"])
        self.assertEqual([next(classify([failed(message, name, stack=stack.format(36, 22))], before))[1] for message, name in (("a", "other"), ("b", "press"))], [None, None],
                         "another test, and another failure of the same one, are new")
        for message, moved, expected in (("threw\n    at run (src/a.ts:3:4)", "threw\n    at run (src/a.ts:9:4)", "KNOWN"), ("expected session.ts:12-18", "expected session.ts:99-18", None)):
            self.assertEqual(next(classify([failed(moved)], dict(results=[failed(message)])))[1], expected, "what the app shows is no line of the code")

    @unittest.skipIf(sys.version_info < (3, 10), "the gate runs on the Python of the server")
    def test_a_round_refuses_for_a_test_only_if_it_fails_again(self):
        worker = (Path(__file__).resolve().parents[2] / "land/worker.sh").read_text()
        tested = worker[worker.index("again_here() {"):]
        tested = tested[:tested.index("\n}\n") + 3]
        with tempfile.TemporaryDirectory() as logs:
            def round_(*fails, files="a\nb\n"):
                """Its code, the runs it made and what it said. `fails` are the files that fail in each repeat."""
                (Path(logs) / "unsettled").write_text(files)
                stubs = """
                    git() { [[ $* != *new* ]]; }
                    run_files() { local when=$1; shift 2; echo "run $when $*"; }
                    compare_tests() {
                      if [[ $1 == judge ]]; then printf 'FAILED TEST %s\\n' "${nsh[@]}"; printf '%s\\n' "${nsh[@]}" > "$logs/unsettled"; return; fi
                      local number=${3#again}; tr ' ' '\\n' <<< "${fails[number - 1]}" | sed '/^$/d' > "$logs/unsettled"
                    }"""
                done = subprocess.run(["bash", "-c", f'{stubs}\n{tested}\nlogs=$1 parent=p; shift; fails=("$@"); again_here before', "_", logs, *fails], text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
                return done.returncode, done.stdout.splitlines()
            code, said = round_("", "")
            self.assertEqual((code, said[:2], [line.split(":")[0] for line in said[2:]]), (0, ["run again1 a b", "run again2 a b"], ["COMES AND GOES a", "COMES AND GOES b"]))
            self.assertEqual(round_("b", ""), (1, ["run again1 a b", "FAILED TEST b"]))
            self.assertEqual(round_("", "", files="a\nnew\n"), (1, ["FAILED TEST new"]))
            self.assertEqual(round_("", "a"), (1, ["run again1 a b", "run again2 a b", "FAILED TEST a"]))

    def test_the_landing_gate_forgives_only_the_recorded_flake(self):
        tool = Path(__file__).resolve().parents[2] / "land/touched_tests.py"
        results, extra, _ = observe([dict(results=[item]) for item in (failed("late"), passed(), failed("late"))])
        recorded, once = dict(results=results, **extra), dict(results=[passed()])
        with tempfile.TemporaryDirectory() as folder:
            def git(*arguments):
                return subprocess.check_output(["git", "-c", "user.name=t", "-c", "user.email=t@t", *arguments], cwd=folder).decode().strip()
            git("init", "-q")
            (Path(folder) / "a.test.ts").write_text("test")
            git("add", "a.test.ts")
            git("commit", "-qm", "parent")
            commit = git("rev-parse", "HEAD")
            # A run on the parent that happened to pass must not make the flake a new failure.
            for verb, before in (("guess", recorded), ("judge", once)):
                for now, worse in ((failed("late"), False), (failed("broken"), True), (passed(), False)):
                    for path, row in (("before.gz", before), ("known.gz", recorded), ("reports/copy/1/results.json.gz", dict(results=[now]))):
                        save(Path(folder) / path, {"a.test.ts": row})
                    done = subprocess.run([sys.executable, "-B", str(tool), verb, "before.gz", "known.gz", "reports", commit, commit, "open", "a.test.ts"],
                                          cwd=folder, stdout=subprocess.PIPE, check=True)
                    self.assertEqual((Path(folder) / "open").read_text(), "a.test.ts\n" if worse else "", done.stdout)
                    self.assertEqual(b"FAILED TEST a.test.ts" in done.stdout, worse and verb == "judge", done.stdout)

    def test_only_a_commit_that_takes_another_back_may_run_fewer_cases(self):
        tool = Path(__file__).resolve().parents[2] / "land/touched_tests.py"
        for message, worse in (("fix: x", True), (f"revert: x\n\nThis takes back {'a' * 40}. More.", False)):
            with tempfile.TemporaryDirectory() as folder:
                def git(*arguments):
                    return subprocess.check_output(["git", "-c", "user.name=t", "-c", "user.email=t@t", *arguments], cwd=folder).decode().strip()
                git("init", "-q")
                commits = []
                for text, said in (('test("one")\ntest("two")\n', "parent"), ('test("one")\n', message)):
                    (Path(folder) / "a.test.ts").write_text(text)
                    git("add", "a.test.ts")
                    git("commit", "-qm", said)
                    commits.append(git("rev-parse", "HEAD"))
                for path, rows in (("before.gz", [passed("one"), passed("two")]), ("reports/copy/1/results.json.gz", [passed("one")])):
                    save(Path(folder) / path, {"a.test.ts": dict(results=rows)})
                done = subprocess.run([sys.executable, "-B", str(tool), "judge", "before.gz", "none.gz", "reports", *commits, "open", "a.test.ts"],
                                      cwd=folder, stdout=subprocess.PIPE, check=True)
                self.assertEqual(b"FAILED TEST" in done.stdout, worse, done.stdout)

    def template_landing(self, old, new, before, now):
        """What the gate says when a file goes from `old` to `new` and its cases from `before` to `now`."""
        tool = Path(__file__).resolve().parents[2] / "land/touched_tests.py"
        with tempfile.TemporaryDirectory() as folder:
            def git(*arguments):
                return subprocess.check_output(["git", "-c", "user.name=t", "-c", "user.email=t@t", *arguments], cwd=folder).decode().strip()
            git("init", "-q")
            commits = []
            for text in (old, new):
                (Path(folder) / "a.test.ts").write_text(text)
                git("add", "a.test.ts")
                git("commit", "-qm", "fix: x")
                commits.append(git("rev-parse", "HEAD"))
            for path, names in (("before.gz", before), ("reports/copy/1/results.json.gz", now)):
                save(Path(folder) / path, {"a.test.ts": dict(results=[passed(name) for name in names])})
            return subprocess.run([sys.executable, "-B", str(tool), "judge", "before.gz", "none.gz", "reports", *commits, "open", "a.test.ts"],
                                  cwd=folder, stdout=subprocess.PIPE, check=True).stdout.decode()

    def test_a_template_title_may_change(self):
        said = self.template_landing("test(`${unit}: a press (outside) closes it`)\n", "test(`${unit}: a press (outside) closes neither`)\n",
                                     ["one: a press (outside) closes it", "two: a press (outside) closes it"],
                                     ["one: a press (outside) closes neither", "two: a press (outside) closes neither"])
        self.assertEqual(said, "")

    def test_a_deleted_case_is_caught_beside_a_template(self):
        template = "test(`${unit}: closes it`)\n"
        # Gone without another in its place: fewer cases ran.
        self.assertIn("ran 1 cases, 3 on the parent", self.template_landing(template + 'test("kept")\n', 'test("kept")\n', ["one: closes it", "two: closes it", "kept"], ["kept"]))
        # As many ran, but no removed line held the title of the one that is gone.
        for old in (template, "test(`${unit}`)\n", "test(`${unit}: ${what}`)\n"):
            said = self.template_landing(old, "test(`${unit}: stays`)\n", ["one: opens it"], ["one: stays"])
            self.assertIn("missing case one: opens it", said, old)

    def test_a_landing_on_a_skipped_parent_knows_the_flakes_of_the_last_record(self):
        results, extra, _ = observe([dict(results=[item]) for item in (failed("late"), passed(), failed("late"))])
        with tempfile.TemporaryDirectory() as folder:
            def git(*arguments):
                return subprocess.check_output(["git", "-c", "user.name=t", "-c", "user.email=t@t", *arguments], cwd=folder).decode().strip()
            git("init", "-q")
            commits = []
            for text in ("recorded", "first skipped", "parent"):
                (Path(folder) / "edited.ts").write_text(text)
                git("add", "edited.ts")
                git("commit", "-qm", text)
                commits.append(git("rev-parse", "HEAD"))
            row = dict(results=results, seconds=1, **extra)
            save(target(Path(folder), commits[0]), {"same": dict(row, deps=["other.ts"]), "changed": dict(row, deps=["edited.ts"])})
            previous = {file: dict(results=[passed()]) for file in ("same", "changed", "new")}
            inherit(previous, list(previous), Path(folder), commits[2], folder)
            self.assertEqual({file: gate_failures([failed("late")], row) for file, row in previous.items()}, {"same": 0, "changed": 1, "new": 1})
            self.assertEqual(gate_failures([failed("broken")], previous["same"]), 1)
            os.remove(target(Path(folder), commits[0]))
            inherit({}, [], Path(folder), commits[2], folder)

    def test_a_steady_failure_is_new_and_an_occasional_one_unstable(self):
        self.assertEqual(labels([[failed("a")]] * 3, results=[passed()]), [("press", "NEW")])
        self.assertEqual(labels([[failed("a")], [passed()], [failed("a")]], results=[passed()]), [("press", "UNSTABLE")])

    def test_two_tests_failing_in_turn_are_both_named(self):
        a, b = [failed("a", "a"), passed("b")], [passed("a"), failed("b", "b")]
        self.assertEqual(labels([a, b, a], results=[passed("a"), passed("b")]), [("a", "UNSTABLE"), ("b", "UNSTABLE")])

    def test_a_new_way_to_fail_is_not_covered_by_the_known_one(self):
        old, new = [failed("old")], [failed("new")]
        self.assertEqual(labels([new, old, new], results=old), [("press", "UNSTABLE")])
        self.assertEqual(labels([new] * 3, results=old), [("press", "NEW")])
        self.assertEqual(labels([old, new, old], results=old), [("press", "KNOWN"), ("press", "UNSTABLE")])

    def test_a_startup_exception_matches_only_itself(self):
        def crash(*lines):
            return failed('Uninitialized"uninitialized"', logs=list(lines))
        base, *_ = observe([dict(results=[crash("NSH mount: Error: broken button")])] * 2)
        for now, expected in ((crash("NSH mount: Error: broken button"), "KNOWN"), (crash("NSH mount: Error: other"), None), (crash(), None)):
            self.assertEqual(next(classify([now], dict(results=base)))[1], expected)
        _, extra, _ = observe([dict(results=[item]) for item in (crash("NSH mount: Error: broken button"), passed(), crash("NSH mount: Error: broken button"))])
        self.assertEqual(next(classify([crash("NSH mount: Error: broken button")], dict(results=[passed()], **extra)))[1], "KNOWN-FLAKY")
        self.assertIsNone(next(classify([crash()], dict(results=[passed()], **extra)))[1])

    def test_one_timeout_on_the_clean_commit_excuses_nothing(self):
        slow, fine = dict(results=[failed("slow")]), dict(results=[passed()])
        self.assertEqual(observe([slow, fine, fine, fine, fine]), ([passed()], dict(flaky=[], ways=[]), False))
        results, extra, _ = observe([slow, fine, slow, fine, fine])
        flaky = extra["flaky"]
        self.assertEqual((results, flaky[0]["times"], flaky[0]["runs"]), ([passed()], 2, 5))
        row = dict(results=results, flaky=flaky)
        self.assertEqual(labels([[failed("slow")]], **row), [("press", "KNOWN-FLAKY")])
        self.assertEqual(labels([[failed("slow"), failed("slow")]], **row), [("press", "KNOWN-FLAKY"), ("press", "NEW")])
        self.assertEqual(labels([[failed("broken")]], **row), [("press", "NEW")])

    def test_a_test_that_never_passes_is_known_in_every_way_seen_twice(self):
        a, b, c = (dict(results=[failed(text)]) for text in "abc")
        results, extra, short = observe([b, a, a, b, a, c])
        self.assertEqual((results, extra["flaky"], [(item["failure"]["message"], item["times"]) for item in extra["ways"]], short), ([failed("a")], [], [("b", 2)], True))
        row = dict(results=results, **extra)
        self.assertEqual(recorded_ways("press", row), 2)
        for text, label in (("a", "KNOWN"), ("b", "KNOWN"), ("c", "NEW")):
            self.assertEqual(labels([[failed(text)]], **row), [("press", label)])
        self.assertEqual(fixed([passed()], row), ["press"])
        self.assertFalse(observe([a, a, b, b])[2])
        self.assertFalse(observe([a])[2])

    def test_fixed_names_only_tests_that_pass_now(self):
        row = dict(results=[failed("x", "a"), failed("x", "b"), passed("c")])
        self.assertEqual(fixed([passed("a"), failed("y", "b"), passed("c")], row), ["a"])

    def test_a_moved_stack_is_no_reason_to_repeat_a_clean_file(self):
        self.assertEqual(outcome(dict(results=[failed("a")])), outcome(dict(results=[failed("a", stack="at x.ts:9:9")])))
        self.assertNotEqual(outcome(dict(results=[failed("a")])), outcome(dict(results=[passed()])))


if __name__ == "__main__":
    unittest.main()
