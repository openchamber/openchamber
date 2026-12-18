import hashlib
import json
from pathlib import Path
import sys

root = Path(sys.argv[1])

def sha(data):
    return hashlib.sha256(data).hexdigest()

def result(directory):
    meta = json.loads((directory / 'bundle.json').read_text())
    if any(Path(name).name != name or not name.endswith(".js") for name in meta["chunks"]):
        raise ValueError("Invalid chunk name")
    files = {'bundle.js': (directory / 'bundle.js').read_bytes()}
    files.update({name: (directory / name).read_bytes() for name in meta['chunks']})
    if set(files) != {file.name for file in directory.glob('*.js')}:
        raise ValueError("Unlisted JS output")
    return meta, files

def compare(a, b):
    am, af = a
    bm, bf = b
    common = sorted(af.keys() & bf.keys())
    different = {}
    for name in common:
        if af[name] == bf[name]:
            continue
        index = next((i for i, (x, y) in enumerate(zip(af[name], bf[name])) if x != y), min(len(af[name]), len(bf[name])))
        different[name] = {'firstByte': index, 'originalWindow': af[name][max(0,index-75):index+120].decode(errors='replace'), 'rebuiltWindow': bf[name][max(0,index-75):index+120].decode(errors='replace')}
    return {'jsIdentical': not different and af.keys() == bf.keys(), 'files': [{k: sha(v) for k, v in sorted(f.items())} for f in (af, bf)],
            'different': different, 'originalOnly': sorted(af.keys()-bf.keys()), 'rebuiltOnly': sorted(bf.keys()-af.keys()),
            'chunksIdentical': am['chunks'] == bm['chunks'], 'entryChunksIdentical': am['entryChunks'] == bm['entryChunks'],
            'nativeExportsIdentical': am['nativeExports'] == bm['nativeExports'], 'nativeExports': [am['nativeExports'], bm['nativeExports']],
            'watchFilesIdentical': am['watchFiles'] == bm['watchFiles'], 'bundleMs': [am['bundleMs'], bm['bundleMs']],
            'stableMetadataIdentical': {k:v for k,v in am.items() if k != 'bundleMs'} == {k:v for k,v in bm.items() if k != 'bundleMs'}}

cases = {name: [result(root / f'{name}-{engine}') for engine in ('original', 'rebuilt')] for name in ('gallery', 'form', 'form-edit')}
results = {name: compare(*pair) for name, pair in cases.items()}
marker = b'submit-live-rebuild-proof'
results['edit'] = [{
    'before': sorted(k for k, v in before[1].items() if marker in v),
    'after': sorted(k for k, v in after[1].items() if marker in v),
    'changedFiles': sorted(k for k in before[1].keys() | after[1].keys() if before[1].get(k) != after[1].get(k)),
} for before, after in zip(cases['form'], cases['form-edit'])]
print(json.dumps(results, indent=2))
for name in cases:
    if not results[name]["jsIdentical"] or not results[name]["stableMetadataIdentical"]:
        sys.exit(f"Bundle mismatch: {name}")
for edit in results["edit"]:
    if edit["before"] or edit["after"] != ["form-dock.js"] or edit["changedFiles"] != ["form-dock.js"]:
        sys.exit("The edit must affect only form-dock.js")
