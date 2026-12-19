"""Run a foreground live server and drive its Unix socket through the public CLI."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

root = Path(__file__).resolve().parent
os.chdir(root.parent)
run = root / 'runs' / f'client-{time.time_ns()}'
os.environ['NSH_LAB_RUN'] = str(run)
sys.path.insert(0, str(root.parent / 'integration'))
from machine import setting
base = Path(os.getenv('NSH_LAB_SOURCE') or setting('local', 'base'))
args = ['./lab', 'live']
if root.name=='next':
    args=[str(root/'lab')]
if len(sys.argv) > 1:
    args.extend(['--from-run', sys.argv[1]])

def command(*flags, source=None, success=True):
    p = subprocess.run([*args, *flags], input=source, text=True, capture_output=True, timeout=150)
    assert (p.returncode == 0) == success, (p.returncode, p.stdout, p.stderr)
    return json.loads(p.stdout)

with subprocess.Popen([*args, 'serve', '--lazy','--versions', '2', '--idle-seconds', '4','--park-seconds','3'],
                      text=True, stdout=subprocess.PIPE) as proc:
    first=proc.stdout.readline()
    assert first.startswith('Receipts:')
    print(first.strip())
    duplicate=subprocess.run([*args,'serve','--idle-seconds','1'],capture_output=True,text=True,timeout=5)
    assert duplicate.returncode==2 and 'owned' in duplicate.stderr
    for line in proc.stdout:
        print(line, end='', flush=True)
        if line.startswith('READY'):
            break
    else:
        sys.exit('serve failed')
    try:
        cold = command('status')['versions']
        assert len({item['session'] for item in cold})==2 and all(item['cold'] for item in cold)
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda i:command('resume','--version',str(i)),[1,2]))
        versions=sorted(command('status')['versions'],key=lambda x:x['version'])
        assert len(versions) == 2 and all(item['state']['focused'] for item in versions)
        file = 'packages/nsh/src/ui/form-dock.tsx'
        source = (base / file).read_text().replace('{title()}</Text>\n        <If', '{"LIVE " + title()}</Text>\n        <If')
        edit = ['edit', '--version', '1', '--file', file, '--from', '-']
        result = command(*edit, '--revision', '0', source=source)
        assert result['mode'] == 'hot' and result['version']['state'] == versions[0]['state']
        assert 'Stale' in command(*edit, '--revision', '0', source=source, success=False)['error']
        assert not command(*edit, '--revision', '1', source=source + '!', success=False)['ok']
        assert 'LIVE Questions' in result['version']['formText']
        assert 'LIVE' not in next(v for v in command('status')['versions'] if v['version']==2)['formText']
        for i in ['1', '2']:
            print(command('shot', '--version', i)['path'])
        reload = source + '\nexport const invalidation = 1;\n'
        assert command(*edit, '--revision', '1', source=reload, success=False)['mode'] == 'reload-required'
        result=command(*edit, '--revision', '1', '--reload', source=reload)
        assert result['mode']=='reload' and result['restored'] and 'LIVE Questions' in result['version']['formText']
        for flags in [('click','--selector','textarea'),('type','--text','wrong')]:
            stale=command(*flags,'--version','1','--generation',versions[0]['generation'],'--revision','2',success=False)
            assert 'Stale page' in stale['error']
        result=command(*edit, '--revision', '2', source=reload.replace('LIVE ', 'LIVE again '))
        assert result['mode']=='hot' and 'LIVE again Questions' in result['version']['formText']
        command('dispose', '--version', '1')
        assert command('status')['versions'][0]['parked']
        resumed=command('shot','--version','2')['version']
        assert resumed['formText']==versions[1]['formText'] and 'LIVE' not in resumed['formText']
        assert resumed['state']['value']==versions[1]['state']['value']
    finally:
        command('dispose')
    assert proc.wait(timeout=40) == 0
    print('Client proof passed.')
