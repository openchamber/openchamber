"""One pinned dev generation; at most one literal template. No persistent process."""
from paths import state
from window import (Path,root,proof,reference,DEFAULT,BASE_MANIFEST,compose,sha,pins,host,
                    setup,sources,bundle,bytecode,compile_module,environment,guard,cpu,capture,dependencies)
import base64, hashlib, json, os, shutil, subprocess, tempfile, time

cache=state/"window-cache"
node=proof/"tools/usr/bin/node"
parser=reference/"node_modules/.bun/@babel+parser@7.29.0/node_modules/@babel/parser/lib/index.js"
pins[node]="a7ec1b37e6ff9d187e4198c5b6df9a4eb1c74dd31804fb3bac55cc4ceca1ac01"
pins[parser]="c09a452686d62e1b9b7d68f8e1606144cb2c422586e28fc533f5d1b56a51cbf5"

def digest(data): return hashlib.sha256(data).hexdigest()
def save(p,data): compose.atomic_write(p,compose.encoded(data))
def baseline():
    file=cache/"base.json"
    if file.is_file() and sha(file)==BASE_MANIFEST: return json.loads(file.read_bytes())
    return compose.scan(DEFAULT,readonly=True)

def check(deps):
    for path,h in deps.items():
        if sha(Path(path))!=h: raise ValueError("dependency drift: "+path)

def prepare(work,env):
    inputs={str(path):h for path,h in pins.items()}
    inputs.update({str(root/p):sha(root/p) for p in ("window.py","module.c","grab.c","literals.cjs","hot_window.py")})
    check(inputs)
    state=cache/"state.json"
    if state.is_file():
        s=json.loads(state.read_bytes())
        if s["inputs"]==inputs and s["dependencies"]==dependencies():
            check(s["dependencies"])
            for rel,h in s["files"].items():
                if (cache/rel).is_symlink() or sha(cache/rel)!=h: raise ValueError("damaged window cache: "+rel)
            return s
    if cache.exists(): shutil.rmtree(cache)
    base=compose.scan(DEFAULT,readonly=True)
    if digest(compose.encoded(base))!=BASE_MANIFEST: raise ValueError("base changed")
    setup(work)
    js=work/"js"
    spec=bundle(work,env,js)
    names=["bundle.js",*sorted(spec["chunks"])]
    if set(spec["chunks"])!=set(json.loads((work/"app/nsh/app.json").read_bytes())["chunks"]):
        raise ValueError("incompatible split graph")
    if not spec["used"]: raise ValueError("dependency trace missing")
    cache.mkdir()
    save(cache/"base.json",base)
    for n in names:
        code=compile_module(work,env,js,n)
        dst=work/"app"/bytecode(n)
        if sha(dst)!=digest(code): dst.write_bytes(code)
    for p in ("app","module","grab","js"): (work/p).rename(cache/p)
    s=dict(inputs=inputs,dependencies=spec["used"],abi={k:spec[k] for k in ("entryChunks","nativeExports")},
           js={n:sha(cache/"js"/n) for n in names},nshc={n:sha(cache/"app"/bytecode(n)) for n in names},
           files={str(p.relative_to(cache)):sha(p) for p in cache.rglob("*") if p.is_file()})
    save(state,s)
    return s

def private_app(app):
    subprocess.run(["/bin/cp","--reflink=auto","-R",cache/"app",app],check=True)

def fields(work,env,original,next_source):
    changes=subprocess.run([node,root/"literals.cjs",parser],input=json.dumps([original,next_source]).encode(),
                           env=env,cwd=work,capture_output=True,timeout=6)
    return None if changes.returncode else json.loads(changes.stdout)

def qualify(work,env,rel,data,js,name,s):
    # Compile the same TSX with a different nonce at each AST position. Only
    # exact reversals of that build may supply offsets for the hot path.
    if not rel.endswith(".tsx"): return {}
    probe=fields(work,env,data.decode(),None)
    if not probe or not probe["slots"]: return {}
    folder=work/"probe"
    if folder.exists(): shutil.rmtree(folder)
    path=work/rel
    prior=path.read_bytes()
    try:
        path.write_text(probe["probe"])
        spec=bundle(work,env,folder)
    finally: path.write_bytes(prior)
    if set(spec["chunks"])!=set(s["js"])-{"bundle.js"} or any(spec[k]!=v for k,v in s["abi"].items()): return {}
    if any(sha(folder/n)!=sha(js/n) for n in s["js"] if n!=name): return {}
    before=(js/name).read_bytes()
    marked=(folder/name).read_bytes()
    spans=[]
    for i,value,token in probe["slots"]:
        key=("`"+token+"`").encode()
        if token.encode() in before or marked.count(key)!=1: return {}
        spans.append((marked.index(key),len(key),str(i),("`"+value+"`").encode()))
    restored=bytearray()
    cursor=0
    offsets={}
    for pos,size,i,literal in sorted(spans):
        if pos<cursor: return {}
        restored.extend(marked[cursor:pos])
        offsets[i]=len(restored)
        restored.extend(literal)
        cursor=pos+size
    restored.extend(marked[cursor:])
    return offsets if restored==before else {}

