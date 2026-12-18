"""Real Unix sockets, including a replacement with the same owner and revision."""

import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
sys.path[:0] = [str(here.parent / area) for area in ("integration", "live")]
from lease_client import bound_exchange, checked_binding, credentials
import work
from unittest.mock import patch


node_code = """
import net from 'node:net';
import {pathToFileURL} from 'node:url';
const [modulePath,raw]=process.argv.slice(1);
const {workLeaseProof}=await import(pathToFileURL(modulePath));
const lease=JSON.parse(raw);
const server=net.createServer(socket=>{
  socket.setEncoding('utf8');
  let buffer='', handshake=false, expected;
  socket.on('data',data=>{
    buffer+=data;
    const newline=buffer.indexOf('\\n');
    if(newline<0)return;
    const message=JSON.parse(buffer.slice(0,newline));
    buffer=buffer.slice(newline+1);
    if(!handshake){
      const proof=workLeaseProof(lease,message);
      if(!proof){socket.end();return}
      expected=proof('client');
      handshake=true;
      socket.write(JSON.stringify({proof:proof('server')})+'\\n');
    }else{
      if(message.proof!==expected){socket.end();return}
      console.log(message.command);
      socket.end(JSON.stringify({ok:true})+'\\n');
    }
  });
});
server.listen(lease.socket,()=>console.log('READY'));
"""


def serve(lease):
    child = subprocess.Popen(["node", "--input-type=module", "-e", node_code, here.parent / "live/lease-wire.mjs",
                              json.dumps(lease)], stdout=subprocess.PIPE, text=True)
    assert child.stdout.readline().strip() == "READY"
    return child


with tempfile.TemporaryDirectory(prefix="lw-", dir="/tmp") as directory:
    root = Path(directory).resolve()
    marker = root / "live.json"
    pending = root / "pending-edit.json"
    pending.write_text('{"id":"original","base_revision":3,"digest":"draft"}')
    endpoint = root / "s"
    original = {"leaseId": "old-lease", "host": "same-host", "owner": "same-owner", "run": str(root),
                "candidate": "same-candidate", "revision": 3, "socket": str(endpoint), "pid": 11,
                "started": "22", "source": str(root / "source")}
    linux = sys.platform == "linux"
    for command in ("edit", "shot"):
        server = serve(original)
        try:
            if linux:
                original.update(pid=server.pid, started=(Path("/proc") / str(server.pid) / "stat").read_text()
                                .rsplit(")", 1)[1].split()[19])
            marker.write_text(json.dumps(original))
            verified = checked_binding(marker, original, source=original["source"], run=root,
                                       candidate=original["candidate"], owner=original["owner"])
            with socket.socket(socket.AF_UNIX) as client:
                client.settimeout(2)
                peer = credentials if linux else lambda _: (11, os.getuid(), "22")
                assert bound_exchange(client, verified, {"command": command}, peer=peer)["ok"]
            assert server.stdout.readline().strip() == command
        finally:
            server.terminate()
            server.wait(timeout=3)
            endpoint.unlink(missing_ok=True)
        replacement = {**original, "leaseId": "new-lease"}
        marker.write_text(json.dumps(replacement))
        server = serve(replacement)
        try:
            if linux:
                with socket.socket(socket.AF_UNIX) as client:
                    client.settimeout(2)
                    try:
                        bound_exchange(client, verified, {"command": command})
                    except (OSError, ValueError):
                        pass
                    else:
                        raise AssertionError("replacement peer identity was accepted")
            with socket.socket(socket.AF_UNIX) as client:
                client.settimeout(2)
                try:
                    bound_exchange(client, verified, {"command": command},
                                   peer=lambda _: (verified["pid"], os.getuid(), verified["started"]))
                except ValueError as error:
                    assert "handshake" in str(error)
                else:
                    raise AssertionError("replacement accepted a work command")
        finally:
            server.terminate()
            remaining, _ = server.communicate(timeout=3)
            assert remaining == ""
            endpoint.unlink(missing_ok=True)
        assert json.loads(pending.read_text()) == {"id": "original", "base_revision": 3, "digest": "draft"}

    # Production reconciliation must retain the journal when no matching
    # durable receipt has been published by the expected lease.
    state = {"accepted": "prior", "committed_request": "prior-id"}
    with patch.object(work, "request_status", return_value={"status": "unknown", "requestId": "original"}), \
            patch.object(work, "save_edit", side_effect=AssertionError("unexpected save")):
        saved, outcome = work.reconcile(None, "owner", state, root / "state", pending)
        assert saved["id"] == "original" and outcome["status"] == "unknown" and pending.is_file()

print(json.dumps({"real_unix_sockets": True, "same_path_owner_host_revision_swap_refused": ["edit", "shot"],
                  "replacement_received_no_command": True, "pending_unchanged": True,
                  "linux_peer_credentials_verified": linux, "same_peer_hmac_control_injected": True}))
