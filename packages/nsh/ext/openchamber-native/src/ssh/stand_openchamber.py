#!/usr/bin/env python3
"""The `openchamber` command of the other machine in tests: `VERSION` below is what it was installed as,
`servers` in the home folder has one JSON file per running server."""
import glob, json, os, signal, socket, subprocess, sys, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

VERSION = '@VERSION@'
servers = os.path.join(os.environ['HOME'], 'servers')
os.makedirs(servers, exist_ok=True)
told = sys.argv[1:]
option = lambda name: told[told.index(name) + 1]
file = lambda port: os.path.join(servers, f'{port}.json')

if told[0] == '--version': print(VERSION)
elif told[0] == 'status':
    print('A note before the answer')
    print(json.dumps({'instances': [json.load(open(name)) for name in sorted(glob.glob(servers + '/*.json'))]}))
elif told[0] == 'stop':
    port = option('--port')
    beside = lambda name: os.path.join(os.environ.get('STAND', servers), name)
    while os.path.exists(beside('hold-stop')):
        open(beside('stopping'), 'w').close()
        time.sleep(0.02)
    if os.path.exists(file(port)):
        os.kill(json.load(open(file(port)))['pid'], signal.SIGKILL)
        os.remove(file(port))
elif told[0] == 'serve':
    port = option('--port')
    with socket.socket() as free:
        free.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        # Another program of a busy build machine may have the port the app chose.
        try: free.bind(('127.0.0.1', int(port)))
        except OSError:
            free.bind(('127.0.0.1', 0))
            port = str(free.getsockname()[1])
    child = subprocess.Popen([sys.executable, __file__, 'run', '--port', port, '--hostname', option('--hostname')],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=open(servers + '.log', 'a'), start_new_session=True)
    for _ in range(600):
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/health')
            break
        except OSError: time.sleep(0.05)
    else: sys.exit('The server did not start: ' + open(servers + '.log').read())
    json.dump({'runtime': 'cli', 'port': int(port), 'launchMode': 'daemon', 'bindHost': option('--hostname'), 'pid': child.pid,
        'passwordProtected': bool(os.environ.get('OPENCHAMBER_UI_PASSWORD'))}, open(file(port), 'w'))
    print(port)
elif told[0] == 'run':
    password = os.environ.get('OPENCHAMBER_UI_PASSWORD', '')
    class Server(BaseHTTPRequestHandler):
        def log_message(self, *_): pass
        def answer(self, status, body, *headers):
            data = json.dumps(body).encode()
            self.send_response(status)
            for name, value in (('Content-Length', str(len(data))), *headers): self.send_header(name, value)
            self.end_headers()
            self.wfile.write(data)
        def do_GET(self):
            if self.path == '/health': self.answer(200, {'serverId': 'server-1'})
            elif not password or 'session=in' in self.headers.get('Cookie', ''): self.answer(200, {'openchamberVersion': VERSION})
            else: self.answer(401, {})
        def do_POST(self):
            body = self.rfile.read(int(self.headers['Content-Length'])).decode()
            given = json.loads(body) if 'json' in self.headers['Content-Type'] else {'password': parse_qs(body)['password'][0]}
            if password and given.get('password') != password: self.answer(401, {})
            else: self.answer(200, {'clientToken': 'token-1', 'serverId': 'server-1'} if given.get('issueClientToken') else {}, ('Set-Cookie', 'session=in; Path=/'))
    ThreadingHTTPServer((option('--hostname'), int(option('--port'))), Server).serve_forever()
