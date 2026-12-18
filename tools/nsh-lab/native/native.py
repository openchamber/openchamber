"""Run an NSH Core scene on a machine with a sealed native build."""
from paths import state, evidence
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
from ready import core, link, root, rustc, seed, windows
import graph

REVISION = "35127c8b0782b8c5a339a244bb0c6a99f6bc31c488206d5245b4f54fa9b93c03"
LOCK = "7bdb7ea4cd30eab891288cdf415da2be53dd2fbef3780257a45272ff0dad950a"
PIN = {
    "graph": graph.pin,
    "rustc": "f541bdcfb8aa8d620aaefd9d61ef2766261e8aac163f63e210935093d72f92d2" if windows else "4b5fa0c9e8728ad557ac46724cfeee63b8e5849dd3c3e93f9f21ff32967730df",
    "core": "293D56DA580613E3E6D285DBAEED7F245F422FAA58E24FF9CE7AAE214BB5E8F7".lower() if windows else "211d448c9bed2694540f293d326ab074ccc01f252112e0559290b30f2e1d0e83",
    "fingerprint": "bfa0b1bbb28389f1952edfa4741b4795f583b1c6ad31e247b390fc4f707006c9" if windows else "f1e58e034ab367644de28a3e9844e6d94d3af114d143d52a774af87ed6541cfb",
}
from paths import base as DEFAULT
cache = state/"cache"
SCOPE = "nsh-core layout and mount only"
CORE_CRATE_TYPE = "bin"
BASE_MANIFEST="9ce5351f41e2bb458731af5a9ec4f617d7a5f43e8a6bbb0046581fec2ee8c6c6"

class Unsupported(ValueError):
    pass

class NeedsBuild(Exception):
    pass

def candidate_scope(source):
    supplied=os.environ.get("NSH_LAB_VERIFIED_MANIFEST")
    expected=os.getenv("NSH_LAB_CANDIDATE")
    if source==DEFAULT and not expected and supplied is None:
        return [],{}
    if windows:
        raise Unsupported("Windows checks only the pinned Core, not application candidates")
    sys.path.insert(0,str(root.parent/"integration"))
    import compose
    if supplied is None:
        manifest=compose.scan(source,readonly=True)
        if expected and compose.digest(compose.encoded(manifest))!=expected:
            raise ValueError("candidate digest mismatch")
    else:
        file=Path(supplied)
        if not expected or not os.getenv("NSH_LAB_SOURCE") or file.is_symlink() or not file.is_file():
            raise ValueError("unbound or invalid verified manifest")
        raw=file.read_bytes()
        if hashlib.sha256(raw).hexdigest()!=expected:
            raise ValueError("verified manifest digest mismatch")
        manifest=json.loads(raw)
        if not isinstance(manifest,dict) or compose.encoded(manifest)!=raw:
            raise ValueError("invalid verified manifest encoding")
        folder="packages/nsh/patches"
        lock="packages/nsh/nsh-rust.lock"
        for rel in ("","packages","packages/nsh",folder,lock):
            path=source/rel
            if path.is_symlink() or path.stat().st_mode&0o222 or (rel!=lock and not path.is_dir()):
                raise ValueError("redirected or writable Core input")
        actual=compose.scan(source/folder,readonly=True)
        subtree={p[len(folder)+1:]:v for p,v in manifest.items() if p.startswith(folder+"/")}
        if actual!=subtree or any(v[0]=="l" for v in actual.values()) or compose.describe(source/lock)[0]!=manifest.get(lock):
            raise ValueError("Core inputs differ from verified manifest")
    series="packages/nsh/patches/nsh/series"
    sealed=(DEFAULT/series).read_bytes()
    if not (source/series).is_file() or (source/series).is_symlink():
        raise Unsupported("missing or redirected series")
    incoming=(source/series).read_bytes()
    if not incoming.startswith(sealed):
        raise Unsupported("only extensions to the sealed series are supported")
    names=incoming[len(sealed):].decode().splitlines()
    prefix="packages/nsh/patches/nsh/"
    for name in names:
        if not name.endswith(".patch") or "/" in name or manifest.get(prefix+name,[None])[0]!="f":
            raise Unsupported("only appended plain Core patch files are supported")
        manifest.pop(prefix+name)
    manifest[series][1]=hashlib.sha256(sealed).hexdigest()
    edits={}
    for name in sealed.decode().splitlines():
        if name.startswith("../"): continue
        key=prefix+name
        old=sha(DEFAULT/key)
        if manifest.get(key)==["f",old]: continue
        if manifest.get(key,[None])[0]!="f":
            raise Unsupported("Core patches must be plain files")
        data=(source/key).read_bytes()
        if hashlib.sha256(data).hexdigest()!=manifest[key][1]:
            raise ValueError("candidate patch changed during capture")
        edits[name]=data
        manifest[key]=["f",old]
    if compose.digest(compose.encoded(manifest))!=BASE_MANIFEST:
        raise Unsupported("candidate changes files outside Core; use a matching app or native check")
    if names and edits: raise Unsupported("use either existing edits or appended patches")
    return names,edits

