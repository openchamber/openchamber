"""Run only in a standalone copy of the Linux lab. Never reuse a running host."""
import json,os,subprocess,sys,time,threading,tempfile,random,re,math,resource,shutil,uuid
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

from shared import config_path, setting
lab=Path(os.environ['NSH_PRIVATE_LAB']).resolve(strict=True)
assert lab!=Path(__file__).resolve().parents[1] and lab!=Path(setting('local','root')).resolve()
cli=lab/'lab'
store=lab/'store'
base=Path(setting('local','base'))
out=Path(tempfile.mkdtemp(prefix='fifty-',dir=lab/'live/runs'))
print(out,flush=True)
sidebar=json.loads((lab/'live/sidebar.json').read_text())
dock='packages/nsh/src/ui/form-dock.tsx'
field='packages/nsh/src/ui/form-field-control.tsx'
now=time.monotonic
def call(*args,data=None,fail=False):
    r=subprocess.run([cli,*args],text=True,input=data,capture_output=True,timeout=150)
    if (r.returncode==0)==fail:raise RuntimeError((args[-5:],r.stdout[:180],r.stderr[:260]))
    return json.loads(r.stdout)
def save(name,value):
    (out/name).write_text(json.dumps(value,indent=1))
def stats(values):
    values=sorted(values)
    return dict(n=len(values),p50=values[math.ceil(len(values)*.5)-1],p95=values[math.ceil(len(values)*.95)-1],maximum=values[-1])
def cliCPU():
    r=resource.getrusage(resource.RUSAGE_CHILDREN)
    return r.ru_utime+r.ru_stime
def safety():
    mem=int(re.search(r'MemAvailable:\s+(\d+)',Path('/proc/meminfo').read_text())[1])
    if mem<14*1024**2 or shutil.disk_usage(lab).free<16*1024**3:raise RuntimeError('Host headroom exhausted')
    return mem
class Author:
    def __init__(self,i):
        self.i=i
        self.kind=['title','sidebar','style','field','title'][i%5]
        self.file={'sidebar':sidebar['path'],'field':field}.get(self.kind,dock)
        self.base=(base/self.file).read_text()
        self.name=f'Version-{i:02d}'
        path=lab/self.name/self.file
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(self.source(0))
        compose=['--store',store]
        cached=lab/self.name/'report.json'
        if not cached.exists():
            call(*compose,'edit',self.name,lab/self.name,self.file)
            cached.write_text(json.dumps(call(*compose,'preview',self.name,'--thin')))
        report=json.loads(cached.read_text())
        self.run=Path(report['run'])
        self.candidate=report['candidate']
        self.args=['live','--from-run',self.run]
        self.evidence=self.run/'adapters/live'
        self.proc=None
        self.version=0
    def source(self,n):
        tag=f'LabV{self.i}-R{n}'
        if self.kind=='sidebar':return self.base.replace(sidebar['replace'][0],f'title="{tag} Sources"')
        key='label' if self.kind=='field' else 'title'
        src=self.base.replace('{'+key+'}</Text>','{"'+tag+' " + '+key+'}</Text>')
        if self.kind=='style' and n%2:src=src.replace('text-foreground">{"'+tag,'text-primary font-bold">{"'+tag)
        return src
    def start(self):
        flags=['--scenario',lab/'live/sidebar.json'] if self.kind=='sidebar' else []
        start=now()
        log=(out/f'{self.i}.log').open('w')
        self.proc=subprocess.Popen([cli,*self.args,'serve','--shared','--park-seconds','0','--idle-seconds','900',*flags],stdout=subprocess.PIPE,stderr=log,text=True)
        log.close()
        assert self.proc.stdout.readline().startswith('READY'),self.i
        self.ready=now()-start
        self.initial=call(*self.args,'status')['versions'][0]
        self.verify(self.initial,0)
    def verify(self,v,n):
        assert v['revision']==n and not v['errors'] and not any(v[k] for k in ['cold','parked','frozen','quarantined'])
        s=v['state']
        assert s==self.initial['state'] and s['focused'] and s['selection']==[3,12,'backward'] and not s['blur'],(self.i,n,s)
        assert all(v[key]==self.initial[key] for key in ['context','generation','form','session'])
        assert set(v['sidebar'])=={'NSH lab '+s['value'].split(':')[0].split(' ')[1]}
        assert len(v['markers'])==1,(self.i,n,v['markers'])
        m=v['markers'][0]
        assert m['text'].startswith(f'LabV{self.i}-R{n} ') and m['panel']==(self.kind=='sidebar'),m
        if self.kind=='style':assert (m['weight']=='700')==bool(n%2),m
        return m
    def edit(self,gate=None):
        n=self.version+1
        src=self.source(n)
        uid=uuid.uuid4().hex
        if gate:gate.wait(timeout=30)
        t=now()
        r=call(*self.args,'edit','--version','1','--file',self.file,'--from','-','--revision',str(n-1),'--request-id',uid,data=src)
        end=now()
        assert r['mode']=='hot'
        marker=self.verify(r['version'],n)
        self.version=n
        return dict(i=self.i,kind=self.kind,revision=n,start=t,end=end,cliMs=(end-t)*1000,hotMs=r['totalMs'],marker=marker,id=uid)
    def invalid(self):
        err=call(*self.args,'edit','--version','1','--file',self.file,'--from','-','--revision',str(self.version),data=self.source(self.version)+'!',fail=True)
        assert not err['ok']
        self.verify(call(*self.args,'status')['versions'][0],self.version)
    def stop(self):
        if self.proc and self.proc.poll() is None:
            try:
                call(*self.args,'dispose')
                assert self.proc.wait(timeout=60)==0
            finally:
                if self.proc.poll() is None:self.proc.terminate()
            c=json.loads((self.evidence/'cleanup.json').read_text())
            assert not c['errors'] and not c['residual'] and c['contexts']==[self.initial['context']] and c['removedSessions']==[self.initial['session']]
            return c
