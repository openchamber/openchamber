from paths import state,test_store
import atexit
import json,os,subprocess,uuid,shutil,time,sys
from window import DEFAULT,root,guard,compose,samples,sha
os.umask(0o077)
guard(True)
out=state/('repeat-'+uuid.uuid4().hex[:9]);out.mkdir();print(out,flush=True)
from contextlib import ExitStack
cleanup=ExitStack()
atexit.register(cleanup.close)
store=cleanup.enter_context(test_store())
env=dict(os.environ,NSH_LAB_STORE=str(store))
def lab(*args):return json.loads(subprocess.check_output([root.parent/'lab',*args],env=env,timeout=430))
lab('base',compose.SEALED_BASE,DEFAULT)
base=json.loads((state/'window-cache/base.json').read_bytes())
runs=[]
for label,(key,delta) in zip(['first','second'],samples(base)):
 path,data=next(iter(delta.items()));f=out/'author'/path;f.parent.mkdir(exist_ok=True,parents=True);f.write_bytes(data)
 lab('edit',label,out/'author',path);r=lab('preview',label);assert r['candidate']==key;runs.append(r['run'])
(out/'runs.json').write_text(json.dumps(runs));print(runs,flush=True)
evidence=__import__('pathlib').Path(runs[0])/'adapters/native';evidence.mkdir(exist_ok=True,parents=True)
for n in ['coverage.json','failure-id']:(evidence/n).write_text('preserve')
for label,flags in [('full',[]),('fast',['--quick'])]:
 guard();start=time.monotonic();r=lab('native','--from-run',runs[0],'window','--sessions','--next',runs[1],'--rollback',*flags);r['invocation']=time.monotonic()-start
 (out/(label+'.json')).write_text(json.dumps(r,indent=2));shutil.copytree(r['evidence'],out/label)
 for n in ['coverage.json','failure-id']:assert (evidence/n).read_text()=='preserve'
 print(label,[(e['png'][:8],e.get('mode'),round(e['wall'],3),round(e['cpu'],3)) for e in r['events']],flush=True)
for i in range(4):
 for ext in ['.png','-modules.json']:
  a,b=[out/d/('frame-'+str(i)+ext) for d in ('full','fast')]
  if ext=='.png':assert sha(a)==sha(b),(i,sha(a),sha(b))
  else:assert json.loads(a.read_bytes())==json.loads(b.read_bytes()),i
assert r['events'][2]['mode']=='literal'
print('matched all PNG, JS, BC28 and dependencies')
