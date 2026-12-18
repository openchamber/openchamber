"""Two synthetic lab authors, one SSH command per operation."""
import json,os,subprocess as sp,time,secrets,concurrent.futures,sys
from pathlib import Path
sys.dont_write_bytecode=True
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
from paths import client,host_mounts,remote,state,unit
os.umask(0o077)
if not client():
    if sys.argv[1:]!=['verify-cleanup']:sys.exit('Run this test on the client')
    root=state()
    assert not (root/'active').exists()
    assert not sp.check_output(['systemctl','--user','list-units','--no-legend',unit('box-*.service')]).strip()
    assert not host_mounts(root/'active')
    print(json.dumps({'activeUnits':0,'privateKiB':0,'sharedKiB':0,'hostMounts':0,'labKiB':int(sp.check_output(['du','-sk',root]).split()[0])}))
    sys.exit()
if len(sys.argv)!=2:sys.exit('Usage: python3 check.py NEW_REPORT.json')
report_path=Path(sys.argv[1]).resolve()
if report_path.exists() or report_path.is_relative_to(here.parent):sys.exit('Choose a new report outside the lab')
key=secrets.token_hex(6)
def call(author,*cmd,deny=False):
    env=dict(os.environ,NSH_LAB_AUTHOR='test-'+key+author)
    env.pop('OPENCODE_SESSION_ID',None)
    result=sp.run([here/'space',*cmd],env=env,capture_output=True,text=True,timeout=75)
    if deny:
        assert result.returncode==2 and 'error' in json.loads(result.stdout)
        return 'rejected'
    if result.returncode:raise RuntimeError(cmd,result.returncode,result.stdout[:160])
    return json.loads(result.stdout)
def both(a,b):
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        jobs=[pool.submit(call,*x) for x in [a,b]]
        return [j.result() for j in jobs]
out={}
a=b=c=None
try:
    out['new']=both(('a','new'),('b','new'))
    a,b=[v['box'] for v in out['new']]
    out['simultaneous']=both(('a','add',a,'s01'),('b','add',b,'s01'))
    x,y=out['simultaneous']
    assert x['unit']!=y['unit'] and x['session']['id']!=y['session']['id']
    assert x['startup']['mountNamespace']!=y['startup']['mountNamespace']
    out['bothLive']=both(('a','status',a),('b','status',b))
    assert all(v['live'] for v in out['bothLive'])
    out['foreign']=[call('b',op,a,deny=True) for op in ['status','destroy']]
    out['badAlias']=call('a','add',a,'unapproved',deny=True)
    out['add']=call('a','add',a,'s02')
    out['delete']=call('a','delete',a,'s01')
    assert out['delete']['session']['id'] is None
    out['assets']=call('a','assets',a)
    assert out['assets']['runtime']['packages']
    out['migrate']=call('a','migrate',a)
    assert out['migrate']['sessionsPreserved']
    out['restart']=call('a','restart',a)
    out['kill']=call('a','kill-runner',a)
    assert out['kill']['exitedProcesses']>=4 and out['kill']['seedIntact'] and out['kill']['privateMountGone']
    out['gone']=call('a','status',a,deny=True)
    a=None
    out['peer']=call('b','list',b)
    assert out['peer']['sessions']['s01']==y['session']['id'] and 's02' not in out['peer']['sessions']
    out['short']=call('a','new','short')
    c=out['short']['box']
    start=time.monotonic()
    time.sleep(14)
    out['idle']=call('b','status',b)
    assert not out['idle']['live']
    out['wake']=call('b','get',b,'s01')
    assert out['wake']['session']==y['session']
    out['destroy']=call('b','destroy',b)
    b=None
    time.sleep(max(0,33-(time.monotonic()-start)))
    out['ttl']=call('a','status',c,deny=True)
    c=None
    report=sp.check_output(remote('check.py',['verify-cleanup']))
    out['afterTTL']=json.loads(report)
    with report_path.open('x') as file:
        json.dump(out,file,indent=2)
    print({k:out[k] for k in ['simultaneous','kill','idle','wake','ttl']})
finally:
    for author,box in [('a',a),('b',b),('a',c)]:
        if box:
            try:call(author,'destroy',box)
            except RuntimeError:pass
