"""Expected-lease handshake for work mutations and screenshots."""

import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import socket
import stat
import struct


FIELDS = ("leaseId", "host", "owner", "run", "candidate", "socket")
PUBLIC = ("leaseId", "host", "run", "candidate", "socket", "revision")


def credentials(client):
    pid, uid, _ = struct.unpack("3i", client.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
    started = (Path("/proc") / str(pid) / "stat").read_text().rsplit(")", 1)[1].split()[19]
    return pid, uid, started


def checked_binding(path, expected, *, source, run, candidate, owner):
    if (any(not isinstance(expected.get(key), str) or not expected[key] for key in FIELDS)
            or type(expected.get("pid")) is not int or type(expected.get("revision")) is not int
            or not isinstance(expected.get("started"), str) or expected["revision"] < 0
            or (expected["run"], expected["candidate"], expected["owner"]) != (str(run), candidate, owner)
            or not Path(expected["socket"]).is_absolute()):
        raise ValueError("invalid expected live lease")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
            raise ValueError("live marker is not a regular file")
        raw = stream.read(4097)
    if len(raw) > 4096:
        raise ValueError("live marker is too large")
    marker = json.loads(raw)
    if not isinstance(marker, dict) or marker.get("source") != str(source) or any(
            marker.get(key) != expected[key] for key in FIELDS):
        raise ValueError("live marker does not match the expected lease")
    return {key: expected[key] for key in (*FIELDS, "pid", "started", "revision")}


def socket_identity(endpoint):
    info = Path(endpoint).lstat()
    if not stat.S_ISSOCK(info.st_mode) or info.st_uid != os.getuid():
        raise ValueError("invalid live socket")
    return info.st_dev, info.st_ino


def bound_exchange(client, expected, request, *, peer=credentials):
    endpoint = expected["socket"]
    inode = socket_identity(endpoint)
    client.connect(endpoint)
    if socket_identity(endpoint) != inode or peer(client) != (expected["pid"], os.getuid(), expected["started"]):
        raise ValueError("live socket no longer belongs to the expected executor")
    identity = {key: expected[key] for key in PUBLIC}
    identity["challenge"] = secrets.token_hex(32)

    def mac(role):
        message = json.dumps(["work-lease-v1", role, identity["challenge"], *[identity[key] for key in PUBLIC]],
                             ensure_ascii=False, separators=(",", ":")).encode()
        return hmac.new(expected["owner"].encode(), message, hashlib.sha256).hexdigest()

    with client.makefile("rb") as stream:
        client.sendall(json.dumps(identity).encode() + b"\n")
        response = json.loads(stream.readline() or b"{}")
        if not hmac.compare_digest(response.get("proof", ""), mac("server")):
            raise ValueError("invalid expected-lease handshake")
        client.sendall(json.dumps({**request, "proof": mac("client")}).encode() + b"\n")
        return json.loads(stream.readline())
