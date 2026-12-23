"""The landing queue against a local stand-in for GitHub and the worker: `python3 -B queue_test.py`."""

import hashlib
import json
import lzma
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

HERE = Path(__file__).resolve().parent
# Fails on a file that holds BAD and names it; a file that holds SILENT fails without a name. One that
# holds CRASH takes the worker down.
WORKER = r'''set -eu
echo "$1 ${2:-}" >> "$NSH_LAND_ROOT/calls"
[ -z "${4:-}" ] || echo "$4" > "$NSH_LAND_ROOT/gate"
[ "$1" = verify ] || exit 0
if [ -s "$NSH_LAND_ROOT/hung" ]; then sed -i.bak 1d "$NSH_LAND_ROOT/hung"; echo "The stand hangs"; exit 75; fi
sleep "$(cat "$NSH_LAND_ROOT/delay" 2>/dev/null || echo 1)"
cd "$NSH_LAND_ROOT/repo"
bad=$(git grep -l BAD "$2" -- packages | sed "s/^[^:]*://") || true
[ -z "$bad" ] || { echo "FAILED types"; echo "$bad" | sed 's|packages/nsh/||; s|$|(1,1): error|'; exit 1; }
! git grep -q CRASH "$2" -- packages || { echo "The stand is gone"; exit 75; }
! git grep -q SILENT "$2" -- packages || { echo "FAILED smoke"; exit 1; }
echo "verified $2"
'''

REPLAY = '''import json, os, subprocess, sys, time
def say(*words):
    with open(os.environ["NSH_LAND_HOME"] + "/played", "a") as log:
        log.write(" ".join(words) + "\\n")
if sys.argv[1] == "gate":
    found = subprocess.run(["git", "grep", "-l", "LINT", sys.argv[2], "--", "packages"], stdout=subprocess.PIPE, text=True).stdout
    print(found, "checks")
    sys.exit(10 if found else 1 if subprocess.run(["git", "grep", "-q", "TIRED", sys.argv[2], "--", "packages"]).returncode == 0 else 0)
if sys.argv[2] == "close":
    sys.exit(say("closed", sys.argv[3]))
proof = json.load(sys.stdin)
played = os.environ["NSH_LAND_HOME"] + "/played"
if proof["once"] and not (os.path.exists(played) and "starts " + proof["name"] in open(played).read()):
    proof["code"] = 1
say("starts", proof["name"], sys.argv[3])
time.sleep(1.5)
say("ends", proof["name"])
if proof["code"]:
    print(proof["name"], "differs")
sys.exit(proof["code"])
'''


