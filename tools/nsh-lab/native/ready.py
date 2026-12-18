"""Link a small scene against the ready Cargo graph, without running Cargo."""
import os, subprocess
from pathlib import Path

windows = os.name=="nt"
from paths import root,proof,local_path
if windows:
    seed = proof
    build = seed/"runner-target/runner/build"
    core_id = "eb460cb7443b09bf"
    rustc = local_path("rustup")/"toolchains/1.100.1-x86_64-pc-windows-msvc/bin/rustc.exe"
else:
    seed = proof/"native-cargo-cache/tc-f2448627a52018b720a6711f95fc2116a9dbd90b2b598e401d239ac1e84cf1eb"
    build = seed/"build/debug/build"
    core_id = "572d260f48c5a803"
    rustc = proof/"tools/.rustup/toolchains/1.100.1-x86_64-unknown-linux-gnu/bin/rustc"
core = build/"nsh-core"/core_id/"out"/f"libnsh_core-{core_id}.rlib"

def link(tmp, src, graph, engine=core):
    from graph import env, linker
    binary=tmp/("scene.exe" if windows else "scene")
    args=["--edition=2024","--crate-name=lab_scene","--extern",f"nsh_core={engine}",str(src),"-o",str(binary),f"-Clinker={linker}"]
    if windows:
        args.extend(["-Clto=fat","-Ccodegen-units=1"])
    else:
        args.append("-Cstrip=debuginfo")
    dependencies={Path(p) for p in graph["files"] if Path(p).is_relative_to(build)}
    for path in sorted({p.parent for p in dependencies if p.suffix in (".rlib",".dll",".so")}):
        args.append(f"-Ldependency={path}")
    for path in sorted({p.parent for p in dependencies if p.suffix in (".lib",".a")}):
        args.append(f"-Lnative={path}")
    rsp=tmp/"args"
    rsp.write_text("\n".join(args)+"\n",encoding="utf8",newline="\n")
    subprocess.run([rustc,"@"+str(rsp)],cwd=tmp,env=env(tmp),check=True,timeout=600)
    return binary
