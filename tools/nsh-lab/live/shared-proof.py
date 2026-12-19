"""Exercise independent compose previews via their public live commands."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import subprocess
import time
import tempfile
import math
import re
import resource
import uuid
import hashlib

cli=argparse.ArgumentParser()
cli.add_argument('count',type=int)
cli.add_argument('--reuse')
cli.add_argument('--stage',action='store_true')
cli.add_argument('--thin',action='store_true')
cli.add_argument('--matrix',action='store_true')
args=cli.parse_args()
os.environ['PYTHONDONTWRITEBYTECODE']='1'
root=Path(__file__).resolve().parent
lab=root.parent/'lab'
from shared import setting
base=Path(setting('local','base'))
work=Path(args.reuse) if args.reuse else Path(tempfile.mkdtemp(dir=root/'runs',prefix='authors-'))
print(work,flush=True)
store=work/'store'
file='packages/nsh/src/ui/form-dock.tsx'
original=(base/file).read_text()
def compose(*flags):
    return json.loads(subprocess.check_output([lab,'--store',store,*flags],text=True))
if not args.reuse:
    compose('base','e48fb08b',base)
def client(i):
    runfile=work/f'{i}.json'
    title=f'Author-{i:02d}'
    changed=original.replace('{title()}</Text>\n        <If','{"'+title+' " + title()}</Text>\n        <If')
    if not runfile.exists():
        path=work/title/file
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(changed)
        compose('edit',title,work/title,file)
        report=compose('preview',title,*(['--thin'] if args.thin else []))
        runfile.write_text(json.dumps(report))
    report=json.loads(runfile.read_text())
    run=Path(report['run'])
    evidence=run/'adapters/live'
    env=dict(os.environ)
    cmd=[str(lab),'live','--from-run',str(run)]
    if args.stage:
        evidence.mkdir(parents=True,exist_ok=True)
        (run/'paths.json').write_text(json.dumps([file]))
        env.update(NSH_LAB_SOURCE=report['source'],NSH_LAB_BASE_SOURCE=str(base),NSH_LAB_CHANGED_PATHS=str(run/'paths.json'),
                   NSH_LAB_RUN=str(evidence),NSH_LAB_CANDIDATE=report['candidate'])
        cmd=[str(Path(os.environ['NSH_PRIVATE_LAB'])/'live/lab')]
    def invoke(*flags,data=None,negative=False):
        p=subprocess.run([*cmd,*flags],input=data,text=True,capture_output=True,env=env,timeout=180)
        assert (p.returncode==0)!=negative,(p.returncode,p.stdout[:180],p.stderr[:250])
        if negative and not p.stdout:return {}
        return json.loads(p.stdout)
    return dict(i=i,title=title,source=changed,cmd=cmd,call=invoke,env=env,evidence=evidence,candidate=report['candidate'])

def start(c):
    c['process']=subprocess.Popen([*c['cmd'],'serve','--shared','--idle-seconds','300','--park-seconds','180'],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,env=c['env'])
    for line in c['process'].stdout:
        if line.startswith('READY'):
            c['ready']=(time.monotonic()-startTime)*1000
            return
        print(line.strip()[:300],flush=True)
    raise RuntimeError('attach failed')

def dispose(c):
    proc=c.get('process')
    if proc and proc.poll() is None:
        try:
            c['call']('dispose')
            assert proc.wait(timeout=30)==0
        finally:
            if proc.poll() is None:proc.terminate()

def inspect(c):
    marker=json.loads((c['evidence']/'live.json').read_text())
    assert marker['candidate']==c['candidate']
    item=c['call']('status')['versions'][0]
    assert c['title']+' Questions' in item['formText'], item['formText'][:70]
    assert item['state']['focused'] and item['state']['blur']==0
    assert len(set(item['sidebar']))==1,(c['i'],len(set(item['sidebar'])))
    c['before']=item
    c['host']=marker['host']
    c['call']('shot','--version','1')
    assert c['call']('status')['versions']==[item],'shot changed state'

def edit(c):
    flags=['edit','--version','1','--file',file,'--from','-']
    src=c['source'].replace(c['title'],c['title']+'-updated')
    t=time.monotonic()
    receipt=c['call'](*flags,'--revision','0',data=src)
    c['ms']=(time.monotonic()-t)*1000
    value=receipt['version']
    assert receipt['mode']=='hot' and value['state']==c['before']['state']
    assert c['title']+'-updated Questions' in value['formText']
    c['call']('shot','--version','1')
    assert c['call']('status')['versions'][0]==value
    c['call'](*flags,'--revision','1',data=src+'!',negative=True)
    assert c['call']('status')['versions'][0]==value
    c['after']=value

def record(clients):
    data=[{k:x for k,x in c.items() if k in ('i','host','before','after','candidate','ms')} for c in clients]
    (work/'proof.json').write_text(json.dumps(data,indent=2))

def stats(values):
    a=sorted(values)
    return dict(n=len(a),p50=a[math.ceil(len(a)*.5)-1],p95=a[math.ceil(len(a)*.95)-1],maximum=max(a))
def host():
    return json.loads(subprocess.check_output([lab,'live','host-status']))
def cliCPU():
    r=resource.getrusage(resource.RUSAGE_CHILDREN)
    return r.ru_utime+r.ru_stime
def valid(c,item,label,paused=False):
    assert not item['errors'] and not item['frozen'] and not item['parked']
    assert re.findall(r'Author-[\w-]+ Questions',item['formText'])==[label+' Questions'],item['formText'][:80]
    assert set(item['sidebar'])=={'NSH lab '+item['state']['value'].split(':')[0].split(' ')[1]},item['sidebar']
    old=c['before']
    for key in ['session','generation','form','context']:assert old[key]==item[key]
    assert item['state']==dict(old['state'],blur=int(paused)),item['state']
def mutate(c,n,paused=False):
    label=c['title']+f'-r{n:02d}'
    src=c['source'].replace(c['title'],label)
    rid=uuid.uuid4().hex
    flags=['edit','--version','1','--file',file,'--from','-','--revision',str(n-1),'--request-id',rid]
    receipt=c['call'](*flags,data=src)
    ms=(time.monotonic()-startTime)*1000
    item=receipt['version']
    assert receipt['mode']=='hot' and item['revision']==n
    valid(c,item,label,paused)
    saved=json.loads((c['evidence']/f'requests/{rid}.json').read_text())
    assert saved['status']=='committed' and saved['result']==receipt
    assert saved['sourceHash']==hashlib.sha256(src.encode()).hexdigest()
    c['times'].append(dict(revision=n,ms=ms,hot=receipt['totalMs'],id=rid,label=label))
    c['after']=item
    c['last']=flags,src,receipt
def replay(c):
    flags,src,receipt=c['last']
    assert c['call'](*flags,data=src)==receipt
    assert 'different' in c['call'](*flags,data=src+' ',negative=True)['error']
    assert c['call']('request','--request-id',flags[-1])['result']==receipt
    c['call']('shot','--version','1')
    c['call']('edit','--version','1','--file',file,'--from','-','--revision','20',data=src+'!',negative=True)
    assert c['call']('status')['versions']==[c['after']]
def cleaned(c):
    data=json.loads((c['evidence']/'cleanup.json').read_text())
    assert data['contexts']==[c['before']['context']] and not data['residual'] and not data['errors'],data
    assert data['removedSessions']==[c['before']['session']]
    assert not (c['evidence']/'live.json').exists()
    return data
def disk(path):
    return int(subprocess.check_output(['du','-s','-B1',path]).split()[0])
def matrix():
    global startTime
    summary={}
    assert subprocess.check_output([lab,'live','host-status']).startswith(b'No live host.')
    def save():
        (work/'matrix.json').write_text(json.dumps(summary,indent=2))
    for kind in ['cold','warm']:
        cliStart=cliCPU()
        startTime=time.monotonic()
        all_do(start)
        data=summary[kind]=dict(ms=stats([c['ready'] for c in clients]),host=host(),cliCPU=cliCPU()-cliStart)
        print(kind,data['ms'],flush=True)
        save()
        all_do(inspect)
        assert len({c['host'] for c in clients})==1 and len({c['candidate'] for c in clients})==args.count
        for key in ['session','context','form','generation']:
            assert len({c['before'][key] for c in clients})==len(clients)
        for c in clients:valid(c,c['before'],c['title'])
        if kind=='cold':
            all_do(dispose)
            data['cleanup']=[cleaned(c) for c in clients]
            data['empty']=host()
            assert data['empty']['leases']==0
            save()
    assert summary['cold']['host']['host']==summary['warm']['host']['host']
    assert subprocess.run([lab,'live','stop-host'],capture_output=True).returncode!=0
    sizes=[disk(store/'overlays'/c['candidate']) for c in clients]
    summary['disk']={'overlayBytes':sum(sizes),'perOverlay':stats(sizes),'logicalBytes':sum((store/'overlays'/c['candidate']/file).stat().st_size for c in clients),'metadata':{d:disk(store/d) for d in ['deltas','plans','authors','blobs']}}
    for c in clients:c['times']=[]
    summary['pre']=host()
    cliStart=cliCPU()
    for n in range(1,21):
        startTime=time.monotonic()
        all_do(lambda c:mutate(c,n))
    summary['cliEditCPU']=cliCPU()-cliStart
    summary['post']=host()
    summary['elapsed']=stats([r['ms'] for c in clients for r in c['times']])
    summary['engine']=stats([r['hot'] for c in clients for r in c['times']])
    summary['batches']=stats([max(c['times'][n]['ms'] for c in clients) for n in range(20)])
    print('matrix',summary['elapsed'],flush=True)
    record(clients)
    save()
    all_do(replay)
    summary['replays']=len(clients)
    summary['requestsBytes']=sum(disk(c['evidence']/'requests') for c in clients)
    time.sleep(17)
    def asleep(c):
        item=c['call']('status')['versions'][0]
        assert item['frozen'] and item['state']==c['before']['state']
    all_do(asleep)
    summary['frozen']=host()
    startTime=time.monotonic()
    mutate(clients[0],21,True)
    summary['oneWake']=clients[0]['times'][-1]
    for c in clients[1:]:asleep(c)
    startTime=time.monotonic()
    all_do(lambda c:mutate(c,21,True) if c is not clients[0] else None)
    summary['wake']=stats([c['times'][-1]['ms'] for c in clients])
    summary['rounds']=[c['times'] for c in clients]
    save()
    dispose(clients[0])
    all_do(lambda c:None if c is clients[0] else valid(c,c['call']('status')['versions'][0],c['title']+'-r21',True))
    all_do(dispose)
    summary['cleanup']=[cleaned(c) for c in clients]
    summary['empty']=host()
    assert summary['empty']['leases']==0
    save()
    print('Independent HMAC matrix passed',flush=True)

with ThreadPoolExecutor(max_workers=args.count) as pool:
    clients=[client(i+1) for i in range(args.count)]
    def all_do(fn):
        jobs=[pool.submit(fn,c) for c in clients]
        errors=[j.exception() for j in jobs if j.exception()]
        if errors:raise errors[0]
    try:
        if args.matrix:
            matrix()
            raise SystemExit(0)
        startTime=time.monotonic()
        all_do(start)
        print('ready',args.count,time.monotonic()-startTime,flush=True)
        all_do(inspect)
        record(clients)
        assert len({c['host'] for c in clients})==1
        assert len({c['candidate'] for c in clients})==len(clients)
        hostcmd=[Path(os.environ['NSH_PRIVATE_LAB'])/'live/lab' if args.stage else root/'lab']
        metrics=json.loads(subprocess.check_output([*hostcmd,'host-status']))
        (work/'host.json').write_text(json.dumps(metrics))
        assert subprocess.run([*hostcmd,'stop-host'],capture_output=True).returncode!=0
        for key in ['session','context','form','generation']:
            assert len({c['before'][key] for c in clients})==len(clients)
        all_do(edit)
        record(clients)
        dispose(clients[0])
        def verify(c):
            if c!=clients[0]:assert c['call']('status')['versions']==[c['after']]
        all_do(verify)
        print('Independent authors passed',args.count,flush=True)
    finally:
        all_do(dispose)
