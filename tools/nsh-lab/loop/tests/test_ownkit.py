import gzip
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import unittest
from unittest import mock

LOOP = Path(__file__).resolve().parents[1]


def worker(kit):
    spec = importlib.util.spec_from_file_location(f"worker_{kit.parent.name}", kit / "worker.py")
    module = importlib.util.module_from_spec(spec)
    sys.path.insert(0, str(kit))
    try:
        spec.loader.exec_module(module)
    finally:
        sys.path.remove(str(kit))
    return module


class OwnKit(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        home = Path(temp.name).resolve()
        self.root = home / "nsh-loop"
        self.place = self.root / "work/some-copy_ownkit"
        (home / "nsh-land").mkdir()
        shutil.copy(LOOP.parent / "land/build", home / "nsh-land/build")
        for kit in (self.root / "kit", self.place / "kit"):
            kit.mkdir(parents=True)
            for name in ("worker.py", "admission.py", "literals.py", "probe.py", "quick.py"):
                shutil.copy(LOOP / name, kit / name)

    def test_the_pages_get_ports_the_system_gives_to_nobody_else(self):
        w = worker(self.root / "kit")
        with socket.socket() as taken:
            taken.bind(("127.0.0.1", 0))
            busy = taken.getsockname()[1]
            with mock.patch.object(w.random, "sample", lambda *_: [busy, *range(20000, 21000)]):
                ports = w.free_ports("nsh", "react")
        self.assertEqual((list(ports), len(set(ports.values())), busy in ports.values()), (["nsh", "react"], 2, False))
        self.assertTrue(all(20000 <= port < 32000 for port in w.free_ports("a", "b", "c", "d").values()))
        # Another command's pages do not listen yet, so only the note about them tells.
        with mock.patch.object(w.random, "sample", lambda *_: range(21000, 21010)):
            first, second = w.free_ports("nsh", "react"), w.free_ports("nsh", "react")
            self.assertFalse(set(first.values()) & set(second.values()), (first, second))
            with mock.patch.object(w.time, "time", lambda now=w.time.time(): now + 301):
                self.assertEqual(w.free_ports("nsh", "react"), first)
        for broken in ("", "{", "[1]", '{"21000": "now"}'):
            (w.build.SLOTS / "ports.json").write_text(broken)
            self.assertEqual(len(w.free_ports("nsh", "react")), 2, broken)

    def test_both_kits_use_the_same_shared_folders(self):
        installed, own = worker(self.root / "kit"), worker(self.place / "kit")
        self.assertEqual((installed.OWN, own.OWN), (False, True))
        self.assertEqual((installed.ROOT, own.ROOT), (self.root, self.root))
        self.assertEqual(own.KIT, self.place / "kit")

    def test_an_own_kit_refuses_everything_outside_its_place(self):
        for arguments in (["seal", "a" * 40], ["record", "a" * 40], ["sweep"], ["other-copy", "show"], ["some-copy", "close"]):
            done = subprocess.run([sys.executable, "-B", str(self.place / "kit/worker.py"), *arguments], capture_output=True, text=True)
            self.assertEqual(done.returncode, 1, arguments)
            self.assertIn("only in its own place", done.stderr, arguments)

    def test_only_its_own_things_and_shared_queues_are_writable(self):
        installed = worker(self.root / "kit")
        modes = {line.split()[2]: line.split("bind,")[1][:2] for line in installed.guard(self.place).splitlines()}
        land, slots = self.root.parent / "nsh-land", self.root.parent / "nsh-slots"
        self.assertEqual({path for path, mode in modes.items() if mode == "ro"},
                         {str(path) for path in (self.root, land, land.parent / "nsh-proof", land.parents[1] / "swarm", *(slots / name for name in ("layers", "keys", "runs", "declarations", "base")))})
        self.assertEqual({path for path, mode in modes.items() if mode == "rw"},
                         {str(path) for path in (self.place, self.root / "test-reports/some-copy_ownkit", self.root / "test-pool")})

    def ask(self, *arguments):
        """The installed worker, asked by a client that may have been edited in any way."""
        return subprocess.run([sys.executable, "-B", str(self.root / "kit/worker.py"), *arguments], stdin=subprocess.DEVNULL, capture_output=True,
                              env={**os.environ, "COPYFILE_DISABLE": "1"})  # A Mac's tar adds files of its own.

    def names(self, *arguments):
        done = self.ask(*arguments)
        self.assertEqual(done.returncode, 0, done.stderr)
        with tarfile.open(fileobj=io.BytesIO(done.stdout)) as tar:
            return {entry.name.removeprefix("./") for entry in tar if entry.isfile()}

    def finished_pair(self, place):
        for path, text in (("state.json", '{"tree": "abc", "tip": "def"}'), ("out/look/pair.json", "{}"), ("out/look/a.png", ""), ("scenario/look.mjs", "")):
            (place / path).parent.mkdir(parents=True, exist_ok=True)
            (place / path).write_text(text)

    def test_the_worker_hands_out_no_verdict_of_an_own_kit(self):
        self.finished_pair(self.place)
        self.finished_pair(self.root / "work/some-copy")
        expected = {"a.png", "scenario/look.mjs", "complete"}
        self.assertEqual(self.names("some-copy", "--own-kit", "pictures", "look"), expected)
        self.assertEqual(self.names("some-copy", "pictures", "look"), expected | {"pair.json"})

    def test_the_pictures_belong_to_the_files_that_were_compared(self):
        """Another command of the copy may have brought newer files since."""
        place = self.root / "work/some-copy"
        self.finished_pair(place)
        for compared, label in ((None, "abc"), ("older", "older")):
            if compared:
                (place / "compared").write_text(compared)
            with tarfile.open(fileobj=io.BytesIO(self.ask("some-copy", "pictures", "look").stdout)) as tar:
                self.assertEqual(tar.extractfile("complete").read().decode(), label)

    def test_the_worker_hands_out_no_measurements_of_an_own_kit(self):
        reading = "packages/nsh/units/button/react.dark.layout.json"
        for place in (self.place, self.root / "work/some-copy"):
            (place / "recapture/files" / reading).parent.mkdir(parents=True)
            (place / "recapture/files" / reading).write_text("{}")
            (place / "recapture/complete").write_text("abc")
            (place / "recapture/button.dark.json").write_text("{}")
            (place / "recapture/button.dark.png").write_text("")
        self.assertEqual(self.names("some-copy", "--own-kit", "recaptured"), {"complete", "differs", "button.dark.png"})
        self.assertEqual((self.place / "recapture/differs").read_text(), reading + "\n")
        self.assertEqual(self.names("some-copy", "recaptured"), {"complete", "button.dark.json", "button.dark.png", "files/" + reading})

    def test_the_worker_refuses_what_an_own_kit_may_not_do(self):
        for arguments, why in ((("some-copy", "--own-kit", "recapture", "button"), b"Only a landed kit may store"), (("some-copy", "--own-kit", "advance", "x"), b"does not work with"), (("some-copy", "--own-kit"), b"Name a command"), (("some-copy",), b"Name a command"),
                               (("some-copy", "--own-kit", "reference"), b"does not work with"), (("some-copy_ownkit", "pair", "x"), b"cannot be called"), (("some-copy_ownkit", "pictures", "look"), b"cannot be called")):
            done = self.ask(*arguments)
            self.assertEqual(done.returncode, 1, arguments)
            self.assertIn(why, done.stderr, arguments)


class Client(unittest.TestCase):
    """The real client in a repository of its own, with a worker that only writes down what it is asked."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        (self.home / ".openchamber-nsh/land").mkdir(parents=True)
        self.log, self.ssh = self.home / "asked", self.home / "ssh"
        self.copy("some-copy")

    def git(self, root, *arguments):
        return subprocess.run(["git", "-c", "user.name=a", "-c", "user.email=a@b", *arguments], cwd=root, check=True, stdout=subprocess.PIPE,
                              env={**os.environ, "GIT_AUTHOR_DATE": "2026-12-25T12:00:00Z", "GIT_COMMITTER_DATE": "2026-12-25T12:00:00Z"}).stdout.decode().strip()  # All copies have one tip.

    def copy(self, name):
        root = self.home / name
        root.mkdir()
        (root / "look.mjs").write_text("")
        self.git(root, "init", "-q")
        self.git(root, "add", "-A")
        self.git(root, "commit", "-qm", "a")
        tip, tree = self.git(root, "rev-parse", "HEAD"), self.git(root, "rev-parse", "HEAD^{tree}")
        # Were the worker to hand out a verdict after all, the client would still have nowhere to put it.
        folder = self.home / f"{name}-pictures"
        folder.mkdir()
        (folder / "complete").write_text(tree)
        (folder / "pair.json").write_text(json.dumps({"tree": tree, "arguments": []}))
        self.ssh.write_text(f"""#!/bin/sh
echo "$1" >> {self.log}
case "$1" in
  *" start") echo '{json.dumps({"tree": tree, "tip": tip})}';;
  *" pictures "*) tar c -C {folder} .;;
  *" tips here") echo '{json.dumps({"place": True, "sealed": [tip]})}';;
  *) cat > /dev/null;;
