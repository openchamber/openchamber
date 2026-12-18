"""Exercise two private installs, a shared pathname on two roles and rejected input."""

import argparse
import json
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = "2688d446aa10bf9082fb8e61b06530d1471daeefff89b67c88cf5f96b6039a58"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--proof", type=Path, help="Also compare identities using a prepared toolchain")
    parser.add_argument("--parser", type=Path, help="Use a trusted local Babel parser 7.29.0 with Node")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="lab-install-") as directory:
        root = Path(directory).resolve()
        config = root / "machine.json"
        env = dict(os.environ, NSH_LAB_CONFIG=str(config), PYTHONDONTWRITEBYTECODE="1")
        env.pop("_NSH_LAB_SSH_SESSION", None)
        modules = ["--module", "live"]

        def run(cwd, *command, ok=True):
            p = subprocess.run([sys.executable, "-B", *command], cwd=cwd, env=env, capture_output=True,
                               text=True, timeout=20)
            assert (p.returncode == 0) == ok, (command, p.returncode, p.stderr)
            return p.stdout.strip()

        example = json.loads((ROOT / "config/machine.example.json").read_bytes())
        config.write_text(json.dumps(example))
        for role in example["machines"]:
            assert run(ROOT, "integration/machine.py", role, "root") == example["machines"][role]["root"]
        for path in ["C:/lab:file", "C:/lab::$DATA", "C:/folder./file", "C:/a /dir", "C:/COM¹.dll",
                     "C:/aux .txt", "C:/a?/b", "C:/a|b", r"\\?\C:\lab", "C:/a/../lab", "C:/a//lab"]:
            invalid = json.loads(json.dumps(example))
            invalid["machines"]["windows"]["nativeState"] = path
            config.write_text(json.dumps(invalid))
            run(ROOT, "integration/machine.py", "windows", "nativeState", ok=False)
        for role, field, value in (("native", "kits", "/toolchain"), ("windows", "msvc", "/unix"),
                                   ("bb", "proofSha256", "A" * 64), ("bb", "proofSha256", "0" * 63),
                                   ("client", "root", "../lab"), ("bb", "ssh", "-Fbad")):
            invalid = json.loads(json.dumps(example))
            invalid["machines"][role][field] = value
            config.write_text(json.dumps(invalid))
            run(ROOT, "integration/machine.py", "local", "root", ok=False)
        if args.parser:
            proof = root / "synthetic"
            parser_dir = proof / "inputs/seal-chat/proofs/ref-ad80162f/node_modules/.bun/@babel+parser@7.29.0/node_modules/@babel/parser"
            parser_dir.parent.mkdir(parents=True)
            assert json.loads((args.parser / "package.json").read_bytes())["version"] == "7.29.0"
            parser_dir.symlink_to(args.parser.resolve(strict=True))
            node = proof / "tools/usr/bin/node"
            node.parent.mkdir(parents=True)
            node.symlink_to(shutil.which("node"))
        elif args.proof:
            proof = args.proof.resolve(strict=True)
        for name in ("first", "other worker's location 100%"):
            target = root / name
            data = {"local": "client", "machines": {"client": {"root": str(target)},
                    "bb": {"root": str(target), "ssh": "lab-bb"}}}
            config.write_text(json.dumps(data))
            run(ROOT, "deploy.py", "install", *modules)
            run(ROOT, "deploy.py", "install", *modules, ok=False)
            run(target, "deploy.py", "verify", *modules)
            run(target, "deploy.py", "verify", ok=False)
            assert os.access(target / "live/isolate", os.X_OK)
            route = ("import front; print(front.in_bb()); "
                     "print(front.bb_command('health', 'default')[0])")
            assert run(target / "integration", "-c", route).splitlines() == ["False", "ssh"]
            data["local"] = "bb"
            config.write_text(json.dumps(data))
            assert run(target / "integration", "-c", route).splitlines() == ["True", sys.executable]
            if args.proof or args.parser:
                data["machines"]["bb"]["proof"] = str(proof)
                config.write_text(json.dumps(data))
                preload = root / "preload.cjs"
                preload.write_text("require('node:fs').writeFileSync('preloaded','unexpected')")
                env["NODE_OPTIONS"] = f'--require="{preload}"'
                test = """from unittest.mock import patch
import shared, subprocess
from pathlib import Path
execute = subprocess.check_output
def verified(cmd, **kwargs):
    if cmd[-1] == 'verify-node':
        return b'{"ok":true,"scope":"verify-node"}'
    return execute(cmd, **kwargs)
with patch.object(subprocess,'check_output',verified):
    print(shared.fingerprint(Path.cwd()))
"""
                assert run(target / "live", "-c", test) == EXPECTED
                assert not (target / "live/preloaded").exists()
                del env["NODE_OPTIONS"]
            assert not list(target.rglob("__pycache__"))
            (target / "live/isolate").chmod(0o600)
            run(target, "deploy.py", "verify", *modules, ok=False)
            (target / "live/isolate").chmod(0o700)
            verifier = target / "bootstrap/bootstrap.py"
            saved = verifier.read_bytes()
            verifier.unlink()
            run(target, "deploy.py", "verify", *modules, ok=False)
            verifier.symlink_to(ROOT / "bootstrap/bootstrap.py")
            run(target, "deploy.py", "verify", *modules, ok=False)
            verifier.unlink()
            verifier.write_bytes(saved)
            run(target, "deploy.py", "verify", *modules)
            (target / "live/form.mjs").write_text("changed")
            run(target, "deploy.py", "verify", *modules, ok=False)
        config.write_text(json.dumps({"local":"bb","machines":{"bb":{"root":str(root / "lab")}}}))
        run(ROOT, "deploy.py", "install", *modules)
        run(root / "lab/bootstrap", "-c", "from pathlib import Path; import check; check.run(Path.cwd().parents[1],live=True)")
        print(json.dumps({"installs": 3, "wrongRoleRoutedLocally": False, "tamperingRejected": True,
                          "runtimeIdentity": EXPECTED if args.proof or args.parser else None}))


if __name__ == "__main__":
    main()