def status():return call('live','host-status')
def check(c):c.verify(call(*c.args,'status')['versions'][0],c.version)
safety()
assert subprocess.check_output([cli,'live','host-status']).startswith(b'No live host')
if not (store/'base.json').exists():
    call('--store',store,'base','e48fb08b',base)
authors=[Author(i) for i in range(1,51)]
assert len({c.candidate for c in authors})==50
print('50 previews',flush=True)
unit='nsh-fifty-'+uuid.uuid4().hex[:8]+'.service'
subprocess.run(['systemd-run','--user','--quiet','--collect','--unit='+unit,'--setenv=NSH_LAB_CONFIG='+str(config_path()),'-p','MemoryMax=29G','-p','MemoryHigh=26G','-p','MemorySwapMax=0','-p','RuntimeMaxSec=1200',cli,'live','host'],check=True)
cg=Path('/sys/fs/cgroup')/subprocess.check_output(['systemctl','--user','show','-p','ControlGroup','--value',unit],text=True).strip().lstrip('/')
assert cg.name==unit
def sample():
    return dict(t=now(),cpu=int((cg/'cpu.stat').read_text().split()[1])/1e6,bytes=int((cg/'memory.current').read_text()),peak=int((cg/'memory.peak').read_text()),freeKiB=safety(),cli=cliCPU())
summary={'unit':unit,'stages':[]}
with ThreadPoolExecutor(50) as pool:
    def parallel(fn,items=authors):
        jobs=[pool.submit(fn,a) for a in items]
        errors=[x.exception() for x in jobs if x.exception()]
        if errors:raise errors[0]
        return [x.result() for x in jobs]
    try:
        deadline=now()+90
        while not (lab/'live/host/service.sock').is_socket():
            assert cg.exists(),'Unit failed'
            assert now()<deadline
            time.sleep(.1)
        for lo,hi in zip([0,1,5,10,20,30,40],[1,5,10,20,30,40,50]):
            safety()
            parallel(Author.start,authors[lo:hi])
            st=status()
            assert st['leases']==hi and st['versions']==hi
            assert st['memory']['pssKiB']<25*1024**2
            summary['stages'].append(dict(host=st,sample=sample(),ready=stats(c.ready for c in authors[lo:hi])))
            save('summary.json',summary)
            print('ready',hi,st['memory']['pssKiB'],flush=True)
        for k in ['context','session','generation','form']:assert len({c.initial[k] for c in authors})==50
        save('identities.json',[dict(i=c.i,candidate=c.candidate,screen=c.kind,run=str(c.run),initial=c.initial) for c in authors])
        def paced(c):
            rng=random.Random(c.i)
            rows=[]
            for _ in range(4):
                time.sleep(rng.uniform(.7,4.5))
                rows.append(c.edit())
            return rows
        for mode in ['paced','barrier']:
            start=sample()
            rows=[]
            batches=[]
            if mode=='paced':
                rows=sum(parallel(paced),[])
            else:
                for _ in range(20):
                    safety()
                    release=[]
                    gate=threading.Barrier(50,action=lambda:release.append(now()))
                    batch=parallel(lambda c:c.edit(gate))
                    for r in batch:r['fromReleaseMs']=(r['end']-release[0])*1000
                    rows.extend(batch)
                    batches.append(max(r['fromReleaseMs'] for r in batch))
            end=sample()
            save(mode+'.json',rows)
            summary[mode]=dict(first=start,last=end,cli=stats(r['cliMs'] for r in rows),hot=stats(r['hotMs'] for r in rows),host=status())
            if batches:summary[mode].update(batches=stats(batches),fromRelease=stats(r['fromReleaseMs'] for r in rows))
            print(mode,summary[mode]['cli'],flush=True)
            save('summary.json',summary)
            if mode=='paced':parallel(Author.invalid,authors[:5])
            parallel(check)
        summary['firstClosed']=authors[0].stop()
        parallel(check,authors[1:])
    finally:
        try:
            summary['cleanup']=parallel(Author.stop)
            summary['empty']=status()
            summary['final']=sample()
            save('summary.json',summary)
        finally:
            if (lab/'live/host/service.sock').exists():call('live','stop-host')
            else:subprocess.run(['systemctl','--user','stop',unit])
print('clean',flush=True)
