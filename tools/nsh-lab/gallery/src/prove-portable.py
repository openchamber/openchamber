"""Offline controls for screen metadata, trusted builds and relocation."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from metadata import store, validate
from verified_build import verify


def reject(action):
    try:
        action()
    except ValueError:
        return
    raise AssertionError("Accepted invalid input")


def screens(root):
    data = dict(screens=[dict(num=i, screen=f"screen-{i}", card="screens/" +
                              ("7-model-picker" if i == 7 else f"screen-{i}") + "/CARD.md",
                              rows=[dict(line=2, id="state-1", files=["Card.tsx"])])
                         for i in range(1, 53)], reachCount=1, scriptCount=1, reachIds=["state-1"])
    encoded = json.dumps(data).encode()
    store(encoded, root)
    reject(lambda: validate(encoded.replace(b'"scriptCount": 1', b'"scriptCount": 1, "scriptCount": 1')))
    for key, value in (("num", 2), ("num", True), ("card", "../CARD.md"), ("extra", "payload"),
                       ("rows", [{"line": 1, "id": "xx", "files": [], "extra": True}])):
        changed = json.loads(encoded)
        changed["screens"][0][key] = value
        reject(lambda: store(json.dumps(changed).encode(), root))
    for hint in ("../a.ts", "/absolute.ts", "a\\b.ts", "a.js", "a.ts\n", "-flag.ts", "x.ts:1"):
        changed = json.loads(encoded)
        changed["screens"][0]["rows"][0]["files"] = [hint]
        reject(lambda: store(json.dumps(changed).encode(), root))
    assert (root / "screens.json").read_bytes() == encoded


def builds(root):
    root.mkdir()
    lines = []
    for name in ("bundle/index.js", "react/index.js", "selection.json"):
        file = root / name
        file.parent.mkdir(exist_ok=True)
        file.write_bytes(b"[]")
        lines.append(sha256(file.read_bytes()).hexdigest() + "  " + name + "\n")
    manifest = root / "artifacts.sha256"
    manifest.write_text("".join(lines))
    key = sha256(manifest.read_bytes()).hexdigest()
    assert verify(root, key) == key
    reject(lambda: verify(root, None))
    link = root / "bundle/link"
    link.symlink_to(manifest)
    reject(lambda: verify(root, key))
    link.unlink()
    manifest.write_text("".join(lines[:-1]))
    reject(lambda: verify(root, sha256(manifest.read_bytes()).hexdigest()))
    (root / "selection.json").write_bytes(b"changed")
    lines[-1] = sha256(b"changed").hexdigest() + "  selection.json\n"
    manifest.write_text("".join(lines))
    reject(lambda: verify(root, key))


def relocate(root):
    original = Path(__file__).resolve().parents[2]
    for index in range(2):
        lab = root / f"lab {index}"
        gallery = lab / "gallery"
        (lab / "integration").mkdir(parents=True)
        shutil.copy(original / "integration/machine.py", lab / "integration")
        shutil.copytree(original / "gallery/src", gallery / "src")
        for name in ("web", "generated", "base-e48fb08b/packages/nsh/units"):
            (gallery / name).mkdir(parents=True)
        for name in ("nsh/src", "nsh/harness", "nsh/reference/react", "account-core/src", "ui/src", "sdk/src", "web/src"):
            (gallery / "base-e48fb08b/packages" / name).mkdir(parents=True)
        for name in ("bun.lock", "postcss.config.js", "packages/nsh/nsh.json"):
            (gallery / "base-e48fb08b" / name).touch()
        (lab / "convert").touch(mode=0o700)
        fields = dict(root=str(lab), base=str(gallery / "base-e48fb08b"), deps=str(lab / "deps"),
                      bundle=str(lab / "convert"), chrome=str(lab / "convert"))
        config = root / "map.json"
        config.write_text(json.dumps(dict(local="gallery", machines=dict(gallery=fields))))
        env = dict(os.environ, NSH_LAB_CONFIG=str(config), PATH=str(lab) + os.pathsep + os.environ["PATH"])
        subprocess.run(["node", "--input-type=module", "-e", """
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {snapshot,validate} from './src/identity.mjs';
const source=snapshot(), digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
if(fs.existsSync('../../identity.json'))assert.equal(validate('../..',source),null);
for(const version of [2,3]){
  const content={version,source,deps:{}},key=digest(content);
  fs.writeFileSync('../../identity.json',JSON.stringify({key,...content}));
  assert.equal(validate('../..',source),version===3?key:null);
}
"""], cwd=gallery, env=env, check=True)


with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp).resolve()
    screens(root)
    builds(root / "compiled")
    relocate(root)
    print("Verified schema, manifest trust and v3 identity across two absolute roots")
