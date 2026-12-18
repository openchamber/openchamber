"""Use the two verified group candidates in a private Linux Chromium profile."""

from contextlib import ExitStack
import json
import os
from pathlib import Path
import select
import socket
import socketserver
import subprocess
import sys
import tempfile
from threading import Thread
from time import monotonic, sleep
from urllib.parse import urlsplit

from compose import LAB
from machine import setting
from group_live import stop
from group_views import Views, entry_server
from http.client import HTTPConnection


EVIDENCE = os.environ["NSH_BROWSER_EVIDENCE"]
RUNS = json.loads(os.environ["NSH_BROWSER_RUNS"])
REMOTE = r"""
import json,os,shutil,subprocess,sys,time
from pathlib import Path
root=Path(sys.argv[3])
d2=Path(os.environ['NSH_PRIVATE_LAB'])
evidence=Path(os.environ.get('NSH_BROWSER_EVIDENCE',root/sys.argv[1]))
sys.path.insert(0,str(root/'integration'))
from compose import remove_tree
sys.path.insert(0,str(d2/'live'))
from shared import fingerprint
assert fingerprint(d2/'live')==os.environ['NSH_PRIVATE_IDENTITY']
host_status=subprocess.check_output([d2/'lab','live','host-status'],text=True).strip()
if host_status!='No live host.':
 assert os.environ.get('NSH_BROWSER_OWNS_HOST','1')=='0'
 host_state=json.loads(host_status)
 assert host_state['leases']==0 and host_state['versions']==0,host_state
spec=json.loads(sys.argv[2]); children={}; created=[]
def prefix(run):
 group=os.environ['NSH_BROWSER_GROUP']
 return [d2/'lab','live','--from-run',root/'integration/groups'/group/'store/runs'/run]
def request(label,origin):
 command=prefix(spec[label]);run=command[-1];candidate=json.loads((run/'result.json').read_bytes())['candidate']
 if label not in children or children[label].poll() is not None:
  with (evidence/(label+'-d3.log')).open('ab') as log:
   # Keep the original candidate available for the post-failure browser controls.
   idle='45' if label=='experimental' else '240'
   children[label]=subprocess.Popen([*command,'serve','--shared','--lazy','--scenario',d2/'live/sidebar.json','--idle-seconds',idle],stdout=log,stderr=subprocess.STDOUT)
 until=time.monotonic()+125
 while time.monotonic()<until and children[label].poll() is None:
  response=subprocess.run([*command,'view','--version','1','--candidate',candidate,'--origin',origin],capture_output=True,timeout=130)
  if response.returncode==0:return json.loads(response.stdout)
  time.sleep(.3)
 raise RuntimeError(f'{label} view failed: {response.stderr.decode() if "response" in locals() else "serve exited"}')
try:
 for relative in ('integration/sealed-base-manifest.json','integration/sealed-base-index.json'):
  p=d2/relative
  if p.exists(): continue
  assert not p.is_symlink()
  created.append(p)
  if (root/relative).is_dir(): shutil.copytree(root/relative,p,symlinks=True)
  else: shutil.copy2(root/relative,p)
 print(json.dumps({"setup":True}),flush=True)
 for line in sys.stdin:
  try:
   action,label,*args=json.loads(line); run=spec[label]
   if action=='view': answer=request(label,*args)
   else:
    origin,generation,candidate=args
    p=subprocess.run([*prefix(run),'touch','--version','1','--origin',origin,'--generation',generation,'--candidate',candidate],capture_output=True,timeout=12,check=True)
    answer=json.loads(p.stdout)
   print(json.dumps(answer),flush=True)
  except Exception as error:
   print(json.dumps({'error':str(error)}),flush=True)
finally:
 for label,child in children.items():
  if child.poll() is None:
   try: subprocess.run([*prefix(spec[label]),'dispose'],capture_output=True,timeout=12)
   except subprocess.TimeoutExpired:pass
   if child.poll() is None:
    child.terminate()
    child.wait(timeout=12)
 try:
  if os.environ.get('NSH_BROWSER_OWNS_HOST','1')=='1':
   until=time.monotonic()+12
   while time.monotonic()<until:
    stopped=subprocess.run([d2/'lab','live','stop-host'],capture_output=True,timeout=12)
    if not stopped.returncode:break
    time.sleep(.2)
 finally:
  for path in reversed(created): remove_tree(path) if path.is_dir() else path.unlink(missing_ok=True)
"""


