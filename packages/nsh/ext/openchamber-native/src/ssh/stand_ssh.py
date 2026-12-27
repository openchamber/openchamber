#!/usr/bin/env python3
"""An ssh whose other machine is the folder `home` beside it: commands run there in a real `sh`, tunnels
lead to this machine's ports. Without that folder it is a machine whose server always answers. Files
beside it steer it: `password` is what it signs in with, `refused` is why there is no connection,
`config` is what `ssh -G` says and `mute` makes that fail, `gate` names the call to hold until `go` is
there (it says so with `asked`). It notes each call in `calls`, each sign-in in `signins` and each
tunnel in `runs`."""
import os, socket, subprocess, sys, threading, time

folder, told = os.path.dirname(os.path.abspath(sys.argv[0])), sys.argv[1:]
at = lambda name: os.path.join(folder, name)
note = lambda name, line: open(at(name), 'a').write(line + '\n')
note('calls', ' '.join(told))
there = lambda name: os.path.exists(at(name))
read = lambda name: open(at(name)).read()

def gate(call):
    if not there('gate') or read('gate') != call: return
    note('asked', call)
    while not there('go'): time.sleep(0.01)

if '-G' in told:
    if there('mute'): sys.exit(1)
    gate('-G')
    sys.exit(print(read('config') if there('config') else 'hostname box'))
where = told.index('box')
options, script, typed = told[:where], ' '.join(told[where + 1:]), ''
if script: typed = sys.stdin.read()
value = lambda name: next((word.split('=', 1)[1] for word in options if word.startswith(name + '=')), None)
control = value('ControlPath')
control = None if control == 'none' else control

def pump(source, to):
    try:
        while data := source.recv(65536): to.sendall(data)
    except OSError: pass
    try: to.shutdown(socket.SHUT_WR)
    except OSError: pass

def forward(spec):
    address, port, to, remote = spec.split(':')
    try: server = socket.create_server((address, int(port)))
    except OSError: return f'bind [{address}]:{port}: Address already in use'
    def serve():
        while True:
            client = server.accept()[0]
            try: target = socket.create_connection((to, int(remote)))
            except OSError:
                client.close()
                continue
            for pair in ((client, target), (target, client)): threading.Thread(target=pump, args=pair, daemon=True).start()
    threading.Thread(target=serve, daemon=True).start()

specs = [options[i + 1] for i, word in enumerate(options) if word == '-L']
ask = None
if control and os.path.exists(control):
    ask = socket.socket(socket.AF_UNIX)
    try: ask.connect(control)
    except OSError: ask = None
if '-O' in options:
    if not ask: sys.exit(f'Control socket connect({control}): No such file or directory')
    order = options[options.index('-O') + 1]
    if order == 'forward':
        gate(order)
        note('runs', ' '.join(options))
    ask.sendall((order + ' ' + ' '.join(specs)).encode())
    said = ask.recv(4096).decode()
    sys.exit(said if said != 'ok' else 0)
if not ask:
    if there('refused'): sys.exit(read('refused'))
    if there('password'):
        given = subprocess.run([os.environ['SSH_ASKPASS'], "me@box's password: "], stdout=subprocess.PIPE, text=True).stdout.strip()
        if os.environ.get('SSH_ASKPASS_REQUIRE') != 'force' or given != read('password'):
            sys.exit(f'debug: tried {given}\nme@box: Permission denied (publickey,password).')
    note('signins', ' '.join(told))
if script and not there('home'):
    sys.exit(print('Linux' if 'uname' in typed else 'INFO_STATUS=200\nAUTH_STATUS=0\nHEALTH_STATUS=200\n{}'))
if script:
    env = {'HOME': at('home'), 'PATH': '/usr/bin:/bin', 'STAND': folder}
    sys.exit(subprocess.run(['sh', '-c', script], env=env, input=typed.encode()).returncode)
for spec in specs:
    if failure := forward(spec): sys.exit(failure + '\nCould not request local forwarding.')
if value('ControlMaster') != 'yes': threading.Event().wait()
master = socket.socket(socket.AF_UNIX)
master.bind(control)
master.listen()
while True:
    client = master.accept()[0]
    # A command only looks whether somebody is there.
    order, *more = client.recv(4096).decode().split() or ['']
    failures = [failure for spec in more if (failure := forward(spec))] if order == 'forward' else []
    if order: client.sendall(('\n'.join(failures) or 'ok').encode())
    client.close()
