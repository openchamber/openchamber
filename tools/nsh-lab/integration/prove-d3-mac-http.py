"""Check the actual BB Unix socket over one private SSH forward, without a browser."""

import hashlib
from http.client import HTTPConnection, HTTPException
import json
from pathlib import Path
import re
import subprocess
import sys
from time import monotonic, sleep
from urllib.parse import urlsplit

from bridge import BB, SSH
from group_live import stop
from group_views import Views, read_ready


def main(receipt, output):
    assert sys.platform == "darwin"
    origin = urlsplit(receipt["origin"])
    assert origin.scheme == "http" and origin.hostname == "127.0.0.1" and origin.port
    assert re.fullmatch(r"/[a-zA-Z0-9_./-]+\.sock", receipt["socket"])
    argv = [*SSH, "-N", "-o", "ExitOnForwardFailure=yes",
            "-L", f'{origin.netloc}:{receipt["socket"]}', BB]

    def get(path, origin_header=None):
        connection = HTTPConnection(origin.hostname, origin.port, timeout=5)
        try:
            headers = {"Origin": origin_header} if origin_header else {}
            connection.request("GET", path, headers=headers)
            response = connection.getresponse()
            return response.status, read_ready(response) if path=="/__lab/ready" else response.read(1048577)
        finally:
            connection.close()

    def wait_ready(process):
        deadline = monotonic()+15
        while process.poll() is None and monotonic()<deadline:
            try:
                return get("/__lab/ready")
            except (ConnectionRefusedError, HTTPException):
                sleep(.1)
        raise RuntimeError("SSH forward did not become ready")

    process = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    try:
        status, ready = wait_ready(process)
        assert status==200 and ready["ready"] is True and ready["run"]==receipt["runId"]
        for key in ("candidate", "generation", "session", "version", "origin"):
            assert ready[key]==receipt[key]
        assert Views.matches_manifest(receipt, ready)
        digests = {}
        for name, path in (("index.html", receipt["path"]), ("bootstrap.js", "/bootstrap.js")):
            code, body = get(path, receipt["origin"])
            digest = hashlib.sha256(body).hexdigest()
            assert code==200 and digest==ready["manifest"]["files"][name]
            digests[name] = digest
        wrong_code, _ = get(receipt["path"], "http://127.0.0.1:1")
        assert wrong_code==403
        stop(process)
        try:
            get("/__lab/ready")
        except ConnectionRefusedError:
            pass
        else:
            raise RuntimeError("the closed SSH forward still answered")
        process = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        code, reopened = wait_ready(process)
        assert code == 200 and reopened == ready
        output.write_text(json.dumps({"run": ready["run"], "candidate": ready["candidate"],
                                      "bundle": ready["bundleHash"], "bytes_verified": digests,
                                      "foreign_origin_status": wrong_code, "browser_started": False,
                                      "same_port_and_generation_after_ssh_reconnect": True}, indent=2)+"\n")
    finally:
        stop(process)


if __name__ == "__main__":
    main(json.loads(sys.argv[1])["mac_http_receipt"], Path(sys.argv[2]))