esac
""")
        self.ssh.chmod(0o755)
        return root

    def loop(self, name, *arguments, client=(str(LOOP / "loop"),)):
        self.log.write_text("")
        done = subprocess.run([sys.executable, "-B", *client, *arguments], cwd=self.home / name, capture_output=True, text=True,
                              env={**os.environ, "HOME": str(self.home), "NSH_LOOP_SSH": str(self.ssh), "TMPDIR": str(self.home), "COPYFILE_DISABLE": "1",
                                   "NSH_LOOP_TEXTS_WAIT": "60"})  # The rules take longer than 5 s on a Mac under load.
        return done, [line.split("worker.py ")[1] for line in self.log.read_text().splitlines()]

    def test_a_pair_with_an_unknown_option_plays_nothing(self):
        for wrong in (["--timing"], ["--on", "server"], ["--only"]):
            done, asked = self.loop("some-copy", "pair", "look.mjs", *wrong)
            self.assertIn(f"does not take '{wrong[0]}'", done.stderr)
            self.assertFalse([words for words in asked if " pair " in f" {words} "])
        self.assertNotIn("does not take", self.loop("some-copy", "pair", "look.mjs", "--only", "a", "--sides", "react,nsh", "--held")[0].stderr)
        self.assertIn("leave the other options out", self.loop("some-copy", "pair", "look.mjs", "--only", "a", "--held", "--chance", "x")[0].stderr)

    def test_a_series_plays_when_the_client_has_no_file(self):
        # As `~/.openchamber-nsh/loop` starts it. This one plays nothing and says that the defect always came and is gone.
        (self.home / "some-copy/look.mjs").write_text("")
        pairs, starter, played = self.home / ".openchamber-nsh/land/pairs", self.home / ".openchamber-nsh/loop", self.home / "played"
        pairs.mkdir(parents=True, exist_ok=True)
        proof = json.dumps({"sides": ["react", "before", "nsh"], "differences": [["look", "the press", ["sent", "lost", "sent"]]], "motion": []})
        starter.write_text(f"""#!/bin/sh
