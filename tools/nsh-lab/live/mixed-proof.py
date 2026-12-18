"""Six independent previews on the private staging service, never the live unit."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json,os,subprocess,tempfile,time

root=Path(__file__).resolve().parent
from shared import setting
lab=Path(os.environ['NSH_PRIVATE_LAB']).resolve(strict=True)/'live/lab'
assert lab.resolve()!=root/'lab'
work=Path(tempfile.mkdtemp(dir=root/'runs',prefix='mixed-'))
print(work,flush=True)
base=Path(setting('local','base'))
store=Path(os.environ['NSH_PROOF_STORE']).resolve(strict=True)
dock='packages/nsh/src/ui/form-dock.tsx'
scenario=json.loads((root/'sidebar.json').read_text())
custom=work/'my-screen.json'
custom.write_text(json.dumps(dict(path=scenario['path'],actions=scenario['actions'])))
names=['form','sidebar','style','action','invalid','sleep']
def start(i):
    name=names[i]
    report=json.loads(subprocess.check_output([root.parent/'lab','--store',store,'preview',f'Author-{i+1:02d}','--thin']))
    source=store/'overlays'/report['candidate']
    run=Path(report['run'])/'adapters/live'
    paths=work/f'{name}.json'
    paths.write_text(json.dumps(report['changed_paths']))
    env=dict(os.environ,NSH_LAB_SOURCE=str(source),NSH_LAB_BASE_SOURCE=str(base),NSH_LAB_SOURCE_MODE='delta',
             NSH_LAB_CHANGED_PATHS=str(paths),NSH_LAB_CANDIDATE=report['candidate'],NSH_LAB_RUN=str(run))
    flags=['--scenario',custom] if name=='sidebar' else []
    p=subprocess.Popen([lab,'serve','--shared','--park-seconds','120' if name=='sleep' else '0',*flags],stdout=subprocess.PIPE,text=True,env=env)
    processes.append((p,env,run))
    assert p.stdout.readline().startswith('READY'),name
    def call(*args,data=None,negative=False):
        r=subprocess.run([lab,*args],env=env,capture_output=True,input=data,text=True,timeout=60)
        assert (r.returncode==0)!=negative,(name,r.stdout[:200],r.stderr[:150])
        return json.loads(r.stdout)
    marker=json.loads((run/'live.json').read_text())
    before=call('shot','--version','1')
    return name,call,(source/dock).read_text(),before,marker['host']
def test(entry):
    name,call,src,before,host=entry
    original=before['version']
    path=dock
    if name=='sidebar':
        path=scenario['path']
        src=(base/path).read_text().replace(*scenario['replace'])
    elif name=='style':src=src.replace('text-foreground">{"Author-03','text-primary font-bold">{"Author-03')
    elif name=='action':src=src.replace('onPress={() => step.set(i)}','onPress={() => step.set(1 - i)}')
    elif name=='invalid':src+='\nexport const invalid = ('
    else:src=src.replace('Author-',name+'-')
    asleep=name=='sleep'
    if asleep:assert call('status')['versions'][0]['frozen']
    r=call('edit','--version','1','--revision','0','--file',path,'--from','-',data=src,negative=name=='invalid')
    if name=='invalid':
        assert not r['ok'] and call('status')['versions']==[original]
    else:
        assert r['mode']=='hot',(name,r['mode'])
        assert r['version']['state']==dict(original['state'],blur=int(asleep))
        assert r['version']['generation']==original['generation']
        if name in ('form','sleep'):assert name+'-' in r['version']['formText']
    after=call('shot','--version','1')
    result=dict(name=name,host=host,context=original['context'],before=before['path'],after=after['path'],state=after['version']['state'],mode=r.get('mode','rejected'))
    if name=='action':
        def click(i):
            call('click','--version','1','--revision','1','--generation',original['generation'],'--selector',f'[data-testid="composer-live-form-step-{i}"]')
            time.sleep(.35)
            return call('status')['versions'][0]
        first=click(1)
        assert 'Retry limit' not in first['formText'] and not first['state']['custom']
        second=click(0)
        assert second['state']['value']==original['state']['value']
        result['roundtrip']=True
    return result
assert subprocess.check_output([lab,'host-status']).startswith(b'No live host.')
processes=[]
try:
    with ThreadPoolExecutor(6) as pool:
        clients=list(pool.map(start,range(6)))
        assert len(set(c[-1] for c in clients))==1
        time.sleep(17)
        results=list(pool.map(test,clients))
        assert len({r['context'] for r in results})==6
        for name,call,*_ in clients:
            item=call('status')['versions'][0]
            assert len(set(item['sidebar']))==1 and not item['errors'],name
    (work/'proof.json').write_text(json.dumps(results,indent=2))
    proof=Path(setting('local','proof'))
    node=proof/'tools/usr/bin/node'
    subprocess.run([node,'-e',"""
    const fs=require('node:fs'),assert=require('node:assert/strict')
    const {PNG}=require(process.env.NSH_PROOF+'/inputs/seal-chat/proofs/ref-ad80162f/node_modules/.bun/pngjs@5.0.0/node_modules/pngjs')
    const read=f=>PNG.sync.read(fs.readFileSync(f)).data
    const ref=read(process.argv[1]),proof=JSON.parse(fs.readFileSync('proof.json'))
    for(const r of proof.filter(r=>['style','sidebar'].includes(r.name))){
      const a=read(r.before),b=read(r.after)
      let changed=0,reference=0
      const sidebar=r.name==='sidebar'
      for(let y=sidebar?104:300;y<(sidebar?125:820);y++)for(let x=sidebar?1043:290;x<(sidebar?1145:990);x++){
        const i=(y*1360+x)*4
        if(a.readUInt32LE(i)!==b.readUInt32LE(i))changed++
        if(b.readUInt32LE(i)!==ref.readUInt32LE(i))reference++
      }
      assert(changed>30,r.name+' '+changed)
      r.changedPixels=changed
      if(sidebar){assert.equal(reference,0);r.ordinaryDifferent=reference}
    }
    fs.writeFileSync('proof.json',JSON.stringify(proof,null,2))
    """,Path(os.environ['NSH_ORDINARY_FRAME']).resolve(strict=True)],cwd=work,check=True,
        env=dict(PATH='/usr/bin:/bin',LANG='C.UTF-8',NSH_PROOF=str(proof)))
finally:
    for p,env,run in processes:
        if p.poll() is None:
            subprocess.run([lab,'dispose'],env=env,stdout=subprocess.DEVNULL)
            p.wait(timeout=30)
    subprocess.run([lab,'stop-host'],stdout=subprocess.DEVNULL,check=True)
    for _,_,run in processes:
        c=json.loads((run/'cleanup.json').read_text())
        assert not c['errors'] and not c['residual'] and len(c['removedSessions'])==1
print('Mixed host passed')
