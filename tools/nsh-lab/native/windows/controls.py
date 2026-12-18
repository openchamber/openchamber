"""Windows integration controls: no package, installation, desktop or live server."""
import argparse
import base64
import io
import json
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

from artifacts import digest, inventory

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parents[1] / "integration"))
from machine import setting


def ps(script, success=True):
    command = "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';" + script
    result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand",
                             base64.b64encode(command.encode("utf-16le")).decode()],
                            cwd=here, capture_output=True, text=True, timeout=120)
    if (result.returncode == 0) != success:
        raise RuntimeError(result.stdout[-600:], result.stderr[:1200])
    if success:
        print(result.stdout.strip(), flush=True)


def check(state, job, swarm_only=False):
    fields = {key: setting("local", key) for key in ("root", "base", "msvc", "kits", "rustup", "gitBin", "vsDevCmd")}
    fields.update(nativeState=str(state), proof=str(job))
    config = state.parent / (state.name + ".json")
    # Keep this map inside the disposable job's parent, outside all protected roots.
    with config.open("x") as stream:
        json.dump(dict(local="windows", machines=dict(windows=fields)), stream)
    os.environ.update(NSH_LAB_CONFIG=str(config), SYNTHETIC_ENV_MARKER="forbidden",
                      GIT_CONFIG_COUNT="23", NODE_OPTIONS="--invalid-test-option")
    try:
        if not swarm_only:
            exercise(state, job)
        swarm(state)
    finally:
        config.unlink()


def swarm(state):
    """Run both actual entry points with inert executables and no desktop or listeners."""
    root = state / "swarm"
    react = root / "react"
    binary = root / "bin"
    binary.mkdir(parents=True)
    (react / "node_modules").mkdir(parents=True)
    for name in ("react/bun.lock", "react/packages/web/dist/index.html", "react/scripts/design/shots-windows.mjs",
                 "react/scripts/perf/isolated-server-windows.mjs", "bin/rg.exe", "bin/chrome/chrome.exe",
                 "players/baseline/site/index.html", "players/baseline/site/bundle.js",
                 "players/baseline/runtime/nsh.js", "players/baseline/runtime/nsh-dev.wasm",
                 "players/baseline/runtime/nsh-dev-bindgen.js", "players/baseline/nsh/nsh.json"):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.touch()
    (root / "players/baseline/site/swarm-build.json").write_text('{"app_id":"dev.openchamber.nsh.testbuild"}')
    os.environ.update(SWARM_CONTROL_BIN=str(binary), OPENAI_API_KEY="synthetic", AWS_SECRET_ACCESS_KEY="synthetic",
                      GITHUB_TOKEN="synthetic", HTTP_PROXY="http://127.0.0.1:1", HTTPS_PROXY="http://127.0.0.1:1",
                      ALL_PROXY="http://127.0.0.1:1", NODE_OPTIONS="--no-warnings")
    ps(r"""
    Add-Type -OutputType ConsoleApplication -OutputAssembly "$env:SWARM_CONTROL_BIN\node.exe" -TypeDefinition @'
using System;
using System.IO;
class Probe {
    static int Main(string[] args) {
        foreach (string key in "SWARM_CONTROL_BIN OPENAI_API_KEY AWS_SECRET_ACCESS_KEY GITHUB_TOKEN HTTP_PROXY HTTPS_PROXY ALL_PROXY NODE_OPTIONS SYNTHETIC_ENV_MARKER NSH_LAB_CONFIG".Split(' '))
            if (Environment.GetEnvironmentVariable(key) != null) return 5;
        if (Environment.GetEnvironmentVariable("GIT_CONFIG_COUNT") != "1" ||
            Environment.GetEnvironmentVariable("HOME") != Path.Combine(Directory.GetParent(Environment.CurrentDirectory).FullName,"scratch","home")) return 6;
        Console.WriteLine(args[0] == "--version" ? "2.5.0" : "isolated");
        return 0;
    }
}
'@
    """)
    for name in ("bun.exe", "opencode.exe"):
        shutil.copyfile(binary / "node.exe", binary / name)
    command = r"& .\swarm.ps1 -GrantedWindow -Minutes 1 -Action "
    ps(command + "Prepare")
    ps("try { " + command + "Run } catch { if ($_.Exception.Message -like 'Stand exited*') { exit 0 }; throw }; exit 1")
    for name in ("install", "prepare-stand", "stand", "opencode-version"):
        expected = "2.5.0" if name == "opencode-version" else "isolated"
        assert (root / f"scratch/{name}.out.log").read_text().strip() == expected
    ps(r"& .\swarm.ps1 -GrantedWindow -Action Clean")
    assert not (root / "scratch").exists()
    (root / "run.lock").unlink()
    print("swarm: Prepare, Run and Clean passed with inert children")


