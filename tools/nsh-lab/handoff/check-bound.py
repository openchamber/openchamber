"""Offline protocol controls using the deployed Python client and a Unix socket."""

import hashlib
import hmac
import importlib.util
import json
import os
from pathlib import Path
import socket
import tempfile
import threading
import time
from unittest.mock import patch

from bound_status import status

path = Path(__file__).resolve().parents[1] / "live/lease_client.py"
spec = importlib.util.spec_from_file_location("lease_client", path)
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)


def exercise(mode):
    with tempfile.TemporaryDirectory(dir="/tmp", prefix="nsh-bound-") as name:
        root = Path(name)
        endpoint = str(root / "socket")
        source = root / "source"
        expected = dict(socket=endpoint, pid=os.getpid(), started="1", revision=2, owner="owner",
                        host="host", leaseId="lease", run=name, candidate="candidate")
        marker = {**expected, "source": str(source)}
        if mode == "foreign-marker":
            marker["owner"] = "foreign"
        (root / "live.json").write_text(json.dumps(marker))
        requests = []
        versions = [{"version": 1, "revision": 1 if mode == "stale" else 2, "state": {"selection": [3, 12, "backward"]}}]
        with socket.socket(socket.AF_UNIX) as listener:
            listener.bind(endpoint)
            listener.listen()
            listener.settimeout(.25)

            def server():
                try:
                    conn, _ = listener.accept()
                except socket.timeout:
                    return
                with conn, conn.makefile("rb") as stream:
                    line = stream.readline()
                    if not line:
                        return
                    hello = json.loads(line)
                    if mode == "timeout":
                        conn.sendall(b'{"proof":')
                        time.sleep(.15)
                        return

                    def proof(role):
                        data = ["work-lease-v1", role, hello["challenge"], *[hello[k] for k in client.PUBLIC]]
                        return hmac.new(b"owner", json.dumps(data, separators=(",", ":")).encode(),
                                        hashlib.sha256).hexdigest()

                    conn.sendall(json.dumps({"proof": "wrong" if mode == "bad-hmac" else proof("server")}).encode() + b"\n")
                    line = stream.readline()
                    if line:
                        requests.append(json.loads(line))
                        assert requests[-1] == {"command": "status", "proof": proof("client")}
                        assert hello["revision"] == 2
                        conn.sendall(json.dumps({"ok": True, "versions": versions}).encode() + b"\n")

            thread = threading.Thread(target=server)
            thread.start()
            wire = client.bound_exchange
            peer_pid = os.getpid() + int(mode == "foreign-peer")
            try:
                with patch.object(client, "bound_exchange", side_effect=lambda *args: wire(
                        *args, peer=lambda _: (peer_pid, os.getuid(), "1"))):
                    deadline = time.monotonic() + (.05 if mode == "timeout" else .2)
                    try:
                        assert status(client, expected, source, 2, deadline) == versions
                    except (ValueError, TimeoutError, socket.timeout):
                        assert mode != "ok"
                    else:
                        assert mode == "ok"
            finally:
                thread.join(timeout=1)
            assert not thread.is_alive()
            assert len(requests) == int(mode in ("ok", "stale"))


for mode in ("ok", "foreign-marker", "foreign-peer", "bad-hmac", "stale", "timeout"):
    exercise(mode)
print("same status payload; foreign marker/peer, bad HMAC, stale revision and partial-frame timeout refused")
