"""Supervise a private build and terminate its process group on resource pressure."""
from paths import state
from pathlib import Path
import json, os, signal, subprocess, sys, tempfile
from bench import guard, root

def main():
    guard(True)
    with tempfile.NamedTemporaryFile(dir=state,mode="w",prefix="guard-",suffix=".jsonl",delete=False) as telemetry:
        allowed={k:v for k,v in os.environ.items() if k in ("NSH_NATIVE_OWNER","NSH_LAB_CONFIG","NSH_LAB_SOURCE","NSH_LAB_BASE","NSH_LAB_RUN","NSH_LAB_CANDIDATE","NSH_LAB_VERIFIED_MANIFEST","NSH_LAB_BASE_SOURCE","NSH_LAB_CHANGED_PATHS")}
        p=subprocess.Popen([sys.executable,"-EsB",root/"native.py",*sys.argv[1:]],start_new_session=True,
                           env=dict(allowed,PATH="/usr/bin:/bin",LAB_GUARDED="1"))
        try:
            while True:
                print(json.dumps(guard()),file=telemetry,flush=True)
                try:
                    return p.wait(timeout=0.8)
                except subprocess.TimeoutExpired:
                    pass
        finally:
            if p.poll() is None:
                os.killpg(p.pid,signal.SIGKILL)
                p.wait()

if __name__=="__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print(f"Native build guard failed: {error}", file=sys.stderr)
        sys.exit(2)
