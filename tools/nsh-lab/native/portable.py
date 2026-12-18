"""Check the adapter with synthetic data, no installed kit, worker or build."""
import base64
import hashlib
import json
import os
from pathlib import Path, PureWindowsPath
import subprocess
import sys
import tempfile
from zipfile import ZipFile


root = Path(__file__).resolve().parent


def run(script, *args, data=None, success=True):
    result = subprocess.run([sys.executable, "-EsB", root / script, *args],
                            capture_output=True, input=data)
    if (result.returncode == 0) != success:
        raise RuntimeError(script, result.returncode, result.stderr)
    return result.stdout


def check(tmp):
    config = tmp / "map.json"
    os.environ["NSH_LAB_CONFIG"] = str(config)
    role = "windows" if os.name == "nt" else "native"
    fields = dict(root=str(root.parent), proof=str(tmp / "proof"), base=str(tmp / "base"))
    if role == "windows":
        fields.update(msvc=str(tmp / "msvc"), kits=str(tmp / "kits"), rustup=str(tmp / "rustup"))
    for state in [None, "relative", str(root), str(tmp), fields["base"], fields["proof"], str(tmp / "private state")]:
        if state:
            fields["nativeState"] = state
        config.write_text(json.dumps(dict(local=role, machines={role: fields})))
        run("paths.py", success=state == str(tmp / "private state"))

    import graph
    import native
    from windows.extract import extract
    from paths import private_run

    def fingerprint(prefix):
        item = str(prefix / "sdk" / "lib")
        return graph.fingerprint(dict(files={item: "a"}, bindings={"a": item}, linker=item),
                                 {"proof": prefix})

    assert fingerprint(tmp) == fingerprint(PureWindowsPath("X:/private path"))
    recipe = native.build_recipe({}, [b"edit"])
    assert recipe["crateType"] == "bin" and "crateType" not in native.build_recipe({}, [])
    assert native.digest(recipe) != native.digest(dict(recipe, crateType="cdylib"))
    native.state.mkdir()
    foreign = tmp / "unowned"
    foreign.mkdir()
    for name in ("coverage.json", "failure-id"):
        (foreign / name).write_text("preserve")
    for args in (["--help"], ["scene"], ["scene", "--source", str(foreign)]):
        result = subprocess.run([sys.executable, "-EsB", root / "native.py", *args],
                                env=dict(os.environ, NSH_LAB_RUN=str(foreign)), capture_output=True)
        assert result.returncode == (0 if args == ["--help"] else 2)
        assert all((foreign / name).read_text() == "preserve" for name in ("coverage.json", "failure-id"))
    owned = native.state / "owned"
    owned.mkdir()
    binding = private_run(owned)
    for source in (root.parent, native.DEFAULT, config.parent, native.state, owned):
        if source == native.DEFAULT:
            source = source / "nested"
        (owned / "coverage.json").write_text("preserve")
        result = subprocess.run([sys.executable, "-EsB", root / "native.py", "scene", "--source", source],
                                env=dict(os.environ, **binding), capture_output=True)
        assert result.returncode == 2 and (owned / "coverage.json").read_text() == "preserve"
    with native.exclusive():
        slot = native.cache / native.digest(recipe)
        slot.mkdir(parents=True)
        binary = slot / ("scene.exe" if native.windows else "scene")
        binary.write_bytes(b"synthetic")
        (slot / "manifest.json").write_text(json.dumps(dict(recipe=recipe, sha256=native.sha(binary))))
        assert native.acquire({}, False, [b"edit"])[1]
        binary.write_bytes(b"corrupt")
        try:
            native.acquire({}, False, [b"edit"])
        except ValueError as error:
            assert "damaged" in str(error)
        else:
            raise AssertionError("corrupt cache accepted")

    png = b"\x89PNG\r\n\x1a\n"
    image = dict(image=base64.b64encode(png).decode(), png=hashlib.sha256(png).hexdigest())
    for correct, dest, success in [(False, "bad", False), (True, "good", True), (True, "good", False)]:
        data = json.dumps(image if correct else dict(image, png="0" * 64)).encode()
        run("save_frame.py", "--out", tmp / dest, data=data, success=success)
    assert not (tmp / "bad").exists() and (tmp / "good").read_bytes() == png

    for member in ("../x", "x:stream", "CON.txt", "x.", "x ", "x"):
        safe = member == "x"
        with ZipFile(tmp / "app.zip", "w") as package:
            package.writestr("OpenChamber NSH Test/" + member, b"x")
        try:
            extract(tmp / "app.zip", tmp / "portable")
        except ValueError:
            if safe:
                raise
        assert (tmp / "portable").exists() == safe
    manifest = tmp / "manifest"
    for suffix, size in [("", ""), ("_sizes", " 1")]:
        blob = hashlib.sha1(b"blob 1\0x").hexdigest()
        manifest.write_text(f"100644 blob {blob}{size}\tx\n")
        folder = tmp / "portable/OpenChamber NSH Test"
        for content in [b"x", b"wrong"]:
            (folder / "x").write_bytes(content)
            run(f"windows/verify_tree{suffix}.py", manifest, folder, success=content == b"x")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="native check ") as directory:
        check(Path(directory).resolve())
    print("Native portability checks passed")
