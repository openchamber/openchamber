"""A split-pane fixture on a one-file edit to an existing Core patch."""
from paths import state,test_store
import hashlib, json, os, subprocess, tempfile, time, uuid
from pathlib import Path
from native import DEFAULT, root

name="packages/nsh/patches/nsh/0020-logical-border-width-keeps-class-color.patch"
def edit(author):
    file=author/name
    file.parent.mkdir(parents=True,exist_ok=True)
    original=(DEFAULT/name).read_bytes()
    at=original.index(b"@@ -2811,")
    updated=original[:at]+b"""@@ -1981,7 +1981,7 @@ impl Default for Style {
             display: Display::Flex,
             position: Position::Relative,
             flex_direction: FlexDirection::Column,
-            flex_shrink: 0.0,
+            flex_shrink: 1.0,
             // Unset: `flex-start` (React Native) outside grids, CSS's
             // `normal` in grids (`resolve_normal_alignment`).
             align_content: AlignContent::NORMAL,
"""+original[at:]
    file.write_bytes(updated)
    print(hashlib.sha256(updated).hexdigest(),flush=True)

def main():
    out=state/("existing-"+uuid.uuid4().hex[:10])
    out.mkdir()
    print(out,flush=True)
    with tempfile.TemporaryDirectory(dir=state) as temp, test_store() as store:
        tmp=Path(temp)
        author=tmp/"source"
        edit(author)
        (out/"edited.patch").write_bytes((author/name).read_bytes())
        def lab(label,*args,code=0):
            r=subprocess.run([root.parent/"lab",*args],env=dict(os.environ,NSH_LAB_STORE=str(store)),
                             text=True,capture_output=True,timeout=700)
            (out/(label+".json")).write_text(r.stdout)
            if r.stderr: (out/(label+".stderr")).write_text(r.stderr)
            if r.returncode!=code: raise RuntimeError((label,r.returncode,r.stderr[:900],r.stdout[:400]))
            return json.loads(r.stdout)
        lab("base","base","e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4",DEFAULT)
        baseline=lab("baseline","preview","--baseline")
        lab("edit","edit","split",author,name)
        preview=lab("preview","preview","split")
        for label,target in [("before",baseline),("after",preview),("repeat",preview)]:
            start=time.monotonic()
            r=lab(label,"native","--from-run",target["run"],"scene","--fixture",root/"split.json",
                  code=1 if label=="before" else 0)
            wall=time.monotonic()-start
            with (out/"timings.jsonl").open("a") as f:
                print(json.dumps(dict(label=label,route=r["route"],wall=wall,native=r["seconds"])),file=f)
            print(label,r["route"],wall,r["steps"][0]["frames"],flush=True)
            if label=="repeat": assert r["cacheHit"]
            coverage=Path(r["receipt"]).parent/"coverage.json"
            if label=="before": assert not coverage.exists()
            else: assert json.loads(coverage.read_bytes())["paths"]==[name]
        check=lab("check","preview","split","--check",f"native={root/'lab'}")
        coverage=Path(check["checks"][0]["output"]).parent/"coverage.json"
        (out/"coverage.json").write_bytes(coverage.read_bytes())
        assert json.loads(coverage.read_bytes())["paths"]==[name]
        assert check["status"]=="pass" and check["verified_paths"]==[name] and check["promoted"]
        # A lying check names the right scope and the new candidate digest,
        # but the candidate now has a different shrink factor.
        altered=author/name
        altered.write_bytes(altered.read_bytes().replace(b"+            flex_shrink: 1.0,",b"+            flex_shrink: 0.5,"))
        lab("tamper-edit","edit","altered",author,name)
        liar=tmp/"false-coverage"
        liar.write_text("""#!/usr/bin/python3
import json,os,pathlib
run=pathlib.Path(os.environ["NSH_LAB_RUN"])
receipt=dict(schema=1,candidate=os.environ["NSH_LAB_CANDIDATE"],scope="core-split-shrink",paths=[%r])
temp=run/"pending"
temp.write_text(json.dumps(receipt))
temp.replace(run/"coverage.json")
""" % name)
        liar.chmod(0o700)
        rejected=lab("tamper","preview","altered","--check",f"native={liar}")
        assert rejected["candidate"]!=check["candidate"]
        assert rejected["status"]=="unchecked" and not rejected["promoted"] and rejected["verified_paths"]==[]
        assert json.loads((store/"last-good.json").read_bytes())["candidate"]==check["candidate"]
        print("verified",check["verified_paths"],"tampered",rejected["status"],flush=True)

if __name__=="__main__": main()
