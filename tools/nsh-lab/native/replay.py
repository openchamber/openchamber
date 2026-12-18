"""Reconstruct an edited series by undoing and replaying affected Rust sections."""
import re
import subprocess

def sections(data,only=None):
    parts=re.split(rb"(?m)(?=^diff --git )",data)
    entries={}
    for part in parts:
        if not part or (only and b"+++ b/"+only+b"\n" not in part): continue
        header=re.match(rb"diff --git a/(\S+) b/\1\n(?:index [^\n]+\n)?--- a/\1\n\+\+\+ b/\1\n@@ ",part)
        if not header or header[1] in entries:
            raise ValueError("expected one same-path unified diff per existing file")
        entries[header[1]]=part
    return entries

def apply(target,folder,edits):
    series=(folder/"series").read_text().splitlines()
    changes={}
    for name,data in edits.items():
        old=sections((folder/name).read_bytes())
        new=sections(data)
        if old.keys()!=new.keys():
            raise ValueError("edited patch must retain its file set")
        for key in old:
            if old[key]==new[key]: continue
            if not re.fullmatch(rb"crates/nsh-core/src/[a-zA-Z0-9_/]+\.rs",key):
                raise ValueError("edited section outside Core Rust")
            changes.setdefault(key,series.index(name))
    if not changes: raise ValueError("no edited Core hunks")
    for key,start in changes.items():
        path=target/key.decode().split("/",2)[2]
        if not path.is_file(): raise ValueError("expected a regular Core Rust file")
        original=path.read_bytes()
        stack=[]
        for name in series[start:]:
            data=(folder/name).read_bytes()
            if b"+++ b/"+key+b"\n" not in data: continue
            stack.append((sections(data,key)[key],sections(edits.get(name,data),key)[key]))
        def patch(data,reverse=False):
            subprocess.run(["/usr/bin/patch","--batch","--fuzz=0","--no-backup-if-mismatch",
                            "--reverse" if reverse else "--forward",str(path)],input=data,
                           cwd=target,env={"HOME":str(target),"TMPDIR":str(target),"PATH":"/usr/bin:/bin"},
                           capture_output=True,check=True,timeout=15)
        for old,_ in reversed(stack): patch(old,True)
        before=path.read_bytes()
        for old,_ in stack: patch(old)
        if path.read_bytes()!=original: raise ValueError("series replay did not recover sealed source")
        path.write_bytes(before)
        for _,new in stack: patch(new)
        if path.read_bytes()==original: raise ValueError("patch did not affect final source")
