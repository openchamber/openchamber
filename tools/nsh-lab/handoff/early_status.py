"""Dispatch at most four read-only live status probes at each CLI exit +8..+10s."""

from concurrent.futures import ThreadPoolExecutor
import heapq
import os
import signal
import subprocess
import threading
import time


def communicate_owned(process, deadline):
    """The caller spawned this process in a new session."""
    try:
        return process.communicate(timeout=max(0, deadline - time.monotonic()))
    except BaseException:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        for pipe in (process.stdout, process.stderr):
            pipe.close()
        try:
            process.wait(timeout=.25)
        except subprocess.TimeoutExpired:
            pass
        raise


def spawn_status(command, deadline):
    if deadline <= time.monotonic():
        raise RuntimeError("early status window expired before process start")
    return subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            text=True, start_new_session=True)


def pid_limit_hits(events):
    return int(dict(line.split() for line in events.splitlines())["max"])


def probe_pid_headroom(group, remaining_updates, workers, *, evidence=None, baseline_hits=None):
    limit = min(384, int((group / "pids.max").read_text()))
    current = int((group / "pids.current").read_text())
    # Reserve a task for the compiler timing wrapper.
    update_reserve = 7 * remaining_updates if workers else 0
    hits = pid_limit_hits((group / "pids.events").read_text())
    if evidence is not None:
        evidence.update(pids_current=current, pids_limit=limit,
                        update_pid_reserve=update_reserve, probe_pid_reserve=4 * workers,
                        pids_max_hits=hits, pids_sample_at=time.monotonic())
    if baseline_hits is not None and hits != baseline_hits:
        raise RuntimeError("client cgroup PID limit rejected task creation")
    if not workers:
        return True  # Bound status runs on an already counted worker and creates no tasks.
    # Reserve full chains, including time, the launcher shell and client.
    return current + update_reserve + 4 * workers <= limit


def complete_phase(phase, count, observed, reason):
    return [observed.get(actor) or {"actor": actor, "phase": phase, "kind": "unavailable",
                                    "checked": "failed", "error": reason(actor)}
            for actor in range(1, count + 1)]


class EarlyStatus:
    def __init__(self, observe, pressure, *, clock=time.monotonic, interval=(8, 10), workers=4):
        self.observe = observe
        self.pressure = pressure
        self.clock = clock
        self.interval = interval
        self.workers = workers
        self.condition = threading.Condition()
        self.queue = []
        self.pending = 0
        self.closed = False
        self.results = {}
        self.ready = threading.Event()
        self.thread = threading.Thread(target=self.dispatch)
        self.thread.start()
        self.ready.wait()

    def submit(self, actor, exited):
        with self.condition:
            assert not self.closed
            heapq.heappush(self.queue, (exited, actor))
            self.condition.notify()

    def run_one(self, actor, exited):
        deadline = exited + self.interval[1]
        try:
            if self.pressure.is_set():
                return {"error": "pressure guard stopped admission"}
            if self.clock() >= deadline:
                return {"error": "early status window expired before admission"}
            return self.observe(actor, exited, deadline)
        except Exception as error:
            return {"error": str(error) or type(error).__name__}

    def dispatch(self):
        def finish(actor, future):
            with self.condition:
                self.results[actor] = future.result()
                self.pending -= 1
                self.condition.notify()

        with ThreadPoolExecutor(self.workers) as pool:
            launch = threading.Barrier(self.workers + 1)
            for _ in range(self.workers):
                pool.submit(launch.wait)
            launch.wait()
            self.ready.set()
            with self.condition:
                while self.queue or self.pending or not self.closed:
                    if not self.queue:
                        self.condition.wait()
                        continue
                    exited, actor = self.queue[0]
                    earliest, deadline = (exited + offset for offset in self.interval)
                    now = self.clock()
                    if self.pressure.is_set() or now >= deadline:
                        heapq.heappop(self.queue)
                        self.results[actor] = {
                            "error": "pressure guard stopped admission" if self.pressure.is_set()
                            else "early status window expired in dispatcher",
                        }
                        continue
                    if now < earliest or self.pending >= self.workers:
                        wait = earliest - now if now < earliest else deadline - now
                        self.condition.wait(timeout=min(wait, .1))
                        continue
                    heapq.heappop(self.queue)
                    self.pending += 1
                    future = pool.submit(self.run_one, actor, exited)
                    future.add_done_callback(lambda result, actor=actor: finish(actor, result))

    def join(self):
        with self.condition:
            self.closed = True
            self.condition.notify()
        self.thread.join()
        return self.results
