"""Compare sealed incremental rlib + scene, cdylib + fixed loader, and one fused executable."""
from paths import state
import json,os,subprocess,tempfile,time,resource,sys,hashlib,shutil
from pathlib import Path
from bench import guard,root,sha
from ready import rustc,build,core,link
import engine,graph
from native import REVISION,PIN

def cost():
    u=resource.getrusage(resource.RUSAGE_CHILDREN)
    return u.ru_utime+u.ru_stime

def fused(src,dst,deps,kind,inc):
    fp=json.loads((core.parents[1]/"fingerprint/lib-nsh_core.json").read_bytes())
    args=["--edition=2024","--crate-name=nsh_core","--crate-type="+kind,"--emit=link","-Cdebuginfo=0","-Cstrip=debuginfo",
          "-Ccodegen-units=64",f"-Cincremental={inc}","src/lib.rs","-o",str(dst),f"-Clinker={graph.linker}"]
    for feature in json.loads(fp["features"]):args+=["--cfg",f'feature="{feature}"']
    for name,binding in deps["bindings"].items():args+=["--extern",f"{name}={binding}"]
    for flag,ext in [("dependency",(".rlib",".so")),("native",(".a",))]:
        for folder in sorted({Path(p).parent for p in deps["files"] if Path(p).is_relative_to(build) and Path(p).suffix in ext}):
            args.append(f"-L{flag}={folder}")
    env=graph.env(dst.parent)
    env.update(CARGO_PKG_VERSION="0.9.0",CARGO_MANIFEST_DIR=str(src),CARGO_PKG_NAME="nsh-core")
    rsp=dst.parent/"rust.args";rsp.write_text("\n".join(args)+"\n")
    subprocess.run([rustc,"@"+str(rsp)],cwd=src,env=env,check=True,timeout=200)

def inject(src,kind,scene):
    code=scene.read_text().replace("extern crate nsh_core;","").replace("use nsh_core::{","use crate::{").replace("fn main() {","pub fn run() {")
    body="\nmod lab_runner {\n"+code+"\n}\n"
    body+=('''#[unsafe(no_mangle)]
pub extern "C" fn lab_scene_v1() { lab_runner::run(); }
''' if kind=="cdylib" else "fn main(){lab_runner::run();}\n")
    path=src/"src/lib.rs"
    path.write_text(path.read_text()+body)

def run(tmp,out,kind,deps,direct):
    src,_=engine.prepare(tmp,REVISION,[])
    env=graph.env(tmp)
    inc=tmp/"incremental"
    if kind=="rlib":engine.state=tmp
    else:inject(src,kind,root/"scene.rs")
    setup=time.monotonic();setup_cpu=cost()
    if kind=="cdylib":
        (tmp/"loader.c").write_text('''#include <dlfcn.h>
#include <stdio.h>
int main(void) {
    void *handle=dlopen("./liblab.so",RTLD_NOW|RTLD_LOCAL);
    if(!handle){puts(dlerror());return 2;}
    void (*run)(void)=dlsym(handle,"lab_scene_v1");
    if(!run)return 3;
    run();
    return 0;
}
''')
        subprocess.run(["cc","-O2","loader.c","-ldl","-o","scene"],env=env,cwd=tmp,check=True)
    setup=time.monotonic()-setup;setup_cpu=cost()-setup_cpu
    style=src/"src/style.rs";base=style.read_text()
    results=[]
    sequence=[("Column",0),("Row",0),("Row",1),("Column",1),("Column",0)]
    if direct:sequence=sequence[1:]+sequence[1:2]
    for i,(axis,shrink) in enumerate(sequence):
        guard()
        style.write_text(base.replace("flex_direction: FlexDirection::Column,",f"flex_direction: FlexDirection::{axis},").replace("flex_shrink: 0.0,",f"flex_shrink: {shrink}.0,"))
        exe=tmp/"scene";artifact=tmp/"liblab.so" if kind=="cdylib" else exe
        t=time.monotonic();c=cost()
        if kind=="rlib":
            lib=tmp/"libnsh_core.rlib"
            engine.compile_core(src,lib,deps)
            compiled=time.monotonic()-t
            link(tmp,root/"scene.rs",deps,lib)
        else:
            fused(src,artifact,deps,kind,inc)
            compiled=time.monotonic()-t
        elapsed=time.monotonic()-t
        cpu=cost()-c
        def scene(*args,data=None):
            return subprocess.check_output([exe,*args],env=env,cwd=tmp,input=data,text=True,timeout=10)
        started=time.monotonic()
        proof=[scene(str(w),axis.lower()) for w in (390,1280)]
        for fixture in ("composer","split"):
            proof.append(scene("json",data=(root/(fixture+".json")).read_text()))
        assert json.loads(proof[-1].splitlines()[0])["frames"]["3"][2]==(150 if shrink else 200)
        execution=time.monotonic()-started
        record=dict(kind=kind,i=i,style=sha(style),elapsed=elapsed,compile=compiled,cpu=cpu,bytes=artifact.stat().st_size,artifact=sha(artifact),
                    loaderSeconds=setup if not i else 0,loaderCpu=setup_cpu if not i else 0,execution=execution,
                    output=proof,loader=sha(exe) if kind=="cdylib" else None,usage=guard())
        results.append(record);print(kind,i,round(elapsed,3),round(cpu,3),flush=True)
        (out/(kind+".json")).write_text(json.dumps(results,indent=2))
        if kind!="rlib":
            ref=json.loads((out/"rlib.json").read_bytes())[i]
            assert (ref["style"],ref["output"])==(record["style"],proof)
    assert results[0]["output"]==results[-1]["output"]
    if kind=="cdylib":assert len({r["loader"] for r in results})==1

if __name__=="__main__":
    assert os.getenv("LAB_GUARDED")=="1"
    os.umask(0o077)
    guard(True)
    direct=sys.argv[1:2]==["--direct"]
    out=state/("dynamic-direct" if direct else "dynamic-results")
    out.mkdir(exist_ok=True)
    assert graph.pin==PIN["graph"]
    deps=graph.verify()
    for kind in sys.argv[2 if direct else 1:]:
        assert kind in ("rlib","cdylib","bin")
        with tempfile.TemporaryDirectory(dir=state) as tmp:run(Path(tmp),out,kind,deps,direct)
        assert graph.verify()==deps
