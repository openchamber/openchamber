"""Run inside the guarded Linux unit only. No network or shared Cargo writes."""
from paths import state
import hashlib, json, os, shutil, signal, subprocess, sys, tempfile, time
from pathlib import Path

from paths import root,proof,base as source
from ready import seed,rustc
base = source/"packages/nsh"
tc = rustc.parent
forge = proof / "tools/forge-v0.2.1"
gib = 1024**3
def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()

def guard(initial=False,bench=False):
    free = shutil.disk_usage(state).free
    mem = int(Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0])*1024
    psi = float(Path("/proc/pressure/memory").read_text().split()[1].split("=")[1])
    for attempt in range(3):
        measure=subprocess.run(["/usr/bin/du","-sB1",state],capture_output=True,env={"LC_ALL":"C"})
        if not measure.returncode: break
        if attempt==2 or not measure.stderr or not all(s.endswith(b"No such file or directory") for s in measure.stderr.splitlines()):
            measure.check_returncode()
    usage=int(measure.stdout.split()[0])
    if free < (35 if bench else 20)*gib or mem < (18 if initial else 12)*gib or psi >= 1 or usage > 4*gib:
        raise RuntimeError((free,mem,psi,usage))
    return [time.time(),free,mem,psi,usage,*os.getloadavg()]

def build(tmp, out, incremental=False, llvm_only=False):
    patches = base/"patches/nsh"
    revision = hashlib.sha256("".join(sha(patches/name)+"  -\n" for name in
        ["crates","series",*filter(None,(patches/"series").read_text().splitlines())]).encode()).hexdigest()
    crate = seed/"nsh/nsh-patched-0.9.0"/revision/"crates/nsh-core"
    tree = hashlib.sha256("".join(f"{p.relative_to(crate)}:{sha(p)}\n" for p in sorted(crate.rglob("*")) if p.is_file()).encode()).hexdigest()
    work = tmp/"scene"
    (work/"src").mkdir(parents=True)
    shutil.copytree(crate,work/"core")
    shutil.copyfile(base/"nsh-rust.lock",work/"Cargo.lock")
    shutil.copyfile(root/"benchmark.rs",work/"src/main.rs")
    (work/"Cargo.toml").write_text('[package]\nname="lab-scene"\nversion="0.1.0"\nedition="2024"\n[dependencies]\nnsh-core={path="core"}\n')
    for part in ["cache","index"]:
        shutil.copytree(seed/"cargo-home/registry"/part,tmp/"cargo/registry"/part)
    if not llvm_only:
        for rel in ("bin/forge","backend/librustc_codegen_forge.so","manifest.json"):
            (tmp/"kit"/rel).parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(forge/rel,tmp/"kit"/rel)
    env = dict(HOME=str(tmp), TMPDIR=str(tmp), PATH=f"{tc}:/usr/bin:/bin", CARGO_HOME=str(tmp/"cargo"),
               CARGO_NET_OFFLINE="true", CARGO_INCREMENTAL="0", CARGO_BUILD_JOBS="4", CARGO_PROFILE_DEV_DEBUG="0",
               FORGE_HOME=str(tmp/"kit"),FORGE_STORE=str(tmp/"store"),FORGE_OFFLINE="1",
               FORGE_CARGO=str(tc/"cargo"),FORGE_RUSTC=str(tc/"rustc"),FORGE_VERBOSE="1")
    style = work/"core/src/style.rs"
    src = style.read_text()
    assert src.count("flex_direction: FlexDirection::Column,")==1
    (out/"input.json").write_text(json.dumps(dict(revision=revision,tree=tree,scene=sha(work/"src/main.rs"),
        forge=None if llvm_only else sha(tmp/"kit/bin/forge"),backend=None if llvm_only else sha(tmp/"kit/backend/librustc_codegen_forge.so"),rustc=sha(tc/"rustc"),
        lock=sha(work/"Cargo.lock"),edit="Style::default flex_direction Column to Row",env=env),indent=2))
    runs=[]
    for iteration in range(5):
        row=iteration%2==1
        if iteration:
            # Each edit changes the scene's direction. A later edit with the
            # same direction also changes the real default shrink factor.
            changed=src.replace("flex_direction: FlexDirection::Column,", "flex_direction: FlexDirection::Row,") if row else src
            if incremental and iteration>=2:
                changed=changed.replace("flex_shrink: 0.0,",f"flex_shrink: {iteration//2}.0,",1)
            style.write_text(changed)
        compilers=[("llvm",tc/"cargo")]
        if not llvm_only:
            compilers.append(("forge",tmp/"kit/bin/forge"))
        for name,exe in compilers:
            env["CARGO_TARGET_DIR"]=str(tmp/name)
            env["CARGO_INCREMENTAL"]="1" if incremental and name=="llvm" else "0"
            label=f"{iteration}-{name}"
            with (out/(label+".log")).open("w") as log, (out/"guard.jsonl").open("a") as telemetry:
                sample=guard()
                start=time.monotonic()
                p=subprocess.Popen([exe,"build","--offline","--message-format=json-render-diagnostics",*(["--locked"] if runs else [])],
                    cwd=work,env=env,stdout=log,stderr=log,start_new_session=True)
                try:
                    while True:
                        print(json.dumps([label,*sample]),file=telemetry,flush=True)
                        try:
                            rc=p.wait(timeout=1)
                            break
                        except subprocess.TimeoutExpired:
                            sample=guard()
                finally:
                    if p.poll() is None:
                        os.killpg(p.pid,signal.SIGKILL)
                        p.wait()
                elapsed=time.monotonic()-start
            if rc:
                raise RuntimeError(f"{label}: exit {rc}, see {out}")
            built=[]
            fresh=[]
            for line in (out/(label+".log")).read_text().splitlines():
                if line.startswith('{"reason":"compiler-artifact"'):
                    item=json.loads(line)
                    (fresh if item["fresh"] else built).append(item["target"]["name"])
            binary=tmp/name/"debug/lab-scene"
            outputs=[subprocess.check_output([binary,str(w),"row" if row else "column"],env=env,cwd=work,text=True) for w in [390,1280]]
            record=dict(label=label,seconds=elapsed,incremental=env["CARGO_INCREMENTAL"],style=sha(style),lock=sha(work/"Cargo.lock"),binary=sha(binary),built=built,
                        fresh=len(fresh),output=outputs,usage=guard())
            if name=="forge" and outputs != runs[-1]["output"]:
                raise RuntimeError("output mismatch")
            runs.append(record)
            (out/"runs.json").write_text(json.dumps(runs,indent=2))
            print(label,elapsed,len(built),len(fresh),flush=True)
            if iteration==0:
                shutil.copyfile(work/"Cargo.lock", out/"Cargo.lock")

if __name__=="__main__":
    if os.environ.get("LAB_GUARDED")!="1": raise SystemExit("use ./lab bench")
    if sys.argv[1:] not in ([],["--incremental"],["--llvm-only"]): raise SystemExit("expected --incremental or --llvm-only")
    llvm_only="--llvm-only" in sys.argv
    guard(True,bench=not llvm_only)
    out=Path(tempfile.mkdtemp(prefix="ab-",dir=state))
    print(out,flush=True)
    with tempfile.TemporaryDirectory(prefix="work-",dir=state) as tmp:
        build(Path(tmp),out,llvm_only or "--incremental" in sys.argv,llvm_only)
