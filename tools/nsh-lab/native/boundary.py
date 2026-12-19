"""Exercise the verified-manifest handoff and failure signatures in a private store."""
from paths import state,private_run
import json, os, shutil, subprocess, sys, tempfile, uuid
from pathlib import Path
from native import DEFAULT, root, signature
sys.path.insert(0,str(root.parent/"integration"))
import compose

def main():
    out=state/("boundary-"+uuid.uuid4().hex[:10])
    out.mkdir()
    print(out,flush=True)
    results={}
    with tempfile.TemporaryDirectory(dir=state) as d:
        tmp=Path(d)
        env=dict(os.environ,NSH_LAB_STORE=str(tmp/"store"))
        def lab(*args):
            r=subprocess.run([root.parent/"lab",*args],env=env,stdout=subprocess.PIPE)
            result=json.loads(r.stdout)
            if r.returncode: raise ValueError((result,Path(result["checks"][0]["output"]).read_text()[:500]))
            return result
        lab("base","e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4",DEFAULT)
        base=lab("preview","--baseline")
        author=tmp/"author"
        folder="packages/nsh/patches/nsh"
        src=author/folder
        src.mkdir(parents=True)
        (src/"series").write_bytes((DEFAULT/folder/"series").read_bytes()+b"variant.patch\n")
        variants=Path(sys.argv[1])
        shutil.copyfile(variants/"ColumnReverse.patch",src/"variant.patch")
        lab("edit","reversed",author,folder+"/variant.patch",folder+"/series")
        reverse=lab("preview","reversed","--check",f"native={root/'lab'}")
        assert reverse["status"]=="pass" and not reverse["unverified_paths"]
        (out/"check.json").write_text(json.dumps(reverse,indent=2))
        specs=json.loads((variants/"Column.json").read_bytes())
        specs["expect"][0]["frames"]["4"][1]=31
        wrong=out/"same-input.json"
        wrong.write_text(json.dumps(specs))
        evidence=tmp/"evidence"
        evidence.mkdir()
        binding=private_run(evidence)
        def call(report,label,code):
            source=Path(report["source"])
            variables=dict(env,NSH_LAB_SOURCE=str(source),**binding,
                           NSH_LAB_CANDIDATE=report["candidate"],NSH_LAB_VERIFIED_MANIFEST=str(tmp/"manifest"))
            (evidence/"coverage.json").write_text("stale")
            r=subprocess.run([root/"lab","scene","--fixture",wrong],env=variables,capture_output=True,text=True)
            assert r.returncode==code and not (evidence/"coverage.json").exists(),(label,r.stderr,r.stdout[:200])
            failure=evidence/"failure-id"
            if code==1:
                receipt=json.loads(r.stdout)
                results[label]=[failure.read_text().strip(),receipt["mismatches"].copy()]
                return receipt
            assert not failure.exists()
            results[label]=r.stderr.strip()
        for label,report in (("one",base),("different",reverse),("again",base)):
            data=compose.encoded(compose.scan(Path(report["source"]),readonly=True))
            (tmp/"manifest").write_bytes(data)
            receipt=call(report,label,1)
        assert results["one"]==results["again"] and results["one"][0]!=results["different"][0]
        receipt["mismatches"].append([0,"mounts",5,6])
        assert signature(receipt)!=results["one"][0]
        both=signature(receipt)
        receipt["mismatches"].reverse()
        assert both==signature(receipt)
        call(reverse,"stale",2)
        (tmp/"manifest").write_bytes(data+b" ")
        call(base,"forged",2)
        (tmp/"manifest").write_bytes(data)
        path=Path(base["source"])/folder
        file=path/"series"
        original=file.read_bytes()
        path.chmod(0o755)
        for label in ("added","deleted","symlink","modified"):
            extra=path/"surprise.patch"
            if label=="added": extra.write_text("unexpected")
            else:
                file.unlink()
                if label=="symlink": file.symlink_to(DEFAULT/folder/"series")
                if label=="modified":
                    file.write_bytes(original+b" ")
                    file.chmod(0o444)
            if extra.exists(): extra.chmod(0o444)
            path.chmod(0o555)
            call(base,label,2)
            path.chmod(0o755)
            extra.unlink(missing_ok=True)
            file.unlink(missing_ok=True)
            file.write_bytes(original)
            file.chmod(0o444)
        path.chmod(0o555)
    (out/"result.json").write_text(json.dumps(results,indent=2))
    print(results)

if __name__=="__main__":
    main()