class LocalForward(socketserver.ThreadingTCPServer):
    """Loopback-only Unix socket bridge for the Linux browser proof."""
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, port, unix):
        class Relay(socketserver.BaseRequestHandler):
            def handle(self):
                try:
                    with socket.socket(socket.AF_UNIX) as target:
                        target.settimeout(10)
                        target.connect(unix)
                        sockets = [self.request, target]
                        while not self.server.closing:
                            ready, _, _ = select.select(sockets, [], [], .25)
                            for peer in ready:
                                data = peer.recv(65536)
                                if not data:
                                    return
                                (target if peer is self.request else self.request).sendall(data)
                except OSError:
                    return
        super().__init__(("127.0.0.1", port), Relay)
        self.closing = False
        self.thread = Thread(target=self.serve_forever)
        self.thread.start()

    def close(self):
        if not self.closing:
            self.closing = True
            self.shutdown()
            self.thread.join()
            self.server_close()


def main(output):
    if sys.platform != "linux" or Path(setting("local", "root")) != LAB:
        raise RuntimeError("the browser proof runs on BB only")
    # Chromium creates a Unix singleton socket inside its profile.
    with tempfile.TemporaryDirectory(prefix="nsh-d3-browser-", dir="/tmp") as temp, ExitStack() as cleanup:
        root = Path(temp)
        cli = subprocess.Popen([sys.executable, "-c", REMOTE, EVIDENCE, json.dumps(RUNS), str(LAB)], text=True,
                               stdin=subprocess.PIPE, stdout=subprocess.PIPE)

        def close_cli():
            cli.stdin.close()
            try:
                cli.wait(timeout=60)
            except subprocess.TimeoutExpired:
                stop(cli)

        cleanup.callback(close_cli)

        def receive(timeout):
            assert select.select([cli.stdout], [], [], timeout)[0], "BB response timed out"
            result = json.loads(cli.stdout.readline())
            assert "error" not in result, result
            return result

        def call(*args, timeout=150):
            cli.stdin.write(json.dumps(args) + "\n")
            cli.stdin.flush()
            return receive(timeout)

        assert receive(90)["setup"]
        views = Views(root)
        signals = {}
        server = entry_server(views, 0, lambda ticket, target: signals.__setitem__(ticket, (monotonic(), target)))
        probes = []
        gateway_log = output.with_suffix(".gateway.jsonl")
        tracked = {"/view-binding.json", "/api/event", "/api/openchamber/events"}
        request_get = server.RequestHandlerClass.do_GET
        send_response = server.RequestHandlerClass.send_response
        def record_status(handler, code, message=None):
            path = urlsplit(handler.path).path
            if path in tracked:
                with gateway_log.open("a") as log:
                    log.write(json.dumps({"at": __import__("time").time(), "path": handler.path, "status": code,
                                          "host": handler.headers.get("Host"),
                                          "fetchDestination": handler.headers.get("Sec-Fetch-Dest"),
                                          "accept": handler.headers.get("Accept")}) + "\n")
            return send_response(handler, code, message)
        def record_probe(handler):
            if handler.path == "/view-binding.json":
                probes.append((monotonic(), handler.headers.get("Host")))
            return request_get(handler)
        server.RequestHandlerClass.do_GET = record_probe
        server.RequestHandlerClass.send_response = record_status
        thread = Thread(target=server.serve_forever)
        thread.start()
        cleanup.callback(server.server_close)
        cleanup.callback(thread.join)
        cleanup.callback(server.shutdown)
        port = server.server_port
        locations = {}

        def attach(view, label, previous=None):
            if previous:
                receipt, upstream, ticket, old = previous
                old.close()
                views.retry(view, ticket)
            else:
                with socket.socket() as reserve:
                    reserve.bind(("127.0.0.1", 0))
                    upstream = reserve.getsockname()[1]
                    receipt = call("view", label, f"http://127.0.0.1:{upstream}")
                ticket = views.prepare(view, receipt["runId"], receipt["candidate"])
            forward = LocalForward(upstream, receipt["socket"])
            cleanup.callback(forward.close)
            locations[view] = views.attach(view, ticket, receipt, upstream, port)
            return receipt, upstream, ticket, forward

        experimental = attach("experimental", "experimental")
        first = attach("stable", "first")
        print(json.dumps({"mac_http_receipt": first[0]}), flush=True)
        def entry(path):
            connection = HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                connection.request("GET", path)
                response = connection.getresponse()
                assert response.status == 303
                return response.getheader("Location")
            finally:
                connection.close()
        def html(address):
            origin = urlsplit(address)
            connection = HTTPConnection("127.0.0.1", port, timeout=15)
            try:
                connection.request("GET", origin.path + "?" + origin.query, headers={"Host": origin.netloc})
                response = connection.getresponse()
                body = response.read()
                assert response.status == 200 and (b"/__lab/group-client.js" in body or b"nsh-group-view" in body)
            finally:
                connection.close()
        assert entry("/experimental") == locations["experimental"]["address"]
        assert entry("/stable") == locations["stable"]["address"]
        html(entry("/experimental"))
        tools = Path(setting("local", "proof"))/"tools"
        standard = os.environ.get("NSH_TEST_STANDARD_BROWSER") == "1"
        browser_flags = [] if standard else ["--disable-background-timer-throttling",
                                              "--disable-renderer-backgrounding",
                                              "--disable-backgrounding-occluded-windows"]
        chrome = subprocess.Popen([tools/"opt/google/chrome/chrome", "--no-sandbox", "--disable-dev-shm-usage",
                                   "--headless", "--disable-features=MacAppCodeSignClone", "--no-first-run",
                                   *browser_flags, "--remote-debugging-port=0",
                                   f'--user-data-dir={root/"chrome"}', "about:blank"],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cleanup.callback(stop, chrome)
        active = root/"chrome/DevToolsActivePort"
        deadline = monotonic()+20
        while not active.is_file() and monotonic()<deadline:
            sleep(.1)
        cdp = "http://127.0.0.1:" + active.read_text().splitlines()[0]
        gate = root/"switch"
        browser = subprocess.Popen([tools/"usr/bin/node", Path(__file__).with_name("prove-group-tabs.cjs"), cdp,
                                    f"http://127.0.0.1:{port}", gate, output,
                                    "--three-control" if os.environ.get("NSH_THREE_TAB_CONTROL") == "1" else "--two",
                                    "standard" if standard else "unthrottled",
                                    first[0]["origin"] + first[0]["path"]])
        cleanup.callback(stop, browser)
        until = monotonic()+220
        while not gate.exists() and browser.poll() is None and monotonic()<until:
            if gate.with_suffix(".disconnect").exists() and not gate.with_suffix(".restored").exists():
                first[3].close()
                sleep(12)
                first = attach("stable", "first", first)
                gate.with_suffix(".restored").touch()
            sleep(.1)
        assert gate.exists(), "browser did not enter a private draft"
        first[3].close()
        sleep(.25)
        reconnected = attach("stable", "first", first)
        assert reconnected[2] == first[2]
        touched = []
        prior_touch = float("-inf")
        heartbeat_deadline = monotonic()+12
        while len(touched) < 2 and monotonic() < heartbeat_deadline and browser.poll() is None:
            event = signals.get(first[2])
            now = monotonic()
            if event and now - event[0] < 3 and now - prior_touch >= 3:
                receipt = first[0]
                touch = call("touch", "first", receipt["origin"], receipt["generation"], receipt["candidate"], timeout=16)
                assert touch.get("ok") is True and touch["generation"] == receipt["generation"]
                touched.append(touch["expires"])
                prior_touch = now
            sleep(.1)
        assert len(touched)==2 and touched[1] > touched[0], "real tab did not extend its lease"
        second = attach("stable", "second")
        gate.with_suffix(".published").write_text("ready\n")
        assert browser.wait(timeout=115)==0
        if os.environ.get("NSH_THREE_TAB_CONTROL") == "1":
            # The browser stays alive after explicitly closing the view tabs.
            sleep(2)
            closed_count = len(probes)
            sleep(12)
            output.with_suffix(".probes.json").write_text(json.dumps(probes) + "\n")
            assert len(probes) == closed_count, "binding probes continued after tabs closed"
        stop(chrome)
        assert entry("/experimental") == locations["experimental"]["address"]
        assert entry("/stable") == locations["stable"]["address"]
        until = monotonic()+55
        while Path(experimental[0]["socket"]).exists() and monotonic()<until:
            sleep(.25)
        assert not Path(experimental[0]["socket"]).exists(), "passive lease did not expire"
        old_experimental = experimental
        old_experimental[3].close()
        views.retire("experimental", old_experimental[2])
        experimental = attach("experimental", "experimental")
        assert experimental[0]["generation"] != old_experimental[0]["generation"]
        html(entry("/experimental"))
        report=json.loads(output.read_bytes())
        report.update(receipts={label:entry[0] for label,entry in zip(("first","second","experimental"),
                                                                     (first,second,experimental))},
                      same_origin_after_forward_loss=True, active_tab_expiry_values=touched,
                      passive_expired_and_reopened=True, locations=locations,
                      browser_background_settings="default" if standard else "unthrottled")
        output.write_text(json.dumps(report, indent=2)+"\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