def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def digest(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True).encode()).hexdigest()

def signature(receipt):
    differences=sorted({json.dumps(item,sort_keys=True,separators=(",",":"),allow_nan=False)
                        for item in receipt["mismatches"]})
    return "native-"+digest([receipt["input"],differences])[:24]

def engine(source,edits=None):
    package = source/"packages/nsh"
    patches = package/"patches/nsh"
    original=(DEFAULT/"packages/nsh/patches/nsh/series").read_bytes()
    series=(patches/"series").read_bytes()
    if not series.startswith(original):
        raise ValueError("only extensions to the sealed series are supported")
    names = ["crates","series",*filter(None,original.decode().splitlines())]
    h = hashlib.sha256()
    for name in names:
        p=patches/name
        if p.is_symlink() or not p.resolve().is_relative_to(package/"patches"):
            raise ValueError(f"invalid patch path: {name}")
        if edits and name in edits: p=DEFAULT/"packages/nsh/patches/nsh"/name
        checksum=sha(p) if name!="series" else hashlib.sha256(original).hexdigest()
        h.update((checksum+"  -\n").encode())
    if h.hexdigest()!=REVISION or sha(package/"nsh-rust.lock")!=LOCK:
        raise ValueError("no sealed Core for this patch series or dependency lock")
    layer=dict(patches=h.hexdigest(),lock=LOCK,**PIN)
    extras=[]
    if edits:
        layer.update(edits={n:hashlib.sha256(v).hexdigest() for n,v in edits.items()},
                     replay=sha(root/"replay.py"),compiler=sha(root/"engine.py"))
        return layer,edits
    if series!=original:
        if windows: raise ValueError("Core extensions require the Linux lab")
        import re
        for name in series[len(original):].decode().splitlines():
            if not re.fullmatch(r"[\w.-]+\.patch",name): raise ValueError("invalid extra patch path")
            p=patches/name
            if p.is_symlink() or not p.resolve().is_relative_to(package/"patches"):
                raise ValueError("invalid extra patch source")
            extras.append(p.read_bytes())
        layer["extensions"]=[hashlib.sha256(x).hexdigest() for x in extras]
        layer["compiler"]=sha(root/"engine.py")
    return layer,extras

@contextlib.contextmanager
def exclusive():
    with (state/".lock").open("a+b") as f:
        if windows:
            import msvcrt
            f.seek(0)
            msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        staging=cache/".building"
        def cleanup():
            if staging.exists(): shutil.rmtree(staging)
            inc=state/"incremental"
            if inc.exists() and sum(p.stat().st_size for p in inc.rglob("*") if p.is_file())>1024**3:
                shutil.rmtree(inc)
        cleanup()
        try:
            yield
        finally:
            cleanup()

def build_recipe(layer,extras):
    recipe=dict(layer=layer,scene=sha(root/"scene.rs"),linker=sha(root/"ready.py"),resolver=sha(root/"graph.py"))
    if extras:
        recipe["crateType"]=CORE_CRATE_TYPE
    return recipe

