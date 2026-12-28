"""The landing queue against a local stand-in for GitHub and the worker: `python3 -B queue_test.py`."""

import contextlib
import fcntl
import hashlib
import importlib.util
import json
import lzma
import os
from pathlib import Path
import re
import shutil
import sqlite3
import signal
import subprocess
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent
# Fails on a file that holds BAD and names it; a file that holds SILENT fails without a name. One that
# holds CRASH takes the worker down.
WORKER = r'''set -eu
# Before the call is written down: a test that waits for the call then sets the delay of the next one.
warm=$(cat "$NSH_LAND_ROOT/warm-delay" 2>/dev/null || echo 1) delay=$(cat "$NSH_LAND_ROOT/delay" 2>/dev/null || echo 1)
echo "$1 ${2:-}${5:+ $5}" >> "$NSH_LAND_ROOT/calls"
[ -z "${4:-}" ] || echo "$4" > "$NSH_LAND_ROOT/gate"
[ "$1" != status ] || { echo '{}'; echo '{"freeGiB": 90}'; }
if [ "$1" = warm ]; then
  sleep "$warm"
  cd "$NSH_LAND_ROOT/repo"
  ! git grep -q NOTRUST "$2" -- packages || { echo "FAILED native-check"; exit 65; }
  [ ! -e "$NSH_LAND_ROOT/warm-broken" ] || { echo "sudo: not today"; exit 1; }
  mkdir -p "$NSH_LAND_ROOT/engines"
  touch "$NSH_LAND_ROOT/engines/$(RUST_OF)"
fi
if [ "$1" = speculate ]; then
  [ -e "$NSH_LAND_ROOT/speculates" ] || exit 78
  [ ! -e "$NSH_LAND_ROOT/no-memory" ] || exit 75
  sleep "$(cat "$NSH_LAND_ROOT/spec-delay" 2>/dev/null || echo 1)"
  cd "$NSH_LAND_ROOT/repo"
  [ ! -e "$NSH_LAND_ROOT/spec-broken" ] && ! git grep -q NOTRUST "$2" -- packages || { echo "FAILED native-check"; exit 65; }
fi
if [ "$1" = rehearse ]; then sleep "$(cat "$NSH_LAND_ROOT/rehearse-delay" 2>/dev/null || echo 0)"; exit "$(cat "$NSH_LAND_ROOT/rehearse-code" 2>/dev/null || echo 0)"; fi
if [ "$1" = engine ]; then if [ -e "$NSH_LAND_ROOT/engines/$2" ]; then echo kept; else echo missing; fi; fi
if [ "$1" = smoke ] && git -C "$NSH_LAND_ROOT/repo" grep -q SHUT "$2" -- packages; then echo "VERDICT FAIL"; exit 1; fi
[ "$1" = verify ] || exit 0
if [ -s "$NSH_LAND_ROOT/hung" ]; then sed -i.bak 1d "$NSH_LAND_ROOT/hung"; echo "The stand hangs"; exit 75; fi
sleep "$delay"
cd "$NSH_LAND_ROOT/repo"
bad=$(git grep -l BAD "$2" -- packages | sed "s/^[^:]*://") || true
[ -z "$bad" ] || { echo "FAILED types"; echo "$bad" | sed 's|packages/nsh/||; s|$|(1,1): error|'; exit 1; }
! git grep -q CRASH "$2" -- packages || { echo "The stand is gone"; exit 75; }
! git grep -q SILENT "$2" -- packages || { echo "FAILED smoke"; exit 1; }
echo "verified $2"
'''
# As the real script names it, so that both sides are known to agree.
REAL = (HERE / "worker.sh").read_text()
LISTED = re.search(r"^RUST=\((.*)\)$", REAL, re.M)[1]
RUST_OF = re.search(r"^rust_of\(\) \{ (.*); \}$", REAL, re.M)[1].replace('git -C "$L/repo"', "git").replace('"${RUST[@]}"', "$(bash -c 'echo " + LISTED + "')").replace('"$1"', '"$2"')
WORKER = WORKER.replace("RUST_OF", RUST_OF)

CLIENT = '''import os, subprocess, sys
if sys.argv[1] in ("test", "pair"):
    import json, shutil
    from pathlib import Path
    git = lambda *args: subprocess.run(["git", *args], check=True, stdout=subprocess.PIPE, text=True).stdout.strip()
    home, words = Path(os.environ["NSH_LAND_HOME"]), " ".join(sys.argv[1:])
    with open(home / "steps", "a") as log:
        log.write(words + (" on what was compiled" if os.environ.get("NSH_LOOP_ASIDE") == "compiled" else "") + "\\n")
    if "slow" in words:
        import time
        (home / "child").write_text(str(os.getpid()))
        time.sleep(60)
    if "edits" in words:
        Path("packages/nsh/src/a.ts").write_text("edited meanwhile")
    if sys.argv[1] == "test":
        if "shelled" in words:
            (Path(git("rev-parse", "--absolute-git-dir")) / f"nsh-loop-{Path.cwd().name}.json").write_text('{"shell": true}')
        sys.exit(1 if "red" in words else 5 if "flaky" in words else 3 if "killed" in words else 4 if (home / "no-record").exists() else 0)
    if "lost" in words:
        sys.exit(1)
    git("add", "-A")
    tree = git("write-tree")
    git("reset", "-q")
    if "breaks" in words and "react,nsh,tip" in words:  # What `evidence` in the loop leaves behind.
        (home / "pairs" / f"{tree}.json").unlink(missing_ok=True)
        (home / "broke").mkdir(exist_ok=True)
        (home / "broke" / f"{tree}.json").write_text(json.dumps(dict(copy=Path.cwd().name, arguments=[Path(sys.argv[2]).name], causes=[dict(side="nsh" if "both" in words else "tip", kind="error")])))
        sys.exit(1)
    pictures = home / "pictures-of-a-pair"
    options, differs = sys.argv[3:], any(word in words for word in ("differs", "alike", "breaks"))
    sides = ["react", "nsh"] + (["tip"] if "react,nsh,tip" in words else [])
    if "--sides" in options:  # The real receipt leaves them out too.
        at = options.index("--sides")
        options[at:at + 2] = []
    shutil.rmtree(pictures, ignore_errors=True)
    (pictures / "scenario").mkdir(parents=True)
    for path in Path(sys.argv[2]).parent.glob("*.mjs"):
        shutil.copy(path, pictures / "scenario")
    (home / "pairs" / f"{tree}.json").write_text(json.dumps(dict(tree=tree, tip="0" * 40, base=git("rev-parse", "HEAD"), copy=Path.cwd().name, scenarios=["a"], sides=sides, differences=[["a", "gap", ["1", "2", "2" if "alike" in words else "1"][:len(sides)]]] if differs else [],
        arguments=[Path(sys.argv[2]).name, *options], pictures=str(pictures), differs=differs, rule="same " + Path.cwd().name)))
    sys.exit(1 if differs else 0)
if sys.argv[1] == "_ready":
    if os.path.exists(os.environ["NSH_LAND_HOME"] + "/rested"):
        open("packages/nsh/src/a.ts", "a").write("moved\\n")
    sys.exit(1 if os.path.exists(os.environ["NSH_LAND_HOME"] + "/silent") else 0)
if sys.argv[1] == "_compile":
    home = os.environ["NSH_LAND_HOME"]
    with open(home + "/steps", "a") as log:
        log.write(" ".join(sys.argv[1:]) + "\\n")
    sys.exit(94 if os.path.exists(home + "/shelled") else 1 if subprocess.run(["grep", "-rq", "NOTRUST", "packages/nsh/patches"]).returncode == 0 else 0)
if sys.argv[1] == "lint":
    sys.exit(10 if subprocess.run(["git", "grep", "-q", "COMMENT", sys.argv[2], "--", "packages"]).returncode == 0 else 0)
if sys.argv[1] == "gate":
    gates = os.environ["NSH_LAND_HOME"] + "/gates"  # A test that makes this folder has the real client's memory.
    if os.path.exists(gates + "/" + sys.argv[2]):
        sys.exit(0)
    with open(os.environ["NSH_LAND_HOME"] + "/steps", "a") as log:
        log.write("gate\\n")
    def names(word):
        return subprocess.run(["git", "grep", "-l", word, sys.argv[2], "--", "packages"], stdout=subprocess.PIPE, text=True).stdout
    print(names("LINT"))
    if os.path.exists(gates) and not names("LINT"):
        open(gates + "/" + sys.argv[2], "w").close()
    sys.exit(10 if names("LINT") else 1 if names("TIRED") else 0)
if sys.argv[1] == "_replay":
    import json, time
    if sys.argv[2] == "close":
        sys.exit()
    tree, tip, name = sys.argv[2:]
    proof = json.load(sys.stdin)
    rule = proof["rule"]
    with open(os.environ["NSH_LAND_HOME"] + "/played", "a+") as log:
        log.seek(0)
        first = rule not in log.read()
        log.write(rule + " " + tree + "\\n")
    if rule.startswith("silent") and first:
        time.sleep(300)
    clash = subprocess.run(["git", "grep", "-q", "BREAKS A", tree, "--", "packages"]).returncode == 0
    later = subprocess.run(["git", "grep", "-q", "LATER", tree, "--", "packages"]).returncode == 0
    if rule.startswith("later") and later or rule.startswith("whole") and "--only" not in proof["arguments"] or rule.startswith("always") or rule.startswith("once") and first or rule.startswith("clash") and clash:
        print("# light")
        print("  DIFF  row")
        sys.exit(10)
'''


