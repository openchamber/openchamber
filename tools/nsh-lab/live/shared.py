"""BB host lifecycle. A foreground serve process owns one connected lease."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'integration'))
from machine import config_path, setting


def runtime(root):
    proof=Path(setting('local','proof'))
    verifier=Path(setting('local','root'))/'bootstrap/bootstrap.py'
    clean={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'}
    verified=json.loads(subprocess.check_output([sys.executable,'-B',verifier,'verify-node'],timeout=15,
                        env=dict(clean,NSH_LAB_CONFIG=str(config_path()))))
    if verified.get('ok') is not True or verified.get('scope')!='verify-node':
        raise RuntimeError('Bootstrap could not verify the identity toolchain')
    return json.loads(subprocess.check_output([proof/'tools/usr/bin/node',root/'identity.mjs'],
                      env=dict(clean,NSH_PROOF=str(proof)),timeout=15))

def fingerprint(root):
    return runtime(root)['identity']


def launch(root, daemon):
    env = {k:v for k,v in os.environ.items() if not k.startswith('NSH_LAB_')}
    env.update(NSH_LAB_CONFIG=str(config_path()), NSH_LAB_SOURCE=setting('local','base'),
               NSH_LAB_RUN=str(root/'host'), NSH_LAB_LIVE_OWNER=fingerprint(root))
    argv=['/bin/bash',str(root/'isolate'),'host']
    if not daemon:
        return subprocess.call(argv,env=env)
    unit='nsh-live-'+hashlib.sha256(str(root).encode()).hexdigest()[:12]+'.service'
    log=root/'host/log'
    command=['systemd-run','--user','--collect','--quiet',f'--unit={unit}',
             '-p','Type=exec','-p','KillMode=control-group','-p','TimeoutStopSec=30s',
             '-p',f'StandardOutput=append:{log}','-p','StandardError=inherit',
             *(f'--setenv={k}={v}' for k,v in env.items() if k.startswith('NSH_LAB_')),*argv]
    active=lambda: subprocess.run(['systemctl','--user','is-active','--quiet',unit]).returncode==0
    if not active():
        subprocess.run(command,check=True,timeout=20)
    return active


def connect(root,start):
    folder=root/'host'
    folder.mkdir(exist_ok=True)
    with (folder/'launch.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        proc=None
        deadline=time.monotonic()+100
        while True:
            client=socket.socket(socket.AF_UNIX)
            try:
                client.connect(str(folder/'service.sock'))
                return client
            except (FileNotFoundError,ConnectionRefusedError):
                client.close()
                if not start: return None
                if proc is None: proc=launch(root,True)
                if not proc() or time.monotonic()>deadline:
                    sys.exit('Shared host startup failed. See live/host/log.')
                time.sleep(.15)


def host(root,cmd):
    if cmd=='host':
        (root/'host').mkdir(exist_ok=True)
        return launch(root,False)
    client=connect(root,False) if (root/'host/service.sock').exists() else None
    if cmd=='preflight':
        result=runtime(root)
        result['active']=None
        if client is not None:
            with client:
                client.sendall(b'{"command":"identity"}\n')
                reply=json.loads(client.makefile('rb').readline())
                result['active']=reply.get('identity','unknown')
        result['ok']=result['active'] in (None,result['identity'])
        print(json.dumps(result))
        return 0 if result['ok'] else 1
    if client is None:
        print('No live host.')
        return 0
    with client:
        client.sendall(json.dumps({'command':cmd}).encode()+b'\n')
        result=json.loads(client.makefile('rb').readline())
        print(json.dumps(result))
        return 0 if result['ok'] else 1


def attach(root,run,source,args):
    env=os.environ
    if not all(env.get('NSH_LAB_'+k) for k in ('BASE_SOURCE','CHANGED_PATHS','CANDIDATE','RUN')):
        sys.exit('Use --from-run with a verified snapshot and exact delta.')
    changes=json.loads(Path(env['NSH_LAB_CHANGED_PATHS']).read_text())
    if not isinstance(changes,list): sys.exit('Missing changed paths')
    request=dict(command='attach',run=str(run),source=str(source),baseSource=env['NSH_LAB_BASE_SOURCE'],
                 candidate=env['NSH_LAB_CANDIDATE'],mode=env.get('NSH_LAB_SOURCE_MODE','full'),
                 owner=env['NSH_LAB_LIVE_OWNER'],engine=fingerprint(root),changes=changes,args=vars(args))
    with connect(root,True) as client:
        client.sendall(json.dumps(request).encode()+b'\n')
        stream=client.makefile('rb')
        for raw in stream:
            result=json.loads(raw)
            if not result['ok']:sys.exit(result['error'])
            if result.get('closed'):return 0
            print('READY',run/'live.json',flush=True)
        sys.exit('Shared host disconnected')
