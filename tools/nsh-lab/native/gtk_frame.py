"""One loopback fixture and one X server per native preview batch."""
import contextlib, http.server, json, os, signal, subprocess, threading, time, hashlib
from pathlib import Path
from paths import local_path
reference_frame=local_path("gtkFrame")

class LocalServer(http.server.ThreadingHTTPServer):
    request_queue_size=128

class Fixture(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_PATCH(self):
        if self.path.split("?")[0]!="/api/config/settings": return self.send_error(404)
        self.server.settings.update(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.do_GET()
    do_PUT=do_PATCH
    def do_GET(self):
        self.server.requests+=1
        path=self.path.split("?")[0]
        self.server.paths.add(path)
        if path.endswith("/event"):
            self.send_response(200)
            self.send_header("Content-Type","text/event-stream")
            self.end_headers()
            self.wfile.write(b'data: {"type":"server.connected","properties":{}}\n\n')
            self.wfile.flush()
            self.server.stop.wait(12)
            return
        data=[] if path.endswith(("/session","/project","/agent","/command","/permission","/question","/sessions","/projects")) else {}
        if path.endswith("/health"): data={"healthy":True,"version":"2.5.0"}
        if path.endswith("/path"): data={"home":str(self.server.project),"directory":str(self.server.project),"worktree":str(self.server.project)}
        if path in ("/api/project","/api/session"): data={"data":[]}
        if path=="/api/session/active": data={"data":{}}
        if path=="/api/session" and self.server.sessions:
            now=int(time.time()*1000)
            data={"data":[dict(id="ses_000000000000000000000000000"+str(i),title=title,slug="synthetic-"+str(i),
                 projectID="global",location=dict(directory=str(self.server.project/"chats"/"day"/str(i))),version="2.5.0",
                 time=dict(created=now-10000*i,updated=now-10000*i)) for i,title in enumerate(("Canvas layout","Review typography"),1)]}
        if path=="/api/config/settings": data=self.server.settings
        if path=="/api/config": data=[dict(type="document",path=None,info={})]
        if path=="/api/fs/home": data=dict(home=str(self.server.project),chatsRoot=str(self.server.project/"chats"))
        if path=="/api/agent": data={"data":[dict(id="build",name="build",displayName="Build",mode="primary",hidden=False,permissions=[],request=dict(settings={},headers={},body={}))]}
        if path=="/api/plugin": data={"data":[dict(source=dict(type="builtin"),features={},state=dict(status="active"))]}
        if path=="/api/provider": data={"data":[dict(id="fixture",name="Fixture",activation="enabled",package="fixture")]}
        if path=="/api/model/default": data={"data":dict(providerID="fixture",modelID="offline")}
        if path=="/api/model": data={"data":[dict(id="fixture/offline",providerID="fixture",modelID="offline",name="Offline",
            capabilities=dict(tools=True,input=["text"],output=["text"]),variants=[],time=dict(released=0),
            cost=[dict(input=0,output=0,cache=dict(read=0,write=0))],status="active",enabled=True,limit=dict(context=8192,output=512))]}
        body=json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)

@contextlib.contextmanager
def service(work,sessions=False):
    with LocalServer(("127.0.0.1",0),Fixture) as server:
        server.project=work/"project"
        server.project.mkdir()
        (server.project/"chats").mkdir()
        server.stop=threading.Event()
        server.requests=0
        server.paths=set()
        server.settings={}
        server.sessions=sessions
        thread=threading.Thread(target=server.serve_forever,args=(.04,))
        thread.start()
        try: yield server
        finally:
            server.stop.set()
            server.shutdown()
            thread.join()

def capture(exe,work,env,out,label,server,marker=None,quick=False):
    import tempfile
    with tempfile.TemporaryDirectory(dir=work) as tmp:
        with service(Path(tmp),server) as isolated:
            return read_frame(exe,work,env,out,label,isolated,Path(tmp),marker,quick)

def read_frame(exe,work,env,out,label,server,home,marker,quick):
    start=time.monotonic()
    before=server.requests
    server.paths.clear()
    last=None
    stable=0
    samples=0
    gtk=home/"config/gtk-4.0"
    gtk.mkdir(parents=True,exist_ok=True)
    (gtk/"settings.ini").write_text("[Settings]\ngtk-cursor-blink=false\ngtk-enable-animations=false\n")
    run=dict(env,HOME=str(home),TMPDIR=str(home),XDG_RUNTIME_DIR=str(home),XDG_CONFIG_HOME=str(home/"config"),
             XDG_DATA_HOME=str(home/"data"),XDG_CACHE_HOME=str(home/"cache"),XDG_STATE_HOME=str(home/"state"),
             DISPLAY=os.environ["DISPLAY"],XAUTHORITY=os.environ["XAUTHORITY"],
             DBUS_SESSION_BUS_ADDRESS=os.environ["DBUS_SESSION_BUS_ADDRESS"],GDK_BACKEND="x11",
             GTK_A11Y="none",GSK_RENDERER="cairo",LIBGL_ALWAYS_SOFTWARE="1",OPENCHAMBER_DESKTOP_SERVICE="0",
             OPENCHAMBER_NSH_SERVER=f"http://127.0.0.1:{server.server_port}",
             OPENCHAMBER_NSH_PROJECT=str(server.project),OPENCHAMBER_DATA_DIR=str(home/"oc"))
    img=out/(label+".png")
    with (work/"gtk.log").open("wb") as log:
        p=subprocess.Popen([exe],cwd=exe.parent,env=run,stdout=log,stderr=log,start_new_session=True)
        try:
            while time.monotonic()-start<22:
                if p.poll()!=None: break
                logs=(work/"gtk.log").read_text(errors="replace")
                if any(("ERROR" in line and "Failed to fetch git status:" not in line) or
                       any(x in line.lower() for x in ("uncaught","panicked at","unhandled rejection","failed to load module"))
                       for line in logs.splitlines()):
                    raise ValueError("GTK startup or runtime error: "+str([s[:155] for s in logs.splitlines() if "ERROR" in s][:3]))
                if "[startup] Desktop shell loaded" not in logs:
                    time.sleep(.04)
                    continue
                if quick and not {"/api/agent","/api/model","/api/provider","/api/model/default","/api/quota/providers","/api/config/skills"}<=server.paths:
                    time.sleep(.03)
                    continue
                ids=subprocess.run(["xdotool","search","--onlyvisible","--pid",str(p.pid)],env=run,capture_output=True).stdout.splitlines()
                for wid in ids:
                    shot=subprocess.run([work/"grab",wid,img,*([reference_frame] if quick else [])],env=run,capture_output=True)
                    if shot.returncode: continue
                    w,h,a,b,toolbar,rail,composer,catalog=json.loads(shot.stdout)
                    if marker and ((marker=="orange" and a<5000) or (marker=="blue" and b<5000)): continue
                    if not {"/api/agent","/api/model","/api/provider","/api/model/default"}<=server.paths: continue
                    if quick:
                        if toolbar<60 or rail<75 or not catalog:
                            last=None
                            continue
                    elif time.monotonic()-start<3: continue
                    digest=hashlib.sha256(img.read_bytes()).digest()
                    if digest!=last:
                        last=digest
                        stable=time.monotonic()
                        samples=1
                        continue
                    samples+=1
                    if samples<3 or time.monotonic()-stable<(.16 if quick else .85): continue
                    (out/(label+"-routes.json")).write_text(json.dumps(sorted(server.paths)))
                    if p.poll() is not None or (work/"gtk.log").read_text(errors="replace")!=logs: continue
                    return dict(pid=p.pid,window=int(wid),size=[w,h],orange=a,blue=b,requests=server.requests-before,
                                samples=samples,ink=[toolbar,rail,composer],visible=stable-start,
                                stable=time.monotonic()-stable,seconds=time.monotonic()-start)
                time.sleep(.05 if quick else .2)
            lines=(work/"gtk.log").read_text(errors="replace").splitlines()
            raise RuntimeError((label,p.poll(),server.requests-before,[s[:140] for s in lines if "startup" in s or "ERROR" in s][:6]))
        finally:
            if p.poll() is None:
                os.killpg(p.pid,signal.SIGTERM)
                try: p.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    os.killpg(p.pid,signal.SIGKILL)
                    p.wait()