class Queue(unittest.TestCase):
    def setUp(self):
        self.top = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.top, ignore_errors=True)
        self.home = self.top / "land"
        (self.home / "copies").mkdir(parents=True)
        self.env = {**os.environ, "NSH_LAND_HOME": str(self.home), "HOME": str(self.top), "TMPDIR": str(self.top), "NSH_LAND_PAUSE": "0", "NSH_LAND_REST": "0.4",
                    "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
        self.env.pop("NSH_LAND_SOURCE", None)
        self.hub, seed = self.top / "hub", self.top / "seed"
        self.git("init", "-q", "--bare", str(self.hub), cwd=self.top)
        self.git("init", "-q", "-b", "port/nsh", str(seed), cwd=self.top)
        files = {f"packages/nsh/src/{name}.ts": f"{name}\n" for name in "abcdefghij"}
        files["packages/nsh/patches/a.ts"] = "a\n"
        files["packages/nsh/tests/a.ts"] = "a\n"
        files["packages/nsh/scripts/run.ts"] = "a\n"
        files.update({"tools/nsh-lab/land/land.py": (HERE / "land.py").read_text(), "tools/nsh-lab/land/tidy.py": (HERE / "tidy.py").read_text(), "tools/nsh-lab/land/worker.sh": WORKER})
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

    def test_a_new_copy_starts_on_the_newest_commit_that_the_loop_has_ready(self):
        seed = self.top / "seed"
        first = self.git("rev-parse", "HEAD", cwd=seed).strip()
        self.git("commit", "-q", "--allow-empty", "-m", "next", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        kit = self.top / "nsh-loop/kit"
        kit.mkdir(parents=True)
        for name, answer, base in (("ready", json.dumps(dict(sealed=["f" * 40, first])), first), ("silent", "", self.git("rev-parse", "HEAD", cwd=seed).strip())):
            (kit / "worker.py").write_text(f"print({answer!r})")
            subprocess.run([str(self.home / "land"), "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            self.assertEqual(self.git("rev-parse", "HEAD", cwd=self.home / "copies" / name).strip(), base)

    def submit(self, name, text, file=None, verb="submit"):
        land = str(self.home / "land")
        subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        copy = self.home / "copies" / name
        path = copy / f"packages/nsh/src/{file or name}.ts"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text + "\n")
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
        return [" ".join(line.split()[1:2]) for line in (self.worker / "calls").read_text().splitlines() if line.startswith(verb)]

    @contextlib.contextmanager
    def held(self, processes):
        """Keeps the turn until all these are in the queue and the block is done: how long they take to get there depends on the machine."""
        holder = self.hold(120)
        holder.stdout.readline()
        try:
            processes.update({name: start() for name, start in list(processes.items())})
            while len(list((self.home / "queue").glob("*.ticket"))) < len(processes) and all(one.poll() is None for one in processes.values()):
                time.sleep(0.1)
            yield
        finally:
            holder.kill()
            holder.communicate()

    def together(self, **processes):
        with self.held(processes):
            pass
        return self.finish(processes)

    def put(self, path, job):
        """In one step, as the queue does it: its players read these files all the time, and half a file ends them."""
        part = path.with_suffix(".test")
        part.write_text(json.dumps(job))
        part.replace(path)

    def queue(self, changes):
        return self.together(**{name: lambda name=name, change=change: self.submit(name, *([change] if isinstance(change, str) else change)) for name, change in changes.items()})

    def test_status_tells_how_far_the_newest_base_is_behind(self):
        loop = self.top / "nsh-loop/kit/worker.py"
        loop.parent.mkdir(parents=True)

        def said(base, failed=0, **more):
            loop.write_text(f"print({json.dumps({'sealed': [base], 'failed': failed, **more})!r})\n")
            shown = subprocess.run([str(self.home / "land"), "status"], env=self.env, check=True, stdout=subprocess.PIPE).stdout.decode()
            return [line for line in shown.splitlines() if line.startswith("B") and "ase" in line.lower() or "repare" in line.lower()]
        base = self.git("rev-parse", "port/nsh", cwd=self.hub).strip()
        self.submit("a", "one").communicate()
        tip = self.git("rev-parse", "port/nsh", cwd=self.hub).strip()
        self.assertEqual(said(tip), [f"Base:    {tip[:10]}, the newest landing"])
        self.assertEqual(said(base), [f"Base:    {base[:10]}, 0 min and 1 landings behind the branch"])
        self.assertIn("2 tries to prepare a newer one failed in a row", said(base, 2)[1])
        self.assertEqual(said(base, making={"commit": tip, "step": "React's own web build", "seconds": 480})[1], f"  Being prepared: {tip[:10]}, at React's own web build for 8 min")
        self.assertEqual(len(said(base, making=None)), 1, "it may start in a moment")
        hub, old = str(self.hub), f"{int(time.time()) - 1500} +0000"
        made = subprocess.run(["git", "-C", hub, "-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", "port/nsh^{tree}", "-p", base, "-m", "old"], check=True, text=True,
                              stdout=subprocess.PIPE, env={**os.environ, "GIT_COMMITTER_DATE": old}).stdout.strip()
        self.git("update-ref", "refs/heads/port/nsh", made, cwd=self.hub)
        (self.home / "rounds.jsonl").unlink()
        self.assertIn("lacks 1 landings, the oldest from 25 min ago. No try has failed", said(base)[1])
        self.assertIn("NOTHING PREPARES A NEWER ONE", said(base, making=None)[1])

    def test_the_loop_forgets_a_copy_that_landed_or_was_dropped(self):
        loop, calls = self.top / "nsh-loop/kit/worker.py", self.top / "calls"
        loop.parent.mkdir(parents=True)
        loop.write_text(f"import sys\nopen({str(calls)!r}, 'a').write(' '.join(sys.argv[1:]) + '\\n')\n")
        self.submit("a", "one").communicate()
        self.assertEqual(calls.read_text(), "copy tips\na saved --delete --all\na close --landed\n")
        land = str(self.home / "land")
        subprocess.run([land, "copy", "b"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        subprocess.run([land, "drop", "b/"], env=self.env, check=True)
        self.assertEqual(calls.read_text().splitlines()[-2:], ["b saved --delete --all", "b close"])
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
        for back, name in enumerate("dcba"):  # Each its own commit, not the top of the batch.
            own = self.git("rev-parse", f"port/nsh~{back}", cwd=self.hub)[:10]
            self.assertEqual(answers[name][0].splitlines()[-1], f"LANDED {own}")
        gate = (self.worker / "gate").read_text().strip()
        self.assertEqual(gate, self.git("rev-parse", "port/nsh~4", cwd=self.hub).strip())
        self.assertEqual(len(self.calls("verify")), 1)
        tip = self.git("rev-parse", "port/nsh", cwd=self.hub).strip()
        self.assertEqual(self.calls("publish"), [tip])
        self.assertEqual(self.git("rev-parse", "HEAD", cwd=self.home / "copies/a").strip(), tip)

    def wait_for_calls(self, verb, count):
        for _ in range(300):
            if (self.worker / "calls").exists() and len(self.calls(verb)) >= count:
                return
            time.sleep(0.1)
        self.fail((self.home / "lead.log").read_text() + (self.home / "warm.log").read_text())

    def test_new_rust_compiles_while_others_land(self):
        (self.worker / "warm-delay").write_text("12")
        slow = {name: self.submit(name, f"{name} rust", file=f"../patches/{name}") for name in ("x", "y")}
        self.wait_for_calls("warm", 1)
        quick = self.finish_one(self.submit("b", "b2"))
        self.assertEqual(quick[1], 0, quick[0])
        self.assertEqual(self.landed(), ["fix: b"])
        said = subprocess.run([str(self.home / "land"), "status"], env=self.env, stdout=subprocess.PIPE, text=True).stdout
        self.assertIn("0 wait; 2 more with new Rust", said)
        self.assertRegex(said, r"waiting \(new Rust, compiles outside the rounds")
        (self.worker / "warm-delay").write_text("0")
        for name, (output, code) in self.finish(slow).items():
            self.assertEqual(code, 0, f"{name}: {output}")
        self.assertEqual(sorted(self.landed()), ["fix: b", "fix: x", "fix: y"])
        # Every version that a round built had compiled before.
        self.assertLessEqual(len(self.calls("verify")), 3)

    def finish_one(self, process):
        return process.communicate(timeout=90)[0], process.returncode

    def test_rust_that_does_not_compile_never_takes_a_round(self):
        answers = self.queue({"x": ("NOTRUST", "../patches/x"), "y": ("fine", "../patches/y")})
        self.assertIn("does not compile", answers["x"][0])
        self.assertEqual(answers["y"][1], 0, answers["y"][0])
        self.assertEqual(self.landed(), ["fix: y"])
        self.assertEqual(len(self.calls("verify")), 1)

    def test_a_machine_that_cannot_compile_ahead_blames_nobody(self):
        (self.worker / "warm-broken").touch()
        (self.worker / "warm-delay").write_text("0")
        output, code = self.queue({"x": ("fine", "../patches/x")})["x"]
        self.assertEqual(code, 0, output)
        self.assertEqual(self.landed(), ["fix: x"])
        self.assertEqual((len(self.calls("warm")), len(self.calls("verify"))), (5, 1))  # The first one before it was in the queue.

    def test_rust_compiles_while_its_author_still_checks(self):
        self.pairs()
        land, copy = str(self.home / "land"), self.home / "copies/early"
        subprocess.run([land, "copy", "early"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        (copy / "packages/nsh/patches/early").write_text("rust\n")
        code, said, _ = self.finish_with("early", None, "--no-submit", "--pair", "a.mjs")
        self.assertEqual(code, 0, said)
        self.assertIn("compiles it while your change is checked", said)
        self.wait_for_calls("warm", 1)
        for _ in range(100):
            if json.loads((self.home / "warm.json").read_text())["state"] == "ready":
                break
            time.sleep(0.1)
        # A round for others in between does not forget it.
        self.assertEqual(self.finish_one(self.submit("b", "b2"))[1], 0)
        code, said, _ = self.finish_with("early", None, "--pair", "a.mjs")
        self.assertEqual(code, 0, said)
        self.assertEqual((len(self.calls("warm")), len(self.landed())), (1, 3))

    def test_an_early_compile_waits_until_the_one_before_it_has_landed(self):
        self.pairs()
        land = str(self.home / "land")
        for name in ("one", "two"):
            subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            (self.home / "copies" / name / "packages/nsh/patches" / name).write_text("rust\n")
            self.assertEqual(self.finish_with(name, None, "--no-submit", "--pair", "a.mjs")[0], 0)
            self.wait_for_calls("warm", 1)
        time.sleep(3)
        self.assertEqual(len(self.calls("warm")), 1)
        code, said, _ = self.finish_with("one", None, "--pair", "a.mjs")
        self.assertEqual(code, 0, said)
        self.assertEqual(self.finish_one(self.submit("b", "b2"))[1], 0)
        self.wait_for_calls("warm", 2)

    def test_an_early_compile_gives_way_to_the_queue_and_comes_again(self):
        self.pairs()
        (self.worker / "warm-delay").write_text("60")
        land, copy = str(self.home / "land"), self.home / "copies/early"
        subprocess.run([land, "copy", "early"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        (copy / "packages/nsh/patches/early").write_text("rust\n")
        self.assertEqual(self.finish_with("early", None, "--no-submit", "--pair", "a.mjs")[0], 0)
        self.wait_for_calls("warm", 1)
        (self.worker / "warm-delay").write_text("1")
        began = time.time()
        self.assertEqual(self.finish_one(self.submit("b", "b2", "../patches/b"))[1], 0)
        self.assertLess(time.time() - began, 45)
        self.wait_for_calls("warm", 3)
        self.assertEqual((json.loads((self.home / "warm.json").read_text())["early"], len(self.landed())), (True, 2))

    def test_an_early_compile_goes_on_when_its_own_change_comes(self):
        self.pairs()
        (self.worker / "warm-delay").write_text("15")
        land, copy = str(self.home / "land"), self.home / "copies/early"
        subprocess.run([land, "copy", "early"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        (copy / "packages/nsh/patches/early").write_text("rust\n")
        code, said, _ = self.finish_with("early", None, "--pair", "a.mjs")
        self.assertEqual(code, 0, said)
        self.assertEqual(len(self.calls("warm")), 1)

    def test_a_change_that_comes_right_after_a_compile_started_joins_it(self):
        (self.worker / "warm-delay").write_text("30")
        first = self.submit("a", "a rust", "../patches/one")
        self.wait_for_calls("warm", 1)
        (self.worker / "warm-delay").write_text("1")
        began = time.time()
        answers = self.finish({"a": first, "b": self.submit("b", "b rust", "../patches/two")})
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        self.assertLess(time.time() - began, 28)
        self.assertEqual((len(self.calls("warm")), len(self.calls("verify"))), (2, 1))

    def test_a_change_that_comes_late_leaves_the_compile_alone(self):
        self.env["NSH_LAND_JOINS"] = "0"
        (self.worker / "warm-delay").write_text("12")
        first = self.submit("a", "a rust", "../patches/one")
        self.wait_for_calls("warm", 1)
        answers = self.finish({"a": first, "b": self.submit("b", "b rust", "../patches/two")})
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        self.assertEqual((len(self.calls("warm")), len(self.calls("verify"))), (2, 2))

    def speculation(self, first="a rust", second="b rust", **files):
        """Two changes with new Rust, the second one submitted when the first one compiles."""
        self.env.update(NSH_LAND_JOINS="0", NSH_LAND_LOOKS="0.5")
        for name, text in {"warm-delay": "15", "speculates": "", **{name.replace("_", "-"): text for name, text in files.items()}}.items():
            (self.worker / name).write_text(text)
        one = self.submit("a", first, "../patches/one")
        self.wait_for_calls("warm", 1)
        return {"a": one, "b": self.submit("b", second, "../patches/two")}

    def counts(self, *verbs):
        return [len(self.calls(verb)) for verb in verbs]

    def test_the_next_rust_compiles_on_top_of_what_compiles_now(self):
        answers = self.finish(self.speculation())
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        self.assertEqual((self.landed(), self.counts("warm", "speculate", "verify", "unspeculate")), (["fix: b", "fix: a"], [1, 1, 2, 0]))

    def test_what_stood_on_a_refused_change_is_thrown_away_and_blamed_for_nothing(self):
        # It passes the compile and fails its round.
        processes = self.speculation(first="BAD", spec_delay="60")
        self.wait_for_calls("speculate", 1)
        (self.worker / "warm-delay").write_text("1")
        answers = self.finish(processes)
        self.assertEqual([code for _, code in answers.values()], [1, 0], answers)
        self.assertNotIn("again", answers["b"][0])
        self.assertEqual((self.landed(), self.counts("speculate", "verify")), (["fix: b"], [1, 2]))
        # The third one can be for the refused copy, before its author comes again.
        self.assertIn(len(self.calls("warm")), (2, 3))
        self.assertGreater(len(self.calls("unspeculate")), 0)

    def test_nobody_hears_of_a_speculative_compile_that_fails(self):
        answers = self.finish(self.speculation(spec_broken=""))
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        # The same two are not tried again.
        self.assertEqual((self.landed(), self.counts("warm", "speculate", "verify")), (["fix: b", "fix: a"], [2, 1, 2]))

    def test_what_is_ready_waits_and_does_not_compile_again(self):
        answers = self.finish(self.speculation(spec_delay="0"))
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        self.assertEqual(self.counts("warm", "speculate", "verify"), [1, 1, 2])

    def test_a_killed_speculation_holds_nobody_up(self):
        processes = self.speculation(spec_delay="60", warm_delay="8")
        self.wait_for_calls("speculate", 1)
        found = subprocess.run(["pgrep", "-f", f"{self.home}/repo .*land.py speculate$"], stdout=subprocess.PIPE, text=True).stdout.split()
        self.assertEqual(len(found), 1)
        os.kill(int(found[0]), signal.SIGKILL)
        answers = self.finish(processes)
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        self.assertEqual(self.counts("warm", "verify"), [2, 2])
        self.assertGreater(len(self.calls("unspeculate")), 0)

    def test_without_room_the_next_rust_waits_as_before(self):
        answers = self.finish(self.speculation(no_memory=""))
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        self.assertEqual(self.counts("warm", "verify"), [2, 2])
        self.assertGreater(len(self.calls("speculate")), 1)
        self.assertFalse((self.home / "spec.json").exists())

    def test_only_one_compile_at_a_time_stands_on_another(self):
        processes = self.speculation(spec_delay="20")
        self.wait_for_calls("speculate", 1)
        processes["c"] = self.submit("c", "c rust", "../patches/three")
        answers = self.finish(processes)
        self.assertEqual([code for _, code in answers.values()], [0, 0, 0], answers)
        self.assertEqual((self.landed(), self.counts("warm", "speculate", "verify")), (["fix: c", "fix: b", "fix: a"], [2, 1, 3]))

    def test_a_speculative_compile_ends_when_its_author_leaves(self):
        processes = self.speculation(spec_delay="60")
        self.wait_for_calls("speculate", 1)
        processes["b"].kill()
        processes.pop("b").communicate()
        self.wait_for_calls("unspeculate", 1)
        self.assertEqual(self.finish(processes)["a"][1], 0)

    def test_a_patch_that_does_not_apply_sends_only_its_own_change_back(self):
        spec = importlib.util.spec_from_file_location("land", HERE / "land.py")
        land = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(land)
        batch = [(name, "", [f"packages/nsh/patches/nsh/{name}.patch"]) for name in ("copy-html", "web-copy-html")]
        self.assertEqual(land.suspects(batch, "nsh-patches.sh: web-copy-html.patch does not apply to NSH 0.9.0"), ["web-copy-html"])

    def test_a_base_is_made_beside_the_rounds(self):
        (self.worker / "rehearse-delay").write_text("20")
        maker = self.submit("m", "m", "../scripts/nsh-x")
        self.wait_for_calls("rehearse", 1)
        began = time.time()
        self.assertEqual(self.finish_one(self.submit("b", "b2"))[1], 0)
        self.assertLess(time.time() - began, 18)
        self.assertEqual(self.finish_one(maker)[1], 0)
        # What landed meanwhile makes no base, so the one that was made stands.
        self.assertEqual(len(self.calls("rehearse")), 1)
        self.assertEqual(self.landed()[:2], ["fix: m", "fix: b"])

    def test_a_change_that_breaks_the_making_of_a_base_is_refused_without_a_round(self):
        (self.worker / "rehearse-code").write_text("65")
        output, code = self.finish_one(self.submit("m", "m", "../scripts/nsh-x"))
        self.assertEqual(code, 1, output)
        self.assertEqual((self.landed(), self.calls("verify")), ([], []))
        # A fault of the machine is none of the change: its round makes the base then.
        (self.worker / "rehearse-code").write_text("75")
        output, code = self.finish_one(self.submit("n", "n", "../scripts/nsh-y"))
        self.assertEqual(code, 0, output)
        self.assertEqual(len(self.calls("rehearse")), 4)

    def test_two_makers_of_bases_with_new_rust_do_not_hold_each_other(self):
        # A compiler patch is both: Rust to compile and a part of what makes a base.
        answers = self.finish({name: self.submit(name, f"{name} rust", file) for name, file in
                               (("a", "../patches/nsh-compiler/a.patch"), ("b", "../patches/nsh-compiler/b.patch"), ("c", "../patches/c"))})
        self.assertEqual([code for _, code in answers.values()], [0, 0, 0], answers)

    def test_a_round_never_waits_for_the_base_of_another_change(self):
        spec = importlib.util.spec_from_file_location("land", HERE / "land.py")
        land = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(land)
        tired, other, plain = (SimpleNamespace(name=name, state=state) for name, state in (("tired", {"rehearsals": 3}), ("other", {}), ("plain", {})))
        with mock.patch.multiple(land, ROOT=self.home, changes_base=lambda ticket, _: ticket is not plain, unrehearsed=lambda ticket, _: ticket is not plain):
            line = [tired, other, plain]
            self.assertEqual(land.with_one_base(line, "tip"), [tired, plain])
            with (self.home / "rehearsing.lock").open("a") as busy:
                fcntl.flock(busy, fcntl.LOCK_EX)
                self.assertEqual(land.with_one_base(line, "tip"), [plain])
            self.assertEqual(land.with_one_base(line, "tip"), [tired, plain])

    def test_both_sides_know_the_same_files_that_make_a_base(self):
        source = (HERE / "land.py").read_text()
        for name in ("BASE_MAKERS", "ONLY_PLAY"):
            self.assertEqual(re.search(rf"^{name}='(.*)'$", REAL, re.M)[1], re.search(rf'^{name} = re.compile\(r"(.*)"\)$', source, re.M)[1])

    def engine(self, name, text=None):
        copy = self.home / "copies" / name
        if not copy.exists():
            subprocess.run([str(self.home / "land"), "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        if text:
            (copy / "packages/nsh/patches" / name).write_text(text + "\n")
        return subprocess.Popen([str(self.home / "land"), "engine"], cwd=copy, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)

    def test_a_first_try_that_the_lab_stopped_names_no_difference(self):
        spec = importlib.util.spec_from_file_location("land", HERE / "land.py")
        land = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(land)
        player = land.Replays.__new__(land.Replays)
        player.go_on, player.faults = lambda job: None, {}
        player.client = "print('# one\\n  DIFF  old\\nIT STARTS AGAIN BY ITSELF once there is room\\n# two\\n  DIFF  new'); raise SystemExit(10)"
        (self.home / "replays/c").mkdir(parents=True)
        with mock.patch.multiple(land, REPLAYS=self.home / "replays", REPO=self.home):
            self.assertEqual(player.play(dict(proof={}, commit="c"), "tree", "tip", "name"), (False, ["two: new"], 10))
            # An accepted difference that changed has a name too, so the search plays only its scenario.
            player.client = f"print('# one\\n  DIFF  row\\nKNOWN, LOOKS DIFFERENT NOW  one: row'); raise SystemExit(10)"
            job = dict(proof=dict(scenarios=["one", "two"], arguments=["a.mjs"], differences=[["one", "row", ["1", "2"]]]), commit="c")
            same, keys, _ = player.play(job, "tree", "tip", "name")
            # The finding says which step failed.
            for said, fault in (("sent\\nFAILED zod\\nno such file", "FAILED zod"), ("sent\\nssh: gone", "ssh: gone"), ("", "it ended with 1")):
                player.client = f"print('{said}'); raise SystemExit(1)"
                self.assertEqual(player.play(job, "tree", "tip", "name"), (None, [], 1))
                self.assertEqual(player.faults, {"c": fault})
            with mock.patch.object(player, "settle", create=True) as settle:
                player.postpone({**job, "failed": 3, "seen": ["one: row"]})
                player.postpone({**job, "failed": 3})
            self.assertEqual([settle.call_args_list[0].args[1]["reverted"], *settle.call_args_list[1].args[1]["keys"]],
                             ["left on the branch, and the cause was not found: the machines failed four times, the last time with: it ended with 1",
                              "the machines failed four times, the last time with: it ended with 1"])
        self.assertEqual((same, keys), (False, ["one: row (accepted, but it looks different now)"]))
        self.assertEqual(land.narrow(job, keys)["proof"]["arguments"], ["a.mjs", "--only", "one"])

    def test_rust_gives_way_to_other_rust_only_once(self):
        (self.worker / "warm-delay").write_text("4")
        change, seed = self.submit("x", "x rust", file="../patches/x"), self.top / "seed"
        for count in (1, 2):
            self.wait_for_calls("warm", count)
            (seed / "packages/nsh/patches/a.ts").write_text(f"moved {count}\n")
            self.git("commit", "-qam", f"moved {count}", cwd=seed)
            self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        output, code = self.finish({"x": change})["x"]
        self.assertEqual(code, 0, output)
        self.assertEqual(self.landed(), ["fix: x", "moved 2", "moved 1"])
        self.assertIn(len(self.calls("warm")), (2, 3))  # The first one can start before the change is in the queue, and does not count.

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
        answers = self.together(a=lambda: self.submit("a", "new", verb="check"), b=lambda: self.submit("b", "new"), c=lambda: self.submit("c", "new", verb="check"))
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

    def test_others_wait_for_a_held_copy_in_its_files_only_and_until_it_lands(self):
        land, wide = str(self.home / "land"), self.home / "copies/wide"
        hold = lambda *words: subprocess.run([land, "hold", *words], env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        subprocess.run([land, "copy", "wide"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        self.assertIn("has no edits", hold("wide").stdout)
        for name in "ab":
            (wide / f"packages/nsh/src/{name}.ts").write_text("wide\n")
        self.assertEqual(hold("wide").returncode, 0)
        rival, other = self.submit("rival", "rival", "a"), self.submit("c", "new")
        self.assertEqual(other.communicate(timeout=90) and other.returncode, 0)
        self.assertIsNone(rival.poll(), rival.poll() is not None and rival.communicate()[0])
        self.assertIn("Held:    wide goes first, and changes to its 2 files wait", subprocess.run([land, "status"], env=self.env, text=True, stdout=subprocess.PIPE).stdout)
        self.assertEqual(hold("c").returncode, 1)
        done = subprocess.run([land, "submit", "-m", "fix: wide"], cwd=wide, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        self.assertEqual(done.returncode, 0, done.stdout)
        said, code = self.finish({"rival": rival})["rival"]
        self.assertEqual(code, 1)
        self.assertIn("It waits until wide lands", said)
        self.assertIn("changed on the branch in the same places", said)
        self.assertEqual(self.landed(), ["fix: wide", "fix: c"])
        self.assertFalse((self.home / "hold.json").exists())

    def test_during_a_cut_only_the_named_copies_land(self):
        (self.home / "cut").write_text("fix other\n")
        waits = self.submit("a", "a2")
        self.assertEqual(self.finish_one(self.submit("fix", "fix"))[1], 0)
        self.assertIsNone(waits.poll())
        self.assertEqual(self.landed(), ["fix: fix"])
        self.assertIn("Cut:     only fix, other may land", subprocess.run([str(self.home / "land"), "status"], env=self.env, text=True, stdout=subprocess.PIPE).stdout)
        (self.home / "cut").unlink()
        said, code = self.finish({"a": waits})["a"]
        self.assertEqual(code, 0, said)
        self.assertIn("a version is tested by hand", said)
        self.assertEqual(self.landed(), ["fix: a", "fix: fix"])

    def test_a_cut_does_not_leave_new_rust_behind_a_compile_that_may_not_land(self):
        waits = self.speculation(spec_delay="0")
        for _ in range(400):
            if (self.home / "spec.json").exists() and json.loads((self.home / "spec.json").read_text())["state"] == "ready":
                break
            time.sleep(0.1)
        (self.home / "cut").write_text("fix\n")
        (self.worker / "warm-delay").write_text("1")
        said, code = self.finish_one(self.submit("fix", "fix rust", "../patches/three"))
        self.assertEqual(code, 0, said)
        self.assertEqual((self.landed(), [one.poll() for one in waits.values()]), (["fix: fix"], [None, None]))
        (self.home / "cut").unlink()
        answers = self.finish(waits)
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        # They were in the queue before the file was there.
        self.assertIn("a version is tested by hand", answers["a"][0])

    def test_a_named_copy_does_not_wait_for_a_held_one_that_is_not_named(self):
        self.hold_copy("wide", src_a="wide")
        (self.home / "cut").write_text("fix\n")
        said, code = self.finish_one(self.submit("fix", "fix", "a"))
        self.assertEqual(code, 0, said)
        self.assertNotIn("a version is tested by hand", said)

    def hold_copy(self, name, **files):
        """A copy with these edits, held."""
        land, copy = str(self.home / "land"), self.home / "copies" / name
        subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        for path, text in files.items():
            (copy / f"packages/nsh/{path.replace('_', '/')}.ts").write_text(text + "\n")
        subprocess.run([land, "hold", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        return copy

    def test_new_rust_that_waits_for_a_held_copy_does_not_stop_other_rust(self):
        (self.worker / "warm-delay").write_text("0")
        wide = self.hold_copy("wide", src_a="wide")
        rival = self.submit("rival", "rival", "a")
        rival.kill()
        rival.communicate()
        for text, file in (("rival", "src/a"), ("rival", "patches/x")):
            (self.home / f"copies/rival/packages/nsh/{file}.ts").write_text(text + "\n")
        rival = subprocess.Popen([str(self.home / "land"), "submit", "-m", "fix: rival"], cwd=self.home / "copies/rival", env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        while not [path for path in (self.home / "queue").glob("*.ticket") if '"fix: rival"' in path.read_text()]:
            time.sleep(0.1)
        other = self.submit("y", "fine", "../patches/y")
        self.assertEqual(self.finish_one(other)[1], 0)
        self.assertIsNone(rival.poll())
        check = subprocess.run([str(self.home / "land"), "check"], cwd=wide, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=90)
        self.assertEqual(check.returncode, 0, check.stdout)
        subprocess.run([str(self.home / "land"), "drop", "wide", "--discard"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        self.assertEqual(self.finish({"rival": rival})["rival"][1], 0)

    def test_a_file_moved_away_waits_for_a_held_copy_too(self):
        self.hold_copy("wide", src_a="wide")
        subprocess.run([str(self.home / "land"), "copy", "mover"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        folder = self.home / "copies/mover/packages/nsh/src"
        (folder / "a.ts").rename(folder / "moved.ts")
        mover = subprocess.Popen([str(self.home / "land"), "submit", "-m", "fix: mover"], cwd=folder, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        self.assertEqual(self.finish_one(self.submit("c", "new"))[1], 0)
        self.assertIsNone(mover.poll())
        subprocess.run([str(self.home / "land"), "hold", "--off"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        self.assertEqual(self.finish({"mover": mover})["mover"][1], 0)

    def test_a_hold_ends_by_itself(self):
        subprocess.run([str(self.home / "land"), "copy", "wide"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        (self.home / "copies/wide/packages/nsh/src/a.ts").write_text("wide\n")
        subprocess.run([str(self.home / "land"), "hold", "wide"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        self.env["NSH_LAND_HELD"] = "0"
        self.assertEqual(self.submit("rival", "rival", "a").communicate(timeout=90) and self.landed(), ["fix: rival"])

    def test_a_killed_waiting_author_leaves_the_queue(self):
        processes = {"a": lambda: self.submit("a", "new"), "b": lambda: self.submit("b", "new")}
        with self.held(processes):
            gone = processes.pop("a")
            gone.kill()
            gone.communicate()
        self.assertEqual(self.finish(processes)["b"][1], 0)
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
        self.assertIn("failed again and again", answers["b"][0])
        self.assertEqual(sorted(self.landed()), ["fix: a", "fix: c", "fix: d"])

    def test_a_worker_breaker_among_many_is_refused_alone(self):
        names = "abcdefghijkl"
        answers = self.queue({name: "CRASH" if name == "b" else "new" for name in names})
        self.assertEqual({name: code for name, (_, code) in answers.items() if code}, {"b": 1}, answers)

    def pairs(self, **rules):
        """From now on every change needs a pair, and its own checks run before it enters the queue. After the landing the pair of
        a change is the same again, or what its rule says."""
        seed = self.top / "seed"
        client = seed / "tools/nsh-lab/loop/loop"
        client.parent.mkdir(parents=True)
        client.write_text(CLIENT)
        (seed / "packages/nsh/ext").mkdir()
        (seed / "packages/nsh/ext/view.ts").write_text("compiled\n")
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "seed", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        (self.home / "pairs").mkdir()
        for name in "abcdefghij":
            (self.top / name / "pictures/scenario").mkdir(parents=True)
            (self.top / name / "pictures/scenario/a.mjs").write_text("the same scenario" if rules.get(name) == "twin" else f"scenario {name}")
        real = self.submit

        def submit(name, text, file=None):
            subprocess.run([str(self.home / "land"), "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            copy = self.home / "copies" / name
            (copy / f"packages/nsh/src/{file or name}.ts").write_text(text + "\n")
            self.git("add", "-A", cwd=copy)
            tree = self.git("write-tree", cwd=copy).strip()
            self.git("reset", "-q", "--hard", cwd=copy)
            (self.home / "pairs" / f"{tree}.json").write_text(json.dumps(dict(
                tree=tree, tip="0" * 40, scenarios=["a"], sides=["react", "nsh"], arguments=["a.mjs"], pictures=str(self.top / name / "pictures"), rule=f"{rules.get(name, 'same')} {name}")))
            subprocess.run([str(self.home / "land"), "drop", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            return real(name, text, file)
        self.submit = submit

    def edited_after_its_pair(self, name, then, *options, rule="same"):
        """The author compares, edits these files and submits: {path: text}."""
        land, copy = str(self.home / "land"), self.home / "copies" / name
        if not copy.exists():
            subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        source = copy / f"packages/nsh/src/{name}.ts"
        source.write_text("new\n")
        self.git("add", "-A", cwd=copy)
        tree = self.git("write-tree", cwd=copy).strip()
        (self.home / "pairs" / f"{tree}.json").write_text(json.dumps(dict(
            tree=tree, tip="0" * 40, base=self.git("rev-parse", "HEAD", cwd=copy).strip(), copy=name, scenarios=["a"], sides=["react", "nsh"],
            arguments=["a.mjs"], pictures=str(self.top / name / "pictures"), rule=f"{rule} {name}")))
        for path, text in then.items():
            (copy / path).parent.mkdir(parents=True, exist_ok=True)
            (copy / path).write_text(text)
        return subprocess.run([land, "submit", "-m", f"fix: {name}", *options], cwd=copy, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    def owed(self):
        return sorted((json.loads(path.read_text()) for path in (self.home / "replays").glob("*/job.json")), key=lambda job: job["message"])

    def prepare_the_tip(self):
        """What the loop does after a landing: nothing plays before."""
        current = self.top / "nsh-loop/tips/current"
        current.parent.mkdir(parents=True, exist_ok=True)
        current.write_text(self.git("rev-parse", "port/nsh", cwd=self.hub).strip())

    def results(self, count):
        path = self.home / "replays/history.jsonl"
        for _ in range(600):
            notes = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
            if len(notes) >= count:
                self.assertEqual(self.owed(), [])
                return {note["message"][5:]: note for note in notes}
            time.sleep(0.1)
        self.fail(f"{notes} {(self.home / 'replays.log').read_text()}")

    def test_pairs_play_again_after_the_landing(self):
        self.pairs(b="once", c="always")
        answers = self.queue({name: "new" for name in "abc"})
        self.assertEqual([code for _, code in answers.values()], [0] * 3, answers)
        self.prepare_the_tip()
        notes = self.results(3)
        self.assertEqual({name: note["result"] for name, note in notes.items()}, {"a": "same", "b": "flaky", "c": "stale"})
        self.assertEqual(notes["b"]["keys"], ["light: row"])
        # Its author's own files show the difference too, so nothing is taken back.
        self.assertEqual(len(self.landed()), 4)
        news = lambda: subprocess.run([str(self.home / "land"), "news"], env=self.env, stdout=subprocess.PIPE, text=True, check=True).stdout
        said = news()
        self.assertIn("OUTDATED", said)
        self.assertNotIn("fix: b", said)
        self.assertEqual(news(), "")

    def test_the_commit_that_breaks_an_earlier_pair_is_taken_back(self):
        self.pairs(a="clash")
        answers = {**self.queue({"a": "new"}), **self.queue({"b": "new", "c": "BREAKS A", "d": "new"})}
        self.assertEqual([code for _, code in answers.values()], [0] * 4, answers)
        self.prepare_the_tip()
        note = self.results(4)["a"]
        self.assertEqual((note["result"], self.git("log", "-1", "--format=%s", note["culprit"], cwd=self.hub).strip()), ("differs", "fix: c"))
        self.assertEqual(self.landed()[0], "revert: fix: c")
        self.assertEqual(note["reverted"], self.git("rev-parse", "port/nsh", cwd=self.hub).strip())
        self.assertEqual(self.git("show", "port/nsh:packages/nsh/src/c.ts", cwd=self.hub), "c\n")
        self.assertEqual(self.git("show", "port/nsh:packages/nsh/src/d.ts", cwd=self.hub), "new\n")

    def test_a_change_that_clashes_with_an_earlier_landing_stays(self):
        self.pairs(a="clash")
        holder = self.hold(120)
        holder.stdout.readline()
        both = {}
        for name, text in {"c": "BREAKS A", "a": "new"}.items():
            both[name] = self.submit(name, text)
            while len(list((self.home / "queue").glob("*.ticket"))) < len(both):
                time.sleep(0.1)
        holder.kill()
        holder.communicate()
        self.assertEqual([code for _, code in self.finish(both).values()], [0, 0])
        self.prepare_the_tip()
        note = self.results(2)["a"]
        self.assertEqual((note["result"], note.get("culprit")), ("differs", None))
        self.assertIn("clashes with one that landed", note["reverted"])
        self.assertEqual(self.landed()[:2], ["fix: a", "fix: c"])

    def test_a_difference_that_only_the_whole_file_shows_is_not_flaky(self):
        self.pairs(a="whole")
        self.assertEqual([code for _, code in self.queue({"a": "new"}).values()], [0])
        self.prepare_the_tip()
        self.assertEqual(self.results(1)["a"]["result"], "stale")

    def test_tests_docs_and_comments_keep_the_pair(self):
        self.pairs()
        done = self.edited_after_its_pair("a", {
            "packages/nsh/tests/a.test.ts": "test\n", "packages/nsh/A.md": "docs\n",
            "packages/nsh/src/a.ts": "// Why.\n/** What.\n * More. */\nnew\n"})
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn("Your last pair counts", done.stdout)
        self.prepare_the_tip()
        self.assertEqual(self.results(1)["a"]["result"], "same")

    def test_an_edit_that_may_draw_needs_a_pair_or_a_reason(self):
        self.pairs()
        for text in ("newer\n", "/*\nnew\n*/\n", "new // Why.\n", "new\n* 2\n", "new\n`\n// text\n`\n"):
            done = self.edited_after_its_pair("a", {"packages/nsh/src/a.ts": text})
            self.assertEqual(done.returncode, 1, done.stdout)
            self.assertIn("  packages/nsh/src/a.ts\n", done.stdout)
        done = self.edited_after_its_pair("a", {"packages/nsh/src/a.ts": "newer\n"}, "--same-drawing", "only renames")
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn("packages/nsh/src/a.ts. Why: only renames", self.git("log", "-1", "--format=%B", "port/nsh", cwd=self.hub))

    def test_replays_go_on_with_the_newest_version_of_the_tool(self):
        self.pairs()
        self.assertEqual([code for _, code in self.queue({"a": "new"}).values()], [0])
        seed = self.top / "seed"
        self.git("pull", "-q", str(self.hub), "port/nsh", cwd=seed)
        with (seed / "tools/nsh-lab/land/land.py").open("a") as tool:
            tool.write("# newer\n")
        self.git("commit", "-qam", "tool", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        self.prepare_the_tip()
        self.assertEqual(self.results(1)["a"]["result"], "same")
        self.assertIn("A newer version is on the branch", (self.home / "replays.log").read_text())

    def test_news_name_the_broken_tests_and_their_authors_once(self):
        self.pairs()
        seed = self.top / "seed"
        listed = seed / "tools/nsh-lab/loop/tests/quarantine.json"
        listed.parent.mkdir(parents=True, exist_ok=True)
        listed.write_text(json.dumps({"a.test.ts": {"comes and goes": "ses_owner"}}))
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "quarantine", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        self.assertEqual([code for _, code in self.queue({"a": "new"}).values()], [0])
        commit = self.git("rev-parse", "port/nsh", cwd=self.hub).strip()
        self.prepare_the_tip()
        self.results(1)
        folder = self.top / "nsh-loop/test-results"
        folder.mkdir()
        record = dict(commit=commit, previous="0" * 40, failures=[dict(file="a.test.ts", name=name, cause="expected 1", commits=[commit]) for name in ("comes and goes", "draws")])
        (folder / f"{commit}.new.json").write_text(json.dumps(record))
        (folder / f"{commit}.unsettled").touch()

        def news():
            return subprocess.run([str(self.home / "land"), "news"], env=self.env, check=True, stdout=subprocess.PIPE).stdout.decode()
        self.assertEqual(news(), "")
        (folder / f"{commit}.unsettled").unlink()
        said = news()
        self.assertIn("a.test.ts, 1 cases\n  draws: expected 1\n  by ", said)
        self.assertIn("fix: a (copy a, session ", said)
        self.assertEqual(news(), "")
        # With nothing but quarantined cases in it, a record is no news at all.
        record.update(commit="1" * 40, failures=record["failures"][:1])
        (folder / f"{'1' * 40}.new.json").write_text(json.dumps(record))
        self.assertEqual(news(), "")

    def test_the_status_shows_findings_and_the_queue(self):
        self.pairs(a="always")
        self.assertEqual([code for _, code in self.queue({"a": "new"}).values()], [0])
        self.prepare_the_tip()
        self.assertEqual(self.results(1)["a"]["result"], "stale")
        holder = self.hold(120)
        holder.stdout.readline()
        waits = self.submit("b", "new")
        while not list((self.home / "queue").glob("*.ticket")):
            time.sleep(0.1)
        said = subprocess.run([str(self.home / "land"), "status"], env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        holder.kill()
        holder.communicate()
        self.finish({"b": waits})
        self.assertEqual(said.returncode, 0, said.stdout)
        self.assertIn("fix: a (", said.stdout)
        self.assertRegex(said.stdout, "Queue: .*fix: b")

    def test_submit_tells_how_long_landings_take(self):
        first = self.queue({"a": "new"})["a"][0]
        self.assertIn("You need not wait for it", first)
        history = self.home / "rounds.jsonl"
        self.assertGreater(json.loads(history.read_text())["changes"][0]["at"], json.loads(history.read_text())["changes"][0]["began"])
        now = time.time()
        with history.open("a") as rounds:
            for outcome, began, new_rust in [("landed", 240, False)] * 6 + [("landed", 600, False)] * 4 + [("failed", 9000, False)] + [("landed", 1800, True)] * 3:
                rounds.write(json.dumps({"started": now, "ended": now, "outcome": outcome, "commit": "", "changes": [
                    {"at": now, "began": now - began, "message": "m", "answered": True, "new_rust": new_rust}]}) + "\n")
            rounds.write(json.dumps({"started": now, "ended": now, "outcome": "landed", "commit": "", "changes": [{"at": now, "message": "m"}]}) + "\n")
        said = subprocess.run([str(self.home / "land"), "status"], env=self.env, stdout=subprocess.PIPE, text=True).stdout
        self.assertIn("Landing:  half of the last 11 such changes were on the branch within 4 min, nine of ten within 10 min", said)
        self.assertIn("New Rust: half of the last 3 such changes were on the branch within 30 min", said)
        self.assertIn("within 30 min", self.queue({"x": ("fine", "../patches/x")})["x"][0])

    def test_a_receipt_ends_with_its_landing(self):
        self.pairs()
        self.assertEqual(self.edited_after_its_pair("a", {}).returncode, 0)
        copy = self.home / "copies/a"
        def submit():
            return subprocess.run([str(self.home / "land"), "submit", "-m", "fix: a"], cwd=copy, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        (copy / "packages/nsh/A.md").write_text("docs\n")
        self.assertEqual(submit().returncode, 0, "no scenario opens a document")
        (copy / "packages/nsh/src/later.ts").write_text("later\n")
        self.assertIn("It has no completed", submit().stdout)

    def test_only_comments_and_blank_lines_leave_the_code(self):
        spec = importlib.util.spec_from_file_location("land", HERE / "land.py")
        land = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(land)
        for one, two, equal in (
                ("a\n/**\n * x\n */\nb", "a\nb", True), ("a\n/**\n * x\n */\nb", "a\n/**\n * y\n */\nb", True), ("<p>\n{/* x\ny */}\n</p>", "<p>\n</p>", True),
                ("a\n// x\n\nb", "a\nb", True), ("a\n  * 2", "a\n  * 3", False), ("`\n// x\n`", "`\n`", False), ("`\n\n`", "`\n`", False),
                ("a /* x\n// */\nb", "a /* x\nb", False), ("/* x */ a", "/* y */ b", False), ("a\n/* x\n*/ b", "a", False)):
            self.assertEqual(land.code_lines(one, False) == land.code_lines(two, False), equal, (one, two))
        self.assertNotEqual(land.code_lines('"\n// x\n"', True), land.code_lines('"\n"', True))

    def test_the_pair_moves_with_the_copy_to_a_newer_tip(self):
        self.pairs()
        self.assertEqual([code for _, code in self.queue({"b": "new"}).values()], [0])
        first = self.edited_after_its_pair("a", {"packages/nsh/src/a.ts": "newer\n"})
        self.assertEqual(first.returncode, 1, first.stdout)
        copy = self.home / "copies/a"
        self.assertEqual([code for _, code in self.queue({"c": "new"}).values()], [0])
        self.git("reset", "-q", "--mixed", "origin/port/nsh", cwd=copy)
        (copy / "packages/nsh/src/c.ts").write_text("new\n")
        (copy / "packages/nsh/src/a.ts").write_text("// Why.\nnew\n")
        done = subprocess.run([str(self.home / "land"), "submit", "-m", "fix: a"], cwd=copy, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual(self.landed()[:3], ["fix: a", "fix: c", "fix: b"])

    def put_together(self, rule="same"):
        """A pair of `a` whose lines the branch changed since. Returns what submits the file as the author put it together."""
        self.pairs()
        copy, file = self.home / "copies/a", "packages/nsh/src/a.ts"
        self.edited_after_its_pair("a", {file: "newer\n"}, rule=rule)  # Refused, and its pair of "new" stays.
        # The branch writes other lines at the same place, so Git cannot tell which come first.
        self.assertEqual([code for _, code in self.queue({"c": ("theirs\na\nmore", "a")}).values()], [0])
        self.git("fetch", "-q", "origin", cwd=copy)
        self.git("reset", "-q", "--mixed", "origin/port/nsh", cwd=copy)

        def submit(text, *options):
            (copy / file).write_text(text)
            done = subprocess.run([str(self.home / "land"), "submit", "-m", "fix: a", *options], cwd=copy, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            return done.returncode, done.stdout
        return submit

    def test_an_edit_put_together_with_the_branch_by_hand_keeps_its_pair(self):
        submit = self.put_together()
        code, said = submit("theirs\nnewer\nmore\n")
        self.assertEqual(code, 1, said)
        self.assertIn("  packages/nsh/src/a.ts\n", said)
        code, said = submit("theirs\nnew\nmore\n")
        self.assertEqual(code, 0, said)
        self.assertIn("your edit itself is the one that was compared", said)
        self.prepare_the_tip()
        self.assertEqual(self.results(2)["a"]["result"], "same")

    def test_an_edit_wrongly_put_together_by_hand_is_taken_back(self):
        submit = self.put_together(rule="later")
        code, said = submit("theirs\nLATER\nmore\n", "--same-drawing", "only the branch's lines")
        self.assertEqual(code, 0, said)
        self.prepare_the_tip()
        note = self.results(2)["a"]
        self.assertEqual((self.landed()[0], note["result"]), ("revert: fix: a", "differs"), note)

    def test_edits_wrongly_said_to_draw_the_same_are_taken_back(self):
        self.pairs()
        done = self.edited_after_its_pair("a", {"packages/nsh/src/a.ts": "LATER\n"}, "--same-drawing", "only renames", rule="later")
        self.assertEqual(done.returncode, 0, done.stdout)
        self.prepare_the_tip()
        note = self.results(1)["a"]
        self.assertEqual(self.landed()[0], "revert: fix: a", note)
        self.assertEqual(note["result"], "differs")

    def test_a_pair_that_falls_silent_plays_again(self):
        self.env["NSH_LAND_SILENCE"] = "2"
        self.pairs(a="silent")
        self.assertEqual([code for _, code in self.queue({"a": "new"}).values()], [0])
        self.prepare_the_tip()
        self.assertEqual(self.results(1)["a"]["result"], "same")

    def test_a_pair_that_takes_too_long_is_stopped_and_named(self):
        self.env["NSH_LAND_PLAYING"] = "12"
        self.pairs(a="silent")
        self.assertEqual([code for _, code in self.queue({"a": "new", "b": "new"}).values()], [0, 0])
        self.prepare_the_tip()
        found = self.results(2)
        self.assertEqual((found["a"]["result"], found["b"]["result"]), ("not played", "same"))
        self.assertRegex(found["a"]["keys"][0], "stopped after")
        said = subprocess.run([str(self.home / "land"), "news"], env=self.env, stdout=subprocess.PIPE, text=True).stdout
        self.assertIn("NOT REPLAYED, stopped after", said)

    def test_equal_pairs_play_once_and_undrawn_changes_never(self):
        self.pairs(a="twin", b="twin")
        self.assertEqual([code for _, code in self.queue({"a": "new", "b": "new", "c": ("new", "../tests/c")}).values()], [0, 0, 0])
        self.prepare_the_tip()
        found = self.results(3)
        self.assertEqual(sorted(note["result"] for note in found.values()), ["covered", "same", "undrawn"])
        self.assertEqual(len((self.home / "played").read_text().splitlines()), 1)

    def test_late_replays_give_an_alarm(self):
        self.pairs()
        self.assertEqual([code for _, code in self.queue({"a": "new"}).values()], [0])
        self.prepare_the_tip()
        self.results(1)
        # With no replays running: they would give it up.
        job = self.home / "replays" / ("a" * 40) / "job.json"
        job.parent.mkdir()
        job.write_text(json.dumps({"commit": "a" * 40, "at": time.time() - 5500, "differed": ["a: b"]}))
        said = subprocess.run([str(self.home / "land"), "status"], env=self.env, stdout=subprocess.PIPE, text=True).stdout
        self.assertNotIn("ALARM", said)  # The cause may still be looked for.
        job.write_text(json.dumps({"commit": "a" * 40, "at": time.time() - 5500}))
        for verb, times in (("news", 1), ("news", 0), ("status", 1)):
            said = subprocess.run([str(self.home / "land"), verb], env=self.env, stdout=subprocess.PIPE, text=True).stdout
            self.assertEqual(said.count("ALARM: 1 landed changes wait for their replay, the oldest for 91 min"), times, f"{verb}: {said}")

    def test_late_pairs_play_when_there_is_room_and_take_nothing_back(self):
        self.pairs(b="clash")
        answers = {**self.queue({name: "new" for name in "ab"}), **self.queue({"e": ("newer", "a"), "c": "BREAKS A"})}
        self.assertEqual([code for _, code in answers.values()], [0] * 4, answers)
        jobs = {}
        for path in (self.home / "replays").glob("*/job.json"):
            job = json.loads(path.read_text())
            name = job["message"][-1]  # Its author too: the same one with the same scenario would count as played again.
            jobs[name] = path, {**job, "session": name}
            self.put(path, {**job, "session": name, "after": time.time() + 3600 * (name in "ab")})
        history = self.home / "replays/history.jsonl"

        def notes(count):
            for _ in range(3000):
                found = [json.loads(line) for line in history.read_text().splitlines()] if history.exists() else []
                if len(found) >= count:
                    return found
                time.sleep(0.1)
            self.fail(f"{found} {(self.home / 'replays.log').read_text()}")
        self.prepare_the_tip()
        self.assertEqual(sorted((note["message"][5:], note["result"]) for note in notes(2)), [("c", "same"), ("e", "same")])
        for name in "ab":
            path, job = jobs[name]
            self.put(path, {**job, "at": job["at"] - 4000, "after": time.time() + 3600})
        # Both are late before one may play. Without that a player could take b as an ordinary pair, between the look for late ones and its choice.
        notes(4)
        for name in "ab":
            path = jobs[name][0]
            while "late" not in (job := json.loads(path.read_text())):
                time.sleep(0.05)  # The note comes first.
            self.put(path, {**job, "after": 0})
        notes = notes(6)
        found = [(note["message"][5:], note["result"]) for note in notes[2:]]
        self.assertEqual(sorted(found[:2]), [("a", "dropped"), ("b", "dropped")])
        # A later landing changed the file of a and was the same.
        self.assertEqual(sorted(found[2:]), [("a", "covered"), ("b", "differs")])
        last = next(note for note in notes if note["result"] == "differs")
        self.assertEqual(self.git("log", "-1", "--format=%s", last["culprit"], cwd=self.hub).strip(), "fix: c")
        self.assertIn("found long after the landing", last["reverted"])
        self.assertEqual(self.landed()[0][:4], "fix:")
        said = subprocess.run([str(self.home / "land"), "status"], env=self.env, stdout=subprocess.PIPE, text=True).stdout
        self.assertNotIn("NOT REPLAYED", said)
        self.assertIn("DIFFERS after landing because of", said)

    def test_a_late_pair_leaves_room_to_the_others_and_keeps_its_difference(self):
        self.pairs()
        code = (Path(__file__).parent / "land.py").read_text().split('if __name__ == "__main__":')[0]
        with mock.patch.dict(os.environ, self.env), mock.patch.object(sys, "argv", ["land"]):
            space = {"__name__": "land"}
            exec(compile(code, "land.py", "exec"), space)
            branch = space["Replays"].__new__(space["Replays"])
            branch.guard, branch.taken, branch.refused, branch.drawn, branch.replaced = threading.Lock(), {}, 0, {}, False
            for name in ("prepared", "gone", "undrawn", "overtaken"):
                setattr(branch, name, {"prepared": lambda: "HEAD"}.get(name, lambda job: False))
            space["git"] = lambda *words, **_: SimpleNamespace(returncode=int(any(word.startswith("ahead") for word in words)))

            def job(name, **more):
                path = self.home / "replays" / name / "job.json"
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(json.dumps({"commit": name, "at": time.time(), "message": name, "session": name, "proof": {"arguments": [name]}, **more}))

            def taken():
                found = branch.next()[0]
                return found and found["commit"]
            job("old", late=1, at=time.time() - 9000)
            job("older", late=1, at=time.time() - 9999)
            job("new")
            self.assertEqual([taken(), taken(), taken()], ["new", "old", None])
            # The cause of the first is looked for apart, so the next one plays.
            branch.taken["old"]["searched"] = True
            self.assertEqual(taken(), "older")
            # A new one with the same scenario does not wait for the end of that search.
            space["same_pair"] = lambda one, other: {one["commit"], other["commit"]} == {"twin", "old"}
            job("twin")
            self.assertEqual(taken(), "twin")
            (self.home / "replays/twin/job.json").unlink()
            branch.taken = {"new": {"commit": "new", "proof": {}}}
            branch.refused = time.time()
            self.assertIsNone(taken())
            # It plays by now. And what the prepared tip does not hold yet keeps no machine idle.
            branch.refused -= 61
            job("ahead1")
            job("ahead2")
            self.assertEqual(taken(), "old")
            for name in ("ahead1", "ahead2"):
                (self.home / "replays" / name / "job.json").unlink()
            branch.taken.pop("old")
            job("old", late=1, at=time.time() - 9000, seen=["a: b"])
            self.assertFalse(space["Replays"].overtaken(branch, json.loads((self.home / "replays/old/job.json").read_text())))
            job("old", late=1, at=time.time() - 4 * 86400, seen=["a: b"])
            job("older", late=1, at=time.time() - 4 * 86400)
            self.assertIsNone(taken())
            self.assertEqual([(note["commit"], note["result"], note["keys"]) for note in space["replayed"](0)], [("old", "differs", ["a: b"])])
            self.assertFalse((self.home / "replays/older").exists())

    def test_a_pair_that_waited_too_long_is_given_up(self):
        self.pairs()
        self.assertEqual([code for _, code in self.queue({"a": "new", "b": "new"}).values()], [0, 0])
        for path in (self.home / "replays").glob("*/job.json"):
            job = json.loads(path.read_text())
            if job["message"].endswith("a"):
                self.put(path, {**job, "session": "another", "at": time.time() - 4000, "after": time.time() + 3600})
        self.prepare_the_tip()
        path = self.home / "replays/history.jsonl"
        for _ in range(600):
            found = {note["message"][5:]: note for note in map(json.loads, path.read_text().splitlines())} if path.exists() else {}
            if len(found) == 2:
                break
            time.sleep(0.1)
        self.assertEqual((found["a"]["result"], found["b"]["result"]), ("dropped", "same"))
        # It stays for later. `after` keeps it from playing within this test.
        self.assertEqual([job["message"] for job in self.owed()], ["fix: a"])
        said = {verb: subprocess.run([str(self.home / "land"), verb], env=self.env, stdout=subprocess.PIPE, text=True).stdout for verb in ("news", "status")}
        self.assertIn("NOT REPLAYED, it waited for over an hour", said["news"])
        self.assertIn("NOT REPLAYED: 1 changes, listed in the last 24 hours after an hour of waiting. 1 of them play", said["status"])
        self.assertNotIn("ALARM", said["status"])

    def test_a_scenario_that_cannot_be_kept_costs_nobody_the_answer(self):
        self.pairs()
        shutil.rmtree(self.top / "a/pictures")
        shutil.rmtree(self.top / "b/pictures")
        answers = self.queue({"a": "new", "b": "new"})
        self.assertEqual([code for _, code in answers.values()], [0, 0], answers)
        self.assertEqual({note["result"] for note in self.results(2).values()}, {"not played"})

    def test_a_round_takes_everything_and_owes_each_pair(self):
        self.pairs()
        names = "abcdefghij"
        answers = self.queue({name: "new" for name in names})
        self.assertEqual([code for _, code in answers.values()], [0] * 10, answers)
        self.assertEqual(len(self.calls("verify")), 1)
        jobs, tip = self.owed(), self.git("rev-parse", "port/nsh", cwd=self.hub).strip()
        self.assertEqual([job["message"] for job in jobs], [f"fix: {name}" for name in names])
        self.assertEqual({job["head"] for job in jobs}, {tip})
        for job in jobs:
            self.assertEqual(self.git("log", "-1", "--format=%s", job["commit"], cwd=self.hub).strip(), job["message"])
            self.assertEqual((self.home / "replays" / job["commit"] / "scenario/a.mjs").read_text(), f"scenario {job['message'][5:]}")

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

    def test_a_changed_loop_has_to_run_a_command_in_a_new_copy(self):
        self.pairs()
        source = self.git("show", "port/nsh:tools/nsh-lab/loop/loop", cwd=self.hub)
        log, away = self.top / "tried", self.top / "away"
        works = f"""import os, sys
if "sh" in sys.argv:
    open({str(log)!r}, "a").write(os.path.basename(os.getcwd())[:5] + " " + " ".join(sys.argv[1:-2]) + "\\n")
    sys.exit(BROKEN or os.path.exists({str(away)!r}) or print("it-42-works"))
"""
        def submit(name, broken):
            subprocess.run([str(self.home / "land"), "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            copy = self.home / "copies" / name
            (copy / "tools/nsh-lab/loop/loop").write_text(works.replace("BROKEN", broken) + f"# {name}\n" + source)
            self.git("add", "-A", cwd=copy)
            tree = self.git("write-tree", cwd=copy).strip()
            self.git("reset", "-q", cwd=copy)
            (self.home / "pairs" / f"{tree}.json").write_text(json.dumps(dict(
                tree=tree, tip="0" * 40, scenarios=["a"], sides=["react", "nsh"], arguments=["a.mjs"], pictures=str(self.top / name / "pictures"), rule="same loop")))
            done = subprocess.run([str(self.home / "land"), "submit", "-m", "fix: loop"], cwd=copy, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            tried = log.read_text().splitlines()
            log.unlink()
            return done.returncode, done.stdout, tried
        self.assertEqual(submit("good", "None")[::2], (0, ["test_ ", "test_ --own-kit"]))
        code, said, tried = submit("broken", '"boom"')
        self.assertEqual((code, tried), (1, ["test_ ", "test_ "]), said)
        self.assertIn("works without it", said)
        self.assertIn("boom", said)
        away.touch()
        code, said, tried = submit("unlucky", "None")
        self.assertEqual((code, tried), (1, ["test_ ", "test_ "]), said)
        self.assertIn("says nothing about your change", said)
        self.assertNotIn("test_", self.git("worktree", "list", cwd=self.home / "repo"))

    def finish_with(self, name, text, *options):
        """The answer of `land finish` in this copy, and the steps it took."""
        land, copy, steps = str(self.home / "land"), self.home / "copies" / name, self.home / "steps"
        if not copy.exists():
            subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        if text:
            (copy / "packages/nsh/src/a.ts").write_text(text + "\n")
        for scenario in ("a", "b", "lost", "differs", "alike", "slow", "breaks", "breaks-both"):
            (self.top / f"{scenario}.mjs").touch()
        options = [str(self.top / option) if option.endswith(".mjs") else option for option in options]
        steps.unlink(missing_ok=True)
        goal = [] if "--no-submit" in options else ["-m", f"fix: {name}"]
        done = subprocess.run([land, "finish", *goal, *options], cwd=copy, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=90)
        return done.returncode, done.stdout, sorted(steps.read_text().replace(f"{self.top}/", "").splitlines()) if steps.exists() else []

    def test_finish_takes_the_last_steps_and_lands(self):
        self.pairs()
        code, said, steps = self.finish_with("whole", "new", "--pair", "a.mjs", "--only", "recall", "--test", "a.test.ts")
        # `submit` asks for the checks again; the real client knows then that this tree passed them.
        self.assertEqual((code, steps), (0, ["gate", "gate", "pair a.mjs --only recall", "test a.test.ts"]), said)
        self.assertIn("Landed", said)
        self.assertEqual(len(self.landed()), 2)
        self.assertRegex(said.splitlines()[-1], "^LANDED [0-9a-f]{10}$")
        [row] = map(json.loads, (self.home / "finishes.jsonl").read_text().splitlines())
        self.assertEqual((row["landed"], set(row["steps"])), (True, {"test", "pair", "types, lint, comments, file sizes", "comments, file sizes", "the queue"}))

    def test_new_rust_compiles_once_and_then_every_step_runs_at_the_same_time(self):
        self.pairs()
        land, options = str(self.home / "land"), ("--pair", "a.mjs", "--test", "a.test.ts", "--no-submit")
        subprocess.run([land, "copy", "mine"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        rust = self.home / "copies/mine/packages/nsh/patches/mine"
        rust.write_text("rust\n")
        code, said, steps = self.finish_with("mine", "", *options)
        self.assertEqual((code, steps), (0, ["_compile host types page", "gate", "pair a.mjs on what was compiled", "test a.test.ts on what was compiled"]), said)
        self.assertIn("at the same time: test, types, lint, comments, file sizes, pair", said)
        rust.write_text("NOTRUST\n")
        code, said, steps = self.finish_with("mine", "", *options)
        self.assertEqual((code, steps), (1, ["_compile host types page"]), said)
        self.assertIn("Stopped at: the new Rust, once for all steps", said)
        # What a shell left in the place is in no other one.
        (self.home / "shelled").touch()
        rust.write_text("rust 2\n")
        code, said, steps = self.finish_with("mine", "", *options)
        self.assertEqual((code, steps), (0, ["_compile host types page", "gate", "pair a.mjs", "test a.test.ts"]), said)

    def test_what_the_look_at_comments_finds_breaks_every_step_off(self):
        self.pairs()
        code, said, _ = self.finish_with("mine", "// COMMENT", "--pair", "slow.mjs", "--no-submit")
        self.assertEqual(code, 1, said)
        self.assertRegex(said, "Broken off: .*pair")
        self.assertIn("Stopped at: comments, file sizes", said)

    def test_the_status_says_how_long_finish_takes_and_what_takes_longest(self):
        now = time.time()
        rows = [dict(at=now, took=60 * minutes, copy="a", landed=True, steps={"test": 60 * minutes - 60, "the queue": 60}) for minutes in (4, 6, 30)]
        rows += [dict(at=now, took=9000, copy="a", landed=False, steps={"pair": 9000}), dict(at=now - 2 * 86400, took=9000, copy="a", landed=True, steps={"pair": 9000})]
        (self.home / "finishes.jsonl").write_text("".join(json.dumps(row) + "\n" for row in rows))
        said = subprocess.run([str(self.home / "land"), "status"], env=self.env, stdout=subprocess.PIPE, text=True, check=True).stdout
        self.assertIn("half of the 3 landings of the last 24 h took 6 min from the start of `land finish`, nine of ten 30 min. The longest step is most often test: in 3 of them, 5 min", said)

    def test_the_status_says_what_a_copy_is_at_and_how_its_landing_ended(self):
        self.pairs()
        land = str(self.home / "land")
        status = lambda *name: subprocess.run([land, "status", *name], env=self.env, stdout=subprocess.PIPE, text=True, check=True).stdout
        self.assertIn("mine: nothing runs, and no landing", status("mine"))
        code, said, _ = self.finish_with("mine", "new", "--pair", "differs.mjs", "--no-submit")
        self.assertEqual((code, said.splitlines()[-1]), (1, "REFUSED, nothing landed"), said)
        self.assertRegex(status("mine"), "mine: nothing runs. Its last land finish ended 0 min ago: REFUSED, nothing landed: .*reported differences")
        self.assertIn("Ended:   mine: land finish, 0 min ago: REFUSED", status())
        code, said, _ = self.finish_with("mine", "", "--pair", "a.mjs", "--no-submit", "--test", "a.test.ts")
        self.assertEqual((code, said.splitlines()[-1]), (0, "READY, not submitted"), said)
        self.assertNotIn("Ended:   mine", status())
        waiting = {"a": lambda: self.submit("a", "new")}
        with self.held(waiting):
            for _ in range(200):
                if "in the queue" in (now := status("a")):
                    break
                time.sleep(0.05)
            self.assertRegex(now, "^a: land submit for 0 min, now in the queue for 0 min")
            self.assertIn("At work: a: land submit for 0 min, now in the queue", status())
        said = waiting["a"].communicate(timeout=60)[0]
        self.assertRegex(said.splitlines()[-1], "^LANDED [0-9a-f]{10}$")
        self.assertRegex(status("a"), "a: nothing runs. Its last land submit ended 0 min ago: LANDED [0-9a-f]{10}")

    def test_what_nohup_started_is_refused(self):
        self.pairs()
        land, copy = str(self.home / "land"), self.home / "copies/mine"
        subprocess.run([land, "copy", "mine"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        for command in ("finish", "submit"):
            done = subprocess.run(["nohup", land, command, "-m", "fix: mine"], cwd=copy, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
            self.assertEqual((done.returncode, "runs under nohup" in done.stdout), (1, True), done.stdout)

    def test_a_change_to_the_web_start_names_its_proof_and_the_commit_keeps_it(self):
        self.pairs()
        land, copy = str(self.home / "land"), self.home / "copies/start"
        subprocess.run([land, "copy", "start"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        start = copy / "packages/nsh/src/web/page/start/engine-part.tsx"
        start.parent.mkdir(parents=True)
        start.write_text("new\n")
        code, said, steps = self.finish_with("start", None)
        self.assertEqual((code, steps), (1, []), said)
        self.finish_with("start", None, "--no-submit", "--test", "a.test.ts", "--pair", "a.mjs")

        def submit(*options):
            done = subprocess.run([land, "submit", "-m", "fix: start", *options], cwd=copy, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=90)
            return done.returncode, done.stdout
        for options, reason in (((), "start/engine-part.tsx\nName what proves it"), (("--pair", "b.mjs"), "played a.mjs, not b.mjs"), (("--test", "b.test.ts"), "Nothing says that b.test.ts passed")):
            code, said = submit(*options)
            self.assertEqual(code, 1, said)
            self.assertIn(reason, said)
        self.assertEqual(len(self.landed()), 1)
        start.write_text("newer\n")
        code, said = submit("--pair", "a.mjs", "--same-drawing", "only names")
        self.assertEqual(code, 1, said)
        self.assertIn("ran before your edit of packages/nsh/src/web/page/start/engine-part.tsx", said)
        start.write_text("new\n")
        code, said = submit("--pair", "x/a.mjs", "--test", "packages/nsh/a.test.ts")
        self.assertEqual(code, 0, said)
        self.assertIn("Checked by: loop pair a.mjs (a); tests a.test.ts", self.git("log", "-1", "--format=%B", "port/nsh", cwd=self.hub))
        self.assertEqual(json.loads((self.home / "rounds.jsonl").read_text().splitlines()[-1])["changes"][0]["copy"], "start")

    def test_a_change_that_the_web_build_does_not_contain_needs_no_web_pair(self):
        self.pairs()
        land, copy = str(self.home / "land"), self.home / "copies/native"
        subprocess.run([land, "copy", "native"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        patches = copy / "packages/nsh/patches/nsh"
        patches.mkdir(parents=True, exist_ok=True)
        (patches / "mac.patch").write_text("--- a/crates/nsh-platform-macos/src/view.rs\n+++ b/crates/nsh-platform-macos/src/view.rs\n")
        code, said, steps = self.finish_with("native", None, "--pair", "a.mjs", "--test", "a.test.ts")
        self.assertEqual((code, [one for one in steps if one.split()[0] in ("gate", "test", "pair")], len(self.landed())), (0, ["gate", "gate", "test a.test.ts on what was compiled"], 2), said)
        self.assertIn("--pair is not played", said)
        self.assertIn("Not compared with React", self.git("log", "-1", "--format=%B", "port/nsh", cwd=self.hub))

    def test_what_cannot_reach_the_web_build(self):
        spec = importlib.util.spec_from_file_location("land", HERE / "land.py")
        land = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(land)
        folder = land.ENGINE_PATCHES
        def patch(*files):
            return "".join(f"diff --git a/{file} b/{file}\n--- a/{file}\n+++ b/{file}\n@@ -1 +1 @@\n-a\n+b\n" for file in files)
        mac, shared = "crates/nsh-platform-macos/src/view.rs", "crates/nsh/src/window.rs"
        old = {f"{folder}series": "one.patch\ntwo.patch\n", f"{folder}one.patch": patch(shared), f"{folder}two.patch": patch(mac)}
        def beyond(**changes):
            files = {"base": old, "change": {**old, **{(name if "/" in name else folder + name): text for name, text in changes["to"].items()}}}
            files["change"] = {path: text for path, text in files["change"].items() if text is not None}
            def git(verb, *arguments, check=True):
                if verb == "diff":
                    return "\n".join(path for path in sorted({**files["base"], **files["change"]}) if files["base"].get(path) != files["change"].get(path))
                commit, path = arguments[-1].split(":")
                return subprocess.CompletedProcess([], int(path not in files[commit]), b"")
            with mock.patch.object(land, "git", git), mock.patch.object(land, "content", lambda commit, path: files[commit][path].encode()):
                return land.beyond_web("base", "change")
        added = {"mac.patch": patch(mac), "series": "one.patch\ntwo.patch\nmac.patch\n"}
        self.assertTrue(beyond(to={**added, "mac.md": "why\n", "packages/nsh/tests/a.test.ts": "test\n"}))
        self.assertTrue(beyond(to={"two.patch": None, "series": "one.patch\n"}))
        for no in ({**added, "mac.patch": patch(mac, shared)}, {**added, "mac.patch": ""}, {**added, "series": "two.patch\none.patch\nmac.patch\n"}, {**added, "series": "two.patch\nmac.patch\n"},
                   {**added, "packages/nsh/src/a.ts": "new\n"}, {**added, "crates": "new\n"}, {"one.patch": patch(mac)}, {"mac.md": "why\n"},
                   {**added, "mac.patch": patch(mac) + "rename from crates/nsh/a.rs\nrename to crates/nsh/b.rs\n"},
                   {**added, "mac.patch": f"diff --git a/{mac} b/{shared}\nsimilarity index 100%\ncopy from {mac}\ncopy to {shared}\n"}):
            self.assertFalse(beyond(to=no), no)

    def test_only_the_start_in_a_file_with_other_settings_asks_for_a_named_proof(self):
        spec = importlib.util.spec_from_file_location("land", HERE / "land.py")
        land = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(land)
        surfaces, config = "packages/nsh/src/web/page/surfaces.ts", "packages/nsh/nsh.json"
        files = {"a": {surfaces: "  chat: false,\n  shell: false,\n", config: '{"name": 1, "startChunk": ["a"]}'}}
        files["b"] = {surfaces: files["a"][surfaces].replace("chat: false", "chat: true"), config: '{"name": 2, "startChunk": ["a"]}'}
        files["c"] = {surfaces: files["a"][surfaces].replace("shell: false", "shell: true"), config: '{"name": 1, "startChunk": ["a", "b"]}'}
        def git(verb, *arguments, check=True):
            if verb == "diff":
                return "\n".join([surfaces, config, "packages/nsh/src/app.ts"])
            commit, path = arguments[0].split(":")
            return subprocess.CompletedProcess([], 0, files[commit][path].encode())
        with mock.patch.object(land, "git", git):
            self.assertEqual(land.web_start("a", "b"), [])
            self.assertEqual(land.web_start("a", "c"), [surfaces, config])

    def test_the_author_takes_the_steps_and_the_check_task_lands(self):
        self.pairs()
        steps = ["--test", "a.test.ts", "--pair", "a.mjs"]
        code, said, taken = self.finish_with("whole", "new", "--no-submit", *steps)
        self.assertEqual((code, taken, len(self.landed())), (0, ["gate", "pair a.mjs", "test a.test.ts"], 1), said)
        self.assertIn("Nothing was submitted", said)
        # Another test, other options and another scenario of the same name are not what passed.
        self.assertEqual(self.finish_with("whole", None, "--no-submit", "--test", "packages/nsh/a.test.ts", "b.test.ts", "--pair", "a.mjs", "--only", "x")[2],
                         ["gate", "pair a.mjs --only x", "test packages/nsh/a.test.ts b.test.ts"])
        self.finish_with("whole", None, "--no-submit", *steps)
        (self.top / "a.mjs").write_text("other steps")
        self.assertEqual(self.finish_with("whole", None, "--no-submit", *steps)[2], ["gate", "pair a.mjs"])
        code, said, taken = self.finish_with("whole", None, *steps)
        self.assertEqual((code, taken, len(self.landed())), (0, ["gate", "gate"], 2), said)

    def test_a_pass_that_proves_nothing_for_these_files_is_not_kept(self):
        self.pairs()
        both = ["--no-submit", "--pair", "a.mjs", "--test"]
        self.finish_with("whole", "new", *both, "a.test.ts")
        self.assertEqual(self.finish_with("whole", None, *both, "a.test.ts", "red.test.ts")[0], 1)
        self.assertEqual(self.finish_with("whole", None, *both, "a.test.ts")[2], ["gate", "test a.test.ts"])
        for _ in range(2):
            self.assertIn("test shelled.test.ts", self.finish_with("whole", None, *both, "shelled.test.ts")[2])

    def test_finish_stops_when_nothing_could_say_which_tests_to_run(self):
        self.pairs()
        (self.home / "no-record").touch()
        pair = ["--no-submit", "--pair", "a.mjs"]
        code, said, steps = self.finish_with("whole", "new", *pair)
        self.assertEqual(code, 1, said)
        self.assertIn("NO TEST RAN", said)
        self.assertIn("test", steps)
        (self.home / "no-record").unlink()
        code, said, steps = self.finish_with("whole", None, *pair)
        self.assertEqual((code, "test" in steps), (0, True), said)

    def test_a_pair_with_all_sides_counts(self):
        self.pairs()
        pair = ["--no-submit", "--pair", "a.mjs"]
        self.finish_with("whole", "new", *pair, "--sides", "react,nsh")
        self.assertEqual(self.finish_with("whole", None, *pair)[2], ["gate"])
        self.assertEqual(len(self.finish_with("whole", None, *pair, "--before", "HEAD")[2]), 2)

    def test_an_edit_after_the_steps_takes_them_again(self):
        self.pairs()
        steps = ["--test", "a.test.ts", "--pair", "a.mjs"]
        self.finish_with("whole", "new", "--no-submit", *steps)
        self.assertEqual(self.finish_with("whole", "newer", "--no-submit", *steps)[2], ["gate", "pair a.mjs", "test a.test.ts"])

    def move(self, name, landing, edited=True):
        """Lands these files from elsewhere and moves the copy there, as `loop update` does: {path: text}."""
        seed, copy = self.top / "seed", self.home / "copies" / name
        self.git("pull", "-q", str(self.hub), "port/nsh", cwd=seed)
        for path, text in landing.items():
            (seed / path).parent.mkdir(parents=True, exist_ok=True)
            (seed / path).write_bytes(text if isinstance(text, bytes) else text.encode())
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "fix: elsewhere", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        self.git("fetch", "-q", "origin", "port/nsh", cwd=copy)
        if edited:
            self.git("stash", "-q", "-u", cwd=copy)
        self.git("checkout", "-q", "--detach", "origin/port/nsh", cwd=copy)
        if edited:
            self.git("stash", "pop", "-q", cwd=copy)

    def test_a_review_shows_the_edit_once_and_then_only_the_fixes(self):
        subprocess.run([str(self.home / "land"), "copy", "whole"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        copy = self.home / "copies/whole"

        def review(**files):
            for name, text in files.items():
                (copy / f"packages/nsh/src/{name}.ts").write_text(text)
            done = subprocess.run([str(self.home / "land"), "review"], cwd=copy, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            shown = re.search("git diff ([0-9a-f]{40}) ([0-9a-f]{40})", done.stdout)
            return done.returncode, self.git("diff", "--name-only", *shown.groups(), cwd=copy).split() if shown else done.stdout
        path = "packages/nsh/src/{}.ts".format
        self.assertEqual(review(a="new\n", b="new\n"), (0, [path("a"), path("b")]))
        self.assertEqual(review(), (0, [path("a"), path("b")]), "the same files are the same round")
        self.move("whole", {path("z"): "far away\n"})
        self.assertEqual(review(), (0, [path("a"), path("b")]), "a new base alone is the same round")
        self.assertEqual(review(b="fixed\n"), (0, [path("b")]), "neither what was read nor what landed elsewhere")
        code, said = review(b="fixed again\n")
        self.assertEqual(code, 1)
        self.assertIn("There is no third round", said)

    def test_every_finish_says_how_much_was_done_for_it(self):
        self.pairs()
        self.finish_with("whole", "new", "--no-submit", "--pair", "a.mjs", "--test", "a.test.ts")
        play = {"at": time.time(), "copy": "whole", "what": "pair", "tree": "1", "arguments": ["a.mjs"], "took": 60}
        rows = [*[play] * 3, {**play, "tree": "2"}, {**play, "series": True}, {**play, "what": "series", "took": 300}, {**play, "copy": "other"}, {**play, "what": "rebase"}, {**play, "what": "review"}, {**play, "what": "review", "tree": "2"}]
        (self.home / "work.jsonl").write_text("".join(json.dumps(row) + "\n" for row in rows) + '{"cut short')
        for _ in range(2):
            self.finish_with("whole", None, "--pair", "a.mjs", "--test", "a.test.ts")
        rows = [json.loads(line) for line in (self.home / "finishes.jsonl").read_text().splitlines()]
        self.assertEqual([[row[name] for name in ("submitted", "pairs", "series", "reviews", "rebases")] for row in rows],
                         [[False, 0, 0, 0, 0], [True, 5, 2, 2, 1], [True, 0, 0, 0, 0]], "what a landing took does not count for the next")

    def test_a_page_that_does_not_open_is_named_after_the_landing_and_stops_nobody(self):
        self.pairs()

        def opened(count):
            path = self.home / "smokes.jsonl"
            for _ in range(300):
                notes = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
                if len(notes) >= count:
                    return [note["result"] for note in notes]
                time.sleep(0.1)
            self.fail(f"{notes} {(self.home / 'smoke.log').read_text()}")
        news = lambda: subprocess.run([str(self.home / "land"), "news"], env=self.env, stdout=subprocess.PIPE, text=True, check=True).stdout
        for number, (name, text, result) in enumerate((("a", "new", "pass"), ("b", "SHUT", "broken"), ("c", "new", "broken"), ("b2", "new", "pass")), 1):
            said, code = self.queue({name: (text, "b") if name == "b2" else text})[name]
            self.assertEqual(code, 0, said)
            self.assertEqual(opened(number)[-1], result)
            said = news()
            self.assertEqual("DOES NOT OPEN" in said, result == "broken", said)
            if result == "broken":
                self.assertIn("fix: b", said)
                self.assertNotIn("fix: a", said)
                self.assertNotIn("DOES NOT OPEN", news())

    def test_what_passed_moves_with_the_copy_unless_something_met_the_edit(self):
        self.pairs()
        (self.home / "gates").mkdir()
        steps = ["--no-submit", "--test", "a.test.ts", "--pair", "a.mjs"]
        everything = ["gate", "pair a.mjs", "test a.test.ts"]
        source = "packages/nsh/src/{}.ts".format
        self.assertEqual(self.finish_with("whole", 'import { c } from "./c"\nimport { d } from "./d.ts"', *steps)[2], everything)
        self.move("whole", {source("b"): "far away\n", "packages/nsh/src/z.test.ts": "test\n", source("c"): "// Only a word.\nc\n"})
        code, said, taken = self.finish_with("whole", None, *steps)
        self.assertEqual((code, taken), (0, []), said)
        for path, text, why in ((source("c"), "other\n", "your edit imports it"), (source("d"), "other\n", "your edit imports it"),
                                (source("e"), 'export { a } from "./a"\n', "it imports your edit"), ("bun.lock", "other", "everything depends on it")):
            self.move("whole", {path: text})
            land = subprocess.run([str(self.home / "land"), "kept"], cwd=self.home / "copies/whole", env=self.env, text=True, stdout=subprocess.PIPE).stdout
            self.assertRegex(land, f"No longer valid: pair of a.mjs(?s:.*){path}, and {why} \\(\\w+ fix: elsewhere")
            code, said, taken = self.finish_with("whole", None, *steps)
            # The round makes the checks again on the new tip.
            self.assertEqual((code, taken), (0, everything[1:]), said)
            self.assertIn(why, said)
        # How a pair is played says nothing about types and tests.
        self.move("whole", {"tools/nsh-lab/loop/motion.mjs": "other"})
        self.assertEqual(self.finish_with("whole", None, *steps)[2], ["pair a.mjs"])
        self.move("whole", {source("b"): "farther\n"})
        land = subprocess.run([str(self.home / "land"), "kept"], cwd=self.home / "copies/whole", env=self.env, text=True, stdout=subprocess.PIPE).stdout
        self.assertIn("Still valid on the new base, no need to run again: types, lint, comments, file sizes; pair of a.mjs; tests", land)
        code, said, taken = self.finish_with("whole", None, "-m", "fix: whole", *steps[1:])
        self.assertEqual((code, taken, self.landed()[0]), (0, [], "fix: whole"), said)
        self.assertEqual(self.finish_with("whole", "the next edit", *steps)[2], everything)

    def test_a_test_that_opens_the_edit_by_name_and_reacts_layout_of_it_end_the_tests(self):
        self.pairs()
        (self.home / "gates").mkdir()
        layouts, test = "packages/nsh/tools/test-layouts/react.jsonl.xz", "packages/nsh/tests/ui/{}.test.tsx".format

        def archive(**units):
            return lzma.compress("".join(json.dumps({"unit": unit, "scheme": "dark", "height": height}) + "\n" for unit, height in sorted(units.items())).encode(), preset=6)
        steps = ["--no-submit", "--pair", "a.mjs", "--test"]
        subprocess.run([str(self.home / "land"), "copy", "whole"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        self.move("whole", {layouts: archive(a=1, panel=1, z=1), test("wide"): 'import { open } from "../helpers/open"\nopen("panel")\n', test("z"): 'open("z")\n'}, edited=False)
        self.finish_with("whole", "new", *steps, "tests/ui/wide.test.tsx")
        wide = 'import { s } from "@/s"\nimport { open } from "../helpers/open"\nimport "../../units/far/react.dark.json"\nopen("panel")\n'
        for number, (landing, counts) in enumerate((
                ({test("z"): 'open("z") // more\n'}, True), ({layouts: archive(a=1, panel=1, z=2)}, True),
                ({test("a"): "named after it\n"}, False), ({test("other"): "const unit = 'a'\n"}, False), ({test("third"): 'import { a } from "../../src/a"\n'}, False),
                ({test("wide"): 'import { open } from "../helpers/open"\nopen("panel") // more\n'}, False), ({"packages/nsh/tests/helpers/open.ts": "helper\n"}, False),
                ({layouts: archive(a=2, panel=1, z=2)}, False), ({layouts: archive(a=2, panel=2, z=2)}, False), ({layouts: archive(a=2, panel=2)}, True),
                ({"packages/nsh/src/ui/panel.tsx": "panel\n"}, False), ({"packages/nsh/src/ui/panel.tsx": "// A word.\npanel\n"}, True), ({"packages/nsh/harness/fixtures/panel.tsx": "fixture\n"}, False),
                ({test("wide"): wide}, False), ({"packages/nsh/units/far/react.dark.json": "{}\n"}, False), ({layouts: archive(a=2, far=1, panel=2)}, False),
                ({"packages/ui/src/s.ts": "store\n"}, False), ({"packages/ui/src/t.ts": "store\n"}, True))):
            self.move("whole", landing)
            code, said, taken = self.finish_with("whole", None, *steps, "tests/ui/wide.test.tsx")
            # Types and the pair stay: a test is no part of either.
            self.assertEqual((code, taken), (0, [] if counts else ["test tests/ui/wide.test.tsx"]), (number, said))
        self.finish_with("whole", None, *steps, "unit:far")
        self.move("whole", {layouts: archive(a=2, far=2, panel=2)})
        self.assertEqual(self.finish_with("whole", None, *steps, "unit:far")[2], ["test unit:far"])

    def test_an_old_pass_does_not_get_past_a_newer_failure_however_far_back(self):
        self.pairs()
        (self.home / "gates").mkdir()
        steps = ["--no-submit", "--pair", "a.mjs", "--test", "a.test.ts"]
        self.finish_with("whole", "new", *steps)
        self.move("whole", {"packages/nsh/src/b.ts": "0\n"})
        self.finish_with("whole", None, *steps, "red.test.ts")
        for number in range(1, 11):
            self.move("whole", {"packages/nsh/src/b.ts": f"{number}\n"})
            said = subprocess.run([str(self.home / "land"), "kept"], cwd=self.home / "copies/whole", env=self.env, text=True, stdout=subprocess.PIPE).stdout
            self.assertIn("pair of a.mjs", said, number)
            self.assertNotIn("tests", said, number)

    def test_the_newest_pair_decides_what_is_handed_on(self):
        self.pairs()
        steps = ["--no-submit", "--test", "a.test.ts", "--pair"]
        copy = self.home / "copies/whole"

        def kept():
            return subprocess.run([str(self.home / "land"), "kept"], cwd=copy, env=self.env, text=True, stdout=subprocess.PIPE).stdout
        self.finish_with("whole", "new", *steps, "a.mjs")
        self.move("whole", {"packages/nsh/src/b.ts": "far away\n"})
        self.assertIn("pair of a.mjs", kept())
        # Another scenario since: `submit` would take that one.
        self.finish_with("whole", None, *steps, "b.mjs")
        self.move("whole", {"packages/nsh/src/b.ts": "farther\n"})
        self.assertIn("pair a.mjs", self.finish_with("whole", None, *steps, "a.mjs")[2])
        self.move("whole", {"packages/nsh/src/b.ts": "farther still\n"})
        self.assertIn("pair of a.mjs", kept())
        (self.home / "broke").mkdir()
        (self.home / "broke/1.json").write_text(json.dumps(dict(copy="whole", arguments=["a.mjs"])))
        self.assertNotIn("pair of", kept())
        self.assertIn("pair a.mjs", self.finish_with("whole", None, *steps, "a.mjs")[2])
        self.assertEqual(self.finish_with("whole", None, *steps, "differs.mjs")[0], 1)
        self.move("whole", {"packages/nsh/src/b.ts": "gone\n"})
        self.assertNotIn("pair of", kept())
        self.assertIn("pair a.mjs", self.finish_with("whole", None, *steps, "a.mjs")[2])

    def test_imports_by_another_name_and_of_other_files_count(self):
        self.pairs()
        (self.home / "gates").mkdir()
        steps = ["--no-submit", "--pair", "a.mjs"]
        config = {"resolve": {"alias": {"@": "../ui/src", "@/lib/switch": "./src/d.ts", "store$": "./src/e.ts"}}}
        source = 'import x from "@/lib/switch"\nimport y from "store"\nimport z from "store/none"\nimport w from "@/c/index.tsx"\nimport cases from "./cases.json"'
        subprocess.run([str(self.home / "land"), "copy", "whole"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        self.move("whole", {"packages/nsh/nsh.json": json.dumps(config)}, edited=False)
        self.finish_with("whole", source, *steps)
        for path, counts in (("nsh/src/c.ts", True), ("nsh/src/d.ts", False), ("nsh/src/e.ts", False), ("ui/src/c/index.tsx", False), ("nsh/src/cases.json", False), ("ui/src/lib/switch.ts", False), ("ui/src/lib/other.ts", True)):
            self.move("whole", {f"packages/{path}": f"{path}\n"})
            self.assertEqual(self.finish_with("whole", None, *steps)[2] == [], counts, path)

    def test_a_file_of_the_player_that_both_changed_ends_the_checks_too(self):
        self.pairs()
        (self.home / "gates").mkdir()
        steps = ["--no-submit", "--test", "a.test.ts", "--pair", "a.mjs"]
        theme, lines = "packages/nsh/theme/all.json", [f"{number}\n" for number in range(20)]
        subprocess.run([str(self.home / "land"), "copy", "whole"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        self.move("whole", {theme: "".join(lines)}, edited=False)
        (self.home / "copies/whole" / theme).write_text("".join(["mine\n", *lines[1:]]))
        self.finish_with("whole", None, *steps)
        self.move("whole", {theme: "".join([*lines[:-1], "theirs\n"])})
        self.assertEqual(self.finish_with("whole", None, *steps)[2], ["pair a.mjs", "test a.test.ts"])

    def test_what_passed_is_not_handed_on_to_another_edit(self):
        self.pairs()
        (self.home / "gates").mkdir()
        steps = ["--no-submit", "--test", "a.test.ts", "--pair", "a.mjs"]
        self.finish_with("whole", "new", *steps)
        self.move("whole", {"packages/nsh/src/b.ts": "far away\n"})
        # A comment changes nothing that is drawn, but lint reads it.
        self.assertEqual(self.finish_with("whole", "// Why.\nnew", *steps)[2], ["gate", "test a.test.ts"])
        self.assertEqual(self.finish_with("whole", "newer", *steps)[2], ["gate", "pair a.mjs", "test a.test.ts"])
        # A failure on the new base is newer than the pass on the old one.
        self.move("whole", {"packages/nsh/src/b.ts": "farther\n"})
        for text in ("one more\n", "and another\n"):
            self.finish_with("whole", None, *steps[:1], "--test", "a.test.ts", "red.test.ts")
            self.assertIn("test a.test.ts", self.finish_with("whole", None, *steps)[2])
            self.finish_with("whole", None, *steps[:1], "--test", "a.test.ts", "red.test.ts")
            self.move("whole", {"packages/nsh/src/b.ts": text})
        self.assertIn("test a.test.ts", self.finish_with("whole", None, *steps)[2])

    def test_checks_that_failed_on_a_newer_base_are_made_again(self):
        self.pairs()
        (self.home / "gates").mkdir()
        checks = ["--no-submit", "--test", "z.test.ts", "--pair", "a.mjs"]
        self.finish_with("whole", "new", *checks)
        self.move("whole", {"packages/nsh/src/a.txt": "LINT\n", "packages/nsh/src/b.ts": "one\n"})
        tree = lambda: max((self.home / "trees").glob("*.json"), key=lambda path: path.stat().st_mtime)
        self.assertEqual(self.finish_with("whole", None, *checks)[2], [], "nothing that landed meets it")
        state = json.loads(tree().read_text())
        tree().write_text(json.dumps({**state, "failed": ["checks"]}))
        (self.home / "gates" / tree().stem).unlink()
        self.move("whole", {"packages/nsh/src/a.txt": "fine\n"})
        self.assertEqual(self.finish_with("whole", None, *checks)[2], ["gate"])
        self.assertEqual(json.loads(tree().read_text())["failed"], [])

    def test_a_scenario_counts_with_the_files_it_imports_and_no_others(self):
        self.pairs()
        (self.home / "gates").mkdir()
        steps = ["--no-submit", "--pair", "a.mjs"]
        (self.top / "a.mjs").write_text('import { open } from "./helper.mjs"')
        (self.top / "helper.mjs").write_text("one")
        self.finish_with("whole", "new", *steps)
        (self.top / "landed-since.mjs").write_text("another scenario")
        self.assertEqual(self.finish_with("whole", None, *steps)[2], [])
        (self.top / "helper.mjs").write_text("two")
        self.assertEqual(self.finish_with("whole", None, *steps)[2], ["pair a.mjs"])

    def test_changes_of_a_list_of_patches_are_put_together(self):
        for name in ("nsh", "opencode-kit", "nsh-compiler"):
            with self.subTest(name):
                self.lists_of_patches(f"packages/nsh/patches/{name}/series")
                self.doCleanups()
                self.setUp()

    def lists_of_patches(self, series):
        seed = self.top / "seed"
        (seed / series).parent.mkdir(parents=True)
        (seed / series).write_text("one.patch\ntwo.patch\n")
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "seed", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        for name in "abcde":
            subprocess.run([str(self.home / "land"), "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            (self.home / "copies" / name / series).write_text(f"one.patch\ntwo.patch\n{name}.patch\n")
        (self.home / "copies/b" / series).write_text("one.patch\nb.patch\ntwo.patch\nlast.patch\n")
        (self.home / "copies/c" / series).write_text("one.patch\n")
        (self.home / "copies/e" / series).write_text("two.patch\none.patch\n")
        answers = [subprocess.run([str(self.home / "land"), "submit", "-m", f"fix: {name}"], cwd=self.home / "copies" / name, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) for name in "abcde"]
        self.assertEqual([answer.returncode for answer in answers], [0, 0, 0, 0, 1], "\n".join(answer.stdout for answer in answers))
        self.assertIn("in the same places", answers[-1].stdout, "another order of old patches is for a person")
        self.assertEqual(self.shown(series), b"one.patch\nb.patch\na.patch\nlast.patch\nd.patch\n")

    def test_edits_that_touch_keep_one_order_or_are_a_conflict(self):
        spec = importlib.util.spec_from_file_location("land_apart", HERE / "land.py")
        land = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(land)
        for base, mine, theirs, both in (
                ("ab", "xb", "ay", "xy"), ("ab", "xzb", "ay", "xzy"), ("ab", "b", "ay", "y"),
                ("ab", "xcb", "acy", None), ("ab", "acb", "adb", None), ("ab", "xb", "yb", None), ("ab", "acb", "ay", None)):
            with self.subTest(mine=mine, theirs=theirs):
                self.assertEqual((land.apart(list(base), list(mine), list(theirs)), land.apart(list(base), list(theirs), list(mine))), (both and list(both),) * 2)

    def test_edits_beside_each_other_land_and_a_real_overlap_shows_its_lines(self):
        script, page, guide = "packages/nsh/src/both.tsx", "packages/nsh/src/page.tsx", "packages/nsh/GUIDE.md"
        seed = self.top / "seed"
        (seed / script).parent.mkdir(parents=True, exist_ok=True)
        (seed / script).write_text('import { a, b } from "nsh";\n\n<View>\n<Dialog />\n')
        (seed / page).write_text("one\n")
        (seed / guide).write_text("First. Second one. Third.\n")
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "seed", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        copies = self.home / "copies"
        for name in "abc":
            subprocess.run([str(self.home / "land"), "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        (copies / "a" / script).write_text('import { a, b, c } from "nsh";\nimport { d } from "./d";\n\n<View>\n<Dialog open />\n')
        (copies / "a" / page).write_text("theirs\n")
        (copies / "a" / guide).write_text("First. Second two. Third.\n")
        (copies / "b" / script).write_text('import { b, e } from "nsh";\n\n<Hint>\n<Dialog />\n')
        (copies / "b" / guide).write_text("First. Second one. Third three.\n")
        (copies / "c" / script).write_text('import { a, b } from "nsh";\n\n<Row>\n<Dialog />\n')
        (copies / "c" / page).write_text("mine\n")
        answers = [subprocess.run([str(self.home / "land"), "submit", "-m", f"fix: {name}"], cwd=copies / name, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) for name in "abc"]
        self.assertEqual([answer.returncode for answer in answers], [0, 0, 1], "\n".join(answer.stdout for answer in answers))
        self.assertEqual(self.shown(script), b'import { b, c, e } from "nsh";\nimport { d } from "./d";\n\n<Hint>\n<Dialog open />\n')
        self.assertEqual(self.shown(guide), b"First. Second two. Third three.\n")
        for word in ("loop update --marks", f"  {page}\n    <<<<<<< the branch\n    theirs\n", "    <Row>\n    <Dialog />\n    >>>>>>> yours"):
            self.assertIn(word, answers[-1].stdout)
        base = self.git("rev-parse", "HEAD", cwd=copies / "c").strip()
        self.git("add", "-A", cwd=copies / "c")
        tree = self.git("write-tree", cwd=copies / "c").strip()
        change = self.git("commit-tree", tree, "-p", base, "-m", "c", cwd=copies / "c").strip()
        said = subprocess.run([str(self.home / "land"), "together", "--marks", base, change, "refs/remotes/origin/port/nsh"], env=self.env, text=True, stdout=subprocess.PIPE, check=True).stdout.split()
        self.assertEqual(sorted(said[1:]), [script, page])
        both = self.git("show", f"{said[0]}:{script}", cwd=self.home / "repo")
        self.assertIn('import { b, c, e } from "nsh";', both, "only the lines that meet keep marks")
        self.assertEqual(both.count("<<<<<<<"), 1)

    def test_finish_submits_nothing_after_a_step_that_fails(self):
        self.pairs()
        for word, text, options, expected in (
                ("Stopped at: test", "new", ["--test", "red.test.ts", "--pair", "a.mjs"], ["gate", "pair a.mjs", "test red.test.ts"]),
                ("says nothing about your change", "new", ["--test", "killed.test.ts", "--pair", "a.mjs"], ["gate", "pair a.mjs", *["test killed.test.ts"] * 3]),
                ("Stopped at: comments", "COMMENT", ["--test", "red.test.ts", "--pair", "a.mjs"], None),  # It breaks the others off wherever they are.
                ("Stopped at: types, lint", "LINT", ["--pair", "a.mjs"], ["gate", "pair a.mjs", "test"]),
                ("did not come to its end", "new", ["--pair", "lost.mjs"], ["gate", "pair lost.mjs", "test"]),
                ("reported differences", "new", ["--pair", "differs.mjs"], ["gate", "pair differs.mjs", "pair differs.mjs --sides react,nsh,tip"]),
                ("Your last pair reported differences", None, [], []),
                ("There is no scenario", "new", ["--pair", "none.mjs"], []),
                ("belongs to a pair", "new", ["--only", "recall"], []),
                ("no completed React + NSH comparison", "other", [], [])):
            with self.subTest(word):
                if word.startswith("no completed"):
                    shutil.rmtree(self.home / "pairs")
                    (self.home / "pairs").mkdir()
                code, said, steps = self.finish_with("whole", text, *options)
                self.assertEqual(code, 1, said)
                # The pair may be broken off before it writes down that it began.
                if expected is not None:
                    self.assertIn(steps, (expected, [step for step in expected if not step.startswith("pair")]), said)
                self.assertIn(word, said)
        self.assertEqual(len(self.landed()), 1)

    def test_a_step_that_only_the_branch_cannot_play_does_not_hide_the_differences(self):
        self.pairs()
        for name, text, word, kept in (("breaks.mjs", "new", "reported differences", 1), ("breaks-both.mjs", "newer", "did not come to its end", 0)):
            code, said, _ = self.finish_with("whole", text, "--pair", name)
            self.assertEqual((code, word in said, len(list((self.home / "pairs").glob("*.json"))), len(list((self.home / "broke").glob("*.json")))), (1, True, 1, 1 - kept), said)
        self.assertEqual(len(self.landed()), 1)

    def test_neither_chance_nor_what_the_branch_shows_too_stops_a_landing(self):
        self.pairs()
        code, said, steps = self.finish_with("whole", "new", "--test", "flaky.test.ts", "--pair", "alike.mjs")
        self.assertEqual((code, steps), (0, ["gate", "gate", "pair alike.mjs", "pair alike.mjs --sides react,nsh,tip", "test flaky.test.ts"]), said)
        self.assertIn("none is yours", said)
        receipt = [row for path in (self.home / "pairs").glob("*.json") if (row := json.loads(path.read_text())).get("differences")]
        self.assertEqual([(row["sides"], row["differences"]) for row in receipt], [(["react", "nsh"], [["a", "gap", ["1", "2"]]])])

    def test_only_a_small_change_takes_the_short_round(self):
        self.pairs()
        for number, (path, short) in enumerate((("src/ui/row.tsx", True), ("src/app/sidebar/row.tsx", True), ("harness/fixtures/row.tsx", True), ("src/web/page/pieces/menu.ts", True), ("src/web/page/utilities.generated.json", True), ("src/web/page/events.ts", False), ("src/web/page/components/controls.ts", False), ("src/web/page/markdown/inline.ts", False), ("src/app/boot.ts", False), ("src/ui/auth-form.tsx", False), ("src/state/rows.ts", False), ("ext/a/src/lib.rs", False))):
            name = f"size-{number}"
            subprocess.run([str(self.home / "land"), "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            file = self.home / "copies" / name / "packages/nsh" / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(f"{number}\n")
            code, said, _ = self.finish_with(name, None, "--pair", "a.mjs")
            self.assertEqual(code, 0, said)
            last = [line for line in (self.worker / "calls").read_text().splitlines() if line.startswith("verify")][-1]
            self.assertEqual(last.endswith(" small"), short, (path, last))

    def test_a_movement_is_the_branch_own_only_when_it_moves_alike(self):
        spec = importlib.util.spec_from_file_location("land", HERE / "land.py")
        land = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(land)
        for nsh, tip, mine in ((("DIFF", ["nsh 3"]), ("DIFF", ["tip 3"]), False), (("DIFF", ["nsh 4"]), ("DIFF", ["tip 3"]), True), (("DIFF", ["nsh 3"]), ("not measured", ["x"]), True),
                               (("DIFF", ["nsh 3"]), ("same", []), True), (("not measured", ["x"]), ("not measured", ["y"]), False), (("not measured", ["x"]), ("same", []), True), (("same", []), ("DIFF", ["tip 3"]), False)):
            rows = [["a", "open", "react", side, *how, ""] for side, how in (("nsh", nsh), ("tip", tip))]
            self.assertEqual(bool(land.new_differences({"sides": ["react", "nsh", "tip"], "motion": rows})), mine, (nsh, tip))

    def test_finish_names_what_every_step_found_and_breaks_off_the_pair(self):
        self.pairs()
        began = time.time()
        code, said, _ = self.finish_with("whole", "LINT", "--test", "red.test.ts", "--pair", "slow.mjs")
        self.assertEqual(code, 1, said)
        self.assertLess(time.time() - began, 40)
        for word in ("Stopped at: test", "Stopped at: types, lint", "Broken off: pair"):
            self.assertIn(word, said)

    def test_finish_never_submits_files_that_a_step_did_not_see(self):
        self.pairs()
        code, said, steps = self.finish_with("whole", "new", "--test", "edits.test.ts", "--pair", "a.mjs")
        self.assertEqual(code, 1, said)
        self.assertIn("The files changed during: ", said)

    def test_a_copy_that_lost_its_base_moves_before_finish_looks_at_it(self):
        self.pairs()
        (self.home / "rested").touch()
        code, said, _ = self.finish_with("whole", "new", "--test", "a.test.ts", "--pair", "a.mjs")
        self.assertEqual(code, 0, said)
        (self.home / "silent").touch()
        code, said, steps = self.finish_with("other", "newer", "--test", "a.test.ts", "--pair", "a.mjs")
        self.assertEqual((code, steps, "Nothing was submitted" in said), (1, [], True), said)

    def test_a_killed_finish_takes_its_step_along(self):
        self.pairs()
        land, copy, child = str(self.home / "land"), self.home / "copies/whole", self.home / "child"
        subprocess.run([land, "copy", "whole"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        (copy / "packages/nsh/src/a.ts").write_text("new\n")
        running = subprocess.Popen([land, "finish", "-m", "fix: whole", "--test", "slow.test.ts"] + ["--pair", str(self.top / "a/pictures/scenario/a.mjs")], cwd=copy, env=self.env,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        def wait(done):
            for _ in range(200):
                if done():
                    return True
                time.sleep(0.1)
        self.assertTrue(wait(lambda: child.exists() and child.read_text()))
        # `loop` moves a copy to a newer base only when it gets this lock alone. The step here takes none.
        with (Path(self.git("rev-parse", "--absolute-git-dir", cwd=copy).strip()) / "nsh-loop-whole.lock").open("a") as lock:
            with self.assertRaises(BlockingIOError):
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            running.terminate()
            self.assertEqual(running.wait(20), 143)
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        self.assertTrue(wait(lambda: subprocess.run(["kill", "-0", child.read_text()], stderr=subprocess.DEVNULL).returncode))

    def test_a_stopped_submit_ends_only_until_a_round_has_its_change(self):
        """While it waits, during a round, and once the answer is there and moves the copy."""
        source = self.top / "seed/tools/nsh-lab/land/land.py"
        source.write_text(source.read_text().replace('    copy = Path(git("rev-parse", "--show-toplevel", cwd=copy))\n    if snapshot(copy)',
                          '    (ROOT / "refreshing").touch()\n    time.sleep(2)\n    copy = Path(git("rev-parse", "--show-toplevel", cwd=copy))\n    if snapshot(copy)'))
        self.git("commit", "-qam", "slow refresh", cwd=self.top / "seed")
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=self.top / "seed")

        def wait(done):
            for _ in range(300):
                if done():
                    return
                time.sleep(0.05)
            self.fail("it never came")
        states = lambda: [json.loads(path.read_text() or "{}") for path in (self.home / "queue").glob("*.state")]
        waiting = {"a": lambda: self.submit("a", "new")}
        with self.held(waiting):
            listed = self.home / f"running/a/{waiting['a'].pid}"
            self.assertEqual(json.loads(listed.read_text())["command"], "land submit")
            waiting["a"].terminate()
            said, code = waiting["a"].communicate(timeout=20)[0], waiting["a"].returncode
        self.assertEqual((code, listed.exists(), self.landed()), (143, False, ["slow refresh"]), said)
        self.assertIn("STOPPED by a SIGTERM from outside", said)
        self.assertIn("taken out of the queue", said)
        self.assertEqual(list((self.home / "queue").glob("*.ticket")), [])
        for name, ready in (("b", lambda: any(state.get("running") for state in states())), ("c", (self.home / "refreshing").exists)):
            (self.home / "refreshing").unlink(missing_ok=True)
            (self.worker / "delay").write_text("3" if name == "b" else "0")
            running = self.submit(name, "new")
            wait(ready)
            running.terminate()
            said, code = running.communicate(timeout=60)[0], running.returncode
            self.assertEqual((code, self.landed()[0]), (0, f"fix: {name}"), said)
            self.assertIn("NOT STOPPED. The queue " + ("is checking this change now" if name == "b" else "has its answer already"), said)
            copy = self.home / "copies" / name
            self.assertEqual((self.git("status", "--short", cwd=copy), self.git("log", "-1", "--format=%s", cwd=copy).strip()), ("", f"fix: {name}"))
        # The terminal is gone together with whoever read it.
        (self.worker / "delay").write_text("3")
        running = self.submit("d", "new")
        wait(lambda: any(state.get("running") for state in states()))
        time.sleep(0.8)
        running.stdout.close()
        running.send_signal(signal.SIGHUP)
        self.assertEqual((running.wait(60), self.landed()[0]), (0, "fix: d"))
        self.assertEqual(self.git("log", "-1", "--format=%s", cwd=self.home / "copies/d").strip(), "fix: d")
        # Only the reader is gone.
        running = self.submit("e", "new")
        running.stdout.readline()
        running.stdout.close()
        self.assertEqual((running.wait(60), self.landed()[0]), (0, "fix: e"))
        self.assertRegex(json.loads((self.home / "running/e/ended").read_text())["text"], "^LANDED [0-9a-f]{10}$")

    def test_a_killed_landing_does_not_show_the_result_before_it(self):
        self.finish({"a": self.submit("a", "new")})
        copy = self.home / "copies/a"
        (copy / "packages/nsh/src/a.ts").write_text("newer\n")
        waiting = {"a": lambda: subprocess.Popen([str(self.home / "land"), "submit", "-m", "fix: again"], cwd=copy, env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)}
        with self.held(waiting):
            waiting["a"].kill()
            waiting["a"].wait()
            said = subprocess.run([str(self.home / "land"), "status", "a"], env=self.env, stdout=subprocess.PIPE, text=True, check=True).stdout
        self.assertIn("a: nothing runs. Its last land submit ended 0 min ago: KILLED", said)

    def test_submit_after_finish_refuses_an_edit_that_came_between(self):
        """A comment, which a plain submit lets through after its pair."""
        self.pairs()
        land = self.top / "seed/tools/nsh-lab/land/land.py"
        land.write_text(land.read_text().replace("        submit(args, tree)\n", "        (copy / 'packages/nsh/src/a.ts').write_text('new\\n// late\\n')\n        submit(args, tree)\n"))
        self.git("commit", "-qam", "late", cwd=self.top / "seed")
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=self.top / "seed")
        code, said, _ = self.finish_with("whole", "new", "--pair", "a.mjs")
        self.assertEqual(code, 1, said)
        self.assertIn("The files changed after the last step", said)

    def test_finish_names_a_conflict_before_it_takes_any_step(self):
        self.pairs()
        subprocess.run([str(self.home / "land"), "copy", "whole"], env=self.env, check=True, stdout=subprocess.DEVNULL)
        seed = self.top / "seed"
        (seed / "packages/nsh/src/a.ts").write_text("theirs\n")
        self.git("commit", "-qam", "theirs", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        code, said, steps = self.finish_with("whole", "mine", "--test", "a.test.ts", "--pair", "a.mjs")
        self.assertEqual((code, steps), (1, []), said)
        self.assertIn("These files changed on the branch in the same places", said)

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

    def test_landed_copies_and_old_pictures_go_and_work_stays(self):
        land, copies, hours = str(self.home / "land"), self.home / "copies", lambda count: time.time() - count * 3600
        self.env.update(NSH_TIDY_EVERY="0", NSH_TIDY_LITTLE_GIB="999999", NSH_TIDY_CAP_GIB="0.02")
        self.assertEqual([code for _, code in self.queue({"a": "new"}).values()], [0])

        def tidied():
            for _ in range(1800):  # It runs with a low priority.
                if (self.home / "tidy.json").exists():
                    return (self.home / "tidy.json").unlink()
                time.sleep(0.1)
            self.fail((self.home / "tidy.log").read_text())
        tidied()  # The landing started one too.
        names = ("landed", "young", "idle", "edited", "untracked", "ignored", "committed", "used", "locked", "typing", "broken")
        for name in names:
            subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
        folder = lambda name: Path(self.git("rev-parse", "--absolute-git-dir", cwd=copies / name).strip())
        (copies / "edited/packages/nsh/src/a.ts").write_text("mine\n")
        (copies / "untracked/new.ts").write_text("mine\n")
        (folder("ignored") / "../../info/exclude").resolve().write_text("*.log\nnode_modules\n")
        (copies / "ignored/notes.log").write_text("mine\n")
        (copies / "idle/node_modules").mkdir()
        (copies / "idle/node_modules/a.js").write_text("made\n")
        self.git("commit", "-q", "--allow-empty", "-m", "mine", cwd=copies / "committed")
        for name in names:
            if name in ("landed", "young"):
                (folder(name) / "nsh-landed").touch()
            for path in (copies / name / ".git", *folder(name).glob("*"), *(copies / name).glob("*.*"), copies / "edited/packages/nsh/src/a.ts"):
                os.utime(path, (hours(0.5 if name == "young" else 2 if name == "landed" else 7),) * 2)
        # Edited a minute ago, and Git's own files do not show it.
        (copies / "typing/packages/nsh/src/a.ts").write_text("mine\n")
        (copies / "broken/.git").write_text("nothing")
        runs = self.top / "nsh-loop"
        (runs / "kit").mkdir(parents=True)
        (runs / "kit/worker.py").write_text("import sys; print(*sys.argv[1:], file=open('../asked', 'a'))".replace("../asked", str(self.top / "asked")))
        for name, age, extra in (("idle/old", 7, "scenario"), ("edited/old", 7, "scenario"), ("edited/older", 8, "shots"), ("edited/new", 0.5, "scenario"), ("gone/big", 3, "shots"), ("gone/less", 2, "shots")):
            (runs / name / extra).mkdir(parents=True)
            (runs / name / extra / "a.mjs").write_text("scenario")
            (runs / name / "a.png").write_bytes(b"0" * 15 * 2**20)
            os.utime(runs / name, (hours(age),) * 2)
        inside = subprocess.Popen(["sleep", "60"], cwd=copies / "used/packages")
        self.addCleanup(inside.wait)
        self.addCleanup(inside.kill)
        with (folder("locked") / "nsh-loop-locked.lock").open("a") as lock:
            os.utime(folder("locked") / "nsh-loop-locked.lock", (hours(7),) * 2)
            fcntl.flock(lock, fcntl.LOCK_SH)
            # The first may end a run that began before the copies looked old, or find it still at work and leave.
            for _ in range(5):
                first = subprocess.run([land, "status"], env=self.env, stdout=subprocess.PIPE, text=True, check=True).stdout
                tidied()
                if not (copies / "landed").exists() and not (copies / "idle").exists():
                    break
        self.assertRegex(first, r"Mac:     \d+ GiB free")
        self.assertEqual({path.name for path in copies.iterdir()}, {"a", *names} - {"landed", "idle"}, (self.home / "tidy.log").read_text())
        self.assertEqual((copies / "edited/packages/nsh/src/a.ts").read_text(), "mine\n")
        # The archives of a shell on the server are nowhere else, so nothing deletes them here.
        self.assertEqual((self.top / "asked").read_text(), "copy tips\nidle close --landed\nlanded close --landed\n")
        for _ in range(100):  # It says so after its last file.
            if "removed" in (self.home / "tidy.log").read_text():
                break
            time.sleep(0.1)
        self.assertIn("removed 2 copies (idle, landed)", (self.home / "tidy.log").read_text())
        self.assertEqual({str(path.relative_to(runs)) for path in runs.glob("*/*/*")},
                         {"edited/old/scenario", "edited/new/scenario", "edited/new/a.png"})
        subprocess.run([land, "status"], env=self.env, stdout=subprocess.DEVNULL, check=True)
        for _ in range(1800):
            if (self.home / "tidy.json").exists():
                break
            time.sleep(0.1)
        said = subprocess.run([land, "status"], env=self.env, stdout=subprocess.PIPE, text=True, check=True).stdout
        self.assertIn("4 copies were idle for over 6 hours", said)
        self.assertNotIn("typing:", said)
        self.assertIn("broken stays", (self.home / "tidy.log").read_text())
        for name, why in (("edited", "1 files"), ("untracked", "1 files"), ("ignored", "1 files"), ("committed", "commits")):
            self.assertRegex(said, f"GiB  {name}: {why} not on the branch, idle for 7 h")

    def test_work_that_nobody_submitted_is_listed_with_its_session(self):
        land, copies = str(self.home / "land"), self.home / "copies"
        line, other = "export const theAnswerOfThisCopy = 42;\n", "export const somethingElseEntirely = 43;\n"
        for name in ("ready", "compared", "open", "elsewhere", "young", "clean"):
            subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.DEVNULL)
            if name != "clean":
                (copies / name / "packages/nsh/src/new.ts").write_text(other if name == "elsewhere" else line)
        # The same lines came to the branch in another file.
        seed = self.top / "seed"
        (seed / "packages/nsh/src/moved.ts").write_text(other)
        self.git("add", "-A", cwd=seed)
        self.git("commit", "-qm", "feat: somebody else's", cwd=seed)
        self.git("push", "-q", str(self.hub), "port/nsh", cwd=seed)
        folder = lambda name: Path(self.git("rev-parse", "--absolute-git-dir", cwd=copies / name).strip())
        self.git("add", "-A", cwd=copies / "compared")
        tree = self.git("write-tree", cwd=copies / "compared").strip()
        self.git("reset", "-q", cwd=copies / "compared")
        (self.home / "pairs").mkdir(exist_ok=True)
        (self.home / f"pairs/{tree}.json").write_text(json.dumps({"copy": "compared", "differs": 0}))
        (self.home / "running/ready").mkdir(parents=True, exist_ok=True)
        (self.home / "running/ready/ended").write_text(json.dumps({"command": "land finish", "at": time.time() - 3 * 3600, "text": "READY, not submitted"}))
        for name in ("ready", "compared", "open", "elsewhere", "clean"):
            for path in (copies / name / ".git", *folder(name).glob("*"), copies / name / "packages/nsh/src/new.ts"):
                if path.exists():
                    os.utime(path, (time.time() - 3 * 3600,) * 2)
        with sqlite3.connect(self.top / "sessions.db") as db:
            db.executescript("create table session_message (id, type, time_created); create table session_part (message_id, session_id, type, data); create table session_v2 (id, title);")
            db.execute("insert into session_message values ('m', 'assistant', ?)", (int(time.time() * 1000),))
            db.execute("insert into session_part values ('m', 'ses_1', 'tool', ?)", (json.dumps({"command": f"cd {copies}/ready && loop test"}),))
            db.execute("insert into session_v2 values ('ses_1', 'The answer')")
        db.close()
        env = {**self.env, "NSH_LAND_SESSIONS": str(self.top / "sessions.db")}
        told = {one["copy"]: one for one in json.loads(subprocess.run([land, "stale", "--json"], env=env, stdout=subprocess.PIPE, text=True, check=True).stdout)}
        self.assertEqual({name: one["state"] for name, one in told.items()}, {"ready": "finished", "compared": "compared", "open": "open", "elsewhere": "landed"})
        said = subprocess.run([land, "stale"], env=env, stdout=subprocess.PIPE, text=True, check=True).stdout
        self.assertIn('ready: idle for 3 h, 1 files, session ses_1 "The answer"', said)

    @unittest.skipUnless(sys.platform == "darwin", "clones of APFS")
    def test_a_new_copy_is_made_of_clones(self):
        land, copies = str(self.home / "land"), self.home / "copies"
        make = lambda name: subprocess.run([land, "copy", name], env=self.env, check=True, stdout=subprocess.PIPE, text=True).stdout
        for name in ("first", "fresh"):
            self.assertNotIn("Git writes them", make(name))
            # Git need not read the files to see that they are as committed.
            self.assertEqual(self.git("diff-files", cwd=copies / name), "")
            self.assertEqual(self.git("status", "--porcelain", "--ignored", cwd=copies / name), "")
            self.assertEqual(self.git("ls-files", "-s", cwd=copies / name), self.git("ls-tree", "-r", "HEAD", cwd=copies / name).replace(" blob ", " ").replace("\t", " 0\t"))
        # An edit stays in its copy, and Git sees it.
        path = "packages/nsh/src/a.ts"
        before = (copies / "first" / path).read_text()
        (copies / "fresh" / path).write_text("mine\n")
        self.assertEqual(((copies / "first" / path).read_text(), (self.home / "template" / path).read_text()), (before, before))
        self.assertEqual(self.git("status", "--porcelain", cwd=copies / "fresh").split(), ["M", path])
        # Two at once by the same name: the second leaves the first one's alone.
        with (self.home / "copies.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            second = subprocess.Popen([land, "copy", "twice"], env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            time.sleep(1)
            (copies / "twice").mkdir()
            (copies / "twice/mine").write_text("mine")
        self.assertIn("meanwhile", second.communicate()[0])
        self.assertEqual((copies / "twice/mine").read_text(), "mine")
        # What somebody left in the template does not reach a copy.
        (self.home / "template" / path).write_text("lost\n")
        self.assertIn("Git writes them", make("whole"))
        self.assertEqual(self.git("status", "--porcelain", "--ignored", cwd=copies / "whole"), "")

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
        answers = self.together(merge=lambda: self.land_merge(copy), a=lambda: self.submit("a", "new"), b=lambda: self.submit("b", "new"))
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
