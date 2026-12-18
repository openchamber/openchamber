import base64,json,os,secrets,select,socket,subprocess,sys,time,urllib.request as http,urllib.error as errors
from pathlib import Path
assert [n for _,n in socket.if_nameindex()]==['lo']
pw=secrets.token_hex(32)
record=None
env=dict(os.environ,OPENCODE_PASSWORD=pw,OPENCODE_SERVER_PASSWORD=pw,OPENCODE_DISABLE_AUTOUPDATE='1',
         OPENCODE_DISABLE_MODELS_FETCH='1',OPENCHAMBER_HOST='127.0.0.1',OPENCHAMBER_RELAY_HOST='off',
         OPENCODE_HOST='http://127.0.0.1:4167',OPENCODE_SKIP_START='true',OPENCHAMBER_DATA_DIR='/sandbox/oc')
def start(*cmd):
    return subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=env)
def call(method='GET',sid='',title=None,port=4168):
    headers={'content-type':'application/json','x-opencode-directory':'%2Fsandbox'}
    if port==4167:headers['Authorization']='Basic '+base64.b64encode(('opencode:'+pw).encode()).decode()
    url=f'http://127.0.0.1:{port}/api/session'+('/'+sid if sid else '')
    body=json.dumps({'title':title}).encode() if title else None
    with http.urlopen(http.Request(url,body,headers,method=method),timeout=8) as r:
        data=r.read()
        if record is not None:
            record.append([method,'/api/session'+('/'+sid if sid else ''),title,r.status,data.decode()])
        return json.loads(data)['data'] if data and method!='DELETE' else True
def ready(proc,port):
    for _ in range(250):
        if proc.poll()!=None:
            raise RuntimeError(f'{port} exited {proc.returncode}')
        try:call(port=port);return
        except errors.HTTPError as e:
            if e.code not in [502,503]:raise
        except OSError:pass
        time.sleep(.04)
    raise TimeoutError(port)
def rss(p):
    return int(Path(f'/proc/{p.pid}/status').read_text().split('VmRSS:')[1].split()[0])
def emit(value):print(json.dumps(value),flush=True)
def stop(p):
    p.terminate()
    try:p.wait(4)
    except subprocess.TimeoutExpired:p.kill();p.wait()
audit=Path('/app/assets.cjs').exists()
if audit:
    assert any(' /sandbox ' in line and ' - overlay ' in line for line in Path('/proc/self/mountinfo').read_text().splitlines())
    emit({'mounted':True,'namespace':os.readlink('/proc/self/ns/mnt')})
oc=start('opencode','serve','--hostname','127.0.0.1','--port','4167')
ready(oc,4167)
web=start('node',*(['--require','/app/assets.cjs'] if audit else []),'/app/packages/web/server/index.js','--port','4168')
ready(web,4168)
emit({'rssKiB':[rss(oc),rss(web)]})
while select.select([sys.stdin],[],[],float(sys.argv[1]))[0]:
    line=sys.stdin.readline()
    if not line:break
    action,*args=json.loads(line)
    if action=='crash':
        oc.kill();oc.wait();web.kill();web.wait();sys.exit(9)
    if action=='stop':break
    if action=='list':emit({r['title']:r['id'] for r in call()})
    elif action=='assets' and audit:
        import hashlib
        files=sorted(set(Path('/tmp/modules').read_text().splitlines()))
        assets={}
        versions={}
        for name in files:
            path=Path(name)
            if not name.startswith('/app/') or not path.is_file():continue
            assets[name]=hashlib.sha256(path.read_bytes()).hexdigest()
            if '/node_modules/' in name:
                pkg=Path(name.rsplit('/node_modules/',1)[0])/'node_modules'
                parts=name.rsplit('/node_modules/',1)[1].split('/')
                meta=pkg.joinpath(*parts[:2 if parts[0].startswith('@') else 1])/'package.json'
                if meta.is_file():
                    info=json.loads(meta.read_text())
                    versions[str(meta)]=info.get('version')
        emit({'loadedFiles':len(assets),'sha256':hashlib.sha256(json.dumps(assets,sort_keys=True).encode()).hexdigest(),'packages':versions})
    elif action=='record':record=[];emit(True)
    elif action=='tape':emit(record);record=None
    elif action=='integrity':
        import sqlite3
        con=sqlite3.connect('file:.local/share/opencode/opencode.db?mode=ro',uri=True)
        emit([con.execute('pragma integrity_check').fetchone()[0],con.execute('select length(data) from lab_size').fetchone()[0]])
        con.close()
    elif action=='add':emit(call('POST',title=args[0])['id'])
    elif action=='delete':emit(call('DELETE',sid=args[0]))
    else:raise ValueError()
stop(web);stop(oc)
