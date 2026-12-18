"""Read status using the deployed bound lease protocol without spawning a client."""

from pathlib import Path
import socket
import time


class DeadlineSocket:
    def __init__(self, client, deadline):
        self.client = client
        self.deadline = deadline
        self.buffer = b""

    def check(self):
        remaining = self.deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("bound status deadline expired")
        self.client.settimeout(remaining)

    def connect(self, path):
        self.check()
        self.client.connect(path)

    def getsockopt(self, *args):
        self.check()
        return self.client.getsockopt(*args)

    def sendall(self, data):
        self.check()
        self.client.sendall(data)

    def makefile(self, mode):
        assert mode == "rb"
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def readline(self):
        while b"\n" not in self.buffer:
            self.check()
            chunk = self.client.recv(65536)
            if not chunk:
                raise ValueError("incomplete bound status response")
            self.buffer += chunk
            if len(self.buffer) > 1024 * 1024:
                raise ValueError("bound status response too large")
        line, self.buffer = self.buffer.split(b"\n", 1)
        return line


def status(lease_client, original, source, revision, deadline):
    expected = {**original, "revision": revision}
    run = Path(original["run"])
    with socket.socket(socket.AF_UNIX) as sock:
        client = DeadlineSocket(sock, deadline)
        client.check()
        marker = lease_client.checked_binding(run / "live.json", expected, source=source, run=run,
                                               candidate=original["candidate"], owner=original["owner"])
        client.check()
        result = lease_client.bound_exchange(client, marker, {"command": "status"})
        client.check()
    if result.get("ok") is not True:
        raise ValueError("bound status refused")
    versions = result.get("versions")
    if not isinstance(versions, list) or len(versions) != 1 or versions[0].get("revision") != revision:
        raise ValueError("bound status revision differs from the expected revision")
    return versions
