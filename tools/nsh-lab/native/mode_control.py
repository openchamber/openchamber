"""Exercise cache lookup with the recorded ColumnReverse executable, without rustc."""
import json,os,shutil,tempfile,sys
from pathlib import Path
from unittest.mock import patch
import native

def check():
    evidence=Path(sys.argv[1])
    receipt=json.loads((evidence/"1-ColumnReverse.json").read_bytes())
    manifest=receipt["artifact"]
    original=manifest["recipe"].copy()
    assert native.digest(original)==receipt["key"]
    assert original.pop("crateType")=="bin"
    layer=original["layer"]
    extras=[(evidence/"ColumnReverse.patch").read_bytes()]
    assert layer["extensions"]==[native.sha(evidence/"ColumnReverse.patch")]
    assert manifest["edit"]["mode"]=="single-executable"
    binary=native.cache/receipt["key"]/"scene"
    assert native.sha(binary)==manifest["sha256"]
    recipe=native.build_recipe(layer,extras)
    assert recipe==dict(original,crateType="bin")
    key=native.digest(recipe)
    fixture=json.loads((evidence/"ColumnReverse.json").read_bytes())
    with tempfile.TemporaryDirectory(dir=native.state) as tmp,patch.object(native,"cache",Path(tmp)),patch.dict(os.environ,LAB_GUARDED="0"):
        def miss():
            try:native.acquire(layer,False,extras)
            except native.NeedsBuild:return
            raise AssertionError("unexpected reuse")
        def seed(data):
            slot=native.cache/native.digest(data)
            slot.mkdir()
            shutil.copy2(binary,slot/"scene")
            (slot/"manifest.json").write_text(json.dumps(dict(manifest,recipe=data)))
        seed(original)
        miss()
        seed(recipe)
        def repeat():
            runner,hit,data=native.acquire(layer,False,extras)
            assert hit and runner.parent.name==key and data["recipe"]==recipe
            result=native.evaluate(runner,fixture)
            assert not result["mismatches"]
            return result["steps"][0]["frames"]["4"]
        first=repeat()
        with patch.object(native,"CORE_CRATE_TYPE","cdylib"):
            alternate=native.build_recipe(layer,extras)
            assert alternate==dict(recipe,crateType="cdylib")
            miss()
        assert repeat()==first==[0,408,176,40]
        keys=dict(legacy=native.digest(original),bin=key,cdylib=native.digest(alternate))
        assert len(set(keys.values()))==3
        print(json.dumps(dict(keys=keys,binary=manifest["sha256"],frame=first,
                              lookups=["legacy miss","bin hit","cdylib miss","bin hit"]),indent=2))

if __name__=="__main__":check()
