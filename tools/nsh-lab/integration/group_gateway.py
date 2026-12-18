"""Follow BB group readiness through private forwards owned by the gateway."""

import fcntl
import json
from http.client import HTTPConnection, HTTPException
from pathlib import Path
import re
import socket
import subprocess
import sys
import threading
from time import monotonic

from bridge import SSH
from machine import setting
from compose import LabError
from group_live import stop
from group_views import VIEWS, Views, read_ready


class Follow:
    def __init__(self, root, key, port):
        self.views = Views(root)
        self.key = key
        self.port = port
        self.tunnels = {}
        self.activity_lock = threading.Lock()
        self.active_tabs = {}
        self.last_touch = {}
        self.leases = {}
        self.unreachable = {}
        self.ended = threading.Event()
        self.finished = threading.Event()
        self.started = threading.Event()

    def __enter__(self):
        self.lock = (self.views.root / "gateway.lock").open("a")
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.views.retire_all()
        except BaseException:
            self.lock.close()
            raise
        return self

    def __exit__(self, *_):
        self.ended.set()
        try:
            if self.started.is_set():
                self.finished.wait()
            self.views.retire_all()
        finally:
            try:
                for process in list(self.tunnels.values()):
                    stop(process)
            finally:
                self.lock.close()

    def run(self):
        from front import bb_command

        self.started.set()
        try:
            while not self.ended.is_set():
                self.touch_active(bb_command)
                self.reap_old()
                try:
                    result = subprocess.run(bb_command("group-status", self.key), capture_output=True, check=True, timeout=8)
                    status = json.loads(result.stdout)
                    if not isinstance(status, dict) or not isinstance(status.get("live"), dict):
                        raise LabError("invalid group status response")
                    for view, receipt in status["live"].items():
                        if self.ended.is_set():
                            break
                        if view in VIEWS:
                            try:
                                validate_view(receipt)
                                self.follow(view, receipt)
                            except (LabError, OSError, ValueError, KeyError, HTTPException, subprocess.SubprocessError) as error:
                                print(f"group gateway {view}: {error}", file=sys.stderr)
                except (LabError, OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
                    print(f"group gateway: {error}", file=sys.stderr)
                self.ended.wait(2)
        finally:
            self.finished.set()

    def follow(self, view, receipt):
        from front import bb_command

        current = self.views.resolve(view)
        if current:
            ticket = current["ticket"]
            process = self.tunnels.get(ticket)
            binding = self.views.origin(ticket)
            if binding and process and process.poll() is None:
                if receipt.get("explicit_origin"):
                    if self.leases.get(ticket) == receipt["lease"]:
                        return
                elif binding[1]["generation"] == receipt["generation"]:
                    return
        run = Path(receipt["run"])
        candidate = receipt["candidate"]
        lease = receipt.get("lease")
        old = self.views.latest_origin(view, run.name, receipt["candidate"])
        preferred = (old.get("upstream_port") or old.get("forward_port")) if old else None
        with socket.socket() as reserve:
            if receipt.get("explicit_origin"):
                def bind(port):
                    reserve.bind(("127.0.0.1", port))
                    return reserve.getsockname()[1]

                upstream = self.views.forward_port(view, run.name, receipt["candidate"], lease, bind)
                command = bb_command("group-view", self.key, view, run.name, receipt["candidate"],
                                     f"http://127.0.0.1:{upstream}")
                result = subprocess.run(command, capture_output=True, check=True, timeout=15)
                receipt = json.loads(result.stdout)
                validate_view(receipt)
                if (receipt["run"] != str(run) or receipt["candidate"] != candidate
                        or receipt.get("origin") != f"http://127.0.0.1:{upstream}"):
                    raise LabError("live view returned a different run, candidate, or origin")
            else:
                reserve.bind(("127.0.0.1", preferred or 0))
                upstream = reserve.getsockname()[1]
        if old and old["generation"] == receipt["generation"] and old["session"] == receipt["session"]:
            ticket = old["ticket"]
            self.views.retry(view, ticket)
        else:
            ticket = self.views.prepare(view, run.name, receipt["candidate"])
        remote = receipt["socket"]
        if not isinstance(remote, str) or not re.fullmatch(r"/[a-zA-Z0-9_./-]+\.sock", remote):
            raise LabError("live returned an invalid private socket path")
        command = [*SSH, "-N",
                   "-o", "ExitOnForwardFailure=yes", "-L", f"127.0.0.1:{upstream}:{remote}", setting("bb","ssh")]
        process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        try:
            until = monotonic() + 12
            while process.poll() is None and monotonic() < until and not self.ended.is_set():
                try:
                    self.views.attach(view, ticket, receipt, upstream, self.port)
                    self.tunnels[ticket] = process
                    self.leases[ticket] = lease
                    return
                except ConnectionRefusedError:
                    self.ended.wait(.2)
            raise LabError("private live forward did not become ready")
        finally:
            if self.tunnels.get(ticket) is not process:
                stop(process)

    def reap_old(self):
        for ticket, process in list(self.tunnels.items()):
            binding = self.views.origin(ticket)
            if binding is None:
                stop(process)
                self.tunnels.pop(ticket)
                continue
            view, target = binding
            current = self.views.resolve(view)
            if process.poll() is None and self.reachable(target):
                self.unreachable.pop(ticket, None)
                continue
            now = monotonic()
            if process.poll() is None and now - self.unreachable.setdefault(ticket, now) < 15:
                continue
            stop(process)
            self.tunnels.pop(ticket)
            self.leases.pop(ticket, None)
            self.unreachable.pop(ticket, None)
            self.last_touch.pop(ticket, None)
            self.views.retire(view, ticket)

    @staticmethod
    def reachable(target):
        if not target.get("upstream_port"):
            return False
        connection = HTTPConnection("127.0.0.1", target["upstream_port"], timeout=1)
        try:
            connection.request("GET", "/__lab/ready")
            response = connection.getresponse()
            proof = read_ready(response)
            return (response.status == 200 and proof.get("ready") is True
                    and proof.get("generation") == target["generation"])
        except (LabError, OSError, ValueError, AttributeError, HTTPException):
            return False
        finally:
            connection.close()

    def activity(self, ticket, target):
        if "origin" in target:
            with self.activity_lock:
                self.active_tabs[ticket] = (monotonic(), target)

    def touch_active(self, bb_command):
        with self.activity_lock:
            signals = self.active_tabs
            self.active_tabs = {}
        for ticket, (observed, view) in signals.items():
            now = monotonic()
            if now - observed > 5 or now - self.last_touch.get(ticket, -30) < 5:
                continue
            binding = self.views.origin(ticket)
            if binding is None or binding[1] != view:
                continue
            self.last_touch[ticket] = now
            try:
                subprocess.run(bb_command("group-touch", self.key, binding[0], view["run"], view["candidate"],
                                          view["origin"], view["generation"]), capture_output=True,
                               check=True, timeout=8)
            except (OSError, subprocess.SubprocessError) as error:
                print(f"group view activity: {error}", file=sys.stderr)


def validate_view(receipt):
    if not isinstance(receipt, dict):
        raise LabError("invalid live view record")
    run, candidate = receipt.get("run"), receipt.get("candidate")
    if not isinstance(run, str) or not isinstance(candidate, str):
        raise LabError("invalid live view run or candidate")
    path = Path(run)
    if (not path.is_absolute() or path.parent.name != "runs" or receipt.get("runId") != path.name
            or not re.fullmatch("[0-9a-f]{32}", path.name) or not re.fullmatch("[0-9a-f]{64}", candidate)):
        raise LabError("invalid live view run or candidate")
    if "explicit_origin" in receipt:
        if (receipt["explicit_origin"] is not True
                or not isinstance(receipt.get("lease"), str) or not receipt["lease"]):
            raise LabError("invalid live view lease")
        return
    if (receipt.get("ok") is not True or receipt.get("ready") is not True
            or type(receipt.get("version")) is not int or receipt["version"] != 1
            or type(receipt.get("revision")) is not int or receipt["revision"] < 0
            or any(not isinstance(receipt.get(key), str) or not receipt[key]
                   for key in ("generation", "session", "socket", "path"))
            or not re.fullmatch(r"/[a-zA-Z0-9_./-]+\.sock", receipt["socket"])
            or not re.fullmatch(r"[a-zA-Z0-9_-]+", receipt["session"])
            or receipt["path"] != "/?session=" + receipt["session"]):
        raise LabError("invalid ready live view record")
    if "origin" in receipt and not Views.matches_manifest(receipt, receipt):
        raise LabError("invalid live view origin or manifest")
