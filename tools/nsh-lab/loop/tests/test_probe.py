"""python3 -B tools/nsh-lab/loop/tests/test_probe.py"""

import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from probe import Session, scenario, told


def answer(controls=(), texts=(), menu=None, notes=(), focus="nothing", **more):
    return {"notes": notes, "page": [], "focus": focus, "here": {"near": [], "page": dict(controls=list(controls), texts=list(texts)), **({"open": dict(controls=menu, texts=[])} if menu else {})}, **more}


def both(react, nsh):
    return dict(react=react, nsh=nsh)


class Probe(unittest.TestCase):
    def test_a_step_shows_what_it_changed_and_what_only_one_app_has(self):
        before = both(answer(["Settings", "Old"], focus="button Settings"), answer(["Settings"], focus="button Settings"))
        after = both(answer(["Settings", "Old"], menu=["Copy", "Delete"], focus="menu"), answer(["Settings"], menu=["Copy"], focus="menu"))
        lines, worked = told(after, before)
        self.assertTrue(worked)
        self.assertEqual(lines, ["  keyboard focus: menu", '  open menu or dialog, to press: "Copy"', '  DIFF  open menu or dialog, to press, only in react: "Delete"',
                                 "  Not shown: 1 differences from before this step, 0 parts whose words the other app groups in another way. loop probe look names all"])
        self.assertIn('  open menu or dialog, no longer there: "Copy"', told(before, after)[0])

    def test_the_same_words_in_other_pieces_are_no_difference_until_asked_for(self):
        screens = both(answer(["Open a long na…"], ["git diff --stat"]), answer(["Open a long name"], ["git", "diff --stat"]))
        self.assertFalse(any("DIFF" in line for line in told(screens)[0]))
        self.assertEqual(sum("DIFF" in line for line in told(screens, everything=True)[0]), 4)

    def test_a_missing_part_is_named_even_if_its_word_stands_elsewhere(self):
        page = ["Delete session forever"]
        for react, nsh in ((answer(page, menu=["Copy", "Delete"]), answer(page, menu=["Copy"])), (answer(["Save"], ["Other"]), answer([], ["Save", "Other"])),
                           (answer([*page, "Delete"]), answer(page)), (answer(["On", "Theme"]), answer(["Online", "Theme"]))):
            self.assertTrue(any("DIFF" in line for line in told(both(react, nsh))[0]))

    def test_the_steps_outlive_the_place(self):
        with tempfile.TemporaryDirectory() as folder:
            place, copy = Path(folder, "place"), Path(folder, "steps/chat.json")
            place.mkdir()
            Session(place, copy).save(options={"width": 400}, steps=["one"], last={"react": 1})
            shutil.rmtree(place)
            known = Session(place, copy).read()
            self.assertEqual((known["options"], known["steps"], "last" in known), ({"width": 400}, ["one"], False))
            self.assertIn("newer base", known["ended"])

    def test_a_failed_step_and_different_facts_are_named_for_each_app(self):
        lines, worked = told(both(answer(notes=[["rows", "2"]]), {**answer(notes=[["rows", "3"]], error="nsh: timed out"), "here": None}))
        self.assertFalse(worked)
        self.assertEqual(lines[:4], ["  DIFF  rows", "        react 2", "        nsh   3", "  FAILED in nsh: nsh: timed out"])
        self.assertIn("  the page of nsh did not answer", lines)

    @unittest.skipUnless(shutil.which("node"), "needs Node")
    def test_the_saved_file_plays_the_steps_in_their_order(self):
        steps = ['[1].forEach(() => note("z", 1))', 'if (kind === "nsh") return; note("never", 1)', 'note("t", `a\nb`)', 'const a = 1; note("a", a)', 'const a = 2 // again\nnote("b", a)', 'note("c", kind) // last', "await side.press(\"Escape\")"]
        text = scenario("menu", dict(width=400, setup='net.x = "set" // so', query="?settings=a"), steps)
        with tempfile.TemporaryDirectory() as folder:
            Path(folder, "menu.mjs").write_text(text)
            Path(folder, "play.mjs").write_text('''import { scenarios: [one] } from "./menu.mjs"'''.replace("{ scenarios: [one] }", "{ scenarios }") + '''
const [one] = scenarios, said = [], net = {}
await one.setup({ net })
await one.run({ still: async () => said.push("still"), press: async (key) => said.push(key) }, { kind: "nsh", note: (key, value) => said.push([key, value]) })
console.log(JSON.stringify([one.name, one.width, one.query(), net.x, said]))''')
            done = subprocess.run(["node", str(Path(folder, "play.mjs"))], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.assertEqual(done.returncode, 0, done.stderr + text)
        self.assertEqual(json.loads(done.stdout), ["menu", 400, "?settings=a", "set", ["still", ["z", 1], "still", "still", ["t", "a\nb"], "still", ["a", 1], "still", ["b", 2], "still", ["c", "nsh"], "still", "Escape", "still"]])

    def test_playing_again_stops_at_the_step_that_fails(self):
        with tempfile.TemporaryDirectory() as folder:
            session, asked = Session(Path(folder)), []
            def reply(task, wait=0):
                asked.append(task["code"])
                return both(answer(), answer(error="gone" if task["code"] == "two" else None))
            session.both = reply
            self.assertFalse(session.play(["one", "two", "three"])[0])
        self.assertEqual(asked, ["one", "two"])

    def test_an_app_that_draws_later_gets_a_second_look_and_the_file_its_wait(self):
        with tempfile.TemporaryDirectory() as folder:
            session, looks = Session(Path(folder)), []
            before = both(answer(["Settings"]), answer(["Settings"]))
            def reply(task, wait=0):
                looks.append(task["code"])
                return both(answer(["Settings", "Theme"]), answer(["Settings", "Theme"] if len(looks) > 1 else ["Settings"]))
            session.both = reply
            answers, kept = session.step("open()", before)
        self.assertEqual((kept, len(looks)), ("open()\nawait wait(1500)", 2))
        self.assertFalse(any("DIFF" in line for line in told(answers, before)[0]))

    def test_a_server_that_lost_its_port_starts_again(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "scripts/design").mkdir(parents=True)
            said = "Port 40000 is already in use; stop that server or pass another port."
            logged = f"The server did not answer on http://127.0.0.1:1; see {root}/server.log."
            (root / "server.log").write_text("Error: listen EADDRINUSE: address already in use 127.0.0.1:1")
            for words, times, starts, code in ((said, 1, 2, 0), ("OpenChamber is already running on port 1", 1, 2, 0), (logged, 2, 3, 0), (said, 9, 3, 1), ("Your edit broke it", 1, 1, 1)):
                (root / "starts").write_text("")
                (root / "scripts/design/shots.mjs").write_text(f"""import {{ appendFileSync, readFileSync }} from "node:fs"
appendFileSync("starts", "x")
if (readFileSync("starts", "utf8").length <= {times}) throw new Error({json.dumps(words)})
console.log('holding: server http://127.0.0.1:1, sessions {{}}')
setInterval(() => {{}}, 1000)
""")
                done = subprocess.run(["node", str(Path(__file__).resolve().parents[1] / "pages.mjs"), "seed"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=60,
                                      env={**os.environ, "LOOP_REPO": str(root), "LOOP_WORK": str(root)}, check=False)
                self.assertEqual((len((root / "starts").read_text()), done.returncode), (starts, code), done.stderr)
                self.assertIn(words, done.stderr)

    def test_a_restarted_server_has_the_edits_that_came_meanwhile(self):
        """`loop probe again` takes new edits over and restarts the servers of the pages that already run."""
        with tempfile.TemporaryDirectory() as folder:
            work, repo = Path(folder) / "work", Path(folder) / "repo"
            (repo / "scripts/design").mkdir(parents=True)
            work.mkdir()
            (repo / "scripts/design/shots.mjs").write_text("""console.log(`compiled=${process.env.SHOTS_BUILT_SERVER}`)
console.log('holding: server http://127.0.0.1:1, sessions {}')
setInterval(() => {}, 1000)
""")
            def place(changes, **state):
                (work / "changes.json").write_text(json.dumps(changes))
                (work / "state.json").write_text(json.dumps(state))
            place(["packages/ui/a.ts", "packages/nsh/a.ts"])
            with socket.socket() as free:
                free.bind(("127.0.0.1", 0))
                port = free.getsockname()[1]
            asked = {"ports": {"nsh": port}, "sites": {"nsh": folder}, "server": ["packages/web", "bun.lock"], "out": str(work / "out.json")}
            with subprocess.Popen(["node", str(Path(__file__).resolve().parents[1] / "pages.mjs"), json.dumps(asked)], stdout=subprocess.PIPE, text=True,
                                  env={**os.environ, "LOOP_REPO": str(repo), "LOOP_WORK": str(work)}) as pages:
                try:
                    def started():
                        return next(line.strip() for line in pages.stdout if line.startswith("compiled="))
                    self.assertEqual(started(), "compiled=1")
                    end = time.time() + 20
                    while not (work / "out.json").exists() and time.time() < end:
                        time.sleep(0.05)
                    for changes, state, compiled in ((["packages/web/server/a.ts"], {}, ""), (["bun.lock"], {}, ""), ([], {}, "1"), ([], {"shell": True}, "")):
                        place(changes, **state)
                        urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/__loop/reset", data=b"{}"), timeout=20).close()
                        self.assertEqual(started(), f"compiled={compiled}", (changes, state))
                    # A second reset stops a server that is not up yet. The pages go on with the next one.
                    shots = repo / "scripts/design/shots.mjs"
                    shots.write_text("await new Promise((done) => setTimeout(done, 1000))\n" + shots.read_text())
                    with socket.create_connection(("127.0.0.1", port)) as first:
                        first.sendall(b"POST /__loop/reset HTTP/1.1\r\nHost: page\r\nContent-Length: 2\r\n\r\n{}")
                        time.sleep(0.5)
                        urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/__loop/reset", data=b"{}"), timeout=20).close()
                    self.assertIsNone(pages.poll())
                finally:
                    pages.terminate()


if __name__ == "__main__":
    unittest.main()
