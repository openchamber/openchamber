"""Profile the public adapter plus the same immutable snapshot at each boundary."""
from paths import state,test_store
import json, os, subprocess, sys, tempfile, time, uuid
from native import root, DEFAULT
sys.path.insert(0,str(root.parent/"integration"))
import compose

def main():
    out=state/("profile-"+uuid.uuid4().hex[:10])
    out.mkdir()
    print(out,flush=True)
    with test_store() as store:
        env=dict(os.environ,NSH_LAB_STORE=str(store))
        def lab(*args):
            return json.loads(subprocess.check_output([root.parent/"lab",*args],env=env))
        lab("base","ad80162f4a9542c5c01107b6ef5556d1a036c0e0",DEFAULT)
        preview=lab("preview","--baseline")
        run=preview["run"]
        rows=[]
        for _ in range(3):
            t=time.monotonic()
            receipt=lab("native","--from-run",run,"scene")
            end=time.monotonic()
            _,_,_,manifest=compose.read_preview(run)
            after=time.monotonic()
            assert compose.digest(compose.encoded(manifest))==receipt["candidate"]
            row=dict(wall=end-t,composeAndStartup=end-t-receipt["seconds"],
                     independentReadPreview=after-end,**receipt.get("timings",{}),
                     acquire=receipt["acquireSeconds"],sceneAndReceipt=receipt["seconds"]-receipt["prepareSeconds"])
            print(row,flush=True)
            rows.append(row)
            (out/"result.json").write_text(json.dumps(rows,indent=2))

if __name__=="__main__":
    main()