def acquire(layer,force,extras):
    if graph.pin!=PIN["graph"]:
        raise ValueError("native graph manifest differs from reviewed pin")
    recipe=build_recipe(layer,extras)
    key=digest(recipe)
    cache.mkdir(mode=0o700,exist_ok=True)
    slot=cache/key
    binary=slot/("scene.exe" if windows else "scene")
    if not force and slot.is_dir():
        data=json.loads((slot/"manifest.json").read_text())
        if data["recipe"]!=recipe or data["sha256"]!=sha(binary):
            raise ValueError("damaged native cache; use --relink")
        return binary,True,data
    if extras and os.getenv("LAB_GUARDED")!="1":
        raise NeedsBuild()
    paths=dict(core=core,rustc=rustc,fingerprint=core.parents[1]/"fingerprint/lib-nsh_core.json")
    if any(sha(path)!=PIN[k] for k,path in paths.items()):
        raise ValueError("ready Cargo build changed; requalify it")
    if shutil.disk_usage(state).free < (10 if windows else 20)*1024**3:
        raise ValueError("too little disk for linking")
    deps=graph.verify()
    tmp=cache/".building"
    tmp.mkdir()
    with contextlib.ExitStack() as stack:
        stack.callback(shutil.rmtree,tmp)
        shutil.copyfile(root/"scene.rs",tmp/"scene.rs")
        if sha(tmp/"scene.rs")!=recipe["scene"]:
            raise ValueError("scene changed during capture")
        edit={}
        if extras:
            from engine import prepare,compile_core,tree
            source,edit["sourceHash"]=prepare(tmp,REVISION,[] if isinstance(extras,dict) else extras)
            if isinstance(extras,dict):
                import replay
                replay.apply(source,DEFAULT/"packages/nsh/patches/nsh",extras)
                edit["sourceHash"]=tree(source)
            compiled=tmp/"scene"
            t=time.monotonic()
            warm=any((state/"incremental").glob("nsh_core-*/*/dep-graph.bin"))
            compile_core(source,compiled,deps,tmp/"scene.rs",recipe["crateType"])
            edit.update(seconds=time.monotonic()-t,mode="single-executable",priorIncrementalState=warm)
        else:
            compiled=link(tmp,tmp/"scene.rs",deps)
            subprocess.run([compiled,"390","column"],cwd=tmp,env=graph.env(tmp),check=True,capture_output=True,timeout=20)
        if graph.verify()!=deps:
            raise ValueError("build inputs changed while linking")
        if compiled.stat().st_size>128*1024**2:
            raise ValueError("scene exceeds the 128 MiB object limit")
        data=dict(recipe=recipe,sha256=sha(compiled),bytes=compiled.stat().st_size,edit=edit)
        stage=tmp/"stage"
        stage.mkdir()
        compiled.rename(stage/binary.name)
        (stage/"manifest.json").write_text(json.dumps(data,indent=2))
        if slot.exists():
            slot.rename(tmp/"old")
        stage.rename(slot)
    import re
    previous=[d for d in cache.iterdir() if d!=slot and re.fullmatch("[0-9a-f]{64}",d.name)]
    for old in sorted(previous,key=lambda d:d.stat().st_mtime,reverse=True)[2:]:
        shutil.rmtree(old)
    return binary,False,data

def evaluate(binary,spec):
    with tempfile.TemporaryDirectory(dir=cache,prefix="run-") as d:
        output=subprocess.run([binary,"json"],cwd=d,input=json.dumps(spec),text=True,encoding="utf-8",
                              capture_output=True,timeout=15,env=graph.env(Path(d)))
    if output.returncode:
        raise ValueError(f"scene failed: {output.returncode}: {output.stderr[:1200]}")
    steps=[json.loads(line) for line in output.stdout.splitlines()]
    expected=spec.get("expect")
    if not expected or len(expected)!=len(steps) or len(steps)!=len(spec["steps"]):
        raise ValueError("provide an expectation for each step")
    mismatches=[]
    for i,(exp,got) in enumerate(zip(expected,steps)):
        if not exp: raise ValueError("empty expectation")
        for key,val in exp.items():
            if key=="frames":
                if not val: raise ValueError("empty frame expectation")
                for node,rect in val.items():
                    if node not in got[key] or got[key][node]!=rect:
                        mismatches.append([i,key,node,rect,got[key].get(node)])
            elif key not in ("mounts","textChanges"):
                raise ValueError("unknown expectation: "+key)
            elif val!=got[key]:
                mismatches.append([i,key,val,got[key]])
    return dict(input=digest(spec),steps=steps,mismatches=mismatches)

