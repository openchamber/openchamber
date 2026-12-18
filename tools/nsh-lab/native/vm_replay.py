"""Run in a private mount namespace with a disposable imported store."""
from pathlib import Path
import json,os,shutil,subprocess,sys,time
from transfer_probe import run,sha

base=Path.cwd()
if Path(__file__).resolve().parent != Path("/adapter") or not base.is_mount():
    raise RuntimeError("Use vm_replay.sh with a private import")
root=base/"transfer-work"
out=base/"transfer-results"
tc=Path(sys.argv[2])
kit=root/"kit"
store=root/"store"
os.umask(0o077)
cg=Path("/sys/fs/cgroup")/Path("/proc/self/cgroup").read_text().strip().split("::/")[1]
assert (cg/"cpu.max").read_text().strip()=="200000 100000"
assert int((cg/"memory.max").read_text())==4*1024**3
assert (cg/"memory.swap.max").read_text().strip()=="0"
assert sha(tc/"rustc")=="4b5fa0c9e8728ad557ac46724cfeee63b8e5849dd3c3e93f9f21ff32967730df"
assert sha(tc/"cargo")=="f5feea24962b670205ff7e8d9d465e4a2444f8e5b741beb063d3060d09c40f7f"
assert sha(kit/"bin/forge")=="d5bceafc6241ecd22f8ab98c7bd3c149651abdbfacca2c007c6fb185c69fe889"
assert sha(kit/"backend/librustc_codegen_forge.so")=="7d5f2d7e35aadc1d06e6db78969ba7bd88e4b29812ef2633f93bef17d98da7f7"

def guard():
    free=shutil.disk_usage(root).free
    mem=int(Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0])*1024
    psi=float(Path("/proc/pressure/memory").read_text().split()[1].split("=")[1])
    for _ in range(3):
        du=subprocess.run(["du","-sB1",base],capture_output=True)
        if not du.returncode:break
    du.check_returncode()
    used=int(du.stdout.split()[0])
    row=[time.time(),free,mem,psi,used,int((cg/"memory.peak").read_text())]
    with (out/"vm-guard.jsonl").open("a") as f:print(json.dumps(row),file=f)
    if used>2500*1024**2 or free<18*1024**3 or mem<12*1024**3 or psi>=1:raise RuntimeError(row)

def measure(label,axis):
    result=run(root,tc,kit,root/"a",store,out,label,axis,guard,{"CARGO_BUILD_JOBS":"2"})
    ref=json.loads((out/("edit.json" if axis=="Row" else "cold.json")).read_bytes())
    assert result["output"]==ref["output"] and result["style"]==ref["style"]
    print(label,"same binary:",result["binary"]==ref["binary"],flush=True)
    guard()
    return result

guard()
if sys.argv[1]=="import":
    assert not (root/"target").exists()
    measure("vm-import","Row")
    measure("vm-switch","Column")
    measure("vm-repeat","Row")
elif sys.argv[1]=="clean":
    assert (out/"vm-repeat.json").exists()
    for part in ("target","store","kit/cache","kit/scheduler","cargo/registry/src"):
        if (root/part).exists():shutil.rmtree(root/part)
    measure("vm-cold","Row")
    edited=measure("vm-edit","Column")
    assert "nsh_core" not in edited["hits"] and "lab_scene" not in edited["hits"]
    measure("vm-local","Row")
