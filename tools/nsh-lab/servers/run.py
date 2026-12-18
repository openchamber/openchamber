import os,sys,subprocess as sp,time,tempfile,json,sqlite3,shutil,hashlib,select,contextlib,signal,fcntl,errno
from pathlib import Path
os.umask(0o077)
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
from paths import state,setting
base=Path(setting('local','base'))/'packages/web'
deps=Path(setting('local','reactRef'))
if not deps.is_absolute() or '..' in deps.parts:
    raise ValueError('Expected an absolute local.reactRef path')
db=Path('.local/share/opencode/opencode.db')
clock=time.monotonic
def ms(t):return round((clock()-t)*1000,3)
def size(folder):
    target=folder/'upper' if (folder/'upper').is_dir() else folder
    return int(sp.check_output(['du','-sk',target]).split()[0])
def digest(folder):
    return {str(p.relative_to(folder)):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(folder.rglob('*')) if p.is_file()}
def sandbox(home,idle,overlay):
    cmd=['bwrap','--unshare-all','--die-with-parent','--new-session','--ro-bind','/usr','/usr',
         '--symlink','usr/bin','/bin','--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64',
         '--proc','/proc','--dev','/dev','--tmpfs','/tmp','--bind',str(home),'/sandbox',
         '--chdir','/sandbox','--clearenv','--setenv','HOME','/sandbox','--setenv','PATH','/usr/bin:/usr/local/bin']
    for src,dest in [(stage,'packages/web/server'),(deps/'packages/web/server/built-in-extensions','packages/web/server/built-in-extensions'),(base/'scripts','packages/web/scripts'),
                     (base/'package.json','packages/web/package.json'),(deps/'node_modules','node_modules'),
                     (deps/'packages/web/node_modules','packages/web/node_modules'),
                     (deps/'packages/account-core/dist','packages/account-core/dist'),
                     (deps/'packages/account-core/package.json','packages/account-core/package.json'),
                     (deps/'packages/sdk/dist','packages/sdk/dist'),(deps/'packages/sdk/package.json','packages/sdk/package.json'),
                     (here/'worker.py','worker.py')]:
        cmd+=['--ro-bind',str(src),'/app/'+dest]
    if idle==600:
        cmd+=['--ro-bind',str(here/'assets.cjs'),'/app/assets.cjs']
    cmd+=['python3','-B','/app/worker.py',str(idle)]
    if overlay:
        cmd=['unshare','-Urnm','python3','-I','-c',"""
import ctypes,errno,os,sys,time
lib=ctypes.CDLL(None,use_errno=True)
for i in range(50):
    if lib.mount(b'overlay',b'merged',b'overlay',0,b'lowerdir=../seed,upperdir=upper,workdir=work')==0:
        os.execvp(sys.argv[1],sys.argv[1:])
    if ctypes.get_errno()!=errno.EBUSY:raise OSError(ctypes.get_errno(),'private overlay')
    time.sleep(.04)
raise RuntimeError('overlay still busy')
""",*cmd]
    return cmd
