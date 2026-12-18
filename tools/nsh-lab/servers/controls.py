"""Offline controls: separate roots sharing proof, and an incomplete pipe frame."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import socket
import threading
from unittest.mock import patch

sys.dont_write_bytecode = True
import paths


def check(temp):
    reader, writer = socket.socketpair()
    with reader, writer:
        reader.settimeout(0.12)
        stop = threading.Event()
        def trickle():
            for _ in range(30):
                if stop.wait(0.02):
                    return
                writer.sendall(b" ")
            writer.sendall(b"1\n")
        thread = threading.Thread(target=trickle)
        thread.start()
        try:
            paths.receive(reader)
        except TimeoutError:
            pass
        else:
            raise AssertionError("A trickle extended the frame deadline")
        finally:
            stop.set()
            thread.join()
    config = temp / "worker's %i.json"
    os.environ["NSH_LAB_CONFIG"] = str(config)
    states, units = set(), set()
    for name in ("a", "b", "a"):
        root = temp / ("root's %i " + name)
        here = root / "servers"
        here.mkdir(parents=True, exist_ok=True)
        fields = dict(root=str(root), proof=str(temp / "shared"), base=str(temp / "base"),
                      reactRef=str(temp / "reference"))
        config.write_text(json.dumps({"local": "servers", "machines": {"servers": fields}}))
        with patch.object(paths, "HERE", here):
            state = paths.state()
            states.add(state)
            units.add(paths.unit("private-servers"))
            marker = state / "owner"
            if marker.exists():
                assert marker.read_text() == name
            marker.write_text(name)
            assert paths.service_options() == ["--setenv=NSH_LAB_CONFIG", "--same-dir"]
    assert len(states) == len(units) == 2
    import run
    server = run.Server(temp, "seed")
    # Two complete frames can share one read. A third never reaches its newline.
    server.p = subprocess.Popen(
        [sys.executable, "-I", "-c", "import os;os.write(1,b'1\\n2\\n{');os.read(0,1)"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        assert server.read(2) == 1 and server.read(2) == 2
        start = time.monotonic()
        try:
            server.read(0.1)
        except TimeoutError:
            assert time.monotonic() - start < 2 and server.p.poll() is not None
        else:
            raise AssertionError("Partial JSON response was accepted")
    finally:
        if server.p.poll() is None:
            server.p.kill()
            server.p.wait()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        check(Path(folder).resolve())
    print("Server controls passed")
