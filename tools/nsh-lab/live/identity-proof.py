"""Compare an isolated source copy with the running service without changing it."""
import json,pathlib,tempfile,subprocess,shutil
root=pathlib.Path(__file__).resolve().parent
live=root
out=pathlib.Path(tempfile.mkdtemp(dir=root/'runs',prefix='identity-'))
def preflight(folder,ok=True):
    p=subprocess.run([folder/'lab','preflight'],capture_output=True,text=True)
    assert (p.returncode==0)==ok,p.stderr[:200]
    return json.loads(p.stdout)
a=preflight(live)
assert a['active']==a['identity']
with tempfile.TemporaryDirectory(dir=root.parent) as tmp:
    copy=pathlib.Path(tmp)
    for f in a['manifest']['files']:shutil.copy2(live/f['path'],copy/f['path'])
    (copy/'host').mkdir()
    (copy/'host/service.sock').symlink_to(live/'host/service.sock')
    (copy/'unrelated-proof.mjs').write_text('throw Error("unrelated")')
    assert preflight(copy)==a
    runtime=copy/'control.mjs'
    initial=runtime.read_text()
    runtime.write_text(initial+'\n// preflight test\n')
    b=preflight(copy,False)
    assert b['identity']!=a['identity'] and b['active']==a['identity']
    (copy/'lazy.mjs').write_text('export default 1')
    runtime.write_text(initial+'\nexport const load=()=>import("./lazy.mjs")\n')
    c=preflight(copy,False)
    assert 'lazy.mjs' in [x['path'] for x in c['manifest']['files']]
    (copy/'lazy.mjs').write_text('export default 2')
    d=preflight(copy,False)
    assert c['identity']!=d['identity']
    (copy/'lazy.mjs').unlink()
    assert subprocess.run([copy/'lab','preflight'],capture_output=True).returncode!=0
    assert preflight(live)==a
    (out/'proof.json').write_text(json.dumps(dict(current=a,unrelated=a['identity'],changed=b['identity'],
        newDependency=c['identity'],changedDependency=d['identity'],missingRejected=True),indent=2))
print(out)