def check_axis(binary,layer,patches,receipt):
    # These reviewed single-hunk patches change only Style::default.
    # The composer explicitly sets its axis, so it cannot attest either edit.
    axes={"737b661ce309f1a655e2cc64784deae9ff2e2b33963bf4991522a8fabe627bca":(128,0),
          "fc2a5bef6b459fdff839f6013da76f5c93805057ab4da2cac05de446ca14f49f":(86,0),
          "b32e365b49a8751e783e4cc729c599bef43ec9c08fb7ee88ed26bee9cbb6db59":(0,408)}
    if patches!=["variant.patch"] or layer["extensions"][0] not in axes:
        return []
    x,y=axes[layer["extensions"][0]]
    spec={"width":390,"height":844,"steps":[[
        {"id":2,"parent":1,"style":{"width":390,"height":480}},
        {"id":3,"parent":2,"style":{"width":128,"height":32}},
        {"id":4,"parent":2,"style":{"width":176,"height":40},"text":"Session"}
    ]],"expect":[{"frames":{"4":[x,y,176,40]},"textChanges":{"4":"Session"}}]}
    result=evaluate(binary,spec)
    receipt["axis"]=result
    receipt["mismatches"].extend(["axis",*m] for m in result["mismatches"])
    prefix="packages/nsh/patches/nsh/"
    return [prefix+"series",prefix+patches[0]]

def coverage_paths(source,paths,scope):
    policy=json.loads((root/"scopes.json").read_bytes())
    if policy["schema"]!=1 or policy["area"]!="native":
        raise ValueError("invalid native scope declaration")
    rule=policy["scopes"][scope]
    if paths!=rule["paths"] or not set(paths)<=set(rule["sha256"]):
        raise ValueError("undeclared native coverage")
    for rel,allowed in rule["sha256"].items():
        if (source/rel).is_symlink() or sha(source/rel) not in allowed:
            raise ValueError("Core input outside declared scenario")
    changed=os.getenv("NSH_LAB_CHANGED_PATHS")
    if changed is not None:
        file=Path(changed)
        if not file.is_absolute() or file.is_symlink() or not file.is_file() or file.stat().st_mode&0o222:
            raise ValueError("expected a read-only changed-paths file")
        entries=json.loads(file.read_bytes())
        if not isinstance(entries,list) or not all(isinstance(p,str) and p and
                all(s not in ("",".","..") for s in p.split("/")) for p in entries):
            raise ValueError("invalid changed paths")
        paths=[p for p in paths if p in entries]
    base=os.getenv("NSH_LAB_BASE_SOURCE")
    if base is not None:
        folder=Path(base)
        if not folder.is_absolute() or folder.is_symlink() or not folder.is_dir() or folder.stat().st_mode&0o222:
            raise ValueError("expected a read-only base")
        paths=[p for p in paths if not (folder/p).exists() or sha(folder/p)!=sha(source/p)]
    return paths

def publish(run,candidate,paths,scope):
    record=dict(schema=1,candidate=candidate,scope=scope,paths=paths)
    with tempfile.NamedTemporaryFile(dir=run,mode="w",delete=False) as f:
        temp=Path(f.name)
        json.dump(record,f)
    try:
        temp.replace(run/"coverage.json")
    finally:
        temp.unlink(missing_ok=True)

