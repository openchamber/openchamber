"""Run from BB inputs/minute-loop. Emit identifiers and component references only."""
import json,re,os,sys
from pathlib import Path
if len(sys.argv) != 2 or not Path(sys.argv[1]).is_absolute():
    raise SystemExit("Supply the absolute minute-loop input directory")
os.chdir(sys.argv[1])
screens=[]
def cells(line):
    return [v.strip() for v in line.strip().strip('|').split('|')]
def slug(value):
    value=value.strip(' `*')
    return value if re.fullmatch('[a-zA-Z][a-zA-Z0-9_.:-]{1,78}',value) else None
for line in Path('screens/SCREENS.md').read_text().splitlines():
    fields=cells(line)
    if len(fields)<4 or not fields[0].isdigit():continue
    num=int(fields[0])
    name=slug(fields[1])
    assert name and 1<=num<=52
    card=Path('screens')/('7-model-picker' if num==7 else name)/'CARD.md'
    if num==52:card=card.parent/'final/CARD.md'
    lines=card.read_text().splitlines()
    if num==52 and not any('state' in l.lower() and '|' in l for l in lines):
        card=card.parent.parent/'CARD.md'
        lines=card.read_text().splitlines()
    rows=[]
    for i,line in enumerate(lines):
        if not i or not re.match(r'^\s*\|?\s*:?-{2,}.*\|',line):continue
        header=cells(lines[i-1].lower())
        if not re.search(r'\b(state|states|id|substate|interaction|scenario)\b',' '.join(header)):continue
        if not re.search('source|fixture|status|react|verdict|reach|cite|receipt|disposition',' '.join(header)):continue
        col=next((j for j,v in enumerate(header) if re.search(r'\bid\b',v)),0)
        for j in range(i+1,len(lines)):
            if not lines[j].strip().startswith('|'):break
            values=cells(lines[j])
            if col>=len(values):continue
            files=sorted(set(re.findall(r'(?<![\w.-])([\w-]+\.tsx?)\b',lines[j])))
            rows.append(dict(line=j+1,id=slug(values[col]),files=files))
    screens.append(dict(num=num,screen=name,card=str(card),rows=rows))
assert len(set(s['num'] for s in screens))==len(screens)==52
scripts=[p for p in Path('states').glob('*.mjs') if p.is_file()]
reach=Path('states/REACH.tsv').read_text().splitlines()[1:]
print(json.dumps(dict(screens=screens,scriptCount=len(scripts),reachCount=len(reach),
    reachIds=sorted({s for l in reach if (s:=slug(l.split('\t')[0]))}))))