def exercise(state, job):
    ps(r"""
    $files = @(Get-ChildItem *.ps1)
    foreach ($file in $files) {
        $errors=$null; $tokens=$null
        $null=[System.Management.Automation.Language.Parser]::ParseFile($file.FullName,[ref]$tokens,[ref]$errors)
        if ($errors.Count) { throw "$file $errors" }
    }
    . .\machine.ps1
    $fields=(Get-Content -LiteralPath $env:NSH_LAB_CONFIG -Raw|ConvertFrom-Json).machines.windows
    foreach ($field in $fields.PSObject.Properties) {
        $resolved=Get-LabPath $field.Name
        if ($resolved -ne $field.Value -or !(Test-Path -LiteralPath $resolved)) { throw $field.Name }
    }
    "parsed=$($files.Count) resolved=$($fields.PSObject.Properties.Name.Count)"
    """)
    for build in ("", "-Build"):
        ps(r"""
        . .\machine.ps1
        $state=Get-LabPath nativeState
        $env:PATH += ';untrusted-marker'
        Set-PrivateEnvironment "$state\home" "$state\bin" """ + build + r"""
        if ($env:SYNTHETIC_ENV_MARKER -or $env:GIT_CONFIG_COUNT -or $env:NODE_OPTIONS -or
            $env:PATH.Contains('untrusted-marker') -or $env:GIT_CONFIG_GLOBAL -ne 'NUL' -or
            $env:HOME -ne "$state\home") { throw 'Environment leaked' }
        & $LabPython -EsB -c "import os;assert 'SYNTHETIC_ENV_MARKER' not in os.environ"
        if ($LASTEXITCODE) { throw 'Child inherited marker' }
        'environment isolated'
        """)
    seed = state / "cache-seed"
    groups = ("cargo/registry", "bun-cache", "warm/opencode-server")
    for group in groups:
        path = seed / group
        path.mkdir(parents=True)
        (path / "item").write_bytes(b"reviewed")
    (job / "inputs").mkdir()
    manifest = job / "inputs/cache.json"
    manifest.write_text(json.dumps({g: inventory(seed / g) for g in groups}))
    pin = digest(manifest)
    stage = r"& .\stage-caches.ps1 -ManifestSha256 "
    ps(stage + "'" + "0" * 64 + "'", False)
    clean_manifest = manifest.read_bytes()
    for name in [".git/config", ".npmrc", "credentials.toml", ".env"]:
        bad = seed / groups[0] / name
        bad.parent.mkdir(exist_ok=True)
        bad.write_text("synthetic")
        manifest.write_text(json.dumps({g: inventory(seed / g) for g in groups}))
        ps(stage + digest(manifest), False)
        manifest.write_bytes(clean_manifest)
        bad.unlink()
        if bad.parent.name == ".git":
            bad.parent.rmdir()
    assert not (job / "cargo/registry").exists()
    # Interrupt after the first group was published and the second was partially copied.
    shutil.copytree(seed / groups[0], job / groups[0])
    pending = job / ".native-stage-bun-cache"
    pending.mkdir(parents=True)
    (pending / "partial").write_text("interrupted")
    ps(stage + pin)
    ps(stage + pin)
    assert not pending.exists() and all(inventory(job / g) == inventory(seed / g) for g in groups)
    (job / groups[0] / "item").write_text("changed")
    ps(stage + pin, False)
    print("staging: interruption, retry, pin, credentials and corruption checked")
    (job / "evidence").mkdir()
    (job / "source").mkdir()
    tracked = job / "source/tracked"
    tracked.write_bytes(b"input")
    with tarfile.open(job / "inputs/tree-ad80162f.tar.gz", "w:gz") as archive:
        item = tarfile.TarInfo("tracked")
        item.size = 5
        archive.addfile(item, io.BytesIO(b"input"))
    (job / "payload").mkdir()
    binary = job / "payload/node.exe"
    binary.write_bytes(b"sample")
    def test(action, valid):
        result = subprocess.run([sys.executable, "-EsB", here / "artifacts.py", action, job], capture_output=True)
        assert (result.returncode == 0) == valid, result.stderr
    test("resume", False)
    test("seal", True)
    test("resume", True)
    for file in (binary, tracked):
        original = file.read_bytes()
        file.write_bytes(b"changed")
        test("resume", False)
        file.write_bytes(original)
    print("payload: rejected unbound, changed binary and changed workspace")
    assert not (job / "out").exists()
    ps(r"""
    . .\machine.ps1
    $root=Get-LabPath nativeState
    $job=Get-LabPath proof
    $lock="$root\active"
    [IO.Directory]::CreateDirectory($lock) | Out-Null
    [IO.File]::WriteAllText("$lock\owner",'test')
    [IO.File]::WriteAllText("$job\owner.txt",'test')
    try { Release-BuildSlot $lock 'wrong' } catch {}
    if (!(Test-Path "$lock\owner")) { throw 'Foreign lock removed' }
    Set-PrivateEnvironment "$job\home" "$root\bin" -Build
    $env:NSH_PYTHON_BIN=Split-Path -Parent $LabPython
    $env:NSH_JOB=$job
    $env:NSH_RUSTUP=Get-LabPath rustup
    $env:NSH_BIN="$root\bin"
    $env:NSH_GIT_BIN=Get-LabPath gitBin
    $env:NSH_VSDEV=Get-LabPath vsDevCmd
    [IO.Directory]::CreateDirectory("$job\tmp") | Out-Null
    $cmd=(Resolve-Path .\build.cmd).Path
    $child=Start-Process -FilePath $env:ComSpec -ArgumentList "/d /v:off /s /c `"`"$cmd`"`"" -WindowStyle Hidden `
        -WorkingDirectory $job -PassThru -RedirectStandardOutput "$job\cmd.out" -RedirectStandardError "$job\cmd.err"
    $null=$child.Handle
    $child.WaitForExit()
    if (!$child.ExitCode -or !(Select-String -Quiet -LiteralPath "$job\cmd.err" -Pattern 'Wrong tree archive')) {
        throw ((Get-Content "$job\cmd.err" -Raw) + (Get-Content "$job\cmd.out" -Raw))
    }
    if (!(Test-Path "$job\out")) { throw 'Missing clean output directory' }
    Release-BuildSlot $lock 'test'
    if (Test-Path $lock) { throw 'Lock still present' }
    'VsDevCmd passed; clean out created; synthetic archive rejected; lock released'
    """)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scratch", type=Path, help="Private scratch parent, optionally on another drive")
    parser.add_argument("--swarm-only", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="native state ") as first, \
            tempfile.TemporaryDirectory(prefix="native job ", dir=args.scratch) as second:
        print("drives", Path(first).drive, Path(second).drive)
        check(Path(first).resolve(), Path(second).resolve(), args.swarm_only)
