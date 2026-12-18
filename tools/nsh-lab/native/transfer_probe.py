"""Offline Forge store experiment. One target, no scheduler or shared Cargo writes."""
from pathlib import Path
import hashlib,json,os,shutil,signal,subprocess,time,resource,sys

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def cpu():
    u=resource.getrusage(resource.RUSAGE_CHILDREN)
    return u.ru_utime+u.ru_stime

def run(root,tc,kit,work,store,out,label,axis,guard,extra=None):
    style=work/"core/src/style.rs"
    old=(root/"style.base").read_text()
    assert old.count("flex_direction: FlexDirection::Column,")==1
    style.write_text(old.replace("flex_direction: FlexDirection::Column,",f"flex_direction: FlexDirection::{axis},"))
    env=dict(HOME=str(root),TMPDIR=str(root),PATH=f"{tc}:/usr/bin:/bin",CARGO_HOME=str(root/"cargo"),
             CARGO_NET_OFFLINE="true",CARGO_INCREMENTAL="0",CARGO_BUILD_JOBS="3",CARGO_PROFILE_DEV_DEBUG="0",
             FORGE_HOME=str(kit),FORGE_STORE=str(store),FORGE_OFFLINE="1",FORGE_CARGO=str(tc/"cargo"),
             FORGE_RUSTC=str(tc/"rustc"),FORGE_VERBOSE="1",CARGO_TARGET_DIR=str(root/"target"))
    env.update(extra or {})
    log=out/(label+".log")
    guard()
    with log.open("wb") as stream:
        t=time.monotonic();c=cpu()
        p=subprocess.Popen([kit/"bin/forge","build","--offline","--locked"],cwd=work,env=env,stdout=stream,stderr=stream,start_new_session=True)
        try:
            while True:
                try: p.wait(timeout=2);break
                except subprocess.TimeoutExpired:guard()
        finally:
            if p.poll() is None:os.killpg(p.pid,signal.SIGKILL);p.wait()
    elapsed=time.monotonic()-t
    cost=cpu()-c
    if p.returncode:raise RuntimeError(log.read_text()[-900:])
    binary=root/"target/debug/lab-scene"
    output=[subprocess.check_output([binary,str(w),axis.lower()],cwd=work,env=env,text=True) for w in (390,1280)]
    info=[s for s in log.read_text().splitlines() if s.startswith("forge:") and ("hit " in s or "compiled" in s or "store" in s)]
    result=dict(label=label,axis=axis,elapsed=elapsed,cpu=cost,style=sha(style),binary=sha(binary),output=output,
                hits=[s.split("hit ")[1].split()[0] for s in info if "hit " in s],summary=info[-2:])
    (out/(label+".json")).write_text(json.dumps(result,indent=2))
    print(label,elapsed,cost,result["summary"],flush=True)
    return result

if __name__=="__main__":
    from paths import state
    from bench import root,seed,base,tc,forge,guard
    from engine import tree,BASE_HASH
    from native import REVISION
    os.umask(0o077)
    guard(True)
    assert os.getenv("LAB_GUARDED")=="1"
    temp=state/"transfer-work"
    out=state/"transfer-results"
    work=temp/"a"
    kit=temp/"kit"
    store=temp/"store"
    if sys.argv[1]=="initial":
        temp.mkdir();out.mkdir()
        src=seed/"nsh/nsh-patched-0.9.0"/REVISION/"crates/nsh-core"
        assert tree(src)==BASE_HASH
        shutil.copytree(src,work/"core")
        shutil.copyfile(work/"core/src/style.rs",temp/"style.base")
        (work/"src").mkdir()
        shutil.copyfile(root/"benchmark.rs",work/"src/main.rs")
        lock=Path(sys.argv[2])/"Cargo.lock"
        if sha(lock)!="06b64b39029630cc60ecad752230c0491c0bf3edee20be96333924636a476294":
            raise ValueError("expected the offline benchmark lock from lab native bench")
        shutil.copyfile(lock,work/"Cargo.lock")
        (work/"Cargo.toml").write_text('[package]\nname="lab-scene"\nversion="0.1.0"\nedition="2024"\n[dependencies]\nnsh-core={path="core"}\n')
        for part in ["cache","index"]:shutil.copytree(seed/"cargo-home/registry"/part,temp/"cargo/registry"/part)
        for rel in ("bin/forge","backend/librustc_codegen_forge.so","manifest.json"):
            (kit/rel).parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(forge/rel,kit/rel)
        for label,axis in [("cold","Column"),("edit","Row"),("local","Column")]:
            run(temp,tc,kit,work,store,out,label,axis,guard)
    elif sys.argv[1]=="move":
        shutil.copytree(work,temp/"b")
        shutil.rmtree(temp/"target")
        run(temp,tc,kit,temp/"b",store,out,"relocated","Row",guard)
