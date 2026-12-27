"""python3 -B tools/nsh-lab/loop/tests/test_broken_off.py: what `land finish` breaks off closes its place and starts nothing again."""

from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest

LOOP = Path(__file__).resolve().parents[1] / "loop"
PLAY = '''
import importlib.machinery, os, signal, sys, time
os.environ["NSH_LOOP_ASIDE"] = "1"
loop = importlib.machinery.SourceFileLoader("loop", sys.argv[1]).load_module()
say = lambda *words: open(sys.argv[2], "a").write(" ".join(map(str, words)) + "\\n")
for number in (signal.SIGTERM, signal.SIGHUP):
    signal.signal(number, loop.broken_off)
def send(*_, **__):
    say("send")
    time.sleep(30)
def call(name, arguments, **_):
    say("closing")
    time.sleep(1)
    say("closed")
loop.send, loop.call, loop.git = send, call, lambda *_: sys.argv[2] + ".git"
loop.place_there = lambda *_: None
loop.compare("chat", None, ["a.mjs"], {}, "t", None)
say("again")
'''


class BrokenOff(unittest.TestCase):
    def test_it_closes_its_place_and_does_not_start_again(self):
        for number in (signal.SIGTERM, signal.SIGHUP):
            with self.subTest(number), tempfile.TemporaryDirectory() as folder:
                log = Path(folder, "log")
                running = subprocess.Popen([sys.executable, "-B", "-c", PLAY, str(LOOP), str(log)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
                def said(word):
                    for _ in range(100):
                        if log.exists() and word in log.read_text():
                            return True
                        time.sleep(0.05)
                self.assertTrue(said("send"), running.poll())
                running.send_signal(number)
                self.assertTrue(said("closing"))
                running.send_signal(signal.SIGTERM)
                self.assertEqual(running.wait(10), 128 + number, running.stderr.read())
                running.stderr.close()
                self.assertEqual(log.read_text().splitlines(), ["send", "closing", "closed"])


if __name__ == "__main__":
    unittest.main()
