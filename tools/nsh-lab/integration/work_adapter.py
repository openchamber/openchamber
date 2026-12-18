"""Single-process adapter dispatch for one local BB shared work update."""

from contextlib import redirect_stderr, redirect_stdout
from contextvars import ContextVar
import io
import os
from pathlib import Path
import runpy
import signal
import subprocess
import sys
import threading
from time import monotonic

from compose import LAB, LabError, run_adapter

TIMINGS = {}
LOCAL_UPDATE = ContextVar("local_work_update", default=False)


def enabled(state):
    from front import in_bb

    return (LOCAL_UPDATE.get() and in_bb() and state.get("mode") == "shared"
            and sys.argv[1:3] == ["host", "work-update"] and threading.active_count() == 1
            and threading.current_thread() is threading.main_thread() and not any(signal.getitimer(signal.ITIMER_REAL)))


def run(run_path, request, *, data=None, timeout=150, env=None):
    if not (request[0] in ("request", "shot") or
            request[0] == "edit" and "--from" in request and request[request.index("--from") + 1] == "-"):
        raise LabError("inline work only supports request, shot, and explicit stdin edits")
    arguments = ["live", "--from-run", run_path, *request]
    out, err = io.StringIO(), io.StringIO()
    status = 0
    started = monotonic()

    def deadline(_signal, _frame):
        raise subprocess.TimeoutExpired(arguments, timeout, output=out.getvalue().encode(),
                                        stderr=err.getvalue().encode())

    def execute(executable, argv, adapter_env):
        entered = monotonic()
        TIMINGS[f"inline_{request[0]}_binding"] = entered - started
        if Path(executable) != LAB / "live/lab":
            raise LabError("unexpected inline work adapter")
        old_argv, old_path, old_stdin = sys.argv, sys.path, sys.stdin
        old_bytecode = sys.dont_write_bytecode
        old_env = dict(os.environ)
        old_umask = os.umask(0o077)
        try:
            sys.argv = argv
            sys.path = [str(Path(executable).parent), *old_path]
            sys.stdin = io.StringIO((data or b"").decode("utf-8", errors="surrogateescape"))
            os.environ.clear()
            os.environ.update(adapter_env)
            if env is not None:
                os.environ["NSH_LAB_EXPECTED_WORK_LEASE"] = env["NSH_LAB_EXPECTED_WORK_LEASE"]
            runpy.run_path(executable, run_name="__main__")
        finally:
            sys.argv, sys.path, sys.stdin = old_argv, old_path, old_stdin
            sys.dont_write_bytecode = old_bytecode
            os.environ.clear()
            os.environ.update(old_env)
            os.umask(old_umask)
            TIMINGS[f"inline_{request[0]}_adapter"] = monotonic() - entered

    previous = None
    if timeout is not None:
        previous = signal.signal(signal.SIGALRM, deadline)
        signal.setitimer(signal.ITIMER_REAL, timeout)
    try:
        with redirect_stdout(out), redirect_stderr(err):
            try:
                run_adapter(arguments, execute=execute)
            except SystemExit as error:
                status = error.code if isinstance(error.code, int) else 0 if error.code is None else 1
                if error.code is not None and not isinstance(error.code, int):
                    print(error.code, file=err)
            except (LabError, OSError, ValueError, KeyError, TypeError, RuntimeError) as error:
                print(f"lab: {error}", file=err)
                status = 2
    finally:
        if previous is not None:
            signal.setitimer(signal.ITIMER_REAL, 0)
            signal.signal(signal.SIGALRM, previous)
    return subprocess.CompletedProcess(arguments, status, out.getvalue().encode(), err.getvalue().encode())
