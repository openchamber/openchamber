"""End-to-end check of approval boundaries inside a throwaway VM1 store."""
import json, shutil, subprocess, tempfile, sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root.parent/'integration'))
from compose import remove_tree
from machine import setting
folder=Path(tempfile.mkdtemp(dir=root,prefix='contract-'))
out=root/'evidence'/'integration'
out.mkdir(parents=True,exist_ok=True)
store=folder/'store'
edit=folder/'author'
def cli(*args):
    proc=subprocess.run([sys.executable,'-B',root.parent/'integration/compose.py','--store',store,*args],capture_output=True,text=True)
    if proc.returncode:raise RuntimeError((proc.stdout+proc.stderr)[-1200:])
    return json.loads(proc.stdout)
try:
    base=Path(setting('local','base'))
    cli('base','ad80162f4a9542c5c01107b6ef5556d1a036c0e0',base)
    dock='packages/nsh/src/ui/form-dock.tsx'
    original=(base/dock).read_text()
    positive=original.replace('"chat.questionCard.next"','"chat.questionCard."+"next"')
    mixed=positive.replace('"chat.formCard.openLink"','"chat.formCard.unknown"')
    assert original!=positive!=mixed
    for name,rel,text in [('positive',dock,positive),('mixed',dock,mixed),('unrelated','README.md',(base/'README.md').read_text()+'\n')]:
        dest=edit/rel
        dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_text(text)
        cli('edit',name,edit,rel)
        result=cli('preview',name,'--check',f'gallery={root}/lab','--timeout','180','--minimize','1')
        proof=Path(result['checks'][0]['output']).parent
        dest=out/name
        dest.mkdir(exist_ok=True)
        for f in ['check.json','coverage.json','changed-paths.json','output.log']:shutil.copyfile(proof/f,dest/f)
        (dest/'result.json').write_text(json.dumps(result,indent=2))
        print(name,result['status'],result['verified_paths'],result['unverified_paths'],flush=True)
        assert result['status']==('pass' if name=='positive' else 'unchecked')
        assert bool(result.get('promoted'))==(name=='positive')
        if name=='mixed':
            facts=json.loads((dest/'check.json').read_text())
            assert sorted(span['hit'] for span in facts['regions'][dock]['spans'])==[False,True]
        assert json.loads((store/'last-good.json').read_text())['candidate']==json.loads((out/'positive/result.json').read_text())['candidate']
finally:
    remove_tree(folder)
