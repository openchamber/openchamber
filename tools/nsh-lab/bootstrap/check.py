"""Exercise publication and refusal paths with a tiny, isolated synthetic kit."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from unittest.mock import patch

sys.dont_write_bytecode = True
import bootstrap as app
import kit


def put(path, data=b"test", mode=0o600):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    path.chmod(mode)
    return path


def refused(fn):
    try:
        fn()
    except (ValueError, OSError):
        return
    raise AssertionError("Unexpected acceptance")


def run(temp, live=False):
    root = temp / "lab"
    inputs = temp / "incoming"
    proof, base = temp / "proof's $dir", temp / "base"
    config = temp / "machine.json"
    os.environ["NSH_LAB_CONFIG"] = str(config)
    config.write_text(json.dumps({"local": "bb", "machines": {"bb": dict(
        root=str(root), proof=str(proof), base=str(base))}}))
    if live:
        assert (root / "bootstrap/bootstrap.py").is_file()
    else:
        for name in ("bootstrap", "integration", "live"):
            (root / name).mkdir(mode=0o700, parents=True)
        for name in ("bootstrap/bootstrap.py", "bootstrap/kit.py", "integration/machine.py",
                     "integration/export_base.py", "live/setup.sh"):
            shutil.copyfile(app.ROOT / name, root / name)
        put(inputs / kit.ARCHIVE)
    for args in (["verify"], ["install", "--inputs", "."], ["install", "--inputs", str(inputs)]):
        result = subprocess.run([sys.executable, root / "bootstrap/bootstrap.py", *args],
                                capture_output=True, cwd=temp)
        assert result.returncode and not result.stdout and result.stderr and not proof.exists()
    assert not list(root.rglob("__pycache__"))
    p = inputs / "proof"
    for name in kit.BINARIES:
        put(p / name, b"\x7fELF\x02\x01" + bytes(12) + b"\x3e" + bytes(45), 0o700)
    for name in kit.APP_FILES:
        put(p / kit.APP / name)
    for package, version in (("@babel/parser", "7.29.0"), ("@babel/traverse", "7.29.0"), ("pngjs", "5.0.0")):
        folder = p / kit.REF / "node_modules/.bun" / (package.replace("/", "+") + "@" + version) / "node_modules" / package
        put(folder / "package.json", json.dumps(dict(name=package, version=version, main="main.js")).encode())
        put(folder / "main.js")
    put(p / kit.REF / "packages/ui/node_modules/module.js")
    put(p / kit.HELPER, mode=0o700)
    put(p / kit.DESCRIPTION, b"{}")
    index = put(p / kit.WEB / kit.SITE / "index.html")
    put(p / kit.WEB / kit.MANIFEST, (kit.sha(index) + "  ./index.html\n").encode())
    src = inputs / "base"
    put(src / "packages/nsh/bundle.tsx", mode=0o400)
    for folder in [src / "packages/nsh", src / "packages", src]:
        folder.chmod(0o500)
    counts = dict(root=src, files=0, directories=0, executable=0, symlinks=0)
    tree = kit.verify_tree(src, counts).hex()
    mapping = json.loads(config.read_bytes())
    mapping["machines"]["bb"]["proofSha256"] = app.input_proof(p)
    config.write_text(json.dumps(mapping))
    # In-process test doubles only. The deployed CLI above must reject this archive.
    with patch.object(app, "ROOT", root), patch.object(app, "ARCHIVE_SHA", None if live else kit.sha(inputs / kit.ARCHIVE)), \
            patch.object(kit, "TREE", tree), patch.dict(kit.PINS, {k: kit.sha(p / k) for k in kit.PINS}):
        (root / "live/setup.sh").write_text("\n".join(kit.PINS.values()))
        def invoke(action):
            args = ["bootstrap", action]
            if action.startswith("install"):
                args.extend(["--inputs", str(inputs)])
            with patch.object(sys, "argv", args):
                return app.main()
        command = "install-live" if live else "install"
        bad = p / "inputs/escape"
        bad.symlink_to("../base")
        refused(lambda: invoke(command))
        bad.unlink()
        (p / "nsh-lab").mkdir()
        refused(lambda: invoke(command))
        (p / "nsh-lab").rmdir()
        put(p / kit.PACKET, b"exit 0")
        refused(lambda: invoke(command))
        (p / kit.PACKET).unlink()
        index.write_text("changed")
        refused(lambda: invoke(command))
        index.write_bytes(b"test")
        chmod = Path.chmod
        failed = []
        def interrupt(path, mode, **kwargs):
            if path == base and not failed:
                failed.append(True)
                raise OSError("simulated chmod failure after rename")
            chmod(path, mode, **kwargs)
        with patch.object(Path, "chmod", interrupt):
            refused(lambda: invoke(command))
        assert failed
        assert not os.path.lexists(proof) and not base.exists()
        assert invoke(command)["ok"]
        refused(lambda: invoke(command))
        if live:
            refused(lambda: invoke("verify"))
        else:
            assert invoke("verify")["ok"]
        for action in ("verify-node", "verify-live"):
            assert invoke(action)["ok"]
        (proof / kit.PACKET).write_text("exit 0")
        refused(lambda: invoke("verify-live"))
        (proof / kit.NODE).write_bytes(b"bad")
        refused(lambda: invoke("verify-node"))
        assert not list(temp.rglob(".nsh-bootstrap-*"))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work:
        run(Path(work).resolve())
    print("Bootstrap controls passed")
