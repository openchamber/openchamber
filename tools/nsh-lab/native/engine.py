"""Compile changed NSH Core Rust against the exact dependencies of a ready build."""
from paths import state
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from ready import build, core, root, rustc, seed

BASE_HASH="e8b346eb576e5b24084b995ed6d12f972c92879e4f6f29bf95f4a3bb00911204"

def tree(path):
    h=hashlib.sha256()
    for p in sorted(path.rglob("*")):
        if p.is_symlink(): raise ValueError("Core source may not have links")
        if p.is_file():
            h.update(f"{p.relative_to(path)}:{hashlib.sha256(p.read_bytes()).hexdigest()}\n".encode())
    return h.hexdigest()

def prepare(tmp,rev,extras):
    target=tmp/"crates/nsh-core"
    shutil.copytree(seed/"nsh/nsh-patched-0.9.0"/rev/"crates/nsh-core",target,symlinks=True)
    if tree(target)!=BASE_HASH: raise ValueError("patch backing source changed")
    for extra in extras:
        # Limit the accepted extension to unified diffs of existing .rs files.
        # Give patch the exact destination name and no path selection authority.
        for section in re.split(rb"(?m)(?=^--- )",extra):
            if not section.startswith(b"--- "):
                if b"@@ " in section: raise ValueError("unexpected patch preamble")
                continue
            a,b,hunks=section.split(b"\n",2)
            match=re.fullmatch(rb"--- a/crates/nsh-core/(src/[a-zA-Z0-9_/]+\.rs)",a)
            if not match or b!=b"+++ b/"+a[6:] or not hunks.startswith(b"@@ "):
                raise ValueError("only same-path Core Rust edits are supported")
            path=target/match[1].decode()
            if not path.is_file(): raise ValueError("expected existing Core source")
            subprocess.run(["/usr/bin/patch","--batch","--forward","--fuzz=0","--no-backup-if-mismatch",
                            str(path)],input=section,cwd=tmp,check=True,capture_output=True,
                           env={"PATH":"/usr/bin:/bin","TMPDIR":str(tmp),"HOME":str(tmp)})
        if not re.search(rb"(?m)^--- ",extra):
            raise ValueError("no Core diff in extension")
    return target,tree(target)

def compile_core(source,target,graph,scene=None,kind="rlib",incremental=None):
    from graph import env,linker
    if kind not in ("rlib","bin","cdylib") or (kind=="rlib")!=(scene is None):
        raise ValueError("invalid Core build mode")
    if scene is not None:
        code=scene.read_text()
        for old,new in (("extern crate nsh_core;",""),("use nsh_core::{","use crate::{"),("fn main() {","pub fn run() {")):
            if code.count(old)!=1:raise ValueError("unexpected scene entry point")
            code=code.replace(old,new)
        entry='#[unsafe(no_mangle)]\npub extern "C" fn lab_scene_v1() { lab_runner::run(); }\n' if kind=="cdylib" else "fn main(){lab_runner::run();}\n"
        # Only the disposable prepared source is changed. The cache key pins both inputs.
        with (source/"src/lib.rs").open("a") as lib:
            lib.write("\nmod lab_runner {\n"+code+"\n}\n"+entry)
    fingerprint=json.loads((core.parents[1]/"fingerprint/lib-nsh_core.json").read_bytes())
    args=["--edition=2024","--crate-name=nsh_core","--crate-type="+kind,"--emit=link","-Cdebuginfo=0",
          "-Ccodegen-units=64",f"-Cincremental={incremental or state/'incremental'}","src/lib.rs","-o",str(target)]
    if scene is not None:
        args.extend(["-Cstrip=debuginfo",f"-Clinker={linker}"])
        native={Path(p).parent for p in graph["files"] if Path(p).is_relative_to(build) and Path(p).suffix==".a"}
        args.extend(f"-Lnative={path}" for path in sorted(native))
    for feature in json.loads(fingerprint["features"]):
        args+=["--cfg",f'feature="{feature}"']
    for name,binding in graph["bindings"].items():
        args+=["--extern",f"{name}={binding}"]
    folders={Path(p).parent for p in graph["files"] if Path(p).is_relative_to(build) and Path(p).suffix in (".rlib",".so")}
    args.extend(f"-Ldependency={path}" for path in sorted(folders))
    environment=env(target.parent)
    environment.update(CARGO_PKG_VERSION="0.9.0",CARGO_MANIFEST_DIR=str(source),CARGO_PKG_NAME="nsh-core")
    rsp=target.parent/"core.args"
    rsp.write_text("\n".join(args)+"\n")
    subprocess.run([rustc,"@"+str(rsp)],cwd=source,env=environment,check=True,timeout=300)
