"""Bound base downloads by silence and total time; never unpack an incomplete stream."""

import io
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

import handoff
import front


def sender(body):
    return [sys.executable, "-B", "-c", "import os,time\n" + body]


progress = "for _ in range(14):\n os.write(1,b'x');time.sleep(.05)"
sink = io.BytesIO()
handoff.receive(sender(progress), sink, 14, 4, idle=.4)
assert sink.getvalue() == b"x" * 14


def late_completion(stage, idle):
    # Advance the clock at the exact boundary, independent of scheduling jitter.
    now = 0

    def advance(point):
        nonlocal now
        if point == stage:
            now = 1

    def ready(readers, *_):
        advance("select")
        return readers, [], []

    def read(*_):
        advance("eof")
        return b""

    def wait(timeout):
        advance("exit")
        return 0

    with patch.object(handoff, "monotonic", side_effect=lambda: now), \
            patch.object(handoff, "select", SimpleNamespace(select=ready)), \
            patch.object(handoff, "os", SimpleNamespace(read=read)), \
            patch.object(handoff.subprocess, "Popen") as spawn:
        process = spawn.return_value.__enter__.return_value
        process.wait.side_effect = wait
        process.poll.return_value = 0
        try:
            handoff.receive(["fixture"], io.BytesIO(), 1, 2 if idle else 1, idle=idle)
        except handoff.LabError as error:
            assert ("no progress" if idle else "total time limit") in str(error)
        else:
            raise AssertionError(f"late {stage} accepted")


for point in ("select", "eof", "exit"):
    late_completion(point, None)
    late_completion(point, 1)


def reject(body, message, *, limit=128, total=3):
    with tempfile.TemporaryDirectory(prefix="private delivery ") as directory:
        parent = Path(directory).resolve()
        marker = parent / "sender"
        output = parent / "received"
        output.mkdir(mode=0o700)
        args = SimpleNamespace(parent=output, base=None, workspace="example", run="0" * 32, candidate="1" * 64)
        package = {"base": {"schema": 1, "label": handoff.SEALED_BASE, "digest": handoff.SEALED_MANIFEST}}
        command = sender(f"with open({str(marker)!r}, 'w') as f: f.write(str(os.getpid()))\n" + body)
        receive = handoff.receive

        def bounded(cmd, stream, size, timeout, *, idle):
            assert (size, timeout, idle) == (128 * 1024**2, handoff.BASE_TOTAL_SECONDS, handoff.BASE_IDLE_SECONDS)
            receive(cmd, stream, limit, total, idle=.4)

        with patch.object(front, "in_bb", return_value=False), \
                patch.object(handoff, "fetch_response", return_value=(package, {}, "", b"")), \
                patch.object(handoff, "bb_command", return_value=command), \
                patch.object(handoff, "receive", side_effect=bounded), \
                patch.object(handoff.tarfile, "open", side_effect=AssertionError("untrusted archive unpacked")):
            try:
                handoff.fetch(args)
            except handoff.LabError as error:
                assert message in str(error), error
            else:
                raise AssertionError("invalid download accepted")
        assert not any(output.iterdir())
        try:
            os.kill(int(marker.read_text()), 0)
        except ProcessLookupError:
            return
        raise AssertionError("sender was not reaped")


reject("time.sleep(10)", "no progress, 0 bytes")
reject("os.write(1,b'partial');time.sleep(10)", "no progress, 7 bytes")
reject("os.close(1);time.sleep(10)", "no progress")
reject(progress, "total time limit", total=.55)
reject("os.write(1,b'oversized')", "size limit", limit=8)
reject("os.write(1,b'truncated')", "sealed base SHA-256")
reject("os.write(1,b'partial');raise SystemExit(1)", "could not provide")
print("Continuous delivery passed; seven aborted downloads left no files or senders.")
