"""Durable pointers for stable and experimental group browser entry points."""

from contextlib import contextmanager
import fcntl
import hashlib
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
from time import time_ns
from urllib.parse import urlsplit
import uuid

from compose import LabError, atomic_write, encoded, read_json


VIEWS = ("stable", "experimental")
READINESS_LIMIT = 1024 * 1024


def read_ready(response):
    raw = response.read(READINESS_LIMIT + 1)
    if len(raw) > READINESS_LIMIT:
        raise LabError("live view readiness exceeds 1 MiB")
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise LabError("invalid live view readiness")
    return value


class Views:
    def __init__(self, root):
        self.root = Path(root)

    @contextmanager
    def transaction(self):
        with (self.root / "views.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            path = self.root / "views.json"
            state = read_json(path) if path.exists() else {}
            yield state
            atomic_write(path, encoded(state))

    def prepare(self, view, run, candidate):
        self.validate(view, run, candidate)
        ticket = uuid.uuid4().hex
        with self.transaction() as state:
            state.setdefault(view, {})["desired"] = {"ticket": ticket, "run": run, "candidate": candidate}
        return ticket

    def publish(self, view, ticket, proof):
        """Use a readiness receipt from the live adapter, never from a browser request."""
        run, candidate = proof["run"], proof["candidate"]
        self.validate(view, run, candidate)
        address = proof["address"]
        parsed = urlsplit(address)
        # Ports alone do not isolate cookies. Each generation has its own host.
        if (not re.fullmatch("[a-f0-9]{32}", ticket) or proof["ready"] is not True or parsed.scheme != "http"
                or parsed.hostname != f"nsh-{ticket}.localhost" or not parsed.port
                or parsed.username is not None or parsed.password is not None
                or parsed.fragment):
            raise LabError("live view did not provide a ready, isolated local origin")
        with self.transaction() as state:
            entry = state.get(view, {})
            if entry.get("desired") != {"ticket": ticket, "run": run, "candidate": candidate}:
                raise LabError("live view proof does not match the requested run and candidate")
            entry["current"] = {**entry["desired"], "address": address}
            if "socket" in proof:
                pinned = {key: proof[key] for key in ("socket", "generation", "version", "revision", "session")}
                pinned["upstream_port"] = proof.get("upstream_port")
                for key in ("origin", "bundleHash", "entryHash", "manifest"):
                    if key in proof:
                        pinned[key] = proof[key]
                entry.setdefault("origins", {})[ticket] = {**entry["current"], **pinned, "published_ns": time_ns()}
            return dict(entry["current"])

    def publish_live(self, view, ticket, receipt, readiness, address):
        """Require agreement between the live CLI and that socket's HTTP endpoint."""
        keys = ("candidate", "version", "revision", "generation", "session")
        if (not isinstance(readiness, dict) or receipt.get("ok") is not True or receipt.get("ready") is not True
                or readiness.get("ready") is not True or type(receipt.get("version")) is not int
                or receipt["version"] != 1 or type(receipt.get("revision")) is not int
                or receipt["revision"] < 0
                or any(key not in receipt or receipt[key] != readiness.get(key) for key in keys)
                or not all(isinstance(receipt.get(key), str) and receipt[key] for key in ("generation", "session", "socket"))
                or not Path(receipt["socket"]).is_absolute()):
            raise LabError("live CLI and socket readiness do not identify the same view")
        raw_run = Path(receipt["run"])
        if not raw_run.is_absolute() or raw_run.parent.name != "runs" or receipt.get("runId") != raw_run.name:
            raise LabError("live view must identify the absolute preview run")
        if "origin" in receipt or "origin" in readiness:
            if readiness.get("run") != receipt["runId"] or not self.matches_manifest(receipt, readiness):
                raise LabError("live CLI and socket disagree on origin or bundle manifest")
        elif readiness.get("run") != receipt["run"]:
            raise LabError("live CLI and socket disagree on the preview run")
        return self.publish(view, ticket, {**receipt, "run": raw_run.name, "address": address})

    @staticmethod
    def matches_manifest(receipt, readiness):
        keys = ("origin", "bundleHash", "entryHash", "manifest")
        if any(key not in receipt or receipt[key] != readiness.get(key) for key in keys):
            return False
        origin, manifest = receipt["origin"], receipt["manifest"]
        if not isinstance(origin, str) or not re.fullmatch(r"http://127\.0\.0\.1:[1-9][0-9]{0,4}", origin):
            return False
        if not isinstance(manifest, dict) or not isinstance(manifest.get("files"), dict):
            return False
        files = manifest["files"]
        entry = manifest.get("entry")
        if (not isinstance(entry, str) or files.get(entry) != receipt["entryHash"]
                or not {"index.html", "bootstrap.js"} <= files.keys()):
            return False
        if not all(isinstance(path, str) and path and not path.startswith("/")
                   and not {"", ".", ".."} & set(path.split("/")) for path in files):
            return False
        if not all(isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value)
                   for value in [receipt["bundleHash"], receipt["entryHash"], *files.values()]):
            return False
        manifest = {"entry": entry, "files": dict(sorted(files.items()))}
        payload = json.dumps({"candidate": receipt["candidate"], "manifest": manifest},
                             ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(payload).hexdigest() == receipt["bundleHash"]

    def attach(self, view, ticket, receipt, upstream_port, entry_port):
        if not all(type(port) is int and 0 < port < 65536 for port in (upstream_port, entry_port)):
            raise LabError("invalid local group view port")
        if receipt.get("origin", f"http://127.0.0.1:{upstream_port}") != f"http://127.0.0.1:{upstream_port}":
            raise LabError("live origin does not match the reserved forward")
        connection = HTTPConnection("127.0.0.1", upstream_port, timeout=5)
        try:
            connection.request("GET", "/__lab/ready")
            response = connection.getresponse()
            if response.status != 200:
                raise LabError("live socket is not ready")
            readiness = read_ready(response)
        finally:
            connection.close()
        path = receipt["path"]
        if not isinstance(path, str) or not path.startswith("/?session=") or any(c in path for c in "\r\n#"):
            raise LabError("invalid live view entry path")
        return self.publish_live(view, ticket, {**receipt, "upstream_port": upstream_port}, readiness,
                                 f"http://nsh-{ticket}.localhost:{entry_port}{path}")

    def origin(self, ticket):
        if not re.fullmatch("[a-f0-9]{32}", ticket):
            return None
        path = self.root / "views.json"
        state = read_json(path) if path.exists() else {}
        for view in VIEWS:
            value = state.get(view, {}).get("origins", {}).get(ticket)
            if value:
                return view, value
        return None

    def latest_origin(self, view, run, candidate):
        path = self.root / "views.json"
        state = read_json(path) if path.exists() else {}
        origins = state.get(view, {}).get("origins", {})
        matches = [value for value in origins.values() if value["run"] == run and value["candidate"] == candidate]
        return max(matches, key=lambda value: value.get("published_ns", 0), default=None)

    def retire(self, view, ticket):
        with self.transaction() as state:
            entry = state.get(view, {})
            # A dead origin keeps only a notification pointer, never its forward.
            origin = entry.get("origins", {}).get(ticket)
            if origin:
                if origin.get("upstream_port"):
                    origin["forward_port"] = origin["upstream_port"]
                origin["upstream_port"] = None
            if entry.get("current", {}).get("ticket") == ticket:
                entry.pop("current")

    def retry(self, view, ticket):
        with self.transaction() as state:
            entry = state.get(view, {})
            origin = entry.get("origins", {}).get(ticket)
            if origin is None:
                raise LabError("cannot reconnect an unknown origin")
            entry["desired"] = {key: origin[key] for key in ("ticket", "run", "candidate")}

    def retire_all(self):
        with self.transaction() as state:
            for view in VIEWS:
                entry = state.get(view, {})
                entry.pop("current", None)
                for origin in entry.get("origins", {}).values():
                    if origin.get("upstream_port"):
                        origin["forward_port"] = origin["upstream_port"]
                    origin["upstream_port"] = None

    def forward_port(self, view, run, candidate, lease, reserve):
        """Persist the reservation before the origin-binding RPC can reach BB."""
        binding = {"run": run, "candidate": candidate, "lease": lease}
        with self.transaction() as state:
            entry = state.setdefault(view, {})
            saved = entry.get("forward", {})
            if all(saved.get(key) == value for key, value in binding.items()) and "port" in saved:
                return reserve(saved["port"])
            port = reserve(0)
            entry["forward"] = {**binding, "port": port}
            return port

    def resolve(self, view):
        if view not in VIEWS:
            raise LabError("unknown group view")
        path = self.root / "views.json"
        state = read_json(path) if path.exists() else {}
        return state.get(view, {}).get("current")

    def redirect(self, view):
        current = self.resolve(view)
        headers = {"Cache-Control": "no-store"}
        if current is None:
            return 503, headers
        return 303, {**headers, "Location": current["address"]}

    def successor(self, view, ticket):
        """Tell an old origin where to navigate, without serving any new app data."""
        current = self.resolve(view)
        if current is None or current["ticket"] == ticket:
            return None
        return {"generation": current["ticket"], "address": current["address"]}

    @staticmethod
    def validate(view, run, candidate):
        if (view not in VIEWS or not re.fullmatch("[a-f0-9]{32}", run)
                or not re.fullmatch("[a-f0-9]{64}", candidate)):
            raise LabError("expected a group view, run ID and candidate SHA-256")


def entry_server(views, port, activity=None):
    """Serve only entry redirects. Live origins are provided by the local adapter."""
    client_script = (Path(__file__).parent / "group-view-client.js").read_bytes()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            expected = f"127.0.0.1:{self.server.server_port}"
            view = {"/stable": "stable", "/experimental": "experimental"}.get(self.path)
            if self.headers.get_all("Host") == [expected] and view is not None:
                code, headers = views.redirect(view)
                return self.reply(code, headers)
            self.proxy()

        def reply(self, code, headers, body=b""):
            self.send_response(code)
            for name, value in headers.items():
                self.send_header(name, value)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if body:
                self.wfile.write(body)

        def proxy(self):
            hosts = self.headers.get_all("Host") or []
            host = hosts[0] if len(hosts) == 1 else ""
            pattern = rf"nsh-([0-9a-f]{{32}})\.localhost:{self.server.server_port}"
            match = re.fullmatch(pattern, host)
            binding = views.origin(match[1]) if match else None
            origins = self.headers.get_all("Origin") or []
            if not binding or origins not in ([], [f"http://{host}"]) or not self.path.startswith("/") or self.path.startswith("//"):
                return self.reply(404, {"Cache-Control": "no-store"})
            view, target = binding
            if self.path == "/__lab/notify" and self.command == "GET":
                if (activity is not None and self.headers.get_all("Sec-Fetch-Site") == ["same-origin"]
                        and self.headers.get_all("X-NSH-View-Active") == ["1"]):
                    activity(match[1], target)
                successor = views.successor(view, match[1])
                return self.reply(200 if successor else 204, {"Cache-Control": "no-store", "Content-Type": "application/json"},
                                  encoded(successor) if successor else b"")
            if self.path == "/__lab/group-client.js" and self.command == "GET":
                return self.reply(200, {"Cache-Control": "no-store", "Content-Type": "text/javascript"}, client_script)
            if urlsplit(self.path).path.startswith("/__lab/"):
                return self.reply(404, {"Cache-Control": "no-store"})
            upstream = target.get("upstream_port")
            if not upstream or self.headers.get("Upgrade") or self.headers.get("Transfer-Encoding"):
                return self.reply(503, {"Cache-Control": "no-store"})
            manifest = target.get("manifest")
            asset_path = urlsplit(self.path).path
            asset = asset_path.lstrip("/") or "index.html"
            synthetic_api = re.match(r"^/(api|health|auth)(/|$)", asset_path)
            if manifest and not synthetic_api and (self.command != "GET" or asset not in manifest["files"]):
                return self.reply(404, {"Cache-Control": "no-store"})
            text_length = self.headers.get("Content-Length", "0")
            if not text_length.isdecimal() or int(text_length) > 8 * 1024 * 1024:
                return self.reply(413, {"Cache-Control": "no-store"})
            body = self.rfile.read(int(text_length))
            forward = {name: self.headers[name] for name in ("Content-Type", "Accept", "Last-Event-ID")
                       if name in self.headers}
            if origins:
                forward["Origin"] = f"http://127.0.0.1:{upstream}"
            connection = HTTPConnection("127.0.0.1", upstream, timeout=15)
            try:
                connection.request("GET", "/__lab/ready")
                readiness = connection.getresponse()
                proof = read_ready(readiness)
                if (readiness.status != 200 or not isinstance(proof, dict) or proof.get("ready") is not True
                        or any(proof.get(key) != target[key] for key in ("candidate", "generation", "session", "version"))
                        or ("manifest" in target and not views.matches_manifest(target, proof))
                        or (proof.get("run") != target["run"] if "origin" in target
                            else Path(proof.get("run", "")).name != target["run"])
                        or connection.sock is None):
                    connection.close()
                    return self.reply(502, {"Cache-Control": "no-store"})
                connection.auto_open = False
                connection.request(self.command, self.path, body, headers=forward)
                response = connection.getresponse()
            except (LabError, OSError, ValueError, TypeError, HTTPException):
                connection.close()
                return self.reply(502, {"Cache-Control": "no-store"})
            try:
                content_type = response.getheader("Content-Type", "application/octet-stream")
                headers = {"Content-Type": content_type, "Cache-Control": "no-store",
                           "Cross-Origin-Resource-Policy": "same-origin",
                           "Content-Security-Policy": "connect-src 'self' blob: data:; frame-ancestors 'none'; form-action 'self'"}
                location = response.getheader("Location")
                if location and location.startswith("/") and not location.startswith("//"):
                    headers["Location"] = location
                if manifest and not synthetic_api and response.status == 200:
                    key = manifest["files"][asset]
                    data = response.read(32 * 1024 * 1024 + 1)
                    if len(data) > 32 * 1024 * 1024 or hashlib.sha256(data).hexdigest() != key:
                        return self.reply(502, {"Cache-Control": "no-store"})
                    if asset == "index.html" and content_type.startswith("text/html"):
                        marker = (b'<meta name="nsh-group-view">' if b'id="lab-page" type="application/json"' in data
                                  else b'<script defer src="/__lab/group-client.js"></script>')
                        data = data.replace(b"</head>", marker + b"</head>", 1)
                    return self.reply(response.status, headers, data)
                if content_type.startswith("text/html"):
                    html = response.read(8 * 1024 * 1024 + 1)
                    if len(html) > 8 * 1024 * 1024:
                        return self.reply(502, {"Cache-Control": "no-store"})
                    html = html.replace(b"</head>", b'<script defer src="/__lab/group-client.js"></script></head>', 1)
                    return self.reply(response.status, headers, html)
                self.send_response(response.status)
                for name, value in headers.items():
                    self.send_header(name, value)
                self.send_header("Connection", "close")
                self.end_headers()
                try:
                    while data := response.read1(65536):
                        self.wfile.write(data)
                        self.wfile.flush()
                except (OSError, HTTPException):
                    # Closing the browser or losing the live stream ends this response.
                    return
            finally:
                connection.close()

        do_POST = do_PUT = do_PATCH = do_DELETE = proxy

        def log_message(self, *_):
            pass

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)
