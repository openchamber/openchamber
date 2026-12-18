"""Bind a check to its integration output before invalidating an old result."""
import hashlib
import fcntl
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import stat
import struct
import sys


def require(ok):
    if not ok:
        raise ValueError("Refusing an unbound adapter output directory")


def regular(path):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1)
    return path


def store_owner(root, run):
    store = run.parent.parent
    require(run.parent.name == "runs" and re.fullmatch("[0-9a-f]{32}", run.name))
    for directory in (store, run.parent, run):
        require(directory.stat().st_uid == os.getuid())
    if store == root / "integration/state":
        return
    if store.parent == root / "integration/workspaces":
        require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}", store.name))
        marker = run / "work-owner.json"
        if os.path.lexists(marker):
            require(json.loads(regular(marker).read_bytes()) == {"owner": store.name})
        return
    group = store.parent
    require(store.name == "store" and group.parent == root / "integration/groups"
            and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}", group.name)
            and group.stat().st_uid == os.getuid())
    regular(group / "policy.json")


def identity(path):
    info = path.lstat()
    require(info.st_uid == os.getuid())
    return [info.st_dev, info.st_ino]


def check_binding(area, source, out, key, log, pid):
    from compose import process_identity

    root = Path(__file__).resolve().parents[1]
    require(type(pid) is int and pid > 0 and source.is_dir() and source.resolve(strict=True) == source
            and out.resolve(strict=True) == out and out.is_dir())
    process = process_identity(pid)
    require(process is not None)
    manifest = regular(out / "verified-manifest.json")
    require(hashlib.sha256(manifest.read_bytes()).hexdigest() == key)
    require(os.path.samestat(regular(out / "output.log").stat(), os.fstat(log)))
    paths = [source, out, manifest, out / "output.log"]
    selection = None
    if out.parent.parent.name == "minimization":
        trial = out.parent
        run = trial.parent.parent
        require(out.name == "check" and source == trial / "source"
                and re.fullmatch(r"[0-9]{3}|[1-9][0-9]{3,}", trial.name))
        paths.extend([trial, trial.parent])
    elif out.parent.parent.name == "runs":
        run = out.parent
        require(source == run.parent.parent / "candidates" / f".pending-{run.name}-{pid}")
    elif area == "gallery" and out.parent.parent == root / "gallery/evidence/controls":
        require(out.name == "run" and re.fullmatch(
                r"(dock|other|pixel|positive|mixed|unvisited|unrelated)-[a-z0-9_]{8}", out.parent.name)
                and source.name == "source" and source.parent.parent == root / "gallery"
                and re.fullmatch(r"tmp[a-z0-9_]{8}", source.parent.name))
        paths.extend([source.parent, out.parent, out.parent.parent])
        run = None
    elif out.parent.parent.name == "assessments":
        run = out.parent.parent.parent
        store_owner(root, run)
        plan = json.loads(regular(out.parent / "plan.json").read_bytes())
        require(plan["run"] == str(run) and plan["attempt"] == out.parent.name
                and plan["candidate"] == key and area in plan["requested"] and out.name == area
                and source == run.parent.parent / "candidates" / key)
        paths.extend([run, out.parent, out.parent / "plan.json"])
        run = None
    else:
        route = out.parent.parent.parent.parent
        require(route.parent == root / "integration/remote" / area and re.fullmatch("[0-9a-f]{32}", route.name)
                and out == route / "evidence/shared-checks" / out.parent.name / area
                and re.fullmatch("[0-9a-f]{32}", out.parent.name) and source == route / "snapshot/source")
        record = json.loads(regular(route / "snapshot/receipt.json").read_bytes())
        require(record["candidate"] == key and record["source"] == str(source)
                and record["writable_run"] == str(route / "evidence"))
        paths.extend([route, route / "snapshot/receipt.json"])
        run = None
    if run is not None:
        if run.is_relative_to(root / "integration"):
            store_owner(root, run)
        require(run.parent.name == "runs" and re.fullmatch("[0-9a-f]{32}", run.name))
        selected = regular(run / "selection.json")
        data = selected.read_bytes()
        owner = json.loads(data)
        require(owner["pid"] == pid and owner["process"] == process and isinstance(owner["authors"], dict))
        selection = [hashlib.sha256(data).hexdigest(), selected.stat().st_ctime_ns]
        paths.extend([run.parent.parent, run.parent, run, selected])
    return dict(area=area, source=str(source), out=str(out), candidate=key, selection=selection,
                files=[identity(path) for path in paths], pid=pid, process=process)


def lock_position(data):
    # A different scope or a rewritten permit must not match the owner's byte lock.
    return int.from_bytes(hashlib.sha256(data).digest()[:7], "big")


