"""Run a sealed Linux NSH host against a private split-JS generation."""
from paths import state
from pathlib import Path
import hashlib, json, os, shutil, subprocess, sys, tempfile, time, uuid, re, resource
from gtk_frame import capture,reference_frame
from paths import local_path, evidence as evidence_dir
from native import DEFAULT, root, sha, seed, BASE_MANIFEST
from bench import guard, proof
sys.path.insert(0,str(root.parent/"integration"))
import compose
import argparse

job=proof/"jobs/seal-linux-pkg-ad80162f"
sealed=job/"package/OpenChamber NSH Test"
host="OpenChamberNSHTest"
reference=proof/"inputs/seal-chat/proofs/ref-ad80162f"
bundler=proof/"inputs/minute-loop/live_bundle"
metadata=reference/"packages/nsh/.nsh/rust-describe/description.json"
bun=proof/"tools/.bun/bin/bun"
qjs=seed/"build/debug/build/quickjs-jit-sys/60e2cfdb39fc086c/out"
def dependencies():
    raw=json.loads(local_path("gtkDependencies").read_bytes())
    # Older external traces have absolute paths. Only accept the exact reviewed
    # set after rebasing, including the crate cache key and every file hash.
    if raw and all(Path(name).is_absolute() for name in raw):
        marker="/native-cargo-cache/"
        roots={name.partition(marker)[0] for name in raw}
        if len(roots)!=1: raise ValueError("mixed GTK dependency roots")
        raw={name[len(next(iter(roots)))+1:]:value for name,value in raw.items()}
    if hashlib.sha256(json.dumps(raw,sort_keys=True).encode()).hexdigest()!="5db7138b850a78b70284217af04ec4ce570f97e8ee040fc2c278b1caa4b8ffe8":
        raise ValueError("unqualified GTK dependency list")
    return {str(proof/path):value for path,value in raw.items()}

pins={reference_frame:"5941283469f22aa116c8596f8715fc564016c58fb0786404d2d97eff0a6201f3",sealed/host:"6e5b30a579f34c31a771b81d7b20e87b19c2aec5ec75ad6930a5715a0b9a8a98",
      job/"raw/composite.sha256":"abc2050a0575c37b4b9535007920784fee7cd81879183de80c74337d5ebe6969",
      sealed/"nsh/app.json":"9b5c50d52e23ec3a7e53bd7e1dc7d5bc414e42d1c4364567d2aa1763de0dc607",
      bundler:"9cb95400102bbc701d96dbdf673928b668940a9f1dde2d27bac1b72c49107f61",
      metadata:"cfb2d8c9f62b98e97d63d9d567e8344a872e8d9457e06d8da62c0079e049e2ce",
      bun:"f05d28a3862f4b84395c7fa32480b835dd47482e80b7e7a49a115227f0c06083",
      qjs/"quickjs.h":"979127138da79cad5ddc7effa1afb13e8b02f744da2aa36844d4cb9d8cb92de9",
      qjs/"libquickjs.a":"5a239e54bb20284b635364a591e0e165eed8f3efa187c32065708ad5727cec91"}

def environment(work):
    return dict(PATH="/usr/bin:/bin",HOME=str(work),TMPDIR=str(work),LANG="C.UTF-8",
                BUN_INSTALL_CACHE_DIR=str(work/"bun-cache"),RAYON_NUM_THREADS="4")

def setup(work):
    for p,h in pins.items():
        if sha(p)!=h: raise ValueError(f"unqualified input {p}")
    env=environment(work)
    subprocess.run(["cc","-O2",root/"module.c","-I",qjs,qjs/"libquickjs.a","-lm","-lpthread","-ldl","-o",work/"module"],env=env,cwd=work,check=True)
    subprocess.run(["cc","-O2",root/"grab.c","-lX11","-lpng","-o",work/"grab"],env=env,cwd=work,check=True)
    for line in (job/"raw/composite.sha256").read_text().splitlines():
        key,rel=line.split("  ./",1)
        if rel!=host and not rel.startswith("nsh/"): continue
        dst=work/"app"/rel
        dst.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(sealed/rel,dst)
        if sha(dst)!=key: raise ValueError("changed package resource "+rel)
    (work/"app"/host).chmod(0o700)
    sources(work,env)
    return env

