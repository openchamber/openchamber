"""Cold-dispose and resume a single private version while its peer sleeps."""
from pathlib import Path
import subprocess,time,json,tempfile,sys,os
root=Path(__file__).resolve().parent
private=Path(os.environ['NSH_PRIVATE_LAB']).resolve(strict=True)
assert private!=root.parent
lab=private/'lab'
out=Path(tempfile.mkdtemp(dir=root/'runs',prefix='wake-'))
print(out,flush=True)
def call(*args):
    return json.loads(subprocess.check_output([lab,'live',*args],timeout=90))
def start(i):
    run=json.loads((private/f'Version-{i:02d}/report.json').read_text())['run']
    cmd=['--from-run',run]
    p=subprocess.Popen([lab,'live',*cmd,'serve','--shared','--park-seconds','0'],text=True,stdout=subprocess.PIPE)
    procs.append((cmd,p))
    assert p.stdout.readline().startswith('READY')
    return cmd
procs=[]
assert subprocess.check_output([lab,'live','host-status']).startswith(b'No live host')
def measure():
    a,b=start(2),start(3)
    def snapshot(c):return call(*c,'status')['versions'][0]
    before=snapshot(a)
    peer=call(*b,'park','--version','1')['version']
    values=[]
    contexts={before['context']}
    for i in range(int(sys.argv[1])):
        assert call(*a,'park','--version','1')['version']['parked']
        deadline=time.monotonic()+15
        while not call('host-status')['spare']:
            assert time.monotonic()<deadline
            time.sleep(.25)
        t=time.monotonic()
        r=call(*a,'resume','--version','1')
        elapsed=(time.monotonic()-t)*1000
        v=r['version']
        assert r['phases']['prewarmed'] and v['context'] not in contexts
        contexts.add(v['context'])
        assert v['state']==dict(before['state'],timeOrigin=v['state']['timeOrigin'])
        assert v['formText']==before['formText'] and set(v['sidebar'])==set(before['sidebar']) and not v['errors']
        assert snapshot(b)==peer
        values.append(dict(ms=elapsed,phases=r['phases'],context=v['context']))
        (out/'wake.json').write_text(json.dumps(values,indent=2))
        print(round(elapsed),flush=True)
    data=sorted(r['ms'] for r in values)
    print('wake',data[(len(data)-1)//2],data[-1])
try:measure()
finally:
    for cmd,p in procs:
        if p.poll() is None:
            call(*cmd,'dispose')
            p.wait(timeout=20)
    call('stop-host')
