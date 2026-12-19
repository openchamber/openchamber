"""Kill only the Node driver of an isolated test unit during a real staged edit."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import time
import uuid

here=Path(__file__).resolve().parent
work=Path(tempfile.mkdtemp(dir=here/'runs',prefix='crash-'))
print(work,flush=True)
from shared import setting
base=Path(setting('local','base'))
store=Path(os.environ['NSH_PROOF_STORE']).resolve(strict=True)
file='packages/nsh/src/ui/form-dock.tsx'
def until(fn,seconds=40):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        if fn():return
        time.sleep(.08)
    raise TimeoutError(str(fn))
class Private:
    def __init__(self,name,author):
        self.root=Path(tempfile.mkdtemp(dir=here.parent,prefix='t-'))
        for pattern in ('*.mjs','*.ts','shared.py','lab','stand.sh','setup.sh','isolate','enter','boundary.py','lease_client.py','runtime-manifest.json'):
            for src in here.glob(pattern):shutil.copy2(src,self.root/src.name)
        self.lab=self.root/'lab'
        self.unit='nsh-live-'+hashlib.sha256(str(self.root).encode()).hexdigest()[:12]+'.service'
        self.proc=None
        report=json.loads(subprocess.check_output([here.parent/'lab','--store',store,'preview',author,'--thin']))
        self.run=Path(report['run'])/'adapters/live'
        self.run.mkdir(parents=True)
        overlay=store/'overlays'/report['candidate']
        self.src=(overlay/file).read_text()
        paths=self.root/'paths.json'
        paths.write_text(json.dumps(report['changed_paths']))
        self.env=dict(os.environ,NSH_LAB_SOURCE=str(overlay),NSH_LAB_SOURCE_MODE='delta',
                      NSH_LAB_RUN=str(self.run),NSH_LAB_BASE_SOURCE=str(base),
                      NSH_LAB_CHANGED_PATHS=str(paths),NSH_LAB_CANDIDATE=report['candidate'])
    def start(self):
        self.proc=subprocess.Popen([self.lab,'serve','--shared','--park-seconds','0'],env=self.env,stdout=subprocess.PIPE,text=True)
        if not self.proc.stdout.readline().startswith('READY'):
            raise RuntimeError((self.root/'host/log').read_text()[-750:])
        return self.call('status')['versions'][0]
    def call(self,*args):
        return json.loads(subprocess.check_output([self.lab,*args],env=self.env,timeout=100))
    def driver(self):
        cg=subprocess.check_output(['systemctl','--user','show','-p','ControlGroup','--value',self.unit],text=True).strip()
        assert cg.endswith('/'+self.unit)
        members=(Path('/sys/fs/cgroup')/cg[1:]/'cgroup.procs').read_text().split()
        matches=[]
        for pid in members:
            path=Path('/proc')/pid
            try:
                if (path/'cmdline').read_bytes().split(b'\0')[1:2]==[b'host.mjs'] and (path/'cwd').resolve()==self.root:
                    matches.append(int(pid))
            except (FileNotFoundError,PermissionError):pass
        assert len(matches)==1,matches
        return matches[0]
    def down(self):
        return subprocess.run(['systemctl','--user','is-active','--quiet',self.unit]).returncode!=0 and not list(self.root.glob('scratch.*'))
    def close(self):
        if self.proc and self.proc.poll() is None:
            try:self.call('dispose')
            finally:
                if self.proc.wait(timeout=30)!=0:raise RuntimeError('Lease cleanup failed')
        subprocess.run([self.lab,'stop-host'],stdout=subprocess.DEVNULL,check=True)
        until(self.down)
        shutil.rmtree(self.root)

victim=Private('victim','Author-01')
peer=Private('peer','Author-02')
assert victim.unit!=peer.unit
try:
    first=victim.start()
    original=peer.start()
    otherpid=peer.driver()
    pid=victim.driver()
    key=uuid.uuid4().hex
    private=victim.src.replace('Author-01','Recovered-01')+'\nexport const crashRecovery = 1;\n'
    edited=work/'source.tsx'
    edited.write_text(private)
    args=['edit','--file',file,'--version','1','--revision','0','--reload','--request-id']
    child=subprocess.Popen([victim.lab,*args,key,'--from',edited],env=victim.env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    receipt=victim.run/f'requests/{key}.json'
    until(receipt.exists)
    os.kill(pid,signal.SIGSTOP)
    try:
        pending=json.loads(receipt.read_text())
        assert pending['status']=='pending'
        assert Path(pending['draft']).read_bytes()==private.encode()
        assert pending['sourceHash']==hashlib.sha256(private.encode()).hexdigest()
        assert victim.driver()==pid
        os.kill(pid,signal.SIGKILL)
    except BaseException:
        os.kill(pid,signal.SIGCONT)
        raise
    assert child.wait(timeout=20)!=0
    assert victim.proc.wait(timeout=20)!=0
    until(victim.down)
    edited.unlink()
    interrupted=victim.call('request','--request-id',key)
    assert interrupted['status']=='interrupted',interrupted['status']
    assert peer.driver()==otherpid and peer.call('status')['versions']==[original]
    second=victim.start()
    assert second['session']!=first['session']
    assert victim.call('request','--request-id',key)['status']=='interrupted'
    fresh=uuid.uuid4().hex
    restored=victim.call(*args,fresh,'--from',interrupted['draft'])
    assert restored['mode']=='reload' and restored['restored']
    assert 'Recovered-01 Questions' in restored['version']['formText']
    assert restored['sourceHash']==pending['sourceHash']
    assert victim.call('request','--request-id',fresh)['status']=='committed'
    peerAfter=peer.call('shot','--version','1')['version']
    assert peerAfter==original and peer.driver()==otherpid
    evidence=dict(unit=victim.unit,peerUnit=peer.unit,killedPID=pid,peerPID=otherpid,request=key,
                  digest=pending['sourceHash'],statuses=['pending','interrupted','committed'],
                  retry=fresh,visible=restored['version']['formText'].splitlines()[0],
                  peerUnchanged=True,peerFocused=peerAfter['state']['focused'],run=str(victim.run))
    print('Recovered private draft; peer unchanged.',flush=True)
finally:
    try:victim.close()
    finally:peer.close()
evidence['cleaned']=True
(work/'proof.json').write_text(json.dumps(evidence,indent=2))