class Server:
    p=None
    def __init__(self,folder,mode,idle=30):
        self.folder=folder
        self.mode=mode
        self.idle=idle
        self.home=folder/'merged' if mode=='overlay' else folder
        self.pending=bytearray()
    def read(self,timeout=30):
        deadline=clock()+timeout
        try:
            while True:
                end=self.pending.find(b'\n')
                if end>1024*1024 or (end<0 and len(self.pending)>1024*1024):
                    raise ValueError('Oversized worker response')
                if end>=0:
                    line=self.pending[:end]
                    del self.pending[:end+1]
                    return json.loads(line)
                remaining=deadline-clock()
                if remaining<=0 or not select.select([self.p.stdout],[],[],remaining)[0]:
                    raise TimeoutError('Incomplete worker response')
                chunk=os.read(self.p.stdout.fileno(),65536)
                if not chunk:raise RuntimeError('server stopped')
                self.pending.extend(chunk)
        except (OSError,ValueError,RuntimeError):
            if self.p.poll() is None:self.p.kill()
            self.p.wait()
            self.p.stdout.close()
            self.p.stdin.close()
            self.pending.clear()
            raise
    def boot(self):
        assert not self.p or self.p.poll()!=None
        self.pending.clear()
        t=clock()
        self.p=sp.Popen(sandbox(self.home,self.idle,self.mode=='overlay'),cwd=self.folder,stdin=sp.PIPE,stdout=sp.PIPE,text=True)
        data=self.read()
        if 'mounted' in data:
            setup=ms(t)
            namespace=data['namespace']
            data=self.read()
            data.update(mountNamespace=namespace)
            data.update(mountSetupMs=setup,readyAfterSetupMs=round(ms(t)-setup,3))
        return dict(data,bootMs=ms(t))
    def send(self,*args):
        if not self.p or self.p.poll()!=None:self.boot()
        try:
            print(json.dumps(args),file=self.p.stdin,flush=True)
            if args[0]=='crash':
                assert self.p.wait(10)==9
                return
            return self.read()
        except (BrokenPipeError,RuntimeError):
            # A line can arrive while the idle worker is shutting down.
            if args[0]!='list' or self.p.wait(12)!=0:raise
            self.boot()
            print('["list"]',file=self.p.stdin,flush=True)
            return self.read()
    def close(self):
        if self.p and self.p.poll()==None:
            try:
                with contextlib.suppress(BrokenPipeError):print('["stop"]',file=self.p.stdin,flush=True)
                assert self.p.wait(12)==0
            finally:
                if self.p.poll()==None:self.p.kill();self.p.wait()
def clone(seed,out,mode):
    t=clock()
    if mode=='overlay':
        out.mkdir()
        for d in ['upper','work','merged']:(out/d).mkdir()
    elif mode=='full':shutil.copytree(seed,out)
    elif mode=='backup':
        shutil.copytree(seed,out,ignore=shutil.ignore_patterns(db.name))
        with contextlib.closing(sqlite3.connect((seed/db).as_uri()+'?immutable=1',uri=True)) as src,contextlib.closing(sqlite3.connect(out/db)) as dst:
            src.backup(dst)
    else:raise ValueError()
    return ms(t)
def replay(tape,expected,changed):
    requests=[('POST','/api/session','Added'),('DELETE','/api/session/'+expected['Delete'],None),('GET','/api/session',None)]
    def once():
        entries=iter(tape)
        for request in requests:
            method,path,title,status,body=next(entries)
            assert request==(method,path,title) and 200<=status<300
            result=json.loads(body) if body else None
            if method=='POST':assert result['data']['id']==changed['Added']
        assert next(entries,None) is None and {r['title']:r['id'] for r in result['data']}==changed
    times=[]
    for i in range(5):
        t=clock()
        for _ in range(1000):once()
        times.append(ms(t))
    return {'tapeBytes':len(json.dumps(tape).encode()),'meanUsPerSequence':times}
def scenario(root,seed,expected,mode):
    samples=[]
    for i in range(4):
        folder=root/f'{mode}{i}'
        samples.append(clone(seed,folder,mode))
        if i<3:shutil.rmtree(folder)
    out={'cloneMs':samples,'initialKiB':size(folder)}
    clone(seed,root/'peer',mode)
    a=Server(folder,mode)
    b=Server(root/'peer',mode)
    try:
        out.update(a.boot())
        out['readyKiB']=size(folder)
        b.boot()
        assert a.send('list')==b.send('list')==expected
        assert a.send('record')
        t=clock()
        sid=a.send('add','Added')
        assert a.send('delete',expected['Delete'])
        changed={'Keep':expected['Keep'],'Added':sid}
        assert a.send('list')==changed
        out['addDeleteReadMs']=ms(t)
        out['replay']=replay(a.send('tape'),expected,changed)
        out['writtenKiB']=size(folder)
        assert b.send('list')==expected
        a.send('crash')
        assert b.send('list')==expected
        a.idle=1
        out['restartMs']=a.boot()['bootMs']
        assert a.send('list')==changed
        assert a.send('integrity')==['ok',16<<20]
        t=clock()
        assert a.p.wait(14)==0
        out['idleExitMs']=ms(t)
        out['idleKiB']=size(folder)
        t=clock()
        assert a.send('list')==changed
        out['resumeReadMs']=ms(t)
        assert b.send('list')==expected
        assert b.send('integrity')==['ok',16<<20]
        out['peerUnchanged']=out['crashRecovered']=out['idleRecovered']=True
    finally:
        try:a.close()
        finally:b.close()
    for d in [folder,root/'peer']:
        if (d/'work/work').exists():(d/'work/work').chmod(0o700)
        shutil.rmtree(d)
    return out
