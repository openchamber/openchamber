"""Two previews of the same source must still have separate owners."""
import json
import subprocess
import sys
import time
import uuid
from pathlib import Path
from shared import config_path

root=Path(__file__).resolve().parent
work=Path(sys.argv[1]).resolve()
lab=root.parent/'lab'
def preview():
    result=json.loads(subprocess.check_output([lab,'--store',work/'store','preview','Author-01','--thin']))
    return Path(result['run'])
def marker(run):
    return run/'adapters/live/live.json'
def command(run,*args,negative=False):
    r=subprocess.run([lab,'live','--from-run',run,*args],capture_output=True,text=True,timeout=120)
    assert (r.returncode==0)!=negative,(r.stdout[:120],r.stderr[:220])
    if not negative:return json.loads(r.stdout)
running=[]
def start(run):
    p=subprocess.Popen([lab,'live','--from-run',run,'serve','--shared','--lazy','--scenario',root/'sidebar.json'],stdout=subprocess.PIPE,text=True)
    running.append(p)
    assert p.stdout.readline().startswith('READY')
    return p
def snapshot(run):
    return command(run,'status')['versions'][0]
a,b=preview(),preview()
unit=f'nsh-test-client-{uuid.uuid4().hex[:12]}.service'
def stopunit():
    subprocess.run(['systemctl','--user','stop',unit],check=True)
active=False
try:
    subprocess.run(['systemd-run','--user','--collect','--quiet',f'--unit={unit}',f'--setenv=NSH_LAB_CONFIG={config_path()}','-p','Type=exec','-p','KillMode=control-group',lab,'live','--from-run',a,'serve','--shared','--lazy'],check=True)
    active=True
    for _ in range(500):
        if marker(a).is_file():break
        time.sleep(.2)
    assert marker(a).is_file()
    y=start(b)
    ma,mb=marker(a).read_bytes(),marker(b).read_bytes()
    assert json.loads(ma)['candidate']==json.loads(mb)['candidate']
    va,vb=snapshot(a),snapshot(b)
    assert va['cold'] and vb['cold'] and va['session']!=vb['session']
    marker(b).write_bytes(ma)
    command(b,'status',negative=True)
    swapped=json.loads(mb)
    swapped['socket']=json.loads(ma)['socket']
    marker(b).write_text(json.dumps(swapped))
    command(b,'status',negative=True)
    marker(b).write_bytes(mb)
    assert snapshot(b)==vb and snapshot(a)==va
    before=command(b,'shot','--version','1')['version']
    assert before['state']['focused'] and before['state']['blur']==0
    stopunit()
    active=False
    for _ in range(100):
        if not marker(a).exists():break
        time.sleep(.05)
    assert not marker(a).exists()
    assert snapshot(b)==before
    for _ in range(100):
        if (marker(a).parent/'cleanup.json').exists():break
        time.sleep(.05)
    cleanup=json.loads((marker(a).parent/'cleanup.json').read_text())
    assert cleanup['removedSessions']==[va['session']],cleanup
    marker(a).write_bytes(ma)
    z=start(a)
    assert snapshot(a)['session']!=va['session']
    assert snapshot(b)==before
    command(a,'dispose')
    assert z.wait(timeout=15)==0
    assert snapshot(b)==before
    command(b,'dispose')
    assert y.wait(timeout=15)==0
    (work/'leases.json').write_text(json.dumps({'stoppedUnit':unit,'sameCandidate':True,'foreignMarkerRejected':True,'swappedSocketRejected':True,'orphanRemoved':True,'deadMarkerRecovered':True,'scenario':before,'cleanup':cleanup}))
    print('Owner, swapped socket, orphan, stale marker and sidebar passed.')
finally:
    if active:subprocess.run(['systemctl','--user','stop',unit])
    for p in running:
        if p.poll() is None:p.terminate()