def lock_owner(fd, position):
    # struct flock uses different field orders on the two supported POSIX hosts.
    if sys.platform == "darwin":
        layout = "@qqihh"
        query = struct.pack(layout, position, 1, 0, fcntl.F_RDLCK, os.SEEK_SET)
        _, _, pid, kind, _ = struct.unpack(layout, fcntl.fcntl(fd, fcntl.F_GETLK, query))
    elif sys.platform.startswith("linux") and sys.maxsize > 2**32:
        layout = "@hhqqi4x"
        query = struct.pack(layout, fcntl.F_RDLCK, os.SEEK_SET, position, 1, 0)
        kind, _, _, _, pid = struct.unpack(layout, fcntl.fcntl(fd, fcntl.F_GETLK, query))
    else:
        raise ValueError("Unsupported check owner platform")
    require(kind == fcntl.F_WRLCK)
    return pid


@contextmanager
def authorize(area, source, out, key, log):
    record = check_binding(area, source, out, key, log, os.getpid())
    path = out / "active-check.json"
    with path.open("xb") as stream:
        try:
            data = json.dumps(dict(record, permit=identity(path))).encode()
            stream.write(data)
            stream.flush()
            fcntl.lockf(stream, fcntl.LOCK_EX | fcntl.LOCK_NB, 1, lock_position(data))
            yield
        finally:
            if os.path.lexists(path) and os.path.samestat(path.lstat(), os.fstat(stream.fileno())):
                path.unlink()


def active_check(area, source, out, key):
    require(Path.cwd() == out)
    with regular(out / "active-check.json").open("rb") as stream:
        data = stream.read()
        record = json.loads(data)
        require(lock_owner(stream.fileno(), lock_position(data)) == record["pid"])
        actual = check_binding(area, source, out, key, 1, record["pid"])
        require(record == dict(actual, permit=identity(out / "active-check.json")))


def claim(area, path, *, invalidate=True):
    root = Path(__file__).resolve().parents[1]
    out = Path(path)
    require(area in ("gallery", "replay", "native", "live") and out.is_absolute() and out.parent != out
            and out.resolve() == out and not out.is_symlink())
    standalone = area in ("gallery", "replay") and not os.getenv("NSH_LAB_VERIFIED_MANIFEST")
    if standalone and not out.exists():
        # An explicit fresh destination has no receipts to replace.
        out.mkdir(mode=0o700, parents=True)
        return
    require(out.is_dir() and out.stat().st_uid == os.getuid())
    if standalone and not invalidate and not any(out.iterdir()):
        return
    if out != root / "gallery/evidence" or area != "gallery" or os.getenv("NSH_LAB_SOURCE"):
        source = Path(os.environ["NSH_LAB_SOURCE"])
        key = os.environ["NSH_LAB_CANDIDATE"]
        manifest = Path(os.environ["NSH_LAB_VERIFIED_MANIFEST"])
        require(source.is_absolute() and source.resolve(strict=True) == source
                and re.fullmatch("[0-9a-f]{64}", key)
                and manifest.name == "verified-manifest.json" and manifest.resolve(strict=True) == manifest)
        binding = manifest.parent
        regular(manifest)
        if out == binding:
            active_check(area, source, out, key)
        elif out == binding / "adapters" / area:
            store_owner(root, binding)
            record = json.loads(regular(binding / "result.json").read_bytes())
            require(binding.parent.name == "runs" and record["run"] == str(binding)
                    and record["run_id"] == binding.name and record["status"] in ("pass", "unchecked")
                    and record["candidate"] == key and record["source"] == str(source)
                    and source == binding.parent.parent / "candidates" / key)
        else:
            require(out == binding / "evidence" and binding.parent == root / "integration/remote" / area
                    and re.fullmatch("[0-9a-f]{32}", binding.name) and source == binding / "snapshot/source")
            record = json.loads(regular(binding / "snapshot/receipt.json").read_bytes())
            require(record["candidate"] == key and record["source"] == str(source)
                    and record["writable_run"] == str(out))
        require(hashlib.sha256(manifest.read_bytes()).hexdigest() == key)
    markers = [out / name for name in ("coverage.json", "failure-id")]
    if area == "live":
        markers.extend([out / "scenario-passed", out / "scenario-failed"])
    existing = [regular(marker) for marker in markers if os.path.lexists(marker)]
    if invalidate:
        for marker in existing:
            marker.unlink()


if __name__ == "__main__":
    try:
        claim(sys.argv[1], os.environ["NSH_LAB_RUN"], invalidate=len(sys.argv) == 2)
    except (KeyError, OSError, ValueError, TypeError) as error:
        print(f"Invalid adapter output: {error}", file=sys.stderr)
        sys.exit(2)
