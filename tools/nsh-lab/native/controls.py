"""Exercise interrupted publication, invalidation and hostile ambient build flags."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid

import native
import graph
from paths import state,private_run

def main():
    lab=native.root
    out=state/("controls-"+uuid.uuid4().hex[:10])
    out.mkdir()
    print(out,flush=True)
    with tempfile.TemporaryDirectory(dir=state) as tmp:
        tmp=Path(tmp)
        # The child owns only this throwaway copy. Kill it just before publication.
        sub=tmp/"native"
        sub.mkdir()
        setup="""
import native,sys
from pathlib import Path
native.state=Path(sys.argv[1])
native.cache=native.state/'cache'
"""
        child="""
import os,native
with native.exclusive():
    stage=native.cache/'.building/stage'
    stage.mkdir(parents=True)
    (stage/'scene').write_text('partial')
    os.kill(os.getpid(),9)
"""
        result=subprocess.run([sys.executable,"-EsB","-c",setup+child,sub],cwd=lab)
        if result.returncode!=-9 or not (sub/"cache/.building/stage/scene").exists():
            raise RuntimeError("control did not interrupt publication")
        recover="""
import native
with native.exclusive():
    assert not (native.cache/'.building').exists()
    inc=native.state/'incremental'
    inc.mkdir()
    with (inc/'oversize').open('wb') as f: f.truncate(1024**3+1)
assert not (native.state/'incremental').exists()
"""
        subprocess.run([sys.executable,"-EsB","-c",setup+recover,sub],cwd=lab,check=True)
        # Check the live recipe against a private cache. No shared artifact is modified.
        native.cache=tmp/"cache"
        layer,_=native.engine(native.DEFAULT)
        recipe=native.build_recipe(layer,[])
        slot=native.cache/native.digest(recipe)
        slot.mkdir(parents=True)
        (slot/"scene").write_text("broken")
        (slot/"manifest.json").write_text(json.dumps(dict(recipe=recipe,sha256="0"*64)))
        try:
            native.acquire(layer,False,[])
            raise RuntimeError("corruption not detected")
        except ValueError as error:
            if "damaged" not in str(error): raise
        graph.pin="0"*64
        try:
            native.acquire(layer,True,[])
            raise RuntimeError("modified toolchain manifest accepted")
        except ValueError as error:
            if "manifest" not in str(error): raise
        graph.pin=native.PIN["graph"]
        data=graph.verify()
        data["files"][str(graph.linker)]="0"*64
        assert graph.fingerprint(data,graph.prefixes)!=graph.pin
        poison=tmp/"poison"
        poison.write_text("#!/bin/sh\nexit 42\n")
        poison.chmod(0o700)
        env=dict(os.environ,RUSTC=str(poison),RUSTFLAGS="--bad-flag",RUSTC_WRAPPER=str(poison),
                 LIBRARY_PATH=str(tmp),CARGO_HOME=str(tmp),**private_run(out))
        for name in ("RUSTC","RUSTFLAGS","RUSTC_WRAPPER","LIBRARY_PATH","CARGO_HOME"):
            if name in graph.env(tmp): raise RuntimeError("leaked "+name)
        r=subprocess.run([lab/"lab","scene"],cwd=tmp,env=env,check=True,text=True,capture_output=True)
        receipt=json.loads(r.stdout)
        if not receipt["cacheHit"]: raise RuntimeError("expected primed cache")
        (out/"result.json").write_text(json.dumps(dict(interrupted=result.returncode,
            stageRemoved=True,oversizeRemoved=True,badRunnerRejected=True,pinChangeRejected=True,
            linkerChangeRejected=True,ambientFlagsExcluded=True,warm=receipt["key"]),indent=2))

if __name__=="__main__":
    main()
