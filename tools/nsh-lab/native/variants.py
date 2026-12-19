"""Demonstrate a new Rust variant, a second edit, and switching back."""
from paths import state,test_store
from pathlib import Path
import difflib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

from native import DEFAULT, REVISION, root, seed, exclusive
from bench import guard

def run():
    out=state/("variants-"+uuid.uuid4().hex[:10])
    out.mkdir()
    print(out,flush=True)
    rows=[]
    guard(True)
    tool=root.parent/"lab"
    with tempfile.TemporaryDirectory(dir=state) as tmp, test_store() as store:
        tmp=Path(tmp)
        def invoke(name,*args,code=0):
            r=subprocess.run([tool,*args],text=True,capture_output=True,env=dict(os.environ,NSH_LAB_STORE=str(store)),timeout=640)
            (out/(name+".json")).write_text(r.stdout)
            if r.stderr: (out/(name+".stderr")).write_text(r.stderr)
            if r.returncode!=code:
                raise RuntimeError((name,r.returncode,r.stderr[:1200],r.stdout[:800]))
            return json.loads(r.stdout)
        invoke("base","base","e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4",DEFAULT)
        baseline=invoke("baseline","preview","--baseline")
        previews={"Column":baseline}
        author=tmp/"author"
        pkg=author/"packages/nsh"
        pkg.mkdir(parents=True)
        sealed=DEFAULT/"packages/nsh"
        patches=pkg/"patches/nsh"
        patches.mkdir(parents=True)
        series=(sealed/"patches/nsh/series").read_bytes()
        path="crates/nsh-core/src/style.rs"
        text=(seed/"nsh/nsh-patched-0.9.0"/REVISION/path).read_text()
        route="--route" in sys.argv
        modes=["Column","ColumnReverse","ColumnReverse"] if route else ["Column","Row","RowReverse","Row","Column"]
        for number,mode in enumerate(modes):
            if mode not in previews:
                guard(True)
                updated=text.replace("flex_direction: FlexDirection::Column,",f"flex_direction: FlexDirection::{mode},")
                patch="".join(difflib.unified_diff(text.splitlines(True),updated.splitlines(True),"a/"+path,"b/"+path))
                (patches/"variant.patch").write_text(patch)
                (out/f"{mode}.patch").write_text(patch)
                (patches/"series").write_bytes(series+b"variant.patch\n")
                invoke(mode+"-edit","edit",mode,author,"packages/nsh/patches/nsh/variant.patch","packages/nsh/patches/nsh/series")
                previews[mode]=invoke(mode+"-preview","preview",mode)
            rect={"Row":[128,0,176,40],"RowReverse":[86,0,176,40],"ColumnReverse":[0,408,176,40],"Column":[0,32,176,40]}[mode]
            spec={"width":390,"height":844,"steps":[[
                {"id":2,"parent":1,"style":{"width":390,"height":480}},
                {"id":3,"parent":2,"style":{"width":128,"height":32}},
                {"id":4,"parent":2,"style":{"width":176,"height":40},"text":"Session"}
            ]],"expect":[{"frames":{"4":rect},"textChanges":{"4":"Session"}}]}
            fixture=out/(mode+".json")
            fixture.write_text(json.dumps(spec,indent=2))
            preview=previews[mode]
            args=["native","--from-run",preview["run"]]
            start=time.monotonic()
            receipt=invoke(f"{number}-{mode}",*args,"scene","--fixture",fixture)
            seconds=time.monotonic()-start
            if receipt["candidate"]!=preview["candidate"] or receipt["status"]!="core-pass":
                raise RuntimeError("lost candidate binding")
            evidence=Path(receipt["receipt"]).parent
            coverage=evidence/"coverage.json"
            paths=["packages/nsh/patches/nsh/"+p for p in ["series","variant.patch"]] if mode!="Column" else []
            if json.loads(coverage.read_bytes())!=dict(schema=1,candidate=preview["candidate"],
                    scope="core-default-axis" if paths else "core-scene",paths=paths):
                raise RuntimeError("invalid coverage")
            shutil.copyfile(coverage,out/f"{number}-{mode}-coverage.json")
            rows.append(dict(mode=mode,wall=seconds,key=receipt["key"],hit=receipt["cacheHit"],
                             route=receipt["route"],acquire=receipt["acquireSeconds"],
                             scene=receipt["seconds"],candidate=receipt["candidate"],
                             frame=receipt["steps"][0]["frames"]["4"],edit=receipt["artifact"].get("edit")))
            print(rows[-1],flush=True)
            (out/"result.json").write_text(json.dumps(rows,indent=2))
            if route and number==2:
                check=invoke("promotion-check","preview",mode,"--check",f"native={root/'lab'}")
                if check["checks"][0]["coverage"]["paths"]!=paths or check["candidate"]!=receipt["candidate"]:
                    raise ValueError("integration did not accept Core coverage")
                if rows[2]["route"]!="ready" or rows[1]["key"]!=rows[2]["key"]:
                    raise ValueError("missed ready runner")
                return
            if number==1 and not route:
                invoke("negative",*args,"scene","--fixture",out/"Column.json",code=1)
                if coverage.exists(): raise RuntimeError("stale positive coverage")
                sig=(evidence/"failure-id").read_text()
                invoke("recovery",*args,"scene")
                if (evidence/"failure-id").exists() or not coverage.exists(): raise RuntimeError("failed recovery")
                (out/"negative-id.txt").write_text(sig)
        if len(set(r["key"] for r in rows))!=3 or not rows[3]["hit"] or not rows[4]["hit"]:
            raise ValueError("did not share compiled variants")
        for kind,file in (("tsx","packages/nsh/App.tsx"),("rust","packages/nsh/ext/openchamber-native/src/lib.rs")):
            target=author/file
            target.parent.mkdir(parents=True,exist_ok=True)
            target.write_bytes((DEFAULT/file).read_bytes()+b"\n// outside Core\n")
            invoke(kind+"-edit","edit",kind,author,file)
            other=invoke(kind+"-preview","preview",kind)
            stale=Path(other["run"])/"adapters/native/coverage.json"
            stale.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(out/"1-Row-coverage.json",stale)
            reject=invoke(kind+"-reject","native","--from-run",other["run"],"scene",code=2)
            if reject["status"]!="out-of-scope" or stale.exists(): raise ValueError("unrelated change accepted")
        guard()

if __name__=="__main__":
    run()