class Queue(unittest.TestCase):
    def setUp(self):
        self.top = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.top, ignore_errors=True)
        self.home = self.top / "land"
        (self.home / "copies").mkdir(parents=True)
        self.env = {**os.environ, "NSH_LAND_HOME": str(self.home), "HOME": str(self.top), "TMPDIR": str(self.top), "NSH_LAND_PAUSE": "0",
                    "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
        self.env.pop("NSH_LAND_SOURCE", None)
        self.hub, seed = self.top / "hub", self.top / "seed"
        self.git("init", "-q", "--bare", str(self.hub), cwd=self.top)
        self.git("init", "-q", "-b", "port/nsh", str(seed), cwd=self.top)
        files = {f"packages/nsh/src/{name}.ts": f"{name}\n" for name in "abcdefghij"}
        files.update({"tools/nsh-lab/land/land.py": (HERE / "land.py").read_text(), "tools/nsh-lab/land/worker.sh": WORKER})
        for name, text in files.items():
            (seed / name).parent.mkdir(parents=True, exist_ok=True)
            (seed / name).write_text(text)
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "seed", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        self.git("clone", "-q", "--no-checkout", "-b", "port/nsh", str(self.hub), str(self.home / "repo"), cwd=self.top)
        self.worker = self.top / "worker"
        self.git("init", "-q", str(self.worker / "repo"), cwd=self.top)
        ssh = self.top / "ssh"
        ssh.write_text('#!/bin/sh\nwhile [ "$1" != host ]; do shift; done\nshift\ncd "$HOME"\nexec sh -c "$*"\n')
        timeout = self.top / "bin/timeout"
        timeout.parent.mkdir()
        timeout.write_text('#!/bin/sh\nshift 3\nexec "$@"\n')
        for script in (ssh, timeout):
            script.chmod(0o755)
        self.env["PATH"] = f"{timeout.parent}:{self.env['PATH']}"
        shutil.copy(HERE / "land", self.home / "land")
        (self.home / "land").chmod(0o755)
        (self.home / "config.json").write_text(json.dumps({"ssh": [str(ssh)], "host": "host", "root": "worker", "preview": "http://preview/"}))

    def git(self, *args, cwd):
        return subprocess.run(["git", *args], cwd=cwd, env=self.env, check=True, stdout=subprocess.PIPE).stdout.decode()

    def submit(self, name, text, file=None, verb="submit"):
        land = str(self.home / "land")
        subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        copy = self.home / "copies" / name
        (copy / f"packages/nsh/src/{file or name}.ts").write_text(text + "\n")
        return subprocess.Popen([land, verb, "-m", f"fix: {name}"], cwd=copy, env=self.env, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)

    def hold(self, seconds):
        """Keep the turn while the test fills the queue."""
        return subprocess.Popen(["python3", "-c", f"import fcntl,time; f=open({str(self.home / 'lock')!r},'a'); "
                                 f"fcntl.flock(f,fcntl.LOCK_EX); print(1,flush=True); time.sleep({seconds})"], stdout=subprocess.PIPE)

    def finish(self, processes):
        answers = {}
        for name, process in processes.items():
            answers[name] = (process.communicate(timeout=90)[0], process.returncode)
        self.assertEqual([path.name for path in (self.home / "queue").glob("*") if path.name != "rounds"], [])
        return answers

    def wait_for_the_worker(self):
        for _ in range(200):
            if (self.worker / "calls").exists():
                return
            time.sleep(0.1)
        self.fail((self.home / "lead.log").read_text())

    def landed(self):
        return self.git("log", "--format=%s", "port/nsh", cwd=self.hub).split("\n")[:-2]

    def calls(self, verb):
        return [line.split()[1] for line in (self.worker / "calls").read_text().splitlines() if line.startswith(verb)]

    def queue(self, changes):
        # Until all are in the queue: on a busy machine that takes a while when each needs a pair.
        holder = self.hold(120)
        holder.stdout.readline()
        processes = {name: self.submit(name, *([change] if isinstance(change, str) else change)) for name, change in changes.items()}
        while len(list((self.home / "queue").glob("*.ticket"))) < len(processes) and all(one.poll() is None for one in processes.values()):
            time.sleep(0.1)
        holder.kill()
        holder.communicate()
        return self.finish(processes)

    def test_the_loop_forgets_a_copy_that_landed_or_was_dropped(self):
        loop, calls = self.top / "nsh-loop/kit/worker.py", self.top / "calls"
        loop.parent.mkdir(parents=True)
        loop.write_text(f"import sys\nopen({str(calls)!r}, 'a').write(' '.join(sys.argv[1:]) + '\\n')\n")
        self.submit("a", "one").communicate()
        self.assertEqual(calls.read_text(), "a saved --delete --all\n")
        land = str(self.home / "land")
        subprocess.run([land, "copy", "b"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        subprocess.run([land, "drop", "b/"], env=self.env, check=True)
        self.assertEqual(calls.read_text().splitlines()[1:], ["b saved --delete --all", "b close"])
        subprocess.run([land, "copy", "c"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        loop.write_text(f"import sys\nopen({str(calls)!r}, 'a').write(' '.join(sys.argv[1:]) + '\\n')\nraise SystemExit(sys.argv[2] == 'saved')\n")
        dropped = subprocess.run([land, "drop", "c"], env=self.env, check=True, stdout=subprocess.PIPE).stdout.decode()
        self.assertIn("did not delete all loop folders of c", dropped)
        self.assertEqual(calls.read_text().splitlines()[-1], "c close")
        self.assertFalse((self.home / "copies/c").exists())

    def test_waiting_changes_land_together_as_own_commits(self):
        answers = self.queue({name: "new" for name in "abcd"})
        self.assertEqual([code for _, code in answers.values()], [0] * 4, answers)
        self.assertEqual(self.landed(), ["fix: d", "fix: c", "fix: b", "fix: a"])
        gate = (self.worker / "gate").read_text().strip()
        self.assertEqual(gate, self.git("rev-parse", "port/nsh~4", cwd=self.hub).strip())
        self.assertEqual(len(self.calls("verify")), 1)
        tip = self.git("rev-parse", "port/nsh", cwd=self.hub).strip()
        self.assertEqual(self.calls("publish"), [tip])
        self.assertEqual(self.git("rev-parse", "HEAD", cwd=self.home / "copies/a").strip(), tip)

    def test_a_named_failure_is_set_aside_at_once(self):
        answers = self.queue({"a": "new", "b": "BAD", "c": "new", "d": "new"})
        self.assertEqual([code for _, code in answers.values()], [0, 1, 0, 0], answers)
        self.assertIn("src/b.ts(1,1): error", answers["b"][0])
        self.assertEqual(sorted(self.landed()), ["fix: a", "fix: c", "fix: d"])
        self.assertEqual(len(self.calls("verify")), 3)

    def test_a_failure_without_a_name_is_found_by_halves(self):
        answers = self.queue({"a": "new", "b": "new", "c": "SILENT", "d": "new"})
        self.assertEqual([code for _, code in answers.values()], [0, 0, 1, 0], answers)
        self.assertEqual(sorted(self.landed()), ["fix: a", "fix: b", "fix: d"])
        for commit in self.calls("publish"):
            self.assertNotIn("SILENT", self.git("show", f"{commit}:packages/nsh/src/c.ts", cwd=self.hub))

    def test_changes_to_the_same_line_do_not_share_a_batch(self):
        answers = self.queue({"a": ("one", "a"), "b": ("two", "a"), "c": "new"})
        self.assertEqual([code for _, code in answers.values()], [0, 1, 0], answers)
        self.assertIn("changed on the branch in the same places", answers["b"][0])
        self.assertEqual(sorted(self.landed()), ["fix: a", "fix: c"])

    def test_a_check_goes_alone_and_is_never_pushed(self):
        holder = self.hold(5)
        holder.stdout.readline()
        answers = self.finish({"a": self.submit("a", "new", verb="check"), "b": self.submit("b", "new"),
                               "c": self.submit("c", "new", verb="check")})
        holder.communicate()
        self.assertEqual([code for _, code in answers.values()], [0, 0, 0], answers)
        calls = self.calls("verify")
        self.assertEqual(len(calls), 3)
        self.assertEqual(self.calls("publish"), calls[:1], "the change that lands goes before the checks")
        self.assertEqual(self.landed(), ["fix: b"])

    def test_killing_the_author_who_started_the_round_keeps_it_going(self):
        (self.worker / "delay").write_text("5")
        first = self.submit("a", "new")
        self.wait_for_the_worker()
        second = self.submit("b", "new")
        time.sleep(1)
        first.kill()
        first.communicate()
        answer = self.finish({"b": second})["b"]
        self.assertEqual(answer[1], 0, answer)
        self.assertEqual(self.landed(), ["fix: b", "fix: a"])

    def test_a_killed_waiting_author_leaves_the_queue(self):
        holder = self.hold(5)
        holder.stdout.readline()
        gone, stays = self.submit("a", "new"), self.submit("b", "new")
        time.sleep(2.5)
        gone.kill()
        gone.communicate()
        self.assertEqual(self.finish({"b": stays})["b"][1], 0)
        holder.communicate()
        self.assertEqual(self.landed(), ["fix: b"])

    def test_a_worker_failure_is_not_the_changes_fault(self):
        (self.worker / "hung").write_text("x\nx\n")
        answers = self.queue({"a": "new", "b": "new"})
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        # After the second time they go one by one, because one of them may be what breaks the worker.
        self.assertEqual(len(self.calls("verify")), 4)

    def test_a_change_that_breaks_the_worker_does_not_sink_the_others(self):
        answers = self.queue({"a": "new", "b": "CRASH", "c": "new", "d": "new"})
        self.assertEqual([code for _, code in answers.values()], [0, 1, 0, 0], answers)
        self.assertIn("failed four times", answers["b"][0])
        self.assertEqual(sorted(self.landed()), ["fix: a", "fix: c", "fix: d"])

    def pairs(self, differs=(), once=()):
        """From now on every change needs a pair. A stand-in plays it again: the pair of a change in `differs` fails."""
        seed = self.top / "seed"
        client = seed / "tools/nsh-lab/loop/loop"
        client.parent.mkdir(parents=True)
        client.write_text(REPLAY)
        (seed / "packages/nsh/ext").mkdir()
        (seed / "packages/nsh/ext/view.ts").write_text("compiled\n")
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "seed", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        (self.home / "pairs").mkdir()
        real = self.submit

        def submit(name, text, file=None):
            subprocess.run([str(self.home / "land"), "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            copy = self.home / "copies" / name
            (copy / f"packages/nsh/src/{file or name}.ts").write_text(text + "\n")
            self.git("add", "-A", cwd=copy)
            tree = self.git("write-tree", cwd=copy).strip()
            self.git("reset", "-q", "--hard", cwd=copy)
            (self.home / "pairs" / f"{tree}.json").write_text(json.dumps(dict(
                tree=tree, tip="0" * 40, scenarios=["a"], sides=["react", "nsh"], arguments=["a.mjs"], name=name, code=int(name in differs), once=name in once)))
            subprocess.run([str(self.home / "land"), "drop", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            return real(name, text, file)
        self.submit = submit

    def played(self):
        return [line.split() for line in (self.home / "played").read_text().splitlines()]

    def test_the_pairs_of_a_batch_play_together(self):
        self.pairs()
        answers = self.queue({name: "new" for name in "abc"})
        self.assertEqual([code for _, code in answers.values()], [0] * 3, answers)
        self.assertEqual([word for word, *_ in self.played()], ["starts"] * 3 + ["ends"] * 3 + ["closed"] * 3)
        self.assertEqual(len(self.calls("verify")), 1)
        self.assertEqual([answers["a"][0].count(f"The pair of: fix: {name}") for name in "abc"], [1] * 3)

    def test_only_the_change_whose_pair_differs_leaves_the_batch(self):
        self.pairs(differs="b")
        answers = self.queue({name: "new" for name in "abcd"})
        self.assertEqual([code for _, code in answers.values()], [0, 1, 0, 0], answers)
        self.assertIn("b differs", answers["b"][0])
        self.assertEqual(sorted(self.landed()), ["fix: a", "fix: c", "fix: d", "seed"])
        # All four, then the three without it, then that one alone. It plays twice in each of its rounds.
        self.assertEqual(len([word for word, *_ in self.played() if word == "starts"]), 10)
        self.assertEqual(len(self.calls("verify")), 3)

    def test_a_change_that_fails_by_itself_never_enters_the_queue(self):
        self.pairs()
        answer = self.submit("a", "LINT").communicate(timeout=60)[0]
        self.assertIn("did not enter the queue", answer)
        self.assertIn("src/a.ts", answer)
        self.assertFalse((self.worker / "calls").exists())
        # Its checks broke down, which is no finding: the round makes them again.
        answers = self.finish({"b": self.submit("b", "TIRED")})
        self.assertEqual(answers["b"][1], 0, answers)
        self.assertIn("says nothing about your change", answers["b"][0])

    def test_a_pair_that_differs_once_plays_again_and_lands(self):
        self.pairs(once="b")
        answers = self.queue({name: "new" for name in "abc"})
        self.assertEqual([code for _, code in answers.values()], [0] * 3, answers)
        self.assertIn("Once more, alone, the pair of: fix: b", answers["b"][0])
        self.assertEqual([line[1] for line in self.played() if line[0] == "starts"].count("b"), 2)
        self.assertEqual(len(self.calls("verify")), 1)

    def test_one_round_finds_what_the_pairs_and_the_build_find(self):
        self.pairs(differs="b")
        answers = self.queue({"a": "new", "b": "new", "c": "new BAD", "d": "new"})
        self.assertEqual([code for _, code in answers.values()], [0, 1, 1, 0], answers)
        self.assertEqual(sorted(self.landed())[:2], ["fix: a", "fix: d"])
        # All four, then the two good ones, then each bad one alone.
        self.assertEqual(len(self.calls("verify")), 4)

    def test_the_build_does_not_wait_for_the_pairs(self):
        self.pairs()
        (self.worker / "delay").write_text("3")
        answers = self.queue({"a": "new", "b": "new BAD"})
        self.assertEqual([code for _, code in answers.values()], [0, 1], answers)
        self.assertEqual(self.landed()[0], "fix: a")
        last, = [json.loads(line) for line in (self.home / "rounds.jsonl").read_text().splitlines() if json.loads(line)["outcome"] == "landed"]
        self.assertLess(last["ended"] - last["started"], 20)
        self.assertGreater(last["ended"] - last["paired"], 0)

    def test_pairs_share_places_and_one_compiles_for_all(self):
        self.pairs()
        self.queue({name: "new" for name in "abcde"})
        used = [line[2] for line in self.played() if line[0] == "starts"]
        self.assertEqual((len(used), len(set(used))), (5, 3))
        self.assertEqual({line[1] for line in self.played() if line[0] == "closed"}, set(used))
        (self.home / "played").unlink()
        self.queue({"f": "new", "g": ("new", "../ext/view"), "h": "new"})
        used = [line[2] for line in self.played() if line[0] == "starts"]
        self.assertEqual((len(used), len(set(used))), (3, 1))

    def test_a_page_that_does_not_build_is_tried_once_a_round(self):
        self.pairs()
        client = self.top / "seed/tools/nsh-lab/loop/loop"
        client.write_text(REPLAY.replace('say("starts"', 'proof["code"] = 13 * (proof["name"] == "f")\nsay("starts"'))
        self.git("commit", "-qam", "client", cwd=self.top / "seed")
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=self.top / "seed")
        answers = self.queue({"f": ("new", "../ext/view"), "g": "new", "h": "new"})
        self.assertEqual([code for _, code in answers.values()], [1, 0, 0], answers)
        first = [line[1] for line in self.played() if line[0] in ("starts", "closed")][:2]
        self.assertEqual((first[0], first[1].startswith("replay_")), ("f", True))

    def test_changes_whose_pairs_passed_go_on_without_those_that_differ(self):
        self.pairs(differs="ab")
        answers = self.queue({name: "new" for name in "abcd"})
        self.assertEqual([code for _, code in answers.values()], [1, 1, 0, 0], answers)
        self.assertEqual(sorted(self.landed())[:2], ["fix: c", "fix: d"])
        # All four, then the two that passed, then each of the others alone. A pair that differs plays twice.
        self.assertEqual(len([word for word, *_ in self.played() if word == "starts"]), 12)
        self.assertEqual(len(self.calls("verify")), 4)

    def merge_by_hand(self, seed, edits):
        """Commits `seed` files, then one copy per edit, and gives the answers of the queue."""
        root = self.top / "seed"
        for path, data in seed.items():
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_bytes(data)
        self.git("add", "-A", cwd=root)
        self.git("commit", "-qm", "seed", cwd=root)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=root)
        answers, land = [], str(self.home / "land")
        for name in edits:
            subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        for name, files in edits.items():
            for path, data in files.items():
                (self.home / "copies" / name / path).write_bytes(data)
            done = subprocess.run([land, "submit", "-m", f"fix: {name}"], cwd=self.home / "copies" / name, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            answers.append((done.returncode, done.stdout))
        return answers

    def shown(self, path):
        return subprocess.run(["git", "show", f"port/nsh:{path}"], cwd=self.hub, stdout=subprocess.PIPE, check=True).stdout

    def test_two_changes_of_the_lab_share_its_inventory(self):
        index, one, two = "tools/nsh-lab/sources.json", "tools/nsh-lab/one.md", "tools/nsh-lab/two.md"
        listed = lambda first, second: json.dumps({"a": first, "b": second}, indent=2).encode()
        answers = self.merge_by_hand({index: listed("0", "0"), one: b"0", two: b"0"},
                                     {"a": {index: listed("1", "0"), one: b"1"}, "b": {index: listed("0", "1"), two: b"1"}, "c": {index: listed("0", "2"), two: b"2"}})
        self.assertEqual([code for code, _ in answers], [0, 0, 1], answers)
        self.assertIn(two, answers[2][1])
        files = json.loads(self.shown(index))["files"]
        self.assertEqual({name: files[name]["sha256"] for name in ("one.md", "two.md")}, dict.fromkeys(("one.md", "two.md"), hashlib.sha256(b"1").hexdigest()))
        self.assertNotIn("sources.json", files)
        # The same bytes as from the lab's own command, so the next author sees no change of theirs in it.
        lab = self.top / "lab"
        subprocess.run(["git", "clone", "-q", "-b", "port/nsh", str(self.hub), str(lab)], check=True)
        made = subprocess.run([sys.executable, "-c", f"import sys, json; sys.path.insert(0, {str(HERE.parent)!r}); from pathlib import Path; import deploy; "
                               "print(json.dumps({'schema': 1, 'files': deploy.inventory(Path(sys.argv[1]))}, indent=2, sort_keys=True))", str(lab / "tools/nsh-lab")],
                              stdout=subprocess.PIPE, check=True).stdout
        self.assertEqual(self.shown(index), made)

    def test_a_conflict_without_a_file_is_still_one(self):
        """Git only tells it in words: which half of the folder does the new file belong to?"""
        old = {f"packages/nsh/src/old/{name}.ts": f"text of {name}\n".encode() * 9 for name in "pqrs"}
        self.merge_by_hand(old, {"b": {"packages/nsh/src/a.ts": b"b"}})
        copy = self.home / "copies/late"
        subprocess.run([str(self.home / "land"), "copy", "late"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        (copy / "packages/nsh/src/old/new.ts").write_text("new\n")
        root = self.top / "seed"
        self.git("pull", "-q", str(self.hub), "port/nsh", cwd=root)
        for name, folder in zip("pqrs", ("one", "one", "two", "two")):
            (root / "packages/nsh/src" / folder).mkdir(exist_ok=True)
            self.git("mv", f"packages/nsh/src/old/{name}.ts", f"packages/nsh/src/{folder}/{name}.ts", cwd=root)
        self.git("commit", "-qm", "split", cwd=root)
        self.git("push", "-q", str(self.hub), "HEAD:port/nsh", cwd=root)
        done = subprocess.run([str(self.home / "land"), "submit", "-m", "fix: late"], cwd=copy, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        self.assertEqual(done.returncode, 1, done.stdout)

    def test_react_layouts_are_merged_by_line(self):
        path = "packages/nsh/tools/test-layouts/react.jsonl.xz"
        def archive(**units):
            lines = [json.dumps({"unit": unit, "scheme": "dark", "height": height}) + "\n" for unit, height in sorted(units.items())]
            return lzma.compress("".join(lines).encode(), preset=6)
        answers = self.merge_by_hand({path: archive(a=1, b=1, c=1, d=1)}, {
            "a": {path: archive(a=2, b=1, c=1, d=1)}, "b": {path: archive(a=1, b=2, c=1, e=1)}, "c": {path: archive(a=3, b=1, c=1, d=1)}, "d": {path: archive(a=2, b=1, c=3, d=1)}})
        self.assertEqual([code for code, _ in answers], [0, 0, 1, 0], answers)
        self.assertEqual(self.shown(path), archive(a=2, b=2, c=3, e=1))

    def merging(self, conflict="", resolve=True):
        """A copy that merges main, which added main.ts and rewrote c.ts."""
        seed = self.top / "seed"
        self.git("checkout", "-q", "-b", "main", cwd=seed)
        (seed / "packages/nsh/src/main.ts").write_text("from main\n")
        (seed / "packages/nsh/src/c.ts").write_text("c of main\n")
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "main", cwd=seed)
        self.git("push", "-q", str(self.hub), "main", cwd=seed)
        subprocess.run([str(self.home / "land"), "copy", "merge"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        copy = self.home / "copies/merge"
        if conflict:
            (copy / "packages/nsh/src/c.ts").write_text("c of the branch\n")
            self.git("commit", "-qam", "fix: c", cwd=copy)
            self.git("push", "-q", str(self.hub), "HEAD:port/nsh", cwd=copy)
        self.git("fetch", "-q", "origin", "main", cwd=copy)
        subprocess.run(["git", "merge", "-q", "--no-commit", "--no-ff", "FETCH_HEAD"], cwd=copy, env=self.env, stdout=subprocess.DEVNULL)
        if conflict and resolve:
            (copy / "packages/nsh/src/c.ts").write_text("c of both\n")
            self.git("add", "-A", cwd=copy)
        return copy

    def land_merge(self, copy):
        return subprocess.Popen([str(self.home / "land"), "submit", "-m", "chore: merge main"], cwd=copy, env=self.env, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)

    def test_a_merge_of_main_lands_alone_with_both_parents(self):
        copy = self.merging(conflict=True)
        holder = self.hold(5)
        holder.stdout.readline()
        answers = self.finish({"merge": self.land_merge(copy), "a": self.submit("a", "new"), "b": self.submit("b", "new")})
        holder.communicate()
        self.assertEqual([code for _, code in answers.values()], [0] * 3, answers)
        self.assertEqual(len(self.calls("verify")), 2)
        merge = self.git("log", "--format=%H", "--merges", "port/nsh", cwd=self.hub).split()
        self.assertEqual(len(merge), 1)
        self.assertEqual(self.git("rev-parse", f"{merge[0]}^2", cwd=self.hub), self.git("rev-parse", "main", cwd=self.hub))
        self.assertEqual(self.git("show", "port/nsh:packages/nsh/src/c.ts", cwd=self.hub), "c of both\n")

    def test_the_code_checks_of_a_merge_compare_with_what_git_merges(self):
        answers = self.finish({"merge": self.land_merge(self.merging(conflict=True))})
        self.assertEqual(answers["merge"][1], 0, answers)
        gate = (self.worker / "gate").read_text().strip()
        self.assertEqual(self.git("show", f"{gate}:packages/nsh/src/c.ts", cwd=self.worker / "repo"), "c of main\n")
        self.assertEqual(self.git("show", f"{gate}:packages/nsh/src/main.ts", cwd=self.worker / "repo"), "from main\n")

    def test_a_merge_with_open_conflicts_or_unpublished_commits_is_refused(self):
        copy = self.merging(conflict=True, resolve=False)
        answer = self.finish({"merge": self.land_merge(copy)})["merge"]
        self.assertIn("conflicts that are not resolved", answer[0])
        self.git("reset", "-q", "--hard", cwd=copy)
        self.git("checkout", "-q", "-b", "mine", "HEAD^", cwd=copy)
        (copy / "packages/nsh/src/private.ts").write_text("private\n")
        self.git("add", "-A", cwd=copy)
        self.git("commit", "-qm", "private", cwd=copy)
        self.git("checkout", "-q", "--detach", "port/nsh", cwd=copy)
        self.git("merge", "-q", "--no-ff", "-m", "m", "mine", cwd=copy)
        answer = self.finish({"merge": self.land_merge(copy)})["merge"]
        self.assertIn("is not on GitHub's main", answer[0])

    def test_a_push_from_elsewhere_is_built_upon(self):
        (self.worker / "delay").write_text("4")
        change = self.submit("a", "new")
        self.wait_for_the_worker()
        seed = self.top / "seed"
        (seed / "other").write_text("x")
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "elsewhere", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        answer = self.finish({"a": change})["a"]
        self.assertEqual(answer[1], 0, answer)
        self.assertEqual(self.landed(), ["fix: a", "elsewhere"])
        self.assertEqual(len(self.calls("verify")), 2)


if __name__ == "__main__":
    unittest.main()
