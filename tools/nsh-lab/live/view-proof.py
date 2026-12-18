"""Test the private HTTP interface and two immutable candidates over the lab CLI."""
from pathlib import Path
import json,subprocess,socket,http.client,tempfile,hashlib,time,threading,re
from concurrent.futures import ThreadPoolExecutor

root=Path(__file__).resolve().parent
import os
lab=Path(os.environ['NSH_PRIVATE_LAB']).resolve(strict=True)/'lab'
assert lab.resolve()!=root.parent/'lab'
out=Path(tempfile.mkdtemp(dir=root/'runs',prefix='views-'))
print(out,flush=True)
class Http(http.client.HTTPConnection):
    def __init__(self,endpoint):
        self.endpoint=endpoint
        super().__init__('127.0.0.1',49307,timeout=10)
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX)
        self.sock.settimeout(10)
        self.sock.connect(self.endpoint)
def get(view,url,expect=200,**headers):
    h=Http(view['socket'])
    try:
        headers.setdefault('Host',view['origin'].split('//')[1])
        h.request('GET',url,headers=headers)
        res=h.getresponse()
        assert res.status==expect,(url,res.status)
        if expect==200:assert "frame-ancestors 'none'" in res.getheader('Content-Security-Policy'),url
        body=res.read()
        if expect!=200 or url.startswith(('/api','/health','/__lab','/?')):
            assert not re.search(rb'/home/|/Users/|apiKey|openCodePort|LaunchDiagnostics|baseURL|BinaryResolved|scratch\.',body),url
            assert str(lab.parent).encode() not in body,url
        return body
    finally:h.close()
def start(i):
    report=json.loads(subprocess.check_output([lab,'--store',os.environ['NSH_PROOF_STORE'],'preview',f'Version-{i+5:02d}','--thin']))
    cmd=[lab,'live','--from-run',report['run']]
    proc=subprocess.Popen([*cmd,'serve','--shared','--lazy','--idle-seconds','6'],text=True,stdout=subprocess.PIPE)
    procs.append((proc,cmd))
    assert proc.stdout.readline().startswith('READY')
    origin=f'http://127.0.0.1:{49307+i}'
    view=[*cmd,'view','--version','1','--origin',origin,'--candidate']
    assert subprocess.run([*view,'0'*64],capture_output=True).returncode
    result=subprocess.run([*view,report['candidate']],capture_output=True,text=True,timeout=100)
    assert result.returncode==0,(result.stdout[:450],result.stderr[:200])
    obj=json.loads(result.stdout)
    touch=[*cmd,'touch','--version','1','--origin',origin,'--candidate',obj['candidate'],'--generation']
    def renew():
        while not stop_ping[i].wait(1):
            t=subprocess.run([*touch,obj['generation']],capture_output=True)
            if t.returncode:return
            counts[i]+=1
    workers[i]=threading.Thread(target=renew,daemon=True)
    workers[i].start()
    assert subprocess.run([*touch,'wrong'],capture_output=True).returncode
    assert obj['ready'] and obj['run']==report['run'] and obj['candidate']==report['candidate']
    ready=json.loads(get(obj,'/__lab/ready'))
    assert ready['run']==obj['runId']
    assert all(obj[k]==v for k,v in ready.items() if k!='run')
    html=get(obj,obj['path']).decode()
    boot=get(obj,'/bootstrap.js').decode()
    assert obj['candidate'] in boot and obj['session'] in boot and '/bootstrap.js' in html
    entry=html.split('id="nsh-app">')[1].split('</script>')[0]
    bundle=get(obj,'/'+json.loads(entry)['code'])
    assert hashlib.sha256(bundle).hexdigest()==ready['entryHash']
    manifest=ready['manifest']
    assert set(manifest['files'])>={'bootstrap.js','index.html',json.loads(entry)['code'],*json.loads(entry)['chunks'].values()}
    assert hashlib.sha256(html.encode()).hexdigest()==manifest['files']['index.html']
    expected=json.dumps(dict(candidate=obj['candidate'],manifest=manifest),separators=(',',':')).encode()
    assert hashlib.sha256(expected).hexdigest()==obj['bundleHash']
    for name,digest in manifest['files'].items():
        chunk=get(obj,'/'+name)
        assert hashlib.sha256(chunk).hexdigest()==digest
        if f'LabV{i+5}-R0'.encode() in chunk:obj['target']=name
    assert 'target' in obj
    get(obj,'/__lab/ready',403,Host='example.org')
    get(obj,'/__lab/ready',403,Host='127.0.0.1:50123')
    get(obj,'/__lab/ready',403,Origin='http://localhost:1111')
    get(obj,'/api/fs/read',403)
    get(obj,'/api/fs/read?path=/home/invalid',403)
    get(obj,'/health')
    get(obj,'/api/model')
    get(obj,'/json/version',404)
    get(obj,'/__lab/notify',404)
    edit=subprocess.run([*cmd,'edit','--version','1','--file',report['changed_paths'][0],'--from','-','--revision','0'],input='!',capture_output=True,text=True)
    assert edit.returncode and 'Immutable' in edit.stdout
    return obj,cmd,proc
def stop(cmd,p):
    if p.poll() is None:
        subprocess.run([*cmd,'dispose'],check=True,capture_output=True)
        assert p.wait(timeout=30)==0
procs=[]
workers={}
counts={1:0,2:0}
stop_ping={i:threading.Event() for i in counts}
assert subprocess.check_output([lab,'live','host-status']).startswith(b'No live host')
try:
    with ThreadPoolExecutor(2) as pool:
        (a,ca,pa),(b,cb,pb)=pool.map(start,[1,2])
    for k in ['candidate','generation','run','session','socket']:assert a[k]!=b[k]
    assert a['bundleHash']!=b['bundleHash']
    for x,y in [(a,b),(b,a)]:
        get(x,'/api/session/'+y['session'],403)
        sessions=get(x,'/api/session')
        assert x['session'].encode() in sessions and y['session'].encode() not in sessions
    time.sleep(8)
    for idx in counts:assert counts[idx]>=5,counts
    stop_ping[1].set()
    workers[1].join()
    scratch=Path(a['socket']).parent
    assert scratch.parent==lab.parent/'live' and scratch.name.startswith('scratch.')
    prefix,name=a['target'].split('/',1)
    target=scratch/prefix.removeprefix('js-')/name
    assert target.resolve().is_relative_to(scratch)
    with target.open('ab') as f:f.write(b'\n// invalidated')
    get(a,'/'+a['target'],410)
    get(a,'/__lab/ready',410)
    stop(ca,pa)
    assert not Path(a['socket']).exists()
    assert json.loads(get(b,'/__lab/ready'))['generation']==b['generation']
    stop_ping[2].set()
    workers[2].join()
    start_idle=time.monotonic()
    while Path(b['socket']).exists() and time.monotonic()-start_idle<10:
        try:get(b,'/__lab/ready')
        except (ConnectionError,FileNotFoundError):break
        subprocess.run([*cb,'status'],capture_output=True)
        time.sleep(.35)
    assert pb.wait(timeout=4)==0
    (out/'checks.json').write_text(json.dumps(dict(heartbeats=counts,idle=time.monotonic()-start_idle,substitutionRejected=True)))
    assert not Path(b['socket']).exists()
    (out/'views.json').write_text(json.dumps([a,b],indent=2))
    print('Two interactive views passed.')
finally:
    for event in stop_ping.values():event.set()
    for p,cmd in procs:stop(cmd,p)
    subprocess.run([lab,'live','stop-host'],check=True,stdout=subprocess.DEVNULL)
