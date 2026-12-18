"""Use the installed compose --check implementation with private candidate trees."""
import json, os, sys, tempfile, subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root.parent/'integration'))
from compose import scan, digest, encoded, run_check, checker
from machine import setting

base=Path(setting('local','base')).resolve(strict=True)
out=root/'evidence'/'controls'
out.mkdir(exist_ok=True)
adapter=checker(f'gallery={root}/lab')
ui='packages/nsh/src/ui/'
tests={
    'dock':(ui+'form-dock.tsx','t("chat.questionCard.next")','"Wrong" ',1),
    'other':(ui+'session-search-input.tsx','? "h-6" : "h-5"','? "h-6" : "h-3"',1),
    'pixel':(ui+'session-search-input.tsx','"text-[13.5px] text-foreground"','"text-[13.5px] text-primary"',1),
    'positive':(ui+'form-dock.tsx','"chat.questionCard.next"','"chat.questionCard."+"next"',0),
    'mixed':(ui+'form-dock.tsx','"chat.questionCard.next"','"chat.questionCard."+"next"',0),
    'unvisited':(ui+'form-dock.tsx','"chat.formCard.openLink"','"chat.formCard.unknown"',0),
    'unrelated':('README.md','', '<!-- not covered -->\n',0),
}
for name in sys.argv[1:] or tests:
    file,before,after,expected=tests[name]
    with tempfile.TemporaryDirectory(dir=root) as scratch:
        source=Path(scratch)/'source'
        subprocess.run(['cp','-r',base,source],check=True)
        try:
            target=source/file
            original=target.read_text()
            assert before in original
            target.chmod(0o600)
            changed=original.replace(before,after,1)
            if name=='mixed':
                assert '"chat.formCard.openLink"' in changed
                changed=changed.replace('"chat.formCard.openLink"','"chat.formCard.unknown"')
            target.write_text(changed)
            target.chmod(0o444)
            manifest=scan(source)
            key=digest(encoded(manifest))
            folder=Path(tempfile.mkdtemp(dir=out,prefix=name+'-'))
            report=run_check(adapter,source,folder/'run',{'label':'ad80162f4a9542c5c01107b6ef5556d1a036c0e0'},key,180,manifest,base,[file])
            report.update(candidate=key,changed=file,uncovered=sorted({file}-set(report['coverage']['paths'])))
            (out/(name+'.json')).write_text(json.dumps(report,indent=2))
            print(name,report,flush=True)
            assert report['code']==expected and not report['error']
            if expected:
                assert report['failure_id'] and not (folder/'run/coverage.json').exists()
                assert ('dock-open' if name=='dock' else 'search-') in report['failure_id']
            else:
                assert report['coverage']['state']=='declared'
                assert bool(report['uncovered'])==(name!='positive')
                data=json.loads((folder/'run/check.json').read_text())
                if name in ('positive','mixed','unvisited'):
                    hits=sorted(s['hit'] for s in data['regions'][file]['spans'])
                    assert hits=={'positive':[True],'mixed':[False,True],'unvisited':[False]}[name],data.get('regionReason')
        finally:
            for directory,_,_ in os.walk(source):Path(directory).chmod(0o700)