def sources(work,env):
    pkg=work/"packages/nsh"
    roots=("nsh/App.tsx","nsh/AppContent.tsx","nsh/bundle.tsx","nsh/nsh.json","nsh/nsh.lock","nsh/tsconfig.json",
           "nsh/src","nsh/theme","nsh/tools","nsh/ext","ui/src","ui/package.json","sdk","account-core","web/src","web/server")
    for rel in roots:
        src=DEFAULT/"packages"/rel
        dst=work/"packages"/rel
        dst.parent.mkdir(exist_ok=True,parents=True)
        if src.is_symlink(): raise ValueError("base symlink: "+rel)
        if src.is_dir(): shutil.copytree(src,dst,symlinks=True)
        else: shutil.copy2(src,dst)
    manifest=state/"window-cache/base.json"
    base=json.loads(manifest.read_bytes()) if manifest.is_file() else compose.scan(DEFAULT,readonly=True)
    if compose.digest(compose.encoded(base))!=BASE_MANIFEST: raise ValueError("base manifest mismatch")
    expected={k[9:]:v for k,v in base.items() if k.startswith("packages/") and
              (k[9:] in roots or k[9:].startswith(tuple(r+"/" for r in roots)))}
    for rel in roots:
        for parent in Path(rel).parents:
            if parent!=Path("."): expected[str(parent)]=["d"]
    actual=compose.scan(work/"packages")
    if actual!=expected:
        raise ValueError("copied base differs: "+str(compose.changed_paths(expected,actual)[:3]))
    for p in (work/"packages").rglob("*"):
        p.chmod(0o700 if p.is_dir() else 0o600)
    for rel in ("node_modules","packages/ui/node_modules"):
        (work/rel).symlink_to(reference/rel)
    subprocess.run(["strace","-f","-yy","-s","4096","-e","trace=openat,open","-o",work/"codegen.trace",bun,"tools/i18n/codegen.mjs","--write"],env=env,cwd=pkg,check=True,stdout=sys.stderr)
    return env

def bundle(work,env,out):
    pkg=work/"packages/nsh"
    subprocess.run([bundler,pkg/"bundle.tsx",metadata,out],env=env,cwd=pkg,check=True,timeout=100)
    spec=json.loads((out/"bundle.json").read_bytes())
    expected=dependencies()
    deps=set(expected)
    for trace in ("codegen.trace",):
        for line in (work/trace).read_text(errors="replace").splitlines():
            match=re.search(r" = \d+<(/[^>]+)>$",line)
            if match and "/node_modules/" in match[1] and Path(match[1]).is_file(): deps.add(match[1])
    for file in spec["watchFiles"]:
        if "/node_modules/" in file and Path(file).is_file(): deps.add(str(Path(file).resolve()))
    spec["used"]={path:sha(Path(path)) for path in sorted(deps)}
    if spec["used"]!=expected: raise ValueError("unqualified dependency; retrace bundle")
    return spec

def bytecode(name):
    return Path("nsh")/("" if name=="bundle.js" else "chunks")/(name[:-3]+".nshc")

def cpu():
    return sum(u.ru_utime+u.ru_stime for u in (resource.getrusage(resource.RUSAGE_SELF),resource.getrusage(resource.RUSAGE_CHILDREN)))

def inputs(base,source,manifest,key):
    if compose.digest(compose.encoded(manifest))!=key: raise ValueError("manifest mismatch")
    delta={}
    for name in compose.changed_paths(base,manifest):
        if not re.fullmatch(r"packages/nsh/(?:src/[\w./-]+|AppContent|App|bundle)\.tsx?",name) or \
           name not in base or manifest.get(name,[None])[0]!="f" or base[name][0]!="f":
            raise ValueError("requires a different host or resource build: "+name)
        path=compose.file_at(source,compose.relpath(name))
        if path.is_symlink() or not path.is_file(): raise ValueError("invalid input "+name)
        data=path.read_bytes()
        if hashlib.sha256(data).hexdigest()!=manifest[name][1]: raise ValueError("candidate changed: "+name)
        delta[name]=data
    return key,delta