def patch(work,env,delta,s):
    path=cache/"template.json"
    if len(delta)!=1 or not path.is_file(): return None
    rel,data=next(iter(delta.items()))
    t=json.loads(path.read_bytes())
    if rel!=t["rel"] or not rel.endswith(".tsx"): return None
    check(t["dependencies"])
    original=t["source"]
    name=t["name"]
    js=(cache/"template.js").read_bytes()
    if digest(js)!=t["hash"]: raise ValueError("template mismatch")
    edits=fields(work,env,original,data.decode())
    if edits is None or (not edits and original!=data.decode()): return None
    spans=[]
    for index,old,new in edits:
        a,b=("`"+old+"`").encode(),("`"+new+"`").encode()
        pos=t["offsets"].get(str(index))
        if pos is None or js[pos:pos+len(a)]!=a: return None
        spans.append((pos,a,b))
    for pos,a,b in sorted(spans,reverse=True):
        js=js[:pos]+b+js[pos+len(a):]
    folder=work/"literal"
    folder.mkdir(exist_ok=True)
    (folder/name).write_bytes(js)
    return folder,[name],t["dependencies"],"literal"

def generation(work,env,delta,s):
    if not delta: return None,[],s["dependencies"],"base"
    direct=patch(work,env,delta,s)
    if direct: return direct
    if not (work/"packages").exists(): sources(work,env)
    pristine={rel:(work/rel).read_bytes() for rel in delta}
    for rel,data in delta.items(): (work/rel).write_bytes(data)
    js=work/"fallback"
    if js.exists(): shutil.rmtree(js)
    try: spec=bundle(work,env,js)
    finally:
        for rel,data in pristine.items(): (work/rel).write_bytes(data)
    if set(spec["chunks"])!=set(s["js"])-{"bundle.js"} or any(spec[k]!=v for k,v in s["abi"].items()):
        raise ValueError("split graph or native ABI changed")
    changed=[n for n,h in s["js"].items() if sha(js/n)!=h]
    if not changed: raise ValueError("no reachable JS changes")
    return js,changed,spec["used"],"bundle"

def preview(queue,args,evidence,start,c,initial):
    events=[]
    if args.prove or args.rollback or not queue: queue.insert(0,(BASE_MANIFEST,{}))
    if args.prove or args.rollback: queue.append((BASE_MANIFEST,{}))
    with tempfile.TemporaryDirectory(dir=os.environ["TMPDIR"]) as d:
        work=Path(d)
        env=environment(work)
        s=prepare(work,env)
        for name in ("module","grab"): shutil.copy2(cache/name,work/name)
        app=work/"run"
        private_app(app)
        previous=[]
        server=args.sessions
        for i,(key,delta) in enumerate(queue):
            t=time.monotonic()
            cost=cpu()
            label=f"frame-{i}"
            js,changed,deps,mode=generation(work,env,delta,s)
            hashes=s["js"].copy()
            binaries=s["nshc"].copy()
            for n in set(previous)-set(changed):
                (app/bytecode(n)).unlink()
                shutil.copy2(cache/"app"/bytecode(n),app/bytecode(n))
            for n in changed:
                hashes[n]=sha(js/n)
                code=compile_module(work,env,js,n)
                binaries[n]=digest(code)
                (work/"pending.nshc").replace(app/bytecode(n))
            previous=changed
            check(deps)
            for n,h in binaries.items():
                if sha(app/bytecode(n))!=h: raise ValueError("wrong generation")
            save(evidence/(label+"-modules.json"),dict(js=hashes,nshc=binaries,dependencies=deps))
            prep=time.monotonic()-t
            marker=("orange" if i==1 else "blue" if i==2 else None) if args.prove else None
            frame=capture(app/host,work,env,evidence,label,server,marker,True)
            png=sha(evidence/(label+".png"))
            if (args.prove or args.rollback) and i==len(queue)-1 and png!=events[0]["png"]:
                raise ValueError("rollback differs from base")
            if mode=="bundle" and len(delta)==len(changed)==1:
                rel,data=next(iter(delta.items()))
                n=changed[0]
                offsets=qualify(work,env,rel,data,js,n,s)
                if offsets:
                    compose.atomic_write(cache/"template.js",(js/n).read_bytes())
                    save(cache/"template.json",dict(name=n,rel=rel,source=data.decode(),hash=hashes[n],dependencies=deps,offsets=offsets))
            events.append(dict(key=key,mode=mode,compiled=changed,prepare=prep,frame=frame,png=png,
                               visible=prep+frame["visible"],wall=time.monotonic()-t,cpu=cpu()-cost,disk=guard()[4]-initial))
        result=dict(evidence=str(evidence),events=events,scope="marker pixels and rollback" if args.prove else "capture only",
                    host=sha(app/host),wall=time.monotonic()-start,cpu=cpu()-c)
        save(evidence/"result.json",result)
        if args.image:
            index=1 if args.rollback and len(queue)>2 else len(queue)-1
            result.update(image=base64.b64encode((evidence/f"frame-{index}.png").read_bytes()).decode(),png=events[index]["png"])
        print(json.dumps(result))
