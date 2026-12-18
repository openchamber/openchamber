"""Test two different scene inputs and a negative control, under one shared engine."""
from paths import state,private_run
import json
import os
from pathlib import Path
import statistics
import subprocess
import sys
import tempfile
import time
import uuid

root=Path(__file__).resolve().parent
tool=[sys.executable,root/"native.py"] if os.name=="nt" else [root.parent/"lab","native"]

def main():
    out=state/("proof-"+uuid.uuid4().hex[:10])
    out.mkdir()
    binding=private_run(out)
    print(out,flush=True)
    rows=[]
    def run(path,expected):
        start=time.monotonic()
        r=subprocess.run([*tool,"scene","--fixture",path],capture_output=True,text=True,
                         env=dict(os.environ,**binding))
        elapsed=time.monotonic()-start
        if r.returncode!=expected:
            raise RuntimeError((r.returncode,r.stderr,r.stdout))
        result=json.loads(r.stdout)
        rows.append({k:result[k] for k in ["key","input","cacheHit","seconds","receipt","mismatches"]}|
                    dict(wall=elapsed,exit=expected))
        return result
    base=root/"composer.json"
    alt=json.loads(base.read_text())
    alt["width"]=1280
    alt["steps"][0][0]["style"]["width"]=1280
    alt["steps"][1][1]["text"]="Desktop draft"
    alt["expect"][1]["textChanges"]["5"]="Desktop draft"
    for step in alt["expect"][:2]:
        for node in ["3","4"]:
            step["frames"][node][2]=1280
    desktop=out/"desktop.json"
    desktop.write_text(json.dumps(alt,indent=2))
    run(base,0)
    for i in range(10):
        run(desktop if i%2==0 else base,0)
    warm=rows[1:]
    alt["expect"][1]["frames"]["4"][1]+=1
    wrong=out/"wrong.json"
    wrong.write_text(json.dumps(alt,indent=2))
    run(wrong,1)
    signature=(out/"failure-id").read_text()
    (out/"control-id.txt").write_text(signature)
    run(base,0)
    if len(set(i["key"] for i in rows))!=1 or not all(i["cacheHit"] for i in rows[1:]):
        raise RuntimeError("scene variants failed to share the runner")
    if (out/"failure-id").exists() or not signature or len(set(i["input"] for i in warm))!=2:
        raise RuntimeError("missing negative control or stimulus")
    seconds=[r["wall"] for r in warm]
    summary=dict(median=statistics.median(seconds),maximum=max(seconds),minimum=min(seconds))
    (out/"result.json").write_text(json.dumps(dict(rows=rows,**summary),indent=2))
    print(summary)

if __name__=="__main__":
    main()
