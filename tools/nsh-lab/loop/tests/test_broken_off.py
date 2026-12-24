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
def send(name, root, arguments, extra, version, reference, to):
    say("send", "second" if to else "server")
    time.sleep(30)
def forget(name, to=None):
    say("closing")
    time.sleep(1)
    say("closed")
loop.send, loop.forget, loop.place_there = send, forget, lambda *_: None
loop.SECOND = ["/bin/sh"]
loop.on_second("pair", None, None, lambda to: loop.apart("chat", None, ["a.mjs"], {}, "t", None, to), promised=True) or say("again")
'''


class BrokenOff(unittest.TestCase):
    def test_it_closes_its_place_and_does_not_start_on_the_server(self):
        for number in (signal.SIGTERM, signal.SIGHUP):
            with self.subTest(number), tempfile.TemporaryDirectory() as folder:
                log = Path(folder, "log")
                running = subprocess.Popen([sys.executable, "-B", "-c", PLAY, str(LOOP), str(log)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
                def said(word):
                    for _ in range(100):
                        if log.exists() and word in log.read_text():
                            return True
                        time.sleep(0.05)
                self.assertTrue(said("send second"), running.poll())
                running.send_signal(number)
                self.assertTrue(said("closing"))
                running.send_signal(signal.SIGTERM)
                self.assertEqual(running.wait(10), 128 + number, running.stderr.read())
                running.stderr.close()
                self.assertEqual(log.read_text().splitlines(), ["send second", "closing", "closed"])


if __name__ == "__main__":
    unittest.main()