def samples(base):
    name="packages/nsh/src/ui/render-composer-form.tsx"
    old=(DEFAULT/name).read_text()
    anchor='{renderDraftTitle(draft().heading, draft().projectLabel ?? null)}'
    if anchor not in old: raise ValueError("missing welcome title")
    for color,label in (("#fa6a27","FIRST EDIT"),("#1479dc","SECOND EDIT")):
        title='<View style={{ width: 640, height: 48, backgroundColor: "'+color+'" }}><Text style={{ color: "#ffffff", fontSize: 24 }}>'+label+'</Text></View>'
        data=old.replace(anchor,title,1).encode()
        manifest={**base,name:["f",hashlib.sha256(data).hexdigest()]}
        yield compose.digest(compose.encoded(manifest)),{name:data}

def compile_module(work,env,js,name):
    target=work/"pending.nshc"
    strip=0 if re.search(rb"import\s*\(",(js/name).read_bytes()) else 1
    subprocess.run([work/"module",name,target,str(strip)],env=env,cwd=js,check=True,timeout=12)
    code=target.read_bytes()
    if code[0]!=28: raise ValueError("QuickJS bytecode mismatch")
    return code

def main():
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prove",action="store_true")
    parser.add_argument("--next",action="append",default=[],metavar="PREVIEW_RUN")
    parser.add_argument("--rollback",action="store_true")
    parser.add_argument("--quick",action="store_true")
    parser.add_argument("--image",action="store_true")
    parser.add_argument("--sessions",action="store_true")
    args=parser.parse_args()
    if len(args.next)>8: raise ValueError("at most eight additional previews")
    start=time.monotonic()
    c=cpu()
    initial=guard(True)[4]
    evidence=evidence_dir(Path(os.getenv("NSH_LAB_SOURCE", DEFAULT)).resolve())/("window-"+uuid.uuid4().hex[:10])
    evidence.mkdir(parents=True)
    print(evidence,file=sys.stderr,flush=True)
    if args.quick:
        from hot_window import baseline,preview
        base=baseline()
    else: base=compose.scan(DEFAULT,readonly=True)
    if compose.digest(compose.encoded(base))!=BASE_MANIFEST: raise ValueError("wrong base tree")
    queue=[]
    if os.getenv("NSH_LAB_SOURCE"):
        if args.prove: raise ValueError("--prove uses its own edits")
        src=Path(os.environ["NSH_LAB_SOURCE"])
        file=os.getenv("NSH_LAB_VERIFIED_MANIFEST")
        if file is not None:
            raw=Path(file).read_bytes()
            if hashlib.sha256(raw).hexdigest()!=os.environ["NSH_LAB_CANDIDATE"]: raise ValueError("stale manifest")
            manifest=json.loads(raw)
        else: manifest=compose.scan(src,readonly=True)
        queue.append(inputs(base,src,manifest,os.environ["NSH_LAB_CANDIDATE"]))
    for run in args.next:
        _,report,src,manifest=compose.read_preview(run)
        queue.append(inputs(base,src,manifest,report["candidate"]))
    if args.prove:
        if queue: raise ValueError("use --prove alone")
        queue=list(samples(base))
    if args.quick:
        return preview(queue,args,evidence,start,c,initial)
    if args.image: raise ValueError("--image requires --quick")
    with tempfile.TemporaryDirectory(dir=os.environ["TMPDIR"]) as d:
        work=Path(d)
        env=setup(work)
        exe=work/"app"/host
        chunks=set(json.loads((work/"app/nsh/app.json").read_bytes())["chunks"])
        names=["bundle.js",*sorted(chunks)]
        active={name:(work/"app"/bytecode(name)).read_bytes() for name in names}
        originals=active.copy()
        built={}
        receipts={}
        events=[]
        pristine={rel:(work/rel).read_bytes() for _,delta in queue for rel in delta}
        old={}
        server=args.sessions
        packaged=capture(exe,work,env,evidence,"sealed",server)
        packaged["png"]=sha(evidence/"sealed.png")
        for index,(key,delta) in enumerate([(BASE_MANIFEST,{}),*queue]+([(BASE_MANIFEST,{})] if args.prove or args.rollback else [])):
            t=time.monotonic()
            cost=cpu()
            label=f"frame-{index}"
            marker=("orange" if index==1 else "blue" if index==2 else None) if args.prove else None
            for rel in old.keys()|delta.keys():
                (work/rel).write_bytes(delta[rel] if rel in delta else pristine[rel])
            old=delta
            if key in built:
                modules=built[key]
                compiled=[]
                ms=0
            else:
                js=work/"js"
                if js.exists(): shutil.rmtree(js)
                spec=bundle(work,env,js)
                ms=spec["bundleMs"]
                if set(spec["chunks"])!=chunks: raise ValueError("split module graph changed")
                hashes={n:sha(js/n) for n in names}
                identity={k:spec[k] for k in ("entryChunks","nativeExports")}
                if not index:
                    originalHashes=hashes
                    abi=identity
                    compiled=names
                    modules={}
                else:
                    if abi!=identity: raise ValueError("native bindings or entry imports changed")
                    compiled=[n for n in names if hashes[n]!=originalHashes[n]]
                    if delta and not compiled: raise ValueError("no reachable JS changes")
                    modules=built[BASE_MANIFEST].copy()
                for n in compiled: modules[n]=compile_module(work,env,js,n)
                built[key]=modules
                receipts[key]=dict(js=hashes,dependencies=spec["used"],nshc={n:hashlib.sha256(data).hexdigest() for n,data in modules.items()})
            changes=[n for n in names if modules[n]!=active[n]]
            print("publish",label,len(compiled),changes[:12],file=sys.stderr,flush=True)
            if delta and not changes and key!=events[-1]["key"]: raise ValueError("edit produced no visible module change")
            for n in changes:
                dest=work/"app"/bytecode(n)
                tmp=dest.with_suffix(".tmp")
                tmp.write_bytes(modules[n])
                tmp.replace(dest)
            for n in names:
                if (work/"app"/bytecode(n)).read_bytes()!=modules[n]: raise ValueError("bad module publication")
            active=modules
            prep=time.monotonic()-t
            frame=capture(exe,work,env,evidence,label,server,marker)
            (evidence/(label+"-modules.json")).write_text(json.dumps(receipts[key],sort_keys=True))
            if index and key==BASE_MANIFEST and sha(evidence/(label+".png"))!=events[0]["png"]:
                raise ValueError("rollback differs from base")
            if args.prove and not marker and max(frame["orange"],frame["blue"])>100: raise ValueError("stale marker")
            event=dict(key=key,files=list(delta),bundleMs=ms,compiled=len(compiled),swapped=changes,
                       prepare=prep,wall=time.monotonic()-t,cpu=cpu()-cost,frame=frame,
                       png=sha(evidence/(label+".png")),disk=guard()[4]-initial)
            events.append(event)
            print(label,frame,len(changes),flush=True,file=sys.stderr)
            (evidence/"frames.json").write_text(json.dumps(events,indent=2))
        if sha(exe)!=pins[sealed/host]: raise ValueError("host changed")
        result=dict(evidence=str(evidence),scope="marker pixels and rollback" if args.prove else "capture only",host=sha(exe),chunks=len(chunks),events=events,packaged=packaged,
                    identical=sum(originals[n]==built[BASE_MANIFEST][n] for n in names),
                    wall=time.monotonic()-start,cpu=cpu()-c)
        (evidence/"result.json").write_text(json.dumps(result,indent=2))
        print(json.dumps(result))

if __name__=="__main__": main()