def main():
    parser=argparse.ArgumentParser(description="NSH Core layout and mount only. No app TSX, extension or OS graphics checks.",
        epilog="On Linux, scene reuses finished runners or builds new Core edits with guarded incremental LLVM. 'lab native bench' runs a private compiler comparison.")
    parser.add_argument("command",nargs="?",choices=["scene","key"],default="scene")
    parser.add_argument("--source",type=Path,default=os.getenv("NSH_LAB_SOURCE",str(DEFAULT)))
    parser.add_argument("--fixture",type=Path,default=root/"composer.json")
    parser.add_argument("--relink",action="store_true")
    args=parser.parse_args()
    start=time.monotonic()
    source=args.source.resolve()
    if os.getenv("NSH_LAB_SOURCE") and Path(os.environ["NSH_LAB_SOURCE"]).resolve()!=source:
        raise ValueError("cannot override the supplied candidate")
    run=evidence(source)
    failure=run/"failure-id"
    if args.command=="scene" and "NSH_LAB_RUN" in os.environ:
        for name in ("failure-id","coverage.json"):
            (run/name).unlink(missing_ok=True)
    try:
        patches,edits=candidate_scope(source)
    except Unsupported as error:
        report={"scope":SCOPE,"status":"out-of-scope","reason":str(error),"candidate":os.getenv("NSH_LAB_CANDIDATE")}
        (run/("native-"+uuid.uuid4().hex+".json")).write_text(json.dumps(report))
        print(json.dumps(report))
        return 2
    scoped=time.monotonic()
    layer,extras=engine(source,edits)
    keyed=time.monotonic()
    receipt=dict(source=str(source),base=os.getenv("NSH_LAB_BASE"),candidate=os.getenv("NSH_LAB_CANDIDATE"),
                 scope=SCOPE,patches=patches or list(edits),engine=digest(layer))
    if args.command=="key":
        print(json.dumps(receipt))
        return 0
    with exclusive():
        start_acquire=time.monotonic()
        receipt["timings"]=dict(candidateScope=scoped-start,coreInputs=keyed-scoped,lock=start_acquire-keyed,
                                verifiedManifest="NSH_LAB_VERIFIED_MANIFEST" in os.environ)
        binary,hit,manifest=acquire(layer,args.relink,extras)
        receipt.update(acquireSeconds=time.monotonic()-start_acquire,
                       route="ready" if hit else "incremental-llvm" if extras else "sealed-link")
        receipt.update(cacheHit=hit,artifact=manifest,key=binary.parent.name,prepareSeconds=time.monotonic()-start)
        receipt.update(evaluate(binary,json.loads(args.fixture.read_bytes())))
        paths=check_axis(binary,layer,patches,receipt)
        scope="core-default-axis" if paths else "core-scene"
        split="0020-logical-border-width-keeps-class-color.patch"
        if layer.get("edits")=={split:"d3e5876d6cea335b81c6928132df8dbe3dce282792fd1a24a9bde0a1f7dc652b"}:
            scene=(root/"split.json").read_bytes()
            if hashlib.sha256(scene).hexdigest()!="728db7a5a531037c12030b431736009877cd71e11c974a69dac1565c291a9291":
                raise ValueError("unreviewed split fixture")
            check=evaluate(binary,json.loads(scene))
            receipt["split"]=check
            receipt["mismatches"].extend(["split",*m] for m in check["mismatches"])
            scope="core-split-shrink"
            paths=["packages/nsh/patches/nsh/"+split]
        paths=coverage_paths(source,paths,scope)
        receipt["scenario"]=scope
    receipt.update(seconds=time.monotonic()-start)
    receipt["status"]="mismatch" if receipt["mismatches"] else "core-pass"
    path=run/("native-"+uuid.uuid4().hex+".json")
    receipt["receipt"]=str(path)
    path.write_text(json.dumps(receipt,indent=2))
    if receipt["mismatches"] and "NSH_LAB_RUN" in os.environ:
        with failure.open("x") as f:
            f.write(signature(receipt)+"\n")
    print(json.dumps(receipt),flush=True)
    if not receipt["mismatches"] and receipt["candidate"] and os.getenv("NSH_LAB_RUN"):
        publish(run,receipt["candidate"],paths,scope)
    # Reserve a distinct worker status so admission and supervisor failures
    # cannot be mistaken for a fresh scene mismatch by the launcher.
    if receipt["mismatches"]:
        return 42 if os.getenv("LAB_GUARDED") == "1" else 1
    return 0

if __name__=="__main__":
    try:
        sys.exit(main())
    except NeedsBuild:
        # Release the lock before the guarded worker revalidates and checks again.
        os.execv(root/"lab",[str(root/"lab"),"build",*sys.argv[1:]])
    except Exception as error:
        print(str(error),file=sys.stderr)
        sys.exit(2)
