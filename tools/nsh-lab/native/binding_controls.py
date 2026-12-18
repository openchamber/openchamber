"""Linux only, under the same resource guard as proof_fast.py."""
from paths import state
from pathlib import Path
import json,os,shutil,tempfile,uuid,fcntl
import window as w
import hot_window as hot

os.umask(0o077)
lock=(state/".lock").open("a")
fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
w.guard(True)
out=state/("binding-"+uuid.uuid4().hex[:9]);out.mkdir()
print(out,flush=True)
result={}
with tempfile.TemporaryDirectory(dir=state) as d:
    work=Path(d)
    env=w.environment(work)
    state=hot.prepare(work,env)
    assert not (work/"packages").exists(), "prime the cache first"
    rel="packages/nsh/src/ui/render-composer-form.tsx"
    raw=(w.DEFAULT/rel).read_text()
    anchor='{renderDraftTitle(draft().heading, draft().projectLabel ?? null)}'
    replacement=r'{false ? <Text>PHANTOM TITLE</Text> : <Text>{"PHANTOM\u0020TITLE"}</Text>}'
    first=raw.replace(anchor,replacement).encode()
    second=first.replace(b">PHANTOM TITLE<",b">CHANGED GHOST<")
    assert first!=second
    js,changed,_,mode=hot.generation(work,env,{rel:first},state)
    assert mode=="bundle" and len(changed)==1
    name=changed[0]
    emitted=(js/name).read_bytes()
    result["unique_count"]=emitted.count(b"`PHANTOM TITLE`")
    assert result["unique_count"]==1
    offsets=hot.qualify(work,env,rel,first,js,name,state)
    assert not offsets
    js2,changed2,_,mode2=hot.generation(work,env,{rel:second},state)
    assert mode2=="bundle" and changed2==changed and (js2/name).read_bytes()==emitted
    result.update(module=name,first=hot.digest(emitted),second=w.sha(js2/name),offsets=offsets,mode=mode2)
    (out/"first.tsx").write_bytes(first)
    (out/"second.tsx").write_bytes(second)
    # Make a private source tree with the same input layout before codegen.
    original=w.DEFAULT
    private=work/"private"
    for package in ("nsh","ui","sdk","account-core","web"):
        src=original/"packages"/package
        dest=private/"packages"/package
        dest.parent.mkdir(exist_ok=True,parents=True)
        shutil.copytree(src,dest,symlinks=True)
    victim=private/"packages/nsh/App.tsx"
    victim.chmod(0o600)
    victim.write_bytes(victim.read_bytes()+b"\n// drift\n")
    w.DEFAULT=private
    try:
        other=work/"other";other.mkdir()
        hot.generation(other,w.environment(other),{rel:first},state)
    except ValueError as exc:
        assert "copied base differs" in str(exc) and "App.tsx" in str(exc)
        result["base"]=str(exc)
    else: raise AssertionError("accepted changed base")
    finally:
        w.DEFAULT=original
        for parent,dirs,files in os.walk(private): Path(parent).chmod(0o700)
(out/"result.json").write_text(json.dumps(result,indent=2))
print(json.dumps(result))
