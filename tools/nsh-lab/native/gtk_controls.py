"""Execute in the window launcher inside a private X server."""
from paths import state
import os, json, shutil, tempfile, uuid
from pathlib import Path
from window import root,guard,host,bytecode,compile_module,environment,sha
from hot_window import cache,private_app
import gtk_frame as g
os.umask(0o077)
guard(True)
out=state/('controls-'+uuid.uuid4().hex[:9]);out.mkdir()
result={'evidence':str(out)}
with tempfile.TemporaryDirectory() as tmp:
    work=Path(tmp);env=environment(work)
    for n in ('module','grab'): shutil.copy2(cache/n,work/n)
    app=work/'app';private_app(app)
    paths=[Path(host),Path("nsh/app.json"),bytecode("AppContent.js"),
           next(p.relative_to(app) for p in (app/"nsh/assets").rglob("*") if p.is_file() and p.stat().st_size)]
    result["in_place"]={}
    for rel in paths:
        local=app/rel
        original=cache/"app"/rel
        before=sha(original)
        assert not local.samefile(original)
        with local.open("r+b") as f:
            first=f.read(1)
            f.seek(0);f.write(bytes([first[0]^1]));f.flush()
            assert sha(local)!=before and sha(original)==before
            f.seek(0);f.write(first)
        assert sha(local)==before
        result["in_place"][str(rel)]=before
    name='AppContent.js';src=(cache/'js'/name).read_text();dst=app/bytecode(name)
    for tag,addition in [('load','throw new Error("failed import control");'),('late','setTimeout(()=>{throw new Error("late failure control")},350);')]:
        (work/name).write_text(src+'\n'+addition)
        compile_module(work,env,work,name)
        (work/'pending.nshc').replace(dst)
        try: g.capture(app/host,work,env,out,tag,False,None,True)
        except (RuntimeError,ValueError) as ex:
            result[tag]=str(ex)[:350]
        else: raise RuntimeError('false positive '+tag)
        logs=(work/'gtk.log').read_text(errors='replace')
        (out/(tag+'.log')).write_text('\n'.join(l[:280] for l in logs.splitlines() if 'ERROR' in l or 'startup' in l or 'failure control' in l or 'exception' in l.lower())[:1400])
    dst.unlink();shutil.copy2(cache/'app'/bytecode(name),dst)
    read=g.read_frame
    seen=[]
    def dirty(exe,work,env,out,label,server,home,marker,quick):
        assert not server.settings and not (home/'poison').exists() and home not in seen
        seen.append(home)
        if label=='dirty':
            server.settings['nativePoison']=True
            (home/'poison').write_text('poison')
        return read(exe,work,env,out,label,server,home,marker,quick)
    g.read_frame=dirty
    for label in ('dirty','clean'):
        g.capture(app/host,work,env,out,label,False,None,True)
        assert not seen[-1].exists()
    result['clean']=sha(out/'clean.png')
    assert result['clean']==sha(g.reference_frame)
    result['isolated']=len(seen)==2
(out/'result.json').write_text(json.dumps(result,indent=2))
print(json.dumps(result))