def play(seed,root,mode):
    clone(seed,root/'private',mode)
    s=Server(root/'private',mode,idle=5)
    try:
        print('list | add | delete | crash | quit',flush=True)
        for line in sys.stdin:
            cmd=line.strip()
            if cmd=='quit':break
            if cmd not in ['list','add','delete','crash']:raise ValueError('unknown action')
            if cmd=='crash':s.send('crash');print('stopped',flush=True);continue
            current=s.send('list')
            if cmd=='add' and 'Added' not in current:s.send('add','Added')
            if cmd=='delete' and 'Delete' in current:s.send('delete',current['Delete'])
            print(json.dumps(s.send('list')),flush=True)
    finally:s.close()
def seed_data(root,proof):
    assert shutil.disk_usage(root).free>12*1024**3
    with tempfile.TemporaryFile(dir=root) as src,tempfile.TemporaryFile(dir=root) as dst:
        src.write(b'a'*4096);src.flush()
        try:fcntl.ioctl(dst,0x40049409,src.fileno());proof['reflink']=True
        except OSError as e:
            if e.errno!=errno.EOPNOTSUPP:raise
            proof['reflink']=False
    seed=root/'seed'
    seed.mkdir()
    a=Server(seed,'seed')
    try:
        proof['seedStart']=a.boot()
        a.send('add','Keep')
        a.send('add','Delete')
        expected=a.send('list')
        assert set(expected)=={'Keep','Delete'}
    finally:a.close()
    with contextlib.closing(sqlite3.connect(seed/db)) as c:
        c.execute('create table lab_size(data blob)')
        c.execute('insert into lab_size values(zeroblob(16777216))')
        c.commit()
        assert c.execute('pragma wal_checkpoint(truncate)').fetchone()[0]==0
    assert not list(seed.rglob('*.db-*')) and not any(f.is_symlink() for f in seed.rglob('*'))
    (seed/'fixture.bin').write_bytes(b'X'*(32<<20))
    return seed,expected
def run(root):
    proof={}
    seed,expected=seed_data(root,proof)
    original=digest(seed)
    if sys.argv[1]=='play':return play(seed,root,sys.argv[2])
    proof['seedKiB']=size(seed)
    proof['dbKiB']=(seed/db).stat().st_size//1024
    for mode in ['overlay','backup','full']:
        proof[mode]=scenario(root,seed,expected,mode)
        assert digest(seed)==original
        proof[mode]['seedUnchanged']=True
        print(mode,'passed',file=sys.stderr)
    return proof
def terminate(*args):raise SystemExit(143)
signal.signal(signal.SIGTERM,terminate)
def sources(root):
    global stage
    stage=root/'server'
    shutil.copytree(base/'server',stage)
    stage.chmod(0o700)
    (stage/'built-in-extensions').mkdir(exist_ok=True)
if __name__=='__main__':
    start=clock()
    output=state()
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        sources(Path(tmp))
        receipt=run(Path(tmp))
else:receipt=None
if receipt:
    group=Path('/sys/fs/cgroup'+Path('/proc/self/cgroup').read_text().strip().split('::')[1])
    receipt.update(elapsedMs=ms(start),memoryPeakBytes=int((group/'memory.peak').read_text()),
                   cpuUsec=int((group/'cpu.stat').read_text().split()[1]),cleaned=not Path(tmp).exists())
    (output/'proof.tmp').write_text(json.dumps(receipt,indent=2)+'\n')
    os.replace(output/'proof.tmp',output/'proof.json')
    print(json.dumps(receipt))
