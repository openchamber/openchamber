"""One pool of test processes for every copy on the worker.

A test file takes about 0.3 GiB and up to 1.4 while it is bundled, and everything on the worker shares 34. More places
would only slow everybody down, because the processors are busy too. Each run keeps a locked ticket
that says how many files it runs now. The lock goes with the process, so a run that dies gives its share back."""

import contextlib
import fcntl
import json
import os
from pathlib import Path
import time

SIZE = 16
# What the record of a new tip gets however many others run. A copy on that tip compares with the last record meanwhile.
RECORDER = 4
# Its name in the pool. Checkouts from before this rule look for `record_` and would leave it 8 places, also unused ones.
RECORD = "the record of "
# Everybody waits for a landing. With an equal part the 36 test files of one took eight minutes.
LANDER, LANDING = 8, "a landing"


def shares(wants, size=SIZE, reserved=None):
    """How many files each run may have at once: equal parts, and what one doesn't need goes to the others.
    A reserved part is a minimum, not something on top of the equal part."""
    given = [min(want, first) for want, first in zip(wants, reserved or [0] * len(wants))]
    size -= sum(given)
    for _ in range(size):
        short = [index for index, want in enumerate(wants) if given[index] < want]
        if not short:
            break
        given[min(short, key=lambda index: given[index])] += 1
    return given


class Pool:
    def __init__(self, folder, copy, want, size=SIZE, first=False):
        self.folder, self.size = Path(folder), size
        self.state = {"copy": copy, "want": want, "held": 0, "first": first}
        self.idle_since, self.told = time.monotonic(), None

    def __enter__(self):
        self.folder.mkdir(parents=True, exist_ok=True)
        with self.locked():
            self.path = self.folder / f"{time.time_ns():020d}-{os.getpid()}.json"
            self.ticket = self.path.open("w+")
            fcntl.flock(self.ticket, fcntl.LOCK_EX)
            self.write()
        return self

    def __exit__(self, *_):
        self.path.unlink(missing_ok=True)
        self.ticket.close()

    @contextlib.contextmanager
    def locked(self):
        with (self.folder / "lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            yield

    def write(self):
        self.ticket.seek(0)
        self.ticket.truncate()
        json.dump(self.state, self.ticket)
        self.ticket.flush()

    def runs(self):
        """Every live run, the oldest first."""
        found = []
        for path in sorted(self.folder.glob("*.json")):
            if path == self.path:
                found.append(self.state)
                continue
            with contextlib.suppress(FileNotFoundError), path.open() as other:
                try:
                    fcntl.flock(other, fcntl.LOCK_SH | fcntl.LOCK_NB)
                except BlockingIOError:
                    found.append(json.load(other))
                else:
                    path.unlink(missing_ok=True)
        return found

    def take(self):
        """None when this run may start one more file, otherwise why it waits."""
        with self.locked():
            runs = self.runs()
            mine = next(index for index, run in enumerate(runs) if run is self.state)
            free = self.size - sum(run["held"] for run in runs)
            reserved = [min(LANDER if run["copy"] == LANDING else RECORDER, self.size // 2) if run["copy"].startswith((RECORD, LANDING)) else int(run.get("first", False)) for run in runs]
            short = [max(0, min(first, run["want"]) - run["held"]) for run, first in zip(runs, reserved)]
            waiting = [index for index, run in enumerate(runs) if not run["held"] and run["want"] and not reserved[index]]
            others = free - sum(short) + short[mine]
            # A landing, the recorder and whoever repeats a file that was too slow (one place) take their part first. A run that has nothing yet goes before one that wants more.
            allowed = free > 0 if short[mine] else waiting.index(mine) < others if mine in waiting else (
                others > len(waiting) and self.state["held"] < shares([run["want"] for run in runs], self.size, reserved)[mine])
            if allowed:
                self.state["held"] += 1
                self.write()
                return None
            busy = ", ".join(f"{run['copy']} ({run['held']})" for run in runs if run["held"] and run is not self.state)
            return dict(position=waiting.index(mine) + 1 if mine in waiting else 0, waiting=len(waiting), busy=busy)

    def give(self, want):
        with self.locked():
            self.state["held"] -= 1
            self.state["want"] = want
            if not self.state["held"]:
                self.idle_since, self.told = time.monotonic(), None
            self.write()
