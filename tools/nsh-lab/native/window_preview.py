"""End-to-end smoke through the real compose store and --from-run adapter."""
from paths import state,test_store
from pathlib import Path
import json, os, shutil, subprocess, tempfile, time, uuid
from window import DEFAULT,root,samples,compose,inputs,guard

def main():
    guard(True)
    out=state/("gtk-preview-"+uuid.uuid4().hex[:10])
    out.mkdir()
    print(out,flush=True)
    with tempfile.TemporaryDirectory(dir=state) as d, test_store() as store:
        tmp=Path(d)
        def lab(*args):
            return json.loads(subprocess.check_output([root.parent/"lab",*args],env=dict(os.environ,NSH_LAB_STORE=str(store)),timeout=430))
        lab("base","e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4",DEFAULT)
        base=compose.scan(DEFAULT,readonly=True)
        runs=[]
        editor="packages/nsh/src/ui/composer/Composer.tsx"
        source=(DEFAULT/editor).read_bytes()
        probe=source.replace(b"            placeholder={placeholder()}\n",b"",1)
        assert probe!=source
        import hashlib
        key=compose.digest(compose.encoded({**base,editor:["f",hashlib.sha256(probe).hexdigest()]}))
        for label,(key,delta) in zip(["orange","blue","diagnostic"],[*samples(base),(key,{editor:probe})]):
            path,data=next(iter(delta.items()))
            file=tmp/"author"/path
            file.parent.mkdir(exist_ok=True,parents=True)
            file.write_bytes(data)
            lab("edit",label,tmp/"author",path)
            preview=lab("preview",label)
            assert preview["candidate"]==key
            runs.append(preview)
            (out/(label+".json")).write_text(json.dumps(preview,indent=2))
            (out/(label+".tsx")).write_bytes(data)
            guard()
        t=time.monotonic()
        result=lab("native","--from-run",runs[0]["run"],"window","--next",runs[1]["run"],"--next",runs[2]["run"],"--rollback")
        wall=time.monotonic()-t
        shutil.copytree(result["evidence"],out/"captures")
        events=result["events"]
        assert [e["key"] for e in events[1:4]]==[r["candidate"] for r in runs]
        assert events[1]["frame"]["orange"]>5000 and events[2]["frame"]["blue"]>5000
        assert not any(e["frame"]["orange"] or e["frame"]["blue"] for e in (events[0],events[-1]))
        assert events[0]["key"]==events[-1]["key"] and not events[-1]["compiled"]
        rejected=[]
        for path in ["packages/nsh/nsh.json","packages/nsh/ext/openchamber-native/src/lib.rs","packages/nsh/nsh-rust.lock"]:
            altered={**base,path:["f","0"*64]}
            try: inputs(base,DEFAULT,altered,compose.digest(compose.encoded(altered)))
            except ValueError as error:
                if "requires a different" not in str(error): raise
                rejected.append(path)
            else: raise RuntimeError("accepted incompatible host input")
        print(wall,rejected,flush=True)
        (out/"result.json").write_text(json.dumps(dict(wall=wall,rejected=rejected,**{k:v for k,v in result.items() if k!="wall"}),indent=2))

if __name__=="__main__": main()
