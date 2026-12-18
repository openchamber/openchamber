"""Run group-owned live leases without modifying a ready generation in place."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
from threading import Event
from time import monotonic, sleep

from compose import LAB, LabError
from group import confirmed, read_optional, write


def start(run, candidate, scenario, idle=900, executable=LAB / "lab", explicit_origin=False, cancelled=None):
    run = Path(run)
    prefix = [executable, "live", "--from-run", run]
    log = (run / "group-live.log").open("ab")
    try:
        process = subprocess.Popen([*prefix, "serve", "--shared", "--lazy", "--scenario", scenario,
                                    "--idle-seconds", str(idle)], stdin=subprocess.DEVNULL,
                                   stdout=log, stderr=subprocess.STDOUT)
    finally:
        log.close()
    try:
        until = monotonic() + 120
        while process.poll() is None and monotonic() < until and not (cancelled and cancelled.is_set()):
            command = [*prefix, "status"] if explicit_origin else [*prefix, "view", "--version", "1", "--candidate", candidate]
            result = subprocess.run(command,
                                    capture_output=True, timeout=12)
            if result.returncode == 0:
                receipt = json.loads(result.stdout)
                if explicit_origin:
                    if receipt.get("versions"):
                        return process, {"run": str(run), "runId": run.name, "candidate": candidate,
                                         "explicit_origin": True, "lease": str(process.pid)}
                    sleep(.5)
                    continue
                if (receipt.get("ok") is not True or receipt.get("ready") is not True
                        or receipt.get("run") != str(run) or receipt.get("runId") != run.name
                        or receipt.get("candidate") != candidate or receipt.get("version") != 1):
                    raise LabError("live view returned a different run, version, or candidate")
                return process, receipt
            sleep(.5)
        raise LabError(f"group view did not become ready; see {run / 'group-live.log'}")
    except BaseException:
        stop(process)
        raise


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


class Live:
    def __init__(self, root):
        self.root = root
        self.children = {}
        self.current = {}
        self.pending = {}
        self.cancelled = Event()
        self.executor = ThreadPoolExecutor(max_workers=2)

    def __enter__(self):
        write(self.root / "live-views.json", {})
        return self

    def __exit__(self, *_):
        self.cancelled.set()
        self.executor.shutdown(wait=True, cancel_futures=True)
        for future in self.pending.values():
            if not future.cancelled() and future.exception() is None:
                stop(future.result()[0])
        for process, _ in self.children.values():
            stop(process)
        write(self.root / "live-views.json", {})

    def refresh(self):
        policy = read_optional(self.root / "policy.json", {})
        scenario = policy.get("view_scenario")
        if not scenario:
            return
        stable = confirmed(self.root) or {}
        combined = read_optional(self.root / "progress.json", {}).get("combined") or {}
        wanted = {"stable": (stable.get("run"), stable.get("candidate")),
                  "experimental": (combined.get("view_run"), combined.get("candidate"))}
        for run, (process, _) in list(self.children.items()):
            if process.poll() is not None:
                self.children.pop(run)
        for run, future in list(self.pending.items()):
            if not future.done():
                continue
            del self.pending[run]
            try:
                self.children[run] = future.result()
            except (LabError, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
                write(self.root / "view-error.json", {"run": run, "error": str(error)})
        surviving = {view: receipt for view, receipt in self.current.items() if receipt["run"] in self.children}
        if surviving != self.current:
            self.current = surviving
            write(self.root / "live-views.json", self.current)
        for view, (run, candidate) in wanted.items():
            if not run or not candidate:
                continue
            if run in self.children:
                _, receipt = self.children[run]
            else:
                if run not in self.pending and len(self.pending) < 2:
                    self.pending[run] = self.executor.submit(
                        start, run, candidate, scenario, idle=policy.get("view_idle", 900),
                        executable=policy.get("view_launcher", LAB / "lab"),
                        explicit_origin=policy.get("view_explicit_origin", False), cancelled=self.cancelled)
                continue
            if self.current.get(view) != receipt:
                self.current[view] = receipt
                write(self.root / "live-views.json", self.current)
