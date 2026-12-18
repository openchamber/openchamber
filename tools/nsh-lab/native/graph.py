"""Resolve Cargo's saved dependency fingerprints; attest the cold link inputs."""
import hashlib
import json
import os
from pathlib import Path
import sys

from ready import build, core, root, rustc, windows

target="x86_64-pc-windows-msvc" if windows else "x86_64-unknown-linux-gnu"
from paths import proof,local_path
pin="29ce8c2e02e89ba5a84e357fbd26786b8ea6341ce51c4ca1929b4e1a3237a0d3" if windows else "7878657b212bad16b37f97d42742cb642a28e12708512b060d701bc64d449e85"
prefixes={"proof":proof}
sysroot=rustc.parents[1]
rustlib=sysroot/"lib/rustlib"/target
if windows:
    msvc=local_path("msvc")
    kits=local_path("kits")
    prefixes.update(msvc=msvc,kits=kits,rustup=local_path("rustup"))
    linker=msvc/"bin/Hostx64/x64/link.exe"
    libs=[msvc/"lib/x64",kits/"ucrt/x64",kits/"um/x64"]
else:
    linker=Path("/usr/bin/cc")
    libs=[]

def env(tmp):
    result=dict(HOME=str(tmp),TMP=str(tmp),TEMP=str(tmp),TMPDIR=str(tmp))
    if windows:
        system=os.environ["SystemRoot"]
        result.update(SystemRoot=system,WINDIR=system,USERPROFILE=str(tmp),
                      PATH=f"{rustc.parent};{linker.parent};{system}\\System32",
                      LIB=";".join(map(str,libs)))
    else:
        result.update(PATH=f"{rustc.parent}:/usr/bin:/bin",LANG="C.UTF-8")
    return result

def closure():
    index={}
    for file in build.glob("*/*/fingerprint/*"):
        if file.suffix or not file.name.startswith(("lib-","run-build-script-","build-script-")):
            continue
        index.setdefault(file.read_text(),[]).append(file)
    files=set()
    direct={}
    def visit(file,top=False):
        if file in files:
            return
        files.add(file)
        meta=file.with_suffix(".json")
        files.add(meta)
        folder=file.parents[1]/"out"
        for path in folder.rglob("*"):
            if path.suffix in (".rlib",".rmeta",".so",".a",".lib",".dll"):
                files.add(path)
        for _,name,_,number in json.loads(meta.read_bytes())["deps"]:
            choices=index.get(number.to_bytes(8,"little").hex(),[])
            if len(choices)!=1:
                raise ValueError(f"missing or ambiguous Cargo fingerprint: {name} {choices}")
            dep=choices[0]
            visit(dep)
            if top and not windows:
                unit=dep.parents[1]
                binding,=[p for p in (unit/"out").glob(f"lib{name}-{unit.name}.*") if p.suffix in (".rlib",".so")]
                direct[name]=binding
    visit(core.parents[1]/"fingerprint/lib-nsh_core",True)
    return files,direct

def tools():
    paths={rustc,linker}
    paths.update(p for p in (rustlib/"lib").glob("*") if p.is_file() and p.suffix not in (".pdb",".d"))
    if windows:
        paths.update(rustc.parent.glob("*.dll"))
        paths.update(linker.parent.glob("*.dll"))
        for directory in libs:
            paths.update(directory.glob("*.lib"))
    else:
        paths.update((sysroot/"lib").glob("*.so*"))
        paths.update([rustlib/"bin/rust-lld",rustlib/"bin/gcc-ld/ld.lld",Path("/usr/bin/ld"),Path("/usr/bin/patch")])
        gcc=Path("/usr/lib/gcc/x86_64-linux-gnu/13")
        paths.update(gcc.glob("crt*.o"))
        paths.update(gcc.glob("libgcc*"))
        paths.add(Path("/usr/libexec/gcc/x86_64-linux-gnu/13/collect2"))
        system=Path("/usr/lib/x86_64-linux-gnu")
        paths.update(system.glob("*crt*.o"))
        for lib in ("c","m","mvec","gcc_s","pthread","rt","dl","util","unwind","c_nonshared"):
            paths.update(system.glob("lib"+lib+".so*"))
            paths.update(system.glob("lib"+lib+".a"))
    return paths

def describe():
    files,direct=closure()
    records={}
    for p in sorted(files|tools()):
        with p.open("rb") as stream:
            records[str(p)]=hashlib.file_digest(stream,"sha256").hexdigest()
    return dict(files=records,bindings={k:str(v) for k,v in direct.items()},linker=str(linker))

def fingerprint(actual,roots):
    def portable(name):
        path=type(next(iter(roots.values())))(name)
        for key,parent in roots.items():
            if path.is_relative_to(parent):
                return key+"/"+path.relative_to(parent).as_posix()
        return path.as_posix()
    records={portable(p):h for p,h in actual["files"].items()}
    if len(records)!=len(actual["files"]):
        raise ValueError("overlapping toolchain paths")
    normalized=dict(files=records,bindings={k:portable(v) for k,v in actual["bindings"].items()},
                    linker=portable(actual["linker"]))
    return hashlib.sha256(json.dumps(normalized,sort_keys=True).encode()).hexdigest()

def verify():
    actual=describe()
    if fingerprint(actual,prefixes)!=pin:
        raise ValueError("native dependency graph or toolchain changed; requalify the sealed build")
    return actual

if __name__=="__main__":
    result=describe()
    print(fingerprint(result,prefixes))