echo "$NSH_LOOP_CHANCE $*" >> '{played}'
tree=$(GIT_INDEX_FILE='{self.home}/index' sh -c 'git add -A && git write-tree')
echo '{proof}' > '{pairs}'/$tree.json
""")
        starter.chmod(0o755)
        done, _ = self.loop("some-copy", "pair", "look.mjs", "--chance", "the press", "--only", "a", client=("-c", (LOOP / "loop").read_text()))
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("Without the edit: 3 of 3 failed", done.stdout)
        self.assertEqual(played.read_text().splitlines(), [f"1 pair {self.home / 'some-copy/look.mjs'} --only a --before HEAD"] * 3)

    def test_stop_ends_only_the_commands_of_this_session_in_this_copy(self):
        self.copy("other-copy")
        self.ssh.write_text(self.ssh.read_text().replace('case "$1" in\n', 'case "$1" in\n  *" sh "*) exec sleep 60;;\n', 1))
        environment = {**os.environ, "HOME": str(self.home), "NSH_LOOP_SSH": str(self.ssh), "TMPDIR": str(self.home), "COPYFILE_DISABLE": "1"}

        def start(name, session):
            running = subprocess.Popen([sys.executable, "-B", str(LOOP / "loop"), "sh", "sleep"], cwd=self.home / name, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                       env={**environment, "OPENCODE_SESSION_ID": session})
            self.addCleanup(running.stdout.close)
            self.addCleanup(running.wait)
            self.addCleanup(running.kill)
            for _ in range(400):
                if f"worker.py {name} sh " in self.log.read_text():
                    return running
                time.sleep(0.05)
            running.kill()
            self.fail(self.log.read_text() + running.communicate()[0])

        def stop(*arguments):
            return subprocess.run([sys.executable, "-B", str(LOOP / "loop"), "stop", *arguments], cwd=self.home / "some-copy", capture_output=True, text=True,
                                  env={**environment, "OPENCODE_SESSION_ID": "me"})
        self.log.write_text("")
        mine, elsewhere = start("some-copy", "me"), start("other-copy", "me")
        folder = self.home / ".openchamber-nsh/land/running/some-copy"
        # The number of a command that is gone can be somebody else's by now.
        (folder / str(elsewhere.pid)).write_text("{}")
        done = stop()
        self.assertEqual((done.returncode, mine.wait(20), elsewhere.poll()), (0, 143, None), done.stdout + done.stderr)
        self.assertIn("Stopped loop sh", done.stdout)
        self.assertIn("STOPPED by `loop stop`, given by session me", mine.stdout.read())
        self.assertTrue(self.log.read_text().splitlines()[-1].endswith("worker.py some-copy stop"))
        self.assertEqual([path.name for path in folder.iterdir() if path.suffix != ".by"], [])
        self.log.write_text("")
        theirs = start("some-copy", "them")
        done = stop()
        self.assertEqual((done.returncode, theirs.poll()), (1, None), done.stdout)
        self.assertIn("belongs to session them", done.stdout)
        self.assertFalse(self.log.read_text().splitlines()[-1].endswith(" stop"), "the worker does not know whose command runs")
        self.assertEqual((stop("--any").returncode, theirs.wait(20)), (0, 143))
        elsewhere.terminate()
        self.assertEqual(elsewhere.wait(20), 143)
        self.assertIn("a SIGTERM from outside: neither the loop nor the queue sent it", elsewhere.stdout.read())

    def test_a_command_that_is_stopped_while_it_asks_for_its_place_does_not_go_on(self):
        self.loop("some-copy", "sh", "true")  # From now on it has a place to ask for.
        self.ssh.write_text(self.ssh.read_text().replace('case "$1" in\n', 'case "$1" in\n  *" tips "*) sleep 3;;\n', 1))
        self.log.write_text("")
        running = subprocess.Popen([sys.executable, "-B", str(LOOP / "loop"), "sh", "true"], cwd=self.home / "some-copy", stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                   env={**os.environ, "HOME": str(self.home), "NSH_LOOP_SSH": str(self.ssh), "TMPDIR": str(self.home)})
        for _ in range(400):
            if " tips " in self.log.read_text():
                break
            time.sleep(0.05)
        running.terminate()
        said = running.communicate(timeout=30)[0]
        self.assertEqual((running.returncode, " sh " in self.log.read_text()), (143, False), said + self.log.read_text())

    def test_a_signal_waits_until_the_files_have_moved(self):
        code = ("import importlib.util, importlib.machinery, os, signal, sys\n"
                f"loader = importlib.machinery.SourceFileLoader('client', {str(LOOP / 'loop')!r})\n"
                "client = importlib.util.module_from_spec(importlib.util.spec_from_loader('client', loader)); loader.exec_module(client)\n"
                "client.catch()\nwith client.whole():\n    os.kill(os.getpid(), signal.SIGTERM)\n    print('moved', flush=True)\nprint('went on')\n")
        done = subprocess.run([sys.executable, "-B", "-c", code], cwd=self.home / "some-copy", capture_output=True, text=True, env={**os.environ, "HOME": str(self.home)})
        self.assertEqual((done.returncode, done.stdout.splitlines()[0], "went on" in done.stdout), (143, "moved", False), done.stdout + done.stderr)

    def test_what_a_landing_refuses_for_its_text_is_said_before_anything_else(self):
        """With the real rules, on a Mac that has them."""
        modules = next((folder for name in ("openchamber-nsh", "openchamber") if (folder := Path.home() / "projects" / name / "node_modules")
                        if (folder / ".bin/oxlint").exists()), None)
        if not modules or not shutil.which("node"):
            self.skipTest("no oxlint here")
        root, top = self.home / "some-copy", LOOP.parents[2]
        for path in ("scripts", "tools/oxlint", "packages/nsh/tools/page-css"):
            shutil.copytree(top / path, root / path)
        for path in ("package.json", "oxlint.anti-slop.config.ts", "tools/nsh-lab/loop/texts.mjs",
                     "packages/nsh/src/web/page/classes.ts", "packages/nsh/tests/ui/page-classes.cases.json"):
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(top / path, root / path)
        file = root / "packages/nsh/src/a.ts"
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("// An old one stays.\nexport const a = 1;\n")
        self.git(root, "add", "-A")
        self.git(root, "commit", "-qm", "rules")
        self.git(root, "update-ref", "refs/remotes/origin/port/nsh", "HEAD")
        (self.home / "projects/openchamber").mkdir(parents=True)
        (self.home / "projects/openchamber/node_modules").symlink_to(modules)
        file.write_text(file.read_text() + "export const b = 2;\n")
        done, asked = self.loop("some-copy", "lint")
        self.assertTrue(asked, "nothing is wrong, so the server looks at the rest")
        self.assertNotIn("REFUSE", done.stdout.upper())
        file.write_text(file.read_text() + "// A new one.\nexport const c = 3;\n")
        done, asked = self.loop("some-copy", "lint")
        self.assertEqual((done.returncode, asked), (10, []), done.stdout + done.stderr)
        self.assertIn("packages/nsh/src/a.ts:4  // A new one.", done.stdout)
        self.assertNotIn("An old one", done.stdout)
        done, asked = self.loop("some-copy", "types", "--on", "server")
        self.assertIn("A LANDING WILL REFUSE THIS TEXT", done.stdout)
        self.assertTrue(asked, "the command itself goes on")
        rules = root / "oxlint.anti-slop.config.ts"
        file.write_text("// An old one stays.\nexport const a = 1;\nexport const b = 2;\n")
        with_rule = rules.read_text()
        rules.write_text(with_rule.replace('"openchamber/no-comments": "error"', '"openchamber/no-comments": "off"'))
        self.git(root, "commit", "-qam", "without the rule")
        self.git(root, "update-ref", "refs/remotes/origin/port/nsh", "HEAD")
        rules.write_text(with_rule)
        file.write_text(file.read_text() + "export const c = 3;\n")
        done, asked = self.loop("some-copy", "lint")
        self.assertTrue(asked, "a new rule does not find what was there before: " + done.stdout)
        file.write_text("".join(f"export const n{line} = {line};\n" for line in range(801)))
        self.assertIn("801 lines, over the limit of 800", self.loop("some-copy", "lint")[0].stdout)

    def test_help_and_a_checkout_that_is_no_landing_copy_send_nothing(self):
        for arguments in (["test", "--help"], ["pair", "look.mjs", "-h"], ["--own-kit", "test", "--help"], ["close", "--help"]):
            done, asked = self.loop("some-copy", *arguments)
            self.assertEqual((done.returncode, asked), (0, []), done.stderr)
        self.assertIn("loop close", done.stdout)
        self.assertNotIn("loop view", done.stdout)
        self.assertIn("--query", self.loop("some-copy", "probe", "start", "--help")[0].stdout)
        self.assertIn("loop view", self.loop("some-copy", "--help")[0].stdout)
        self.assertTrue(self.loop("some-copy", "sh", "cargo --help")[1], "that is the command's own help")
        environment = {key: value for key, value in os.environ.items() if key != "NSH_LOOP_SSH"}
        for name in ("some-copy", ".openchamber-nsh/land/copies/real-copy"):
            root = self.home / name
            if not root.exists():
                root.mkdir(parents=True)
                self.git(root, "init", "-q")
            # Beside the refusal nothing answers here, because this home has no shell for the worker.
            done = subprocess.run([sys.executable, "-B", str(LOOP / "loop"), "inspect" if name == "some-copy" else "engine-test", "true"], cwd=root,
                                  capture_output=True, text=True, env={**environment, "HOME": str(self.home)})
            self.assertNotIn("is no landing copy", done.stderr)
        done = subprocess.run([sys.executable, "-B", str(LOOP / "loop"), "test"], cwd=self.home / "some-copy", capture_output=True, text=True,
                              env={**environment, "HOME": str(self.home)})
        self.assertEqual((done.returncode, "is no landing copy" in done.stderr), (1, True), done.stderr)

    def test_an_engine_test_names_a_crate_that_we_patch(self):
        crates = self.home / "some-copy/packages/nsh/patches/nsh/crates"
        crates.parent.mkdir(parents=True)
        crates.write_text("nsh-core 1\nnsh-base 2\n")
        done, asked = self.loop("some-copy", "engine-test", "menu")
        self.assertEqual((done.returncode, asked), (1, []))
        self.assertIn("nsh-core nsh-base", done.stderr)
        done, asked = self.loop("some-copy", "engine-test", "-p", "nsh-base", "--test", "base", "menu")
        self.assertTrue(any(line.endswith("engine-test nsh-base --test base menu") for line in asked), asked)
        done, asked = self.loop("some-copy", "engine-test", "nsh-bundler", "--features", "bundle", "--lib", "jsx::")
        self.assertTrue(any(line.endswith("engine-test nsh-bundler --features bundle --lib jsx::") for line in asked), asked)

    def test_an_own_pair_says_so_first_and_leaves_no_receipt(self):
        done, asked = self.loop("some-copy", "--own-kit", "pair", "look.mjs")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertTrue(done.stdout.startswith("RESULTS OF AN UNLANDED KIT"), done.stdout)
        self.assertIn("No landing receipt", done.stdout)
        self.assertEqual([line.split()[:3] for line in asked], [["some-copy", "--own-kit", verb] for verb in ("start", "pair", "pictures")])
        self.assertFalse((self.home / ".openchamber-nsh/land/pairs").exists())

    def test_after_a_rest_an_own_kit_asks_for_a_place_on_the_base_of_its_copy(self):
        verbs = lambda asked: [line.split()[2] for line in asked]
        self.loop("some-copy", "--own-kit", "pair", "look.mjs")
        self.assertEqual(verbs(self.loop("some-copy", "--own-kit", "pair", "look.mjs")[1]), ["pair", "pictures"])
        state = self.home / "some-copy/.git/nsh-loop-some-copy_ownkit.json"
        for command, asks in ((("pair", "look.mjs"), ["start", "pair", "pictures"]), (("view",), ["start", "show", "ports"])):
            os.utime(state, (time.time() - 41 * 60,) * 2)
            done, asked = self.loop("some-copy", "--own-kit", *command)
            self.assertEqual(verbs(asked)[:3], asks, done.stderr)

    def test_a_held_pair_is_no_receipt_and_leaves_the_ordinary_one(self):
        # What the worker would hand out for either: the client writes its own name into the arguments.
        folder, pairs = self.home / "some-copy-pictures", self.home / ".openchamber-nsh/land/pairs"
        tree = (folder / "complete").read_text()
        self.ssh.write_text(self.ssh.read_text().replace("*) cat > /dev/null;;", f"""*" pair "*) cat > /dev/null; python3 -c 'import json,shlex,sys; w=shlex.split(sys.argv[1]); json.dump(dict(tree="{tree}", arguments=w[w.index("pair")+1:]), open("{folder}/pair.json","w"))' "$1";;
  *) cat > /dev/null;;"""))
        done, _ = self.loop("some-copy", "pair", "look.mjs")
        self.assertIn("Pair recorded", done.stdout, done.stderr)
        ordinary = (pairs / f"{tree}.json").read_text()
        done, _ = self.loop("some-copy", "pair", "look.mjs", "--held")
        self.assertIn("It is no landing receipt", done.stdout, done.stderr)
        self.assertEqual((pairs / f"{tree}.json").read_text(), ordinary)
        self.assertEqual(json.loads((pairs / f"{tree}.held.json").read_text())["arguments"], ["look.mjs", "--held"])
        (pairs / f"{tree}.json").unlink()
        self.loop("some-copy", "pair", "look.mjs", "--held")
        self.assertFalse((pairs / f"{tree}.json").exists())

    def test_a_profiled_pair_stays_on_the_server_unpacks_and_touches_no_receipt(self):
        folder, pairs = self.home / "some-copy-pictures", self.home / ".openchamber-nsh/land/pairs"
        tree = (folder / "complete").read_text()
        pairs.mkdir()
        (pairs / f"{tree}.json").write_text("the ordinary one")
        (folder / "one.nsh.cpuprofile.gz").write_bytes(gzip.compress(b"{}"))
        done, asked = self.loop("some-copy", "pair", "look.mjs", "--profile")
        self.assertIn("No landing receipt: a profile costs time", done.stdout, done.stderr)
        self.assertEqual([path.read_text() for path in pairs.iterdir()], ["the ordinary one"])
        self.assertTrue(any(" pair look.mjs --profile " in line for line in asked), asked)
        out = Path(done.stdout.split("Pictures: ")[1].splitlines()[0])
        self.assertEqual([(path.name, path.read_text()) for path in out.glob("*cpuprofile*")], [("one.nsh.cpuprofile", "{}")])
        done, asked = self.loop("some-copy", "pair", "look.mjs", "--profile", "--held")
        self.assertEqual((done.returncode, [line for line in asked if " pair " in line]), (1, []), done.stderr)

    def test_a_test_run_points_to_the_cheap_way(self):
        environment = mock.patch.dict(os.environ)
        environment.start()
        self.addCleanup(environment.stop)
        os.environ.pop("NSH_LAND_FINISH", None)
        hint = "While you edit: `loop compare UNIT`"
        for arguments, says in ((["test"], True), (["test", "tests/ui/a.test.tsx"], True), (["compare", "button"], False),
                                (["test", "packages/ui/a.test.ts"], False), (["--own-kit", "test"], False)):
            done, _ = self.loop("some-copy", *arguments)
            self.assertEqual(hint in done.stdout, says, (arguments, done.stdout, done.stderr))
        with mock.patch.dict(os.environ, NSH_LAND_FINISH="1"):
            self.assertNotIn(hint, self.loop("some-copy", "test")[0].stdout)

    def test_an_own_recapture_tells_the_worker_that_it_only_compares(self):
        _, asked = self.loop("some-copy", "--own-kit", "recapture", "--check", "button")
        self.assertIn("some-copy --own-kit recapture --check button", asked)
        done, asked = self.loop("some-copy", "--own-kit", "recapture", "button")
        self.assertEqual((done.returncode, asked), (1, []))

    def test_an_own_pair_finds_the_pins_of_the_copy(self):
        self.loop("some-copy", "pin", "old")
        done, asked = self.loop("some-copy", "--own-kit", "pair", "look.mjs", "--before", "old")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertTrue(any(line.startswith("before_") and line.endswith(" reference") for line in asked), asked)

    def test_a_copy_cannot_take_the_name_of_an_own_place(self):
        self.copy("foo_ownkit")
        done, asked = self.loop("foo_ownkit", "pair", "look.mjs")
        self.assertEqual((done.returncode, asked), (1, []))


if __name__ == "__main__":
    unittest.main()
