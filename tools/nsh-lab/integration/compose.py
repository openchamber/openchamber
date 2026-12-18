#!/usr/bin/env python3
"""Compose immutable source snapshots from independent author deltas."""

import argparse
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import time
import uuid


LAB = Path(__file__).resolve().parents[1]
DEFAULT_STORE = LAB / "integration/state"
SEALED_BASE = "ad80162f4a9542c5c01107b6ef5556d1a036c0e0"
SEALED_MANIFEST = "9ce5351f41e2bb458731af5a9ec4f617d7a5f43e8a6bbb0046581fec2ee8c6c6"
ALIGNMENT_CELL_LIMIT = 4_000_000
SNAPSHOT_INDEX_VERSION = 1
FINGERPRINT_SETTLE_NS = 1_000_000_000


class LabError(Exception):
    pass


class AlignmentBudget(LabError):
    pass


def encoded(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":")) + "\n").encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_json(path):
    return json.loads(path.read_bytes())


def atomic_write(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(data)
            stream.flush()
            stream.close()
            temporary.chmod(0o444)
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def name(value):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,79}", value):
        raise LabError(f"invalid name: {value!r}")
    return value


def session_author():
    if identifier := os.environ.get("OPENCODE_SESSION_ID"):
        return "agent-" + digest(identifier.encode())[:16]
    if author := os.environ.get("NSH_LAB_AUTHOR"):
        return name(author)
    return None


def relpath(value):
    if not value or any(part.casefold() in ("", ".", "..", ".git") for part in value.split("/")):
        raise LabError(f"invalid source path: {value!r}")
    return PurePosixPath(value)


def file_at(root, path):
    for part in path.parts[:-1]:
        root = root / part
        if root.is_symlink():
            raise LabError(f"source path crosses a symlink: {path}")
    return root / path.name


def describe(path):
    try:
        mode = path.lstat().st_mode
    except (FileNotFoundError, NotADirectoryError):
        return None, None
    if stat.S_ISREG(mode):
        data = path.read_bytes()
        return ["x" if mode & stat.S_IXUSR else "f", digest(data)], data
    if stat.S_ISLNK(mode):
        target = os.readlink(path)
        if os.path.isabs(target):
            raise LabError(f"absolute symlink: {path}")
        return ["l", target], None
    if stat.S_ISDIR(mode):
        return ["d"], None
    raise LabError(f"expected file or symlink: {path}")


def fingerprint(info):
    return [info.st_dev, info.st_ino, info.st_mode, info.st_nlink, info.st_size, info.st_mtime_ns, info.st_ctime_ns]


def hash_regular(path, expected):
    """Confirm the path and its open inode before and after reading."""
    recent = expected[-1] >= time.time_ns() - FINGERPRINT_SETTLE_NS
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(descriptor, "rb") as stream:
        if fingerprint(os.fstat(stream.fileno())) != expected:
            raise LabError(f"source changed before it was read: {path}")
        def read_digest():
            hashed = hashlib.sha256()
            while chunk := stream.read(1024 * 1024):
                hashed.update(chunk)
            return hashed.hexdigest()

        first = read_digest()
        # Some filesystems report the same ctime for two writes in one clock tick.
        if recent:
            stream.seek(0)
            if read_digest() != first:
                raise LabError(f"source changed while it was read: {path}")
        if fingerprint(os.fstat(stream.fileno())) != expected:
            raise LabError(f"source changed while it was read: {path}")
    if fingerprint(os.lstat(path)) != expected:
        raise LabError(f"source path changed while it was read: {path}")
    return first


def scan(root, readonly=False, previous=None, entries=None, measures=None):
    root_stat = root.lstat()
    if not stat.S_ISDIR(root_stat.st_mode):
        raise LabError(f"missing source directory: {root}")
    manifest = {}
    prior = previous or {}
    reads = 0
    stable_before = time.time_ns() - FINGERPRINT_SETTLE_NS

    def visit(directory, parent, expected):
        nonlocal reads
        if readonly and expected[2] & 0o222:
            raise LabError(f"snapshot directory is writable: {directory}")
        with os.scandir(directory) as children:
            for child in children:
                if child.name.casefold() == ".git":
                    raise LabError(f"invalid source path: {child.path}")
                relative = parent + child.name
                info = child.stat(follow_symlinks=False)
                signature = fingerprint(info)
                if stat.S_ISDIR(info.st_mode):
                    value = ["d"]
                    visit(child.path, relative + "/", signature)
                elif stat.S_ISLNK(info.st_mode):
                    path = Path(child.path)
                    target = os.readlink(path)
                    if os.path.isabs(target):
                        raise LabError(f"absolute symlink: {path}")
                    check_link(path, root)
                    if fingerprint(path.lstat()) != signature:
                        raise LabError(f"source symlink changed while it was read: {path}")
                    value = ["l", target]
                elif stat.S_ISREG(info.st_mode):
                    if readonly and info.st_mode & 0o222:
                        raise LabError(f"snapshot file is writable: {child.path}")
                    kind = "x" if info.st_mode & stat.S_IXUSR else "f"
                    cached = prior.get(relative)
                    if (cached is not None and cached[0][0] == kind and cached[1] == signature
                            and info.st_ctime_ns < stable_before):
                        value = cached[0]
                    else:
                        value = [kind, hash_regular(child.path, signature)]
                        reads += 1
                else:
                    raise LabError(f"unsupported source entry: {child.path}")
                manifest[relative] = value
                if entries is not None:
                    entries[relative] = [value, signature]
        if fingerprint(os.lstat(directory)) != expected:
            raise LabError(f"source directory changed while it was scanned: {directory}")

    visit(root, "", fingerprint(root_stat))
    if measures is not None:
        measures["file_reads"] = reads
    return manifest


def read_index(cache, key, root_identity):
    try:
        info = cache.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_mode & 0o222 or info.st_uid != os.getuid() or info.st_size > 64 * 1024 * 1024:
            return None
        index = read_json(cache)
        if index["schema"] != SNAPSHOT_INDEX_VERSION or index["candidate"] != key or index["root"] != root_identity:
            return None
        entries = index["entries"]
        if digest(encoded({path: value[0] for path, value in entries.items()})) != key:
            return None
        if not all(isinstance(value[1], list) and len(value[1]) == 7 for value in entries.values()):
            return None
        return entries
    except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError):
        return None


def verify_snapshot(root, key, cache, measures=None):
    root_identity = fingerprint(root.lstat())[:2]
    previous = read_index(cache, key, root_identity)
    entries = {}
    manifest = scan(root, readonly=True, previous=previous, entries=entries, measures=measures)
    if fingerprint(root.lstat())[:2] != root_identity or digest(encoded(manifest)) != key:
        raise LabError("preview source no longer matches its receipt")
    if previous != entries:
        cache.parent.mkdir(parents=True, exist_ok=True)
        atomic_write(cache, encoded({"schema": SNAPSHOT_INDEX_VERSION, "candidate": key,
                                     "root": root_identity, "entries": entries}))
    return manifest


def check_link(path, root):
    try:
        resolved = path.resolve()
    except RuntimeError as error:  # Python 3.9 reports symlink loops as RuntimeError.
        raise LabError(f"cannot resolve symlink: {path}") from error
    if not resolved.is_relative_to(root):
        raise LabError(f"symlink escapes source: {path}")


def directory_contains(directory, other):
    try:
        identity = directory.stat()
    except FileNotFoundError:
        return False
    for entry in (other, *other.parents):
        try:
            if os.path.samestat(identity, entry.stat()):
                return True
        except (FileNotFoundError, NotADirectoryError):
            continue
    return False


def check_base_paths(store, source):
    if not source.is_dir():
        raise LabError(f"missing source directory: {source}")
    if directory_contains(source, store) or directory_contains(store, source):
        raise LabError("source and store must be separate directory trees")


def freeze(root):
    for directory, _, files in os.walk(root):
        for item in files:
            path = Path(directory) / item
            if not path.is_symlink():
                path.chmod(0o555 if path.stat().st_mode & stat.S_IXUSR else 0o444)
        Path(directory).chmod(0o555)


def remove_tree(root):
    if root.is_symlink():
        root.unlink()
        return
    if root.exists():
        for directory, _, _ in os.walk(root):
            Path(directory).chmod(0o700)
        shutil.rmtree(root)


class Store:
    def __init__(self, root):
        self.root = root

    def initialize(self):
        for directory in ("bases", "authors", "deltas", "blobs", "runs", "candidates", "plans", "overlays"):
            (self.root / directory).mkdir(parents=True, exist_ok=True)

    @contextlib.contextmanager
    def lock(self):
        if not self.root.is_dir():
            raise LabError("no store; run lab base ID SOURCE")
        with (self.root / ".lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            yield

    def base(self):
        active = self.root / "base.json"
        if not active.is_file():
            raise LabError("no active base; run lab base ID SOURCE")
        return read_json(active)

    def register_base(self, label, source):
        name(label)
        source = source.resolve()
        check_base_paths(self.root, source)
        manifest = scan(source)
        if not manifest:
            raise LabError("base tree is empty")
        key = digest(encoded(manifest))
        receipt = {"schema": 1, "label": label, "digest": key}
        active = self.root / "base.json"
        if active.is_file() and self.base() != receipt:
            raise LabError("store already has a different base; use --store for a new base")
        snapshot = self.root / "bases" / key
        temporary = None
        try:
            if not snapshot.exists():
                temporary = Path(tempfile.mkdtemp(dir=snapshot.parent))
                shutil.copytree(source, temporary / "source", symlinks=True)
                if scan(temporary / "source") != manifest:
                    raise LabError("input source changed during the copy")
                freeze(temporary / "source")
                atomic_write(temporary / "manifest.json", encoded(manifest))
                temporary.chmod(0o555)
            with self.lock():
                if active.is_file() and self.base() != receipt:
                    raise LabError("store already has a different base; use --store for a new base")
                if temporary is not None and not snapshot.exists():
                    temporary.rename(snapshot)
                atomic_write(active, encoded(receipt))
        finally:
            if temporary is not None:
                remove_tree(temporary)
        return receipt

    def register_sealed_reference(self):
        from machine import setting
        source = Path(setting("local", "base"))
        check_base_paths(self.root, source)
        self.initialize()
        manifest = verify_snapshot(source, SEALED_MANIFEST, LAB / "integration/sealed-base-index.json")
        verified_manifest(LAB / "integration/sealed-base-manifest.json", manifest, SEALED_MANIFEST)
        receipt = {"schema": 1, "label": SEALED_BASE, "digest": SEALED_MANIFEST}
        with self.lock():
            current = self.root / "base.json"
            if current.exists():
                if self.base() != receipt:
                    raise LabError("shared store is already bound to a different base")
                return receipt
            artifact = self.root / "bases" / SEALED_MANIFEST
            artifact.mkdir(exist_ok=True)
            atomic_write(artifact / "reference.json", encoded({"schema": 1, "sealed": SEALED_BASE}))
            atomic_write(current, encoded(receipt))
        return receipt

    def base_record(self, base):
        return self.root / "bases" / base["digest"]

    def base_source(self, base):
        record = self.base_record(base)
        if (record / "reference.json").is_file():
            if base["label"] != SEALED_BASE or base["digest"] != SEALED_MANIFEST:
                raise LabError("unsupported sealed base reference")
            from machine import setting
            return Path(setting("local", "base"))
        return record / "source"

    def manifest(self, base):
        record = self.base_record(base)
        path = LAB / "integration/sealed-base-manifest.json" if (record / "reference.json").is_file() else record / "manifest.json"
        data = path.read_bytes()
        if digest(data) != base["digest"]:
            raise LabError("base manifest digest mismatch")
        return json.loads(data)

    def delta(self, author, revision=None):
        pointer = self.root / "authors" / name(author)
        if revision is None:
            if not pointer.is_file():
                raise LabError(f"unknown author: {author}")
            revision = pointer.read_text().strip()
        if not re.fullmatch(r"[a-f0-9]{64}", revision):
            raise LabError(f"invalid delta digest: {revision}")
        value = revision
        data = (self.root / "deltas" / value).read_bytes()
        delta = json.loads(data)
        if digest(data) != value or delta["author"] != author or delta["base"] != self.base()["digest"]:
            raise LabError(f"delta digest, author, or base mismatch: {author}")
        return value, delta["changes"]

    def edit(self, author, source, paths):
        name(author)
        source = source.resolve()
        if not source.is_dir():
            raise LabError(f"missing edit directory: {source}")
        base = self.base()
        manifest = self.manifest(base)
        pointer = self.root / "authors" / author
        changes = self.delta(author)[1] if pointer.exists() else {}
        for value in paths:
            path = relpath(value)
            candidate = file_at(source, path)
            after, data = describe(candidate)
            before = manifest.get(value)
            if after == before:
                changes.pop(value, None)
                continue
            if after and after[0] == "l":
                check_link(candidate, source)
            if data is not None:
                blob = self.root / "blobs" / after[1]
                if not blob.exists():
                    atomic_write(blob, data)
            changes[value] = after
        return self.write_delta(author, base, changes)

    def write_delta(self, author, base, changes):
        name(author)
        data = encoded({"schema": 1, "base": base["digest"], "author": author, "changes": changes})
        key = digest(data)
        atomic_write(self.root / "deltas" / key, data)
        atomic_write(self.root / "authors" / author, (key + "\n").encode())
        return {"author": author, "delta": key, "paths": sorted(changes)}

    def fork_delta(self, source, revision, target):
        changes = self.delta(source, revision)[1] if revision is not None else {}
        return self.write_delta(target, self.base(), changes)

    def blob(self, item):
        data = (self.root / "blobs" / item[1]).read_bytes()
        if digest(data) != item[1]:
            raise LabError("delta blob digest mismatch")
        return data

    def author_names(self):
        return sorted(path.name for path in (self.root / "authors").iterdir() if not path.name.startswith("."))

    def publish_plan(self, base, key, before, expected, payloads):
        folder = self.root / "plans"
        folder.mkdir(exist_ok=True)
        delta = {path: expected.get(path) for path in changed_paths(before, expected)}
        for path, item in delta.items():
            if not item or item[0] not in ("f", "x"):
                continue
            blob = self.root / "blobs" / item[1]
            if not blob.is_file():
                content = payloads[path][1]
                if digest(content) != item[1]:
                    raise LabError(f"candidate blob digest mismatch: {path}")
                atomic_write(blob, content)
        data = encoded({"schema": 1, "base": base["digest"], "candidate": key, "delta": delta})
        path = folder / f"{key}.json"
        if path.is_file():
            if path.read_bytes() != data:
                raise LabError("a saved candidate plan differs from the composed source")
        else:
            atomic_write(path, data)
        return delta

    def candidate_plan(self, base, key):
        path = self.root / "plans" / f"{key}.json"
        if not path.is_file():
            return None
        plan = read_json(path)
        if plan["schema"] != 1 or plan["base"] != base["digest"] or plan["candidate"] != key:
            raise LabError("candidate plan does not match its base and digest")
        manifest = self.manifest(base)
        delta = plan["delta"]
        for value, item in delta.items():
            relpath(value)
            if item is None:
                manifest.pop(value)
            else:
                manifest[value] = item
        if digest(encoded(manifest)) != key:
            raise LabError("candidate plan does not reconstruct the verified digest")
        return manifest, delta


def lines(text):
    parts = text.split("\n")
    result = [part + "\n" for part in parts[:-1]]
    if parts[-1]:
        result.append(parts[-1])
    return result


def band_cells(old_count, new_count, band):
    # Subtract the two corners outside |old index - new index| <= band.
    upper = max(0, new_count - band)
    lower = max(0, old_count - band)
    upper_rows = min(old_count + 1, upper)
    lower_rows = min(new_count + 1, lower)
    return ((old_count + 1) * (new_count + 1)
            - upper_rows * (2 * upper - upper_rows + 1) // 2
            - lower_rows * (2 * lower - lower_rows + 1) // 2)


def align_band(original, changed, band, cells):
    new_count = len(changed)
    unreachable = len(original) + new_count + 1
    # A zero direction records a tie between shortest paths to this cell.
    directions = bytearray(cells)
    previous = list(range(min(band, new_count) + 1))
    directions[1:len(previous)] = b"\3" * (len(previous) - 1)
    offsets = [0]
    row = len(previous)
    previous_low = 0
    for i, old in enumerate(original, 1):
        low, high = max(0, i - band), min(new_count, i + band)
        previous_high = previous_low + len(previous) - 1
        offsets.append(row)
        current = []
        for j in range(low, high + 1):
            diagonal = unreachable
            if previous_low <= j - 1 <= previous_high:
                diagonal = previous[j - 1 - previous_low] + (old != changed[j - 1])
            deletion = previous[j - previous_low] + 1 if previous_low <= j <= previous_high else unreachable
            insertion = current[-1] + 1 if current else unreachable
            cost = min(diagonal, deletion, insertion)
            current.append(cost)
            if diagonal < deletion and diagonal < insertion:
                directions[row + j - low] = 1
            elif deletion < diagonal and deletion < insertion:
                directions[row + j - low] = 2
            elif insertion < diagonal and insertion < deletion:
                directions[row + j - low] = 3
        row += len(current)
        previous = current
        previous_low = low
    return previous[-1], directions, offsets


def fitting_band(old_count, new_count, low, high, remaining):
    # Try the widest remaining band when the next doubling exceeds the cell budget.
    while low <= high:
        middle = (low + high) // 2
        if band_cells(old_count, new_count, middle) <= remaining:
            low = middle + 1
        else:
            high = middle - 1
    return high


def alignment_edits(original, changed):
    """Find a unique minimum edit alignment within a bounded total cell count."""
    old_count, new_count = len(original), len(changed)
    maximum = max(old_count, new_count)
    minimum = abs(old_count - new_count)
    desired = min(maximum, max(1, minimum))
    remaining = ALIGNMENT_CELL_LIMIT
    while True:
        band = fitting_band(old_count, new_count, minimum, desired, remaining)
        if band < minimum:
            raise AlignmentBudget(f"unique alignment not established within {ALIGNMENT_CELL_LIMIT} cells")
        cells = band_cells(old_count, new_count, band)
        distance, directions, offsets = align_band(original, changed, band, cells)
        remaining -= cells
        # A path costing d uses at most d insertions or deletions. Its index difference
        # at every prefix is at most d, so when d <= band no optimal path was excluded.
        if distance <= band:
            break
        minimum = band + 1
        desired = min(maximum, max(minimum, band * 2))
    i, j = old_count, new_count
    edits = []
    end, last = i, j
    while i or j:
        operation = directions[offsets[i] + j - max(0, i - band)]
        if not operation:
            return None
        if operation == 1:
            if original[i - 1] == changed[j - 1]:
                if i != end or j != last:
                    edits.append((i, end, tuple(changed[j:last])))
                end, last = i - 1, j - 1
            i -= 1
            j -= 1
        elif operation == 2:
            i -= 1
        else:
            j -= 1
    if end or last:
        edits.append((0, end, tuple(changed[:last])))
    return list(reversed(edits))


def merge_text(before, versions):
    if b"\0" in before or any(b"\0" in data for data in versions):
        return None
    try:
        original = lines(before.decode())
        incoming = [lines(data.decode()) for data in versions]
    except UnicodeDecodeError:
        return None
    edits = set()
    for changed in incoming:
        revision = alignment_edits(original, changed)
        if revision is None:
            return None
        edits.update(revision)
    result = []
    cursor = 0
    previous = None
    for start, end, replacement in sorted(edits):
        if start < cursor or (previous is not None and previous[0] == start):
            return None
        result.extend(original[cursor:start])
        result.extend(replacement)
        cursor = end
        previous = (start, end)
    result.extend(original[cursor:])
    if any(not line.endswith("\n") for line in result[:-1]):
        return None
    return "".join(result).encode()


def compose(store, base, manifest, deltas, authors):
    affected = {}
    for author in authors:
        for path, after in deltas[author][1].items():
            affected.setdefault(path, []).append((author, after))
    changes = {}
    conflicts = []
    for path, revisions in sorted(affected.items()):
        variants = [item for _, item in revisions]
        first = variants[0]
        if all(item == first for item in variants):
            changes[path] = (first, store.blob(first) if first and first[0] in ("f", "x") else None)
            continue
        before = manifest.get(path)
        if before and before[0] in ("f", "x") and all(item and item[0] in ("f", "x") for item in variants):
            modes = {item[0] for item in variants} - {before[0]}
            texts = {item[1]: store.blob(item) for item in variants if item[1] != before[1]}
            original = (store.base_source(base) / path).read_bytes()
            if digest(original) != before[1]:
                raise LabError(f"base file digest mismatch: {path}")
            if len(texts) == 1:
                merged = next(iter(texts.values()))
            else:
                try:
                    merged = merge_text(original, list(texts.values()))
                except AlignmentBudget as error:
                    conflicts.append({"path": path, "authors": [author for author, _ in revisions],
                                      "reason": "alignment-budget", "detail": str(error)})
                    continue
            if merged is not None:
                changes[path] = ([next(iter(modes), before[0]), digest(merged)], merged)
                continue
        conflicts.append({"path": path, "authors": [author for author, _ in revisions], "reason": "overlap"})
    result = dict(manifest)
    for path, (after, _) in changes.items():
        if after is None:
            result.pop(path, None)
        else:
            result[path] = after
    for path in tuple(result):
        for parent in PurePosixPath(path).parents:
            key = parent.as_posix()
            if key != "." and key not in result and key not in changes:
                result[key] = ["d"]
    for path, key in hierarchy_conflicts(result):
        owners = {author for value in (path, key) for author, _ in affected.get(value, [])}
        conflicts.append({"path": path, "against": key, "authors": sorted(owners), "reason": "file-directory"})
    return result, changes, conflicts


def hierarchy_conflicts(manifest):
    for path in manifest:
        for parent in PurePosixPath(path).parents:
            key = parent.as_posix()
            if key != "." and manifest.get(key) != ["d"]:
                yield path, key


def materialize(base_source, manifest, changes, output):
    output.mkdir()
    for value, item in sorted(manifest.items()):
        path = output / relpath(value)
        if item[0] == "d":
            path.mkdir()
        elif item[0] == "l":
            path.symlink_to(item[1])
        else:
            if value in changes:
                path.write_bytes(changes[value][1])
            else:
                shutil.copyfile(base_source / value, path)
            if item[0] == "x":
                path.chmod(0o755)
    if scan(output) != manifest:
        raise LabError("materialized source differs from composed manifest")
    freeze(output)


def plan_payloads(store, delta):
    return {path: (item, store.blob(item) if item and item[0] in ("f", "x") else None)
            for path, item in delta.items()}


def layer_snapshot(store, base, key, manifest, delta, *, sparse=False):
    directory = store.root / ("overlays" if sparse else "candidates")
    directory.mkdir(exist_ok=True)
    target = directory / key
    prefix = "overlay" if sparse else "candidate"
    cache = store.root / "candidate-index" / f"{prefix}-{key}.json"
    expected = manifest
    if sparse:
        expected = {value: item for value, item in delta.items() if item is not None}
        for value in tuple(expected):
            for parent in PurePosixPath(value).parents:
                if parent.as_posix() != ".":
                    expected.setdefault(parent.as_posix(), ["d"])
    expected_key = digest(encoded(expected)) if sparse else key
    lockfile = directory / f".{key}.lock"
    with lockfile.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if not target.exists():
            stage = directory / f".stage-{key}-{os.getpid()}"
            try:
                materialize(store.base_source(base), expected, plan_payloads(store, delta), stage)
                stage.rename(target)
            finally:
                remove_tree(stage)
        verify_snapshot(target, expected_key, cache)
    return target


def verified_manifest(path, manifest, key):
    data = encoded(manifest)
    if digest(data) != key:
        raise LabError("verified manifest does not match the candidate")
    if path.is_symlink() or not path.is_file() or path.read_bytes() != data:
        atomic_write(path, data)
    return str(path)


def changed_paths(before, after):
    return sorted(path for path in set(before) | set(after) if before.get(path) != after.get(path))


def runtime_env(source, evidence, base, key, binding, manifest, base_source, changes):
    env = dict(os.environ, NSH_LAB_SOURCE=str(source), NSH_LAB_RUN=str(evidence),
               NSH_LAB_BASE=base["label"], NSH_LAB_CANDIDATE=key)
    for variable in ("NSH_LAB_VERIFIED_MANIFEST", "NSH_LAB_BASE_SOURCE", "NSH_LAB_CHANGED_PATHS",
                     "NSH_LAB_LIVE_OWNER", "NSH_LAB_SOURCE_MODE"):
        env.pop(variable, None)
    out = binding / "verified-manifest.json"
    if manifest is not None:
        env["NSH_LAB_VERIFIED_MANIFEST"] = verified_manifest(out, manifest, key)
    elif out.is_file() and not out.is_symlink() and digest(out.read_bytes()) == key:
        env["NSH_LAB_VERIFIED_MANIFEST"] = str(out)
    if base_source is not None and base_source.is_dir():
        env["NSH_LAB_BASE_SOURCE"] = str(base_source)
    if changes is not None:
        data = encoded(changes)
        path = binding / "changed-paths.json"
        if path.is_symlink() or not path.is_file() or path.read_bytes() != data:
            atomic_write(path, data)
        env["NSH_LAB_CHANGED_PATHS"] = str(path)
    return env


def run_check(check, source, evidence, base, key, timeout, manifest, base_source, changes):
    label, command = check
    evidence.mkdir()
    env = runtime_env(source, evidence, base, key, evidence, manifest, base_source, changes)
    started = time.monotonic()
    error = None
    code = None
    area = check_area(check)
    with contextlib.ExitStack() as stack:
        log = stack.enter_context((evidence / "output.log").open("xb"))
        if area:
            from receipts import authorize
            stack.enter_context(authorize(area, source, evidence, key, log.fileno()))
        try:
            process = subprocess.Popen([command], cwd=evidence, env=env, stdin=subprocess.DEVNULL,
                                       stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        except OSError as exc:
            error = str(exc)
        else:
            try:
                code = process.wait(timeout=timeout)
            except subprocess.TimeoutExpired:
                error = f"timed out after {timeout} seconds"
            finally:
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                code = process.wait()
    signature_file = evidence / "failure-id"
    signature = signature_file.read_text().strip() if code == 1 and signature_file.is_file() else None
    coverage = {"state": "unreported", "scope": area or "custom", "paths": []}
    if code == 0 and error is None:
        try:
            coverage = check_coverage(evidence, key, area, manifest, changes)
        except (LabError, OSError, ValueError, TypeError, KeyError) as exc:
            error = f"invalid coverage receipt: {exc}"
    return {"name": label, "coverage": coverage, "code": code, "error": error, "failure_id": signature or None,
            "seconds": round(time.monotonic() - started, 3), "output": str(evidence / "output.log")}


def check_area(check):
    executable = Path(check[1]).resolve()
    if executable == LAB / "live/sidebar.sh":
        return "live"
    for area in ("live", "gallery", "replay", "native"):
        if executable == (LAB / area / "lab").resolve():
            return area
    return None


def check_coverage(evidence, key, area, manifest, changes):
    from native_coverage import allowed_paths

    receipt = evidence / "coverage.json"
    if not os.path.lexists(receipt):
        return {"state": "unreported", "scope": area or "custom", "paths": []}
    if receipt.is_symlink() or not receipt.is_file() or receipt.stat().st_size > 2 * 1024 * 1024:
        raise LabError("coverage.json must be a regular JSON file of at most 2 MiB")
    result = read_json(receipt)
    scope, paths = result["scope"], result["paths"]
    if (result["schema"] != 1 or result["candidate"] != key or not isinstance(scope, str)
            or not 1 <= len(scope.strip()) <= 160 or not isinstance(paths, list)
            or not all(isinstance(value, str) for value in paths)):
        raise LabError("expected schema 1, candidate digest, scope, and exact path list")
    accepted = {relpath(value).as_posix() for value in paths}
    native = allowed_paths(scope.strip(), LAB / "native/scopes.json", manifest)
    if native is not None:
        accepted.intersection_update(native)
    elif area == "native":
        accepted.clear()
    if changes is not None:
        accepted.intersection_update(changes)
    return {"state": "declared", "scope": scope.strip(), "paths": sorted(accepted)}


def state_of(check):
    if check["error"] or check["code"] not in (0, 1):
        return "setup-error"
    return "pass" if check["code"] == 0 else "fail"


def check_source(verdict, source, expected):
    try:
        if scan(source, readonly=True) != expected:
            verdict["error"] = "validator modified candidate source"
    except (LabError, OSError, RuntimeError) as error:
        verdict["error"] = f"validator changed candidate source: {error}"


def alternate_trial(store, base, manifest, deltas, authors, check, folder, timeout):
    folder.mkdir()
    expected, changes, conflicts = compose(store, base, manifest, deltas, authors)
    report = {"authors": authors, "conflicts": conflicts}
    source = folder / "source"
    try:
        if not conflicts:
            key = digest(encoded(expected))
            materialize(store.base_source(base), expected, changes, source)
            report["check"] = run_check(check, source, folder / "check", base, key, timeout, expected,
                                        store.base_source(base), changed_paths(manifest, expected))
            check_source(report["check"], source, expected)
    finally:
        remove_tree(source)
        atomic_write(folder / "result.json", encoded(report))
    return report


def minimize(store, base, manifest, deltas, authors, check, failure, folder, budget, timeout):
    folder.mkdir()
    trials = {}

    def trial(subset):
        key = tuple(subset)
        if key not in trials and len(trials) < budget:
            report = alternate_trial(store, base, manifest, deltas, subset, check,
                                     folder / f"{len(trials):03d}", timeout)
            trials[key] = report
        return trials.get(key, {}).get("check")

    def reproduces(result):
        return result and state_of(result) == "fail" and result["failure_id"] == failure["failure_id"]

    baseline = trial([])
    if not baseline or state_of(baseline) != "pass":
        status = state_of(baseline) if baseline else "unavailable"
        return {"classification": f"baseline-{status}", "baseline": baseline}
    if not reproduces(trial(authors)):
        return {"classification": "failure-did-not-repeat", "baseline": baseline}
    subset = authors
    granularity = 2
    while len(subset) >= 2 and len(trials) < budget:
        chunks = [subset[i * len(subset) // granularity:(i + 1) * len(subset) // granularity]
                  for i in range(granularity)]
        options = chunks + [[item for item in subset if item not in chunk] for chunk in chunks]
        for option in options:
            if reproduces(trial(option)):
                subset = option
                granularity = max(granularity - 1, 2)
                break
        else:
            if granularity == len(subset):
                break
            granularity = min(len(subset), granularity * 2)
    controls = [trial([author for author in subset if author != removed]) for removed in subset]
    singles = [trial([author]) for author in subset] if len(subset) > 1 else []
    minimal = all(control and state_of(control) == "pass" for control in controls)
    if minimal and len(subset) == 1:
        classification = "single-author-failure"
    elif minimal and all(result and state_of(result) == "pass" for result in singles):
        classification = "interaction-failure"
    else:
        classification = "reproducing-subset"
    return {"classification": classification, "authors": subset, "one_deletion_minimal": minimal,
            "trials": len(trials), "budget": budget, "failure_id": failure["failure_id"]}


def preview(store, args):
    run = store.root / "runs" / uuid.uuid4().hex
    gate = store.root / "preview-ticket"
    with store.lock():
        base = store.base()
        manifest = store.manifest(base)
        author = session_author() if not args.authors and not args.baseline else None
        selections = args.authors or ([author] if author and author in store.author_names() else [])
        deltas = {}
        floating = {}
        for selection in selections:
            author, separator, revision = selection.partition("@")
            if author in deltas:
                raise LabError(f"author selected more than once: {author}")
            deltas[author] = store.delta(author, revision if separator else None)
            if not separator:
                floating[author] = deltas[author][0]
        authors = sorted(deltas)
        run.mkdir()
        atomic_write(run / "selection.json", encoded({"authors": {author: deltas[author][0] for author in authors},
                                                     "pid": os.getpid(), "process": process_identity(os.getpid())}))
        if args.check and getattr(args, "promote", True) and any(changes for _, changes in deltas.values()):
            atomic_write(gate, (run.name + "\n").encode())
    expected, changes, conflicts = compose(store, base, manifest, deltas, authors)
    result = {"schema": 1, "base": base, "authors": {author: deltas[author][0] for author in authors},
              "selected_heads": floating, "run": str(run), "run_id": run.name, "conflicts": conflicts,
              "changed_paths": changed_paths(manifest, expected), "promoted": False}
    if conflicts:
        exhausted = all(conflict["reason"] == "alignment-budget" for conflict in conflicts)
        result["status"] = "alignment-budget" if exhausted else "conflict"
        atomic_write(run / "result.json", encoded(result))
        return result, 2 if exhausted else 1
    key = digest(encoded(expected))
    source = store.root / "candidates" / f".pending-{run.name}-{os.getpid()}"
    result["candidate"] = key
    result["checks"] = []
    if args.thin and not args.check:
        with store.lock():
            delta = store.publish_plan(base, key, manifest, expected, changes)
        result.update({"source": str(store.root / "candidates" / key), "status": "unchecked", "materialized": False,
                       "verified_paths": [], "unverified_paths": sorted(delta)})
        atomic_write(run / "result.json", encoded(result))
        return result, 0
    try:
        materialize(store.base_source(base), expected, changes, source)
        for check in args.check:
            verdict = run_check(check, source, run / check[0], base, key, args.timeout, expected,
                                store.base_source(base), result["changed_paths"])
            check_source(verdict, source, expected)
            result["checks"].append(verdict)
            if state_of(verdict) != "pass":
                result["status"] = state_of(verdict)
                if state_of(verdict) == "fail" and not verdict["failure_id"]:
                    result["minimization"] = {"classification": "unidentified-failure"}
                elif state_of(verdict) == "fail" and args.minimize >= 2:
                    result["minimization"] = minimize(store, base, manifest, deltas, authors, check, verdict,
                                                      run / "minimization", args.minimize, args.timeout)
                return result, 1 if state_of(verdict) == "fail" else 2
        snapshot = store.root / "candidates" / key
        with store.lock():
            store.publish_plan(base, key, manifest, expected, changes)
            if not snapshot.exists():
                source.rename(snapshot)
        verify_snapshot(snapshot, key, store.root / "candidate-index" / f"candidate-{key}.json")
        result["source"] = str(snapshot)
        declarations = [check["coverage"] for check in result["checks"] if check["coverage"]["state"] == "declared"]
        covered = {path for coverage in declarations for path in coverage["paths"]}
        result["verified_paths"] = sorted(set(result["changed_paths"]) & covered)
        result["unverified_paths"] = sorted(set(result["changed_paths"]) - covered)
        result["status"] = "pass" if declarations and not result["unverified_paths"] else "unchecked"
        if result["status"] == "pass" and key != base["digest"] and getattr(args, "promote", True):
            with store.lock():
                newer_request = gate.read_text().strip() != run.name
                updated_author = any(store.delta(author)[0] != revision for author, revision in floating.items())
                if newer_request or updated_author:
                    result["status"] = "stale"
                    result["error"] = "a newer checked preview or author revision superseded this run"
                    return result, 2
                result["promoted"] = True
                atomic_write(run / "result.json", encoded(result))
                atomic_write(store.root / "last-good.json", encoded(result))
        return result, 0
    except (LabError, OSError, ValueError) as error:
        result.update(status="setup-error", error=str(error))
        return result, 2
    finally:
        remove_tree(source)
        atomic_write(run / "result.json", encoded(result))


def checker(value):
    try:
        label, command = value.split("=", 1)
        name(label)
    except (LabError, ValueError) as error:
        raise argparse.ArgumentTypeError("expected NAME=EXECUTABLE") from error
    if label in ("source", "minimization", "result.json"):
        raise argparse.ArgumentTypeError(f"reserved check name: {label}")
    command = str(Path(command).absolute()) if "/" in command else shutil.which(command)
    if not command or not os.access(command, os.X_OK) or not Path(command).is_file():
        raise argparse.ArgumentTypeError(f"not an executable: {value}")
    return label, command


def positive(value):
    number = int(value)
    if number <= 0:
        raise argparse.ArgumentTypeError("expected a positive integer")
    return number


def read_preview(argument, verify=True, materialize_source=True):
    run = Path(argument).resolve()
    report = read_json(run / "result.json")
    if (report.get("schema") != 1 or report.get("status") not in ("pass", "unchecked")
            or Path(report["run"]) != run or run.parent.name != "runs"):
        raise LabError("expected a completed preview receipt directory")
    key = report["candidate"]
    if not re.fullmatch(r"[a-f0-9]{64}", key):
        raise LabError("invalid candidate digest")
    source = run.parent.parent / "candidates" / key
    if Path(report["source"]) != source or source.is_symlink():
        raise LabError("preview source is unavailable")
    manifest = None
    if verify:
        store = Store(source.parent.parent)
        if source.is_dir():
            manifest = verify_snapshot(source, key, store.root / "candidate-index" / f"candidate-{key}.json")
        else:
            plan = store.candidate_plan(report["base"], key)
            if plan is None:
                raise LabError("preview has neither a stored source nor a verified delta")
            manifest, delta = plan
            if materialize_source:
                layer_snapshot(store, report["base"], key, manifest, delta)
            else:
                plan_payloads(store, delta)
    return run, report, source, manifest


def preview_context(run, report, manifest):
    store = Store(run.parent.parent)
    base = store.base_source(report["base"])
    changes = report.get("changed_paths")
    if changes is None and manifest is not None:
        changes = changed_paths(store.manifest(report["base"]), manifest)
    return base, changes


def process_identity(pid):
    try:
        os.kill(pid, 0)
        proc = Path("/proc") / str(pid)
        if proc.exists():
            if proc.stat().st_uid != os.getuid():
                return None
            return (proc / "stat").read_text().rsplit(")", 1)[1].split()[19]
        return "running"
    except (OSError, ValueError, IndexError):
        return None


def live_socket_is_alive(path):
    if not path.is_absolute():
        return False
    try:
        info = path.lstat()
        if not stat.S_ISSOCK(info.st_mode) or info.st_uid != os.getuid():
            return False
        with socket.socket(socket.AF_UNIX) as client:
            client.settimeout(0.5)
            client.connect(str(path))
        return True
    except OSError:
        return False


def live_binding(evidence, candidate, source, *, serve=False):
    evidence.mkdir(parents=True, exist_ok=True)
    lock_path = evidence / ".routing-lock"
    with lock_path.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        marker = evidence / "live.json"
        intent = evidence / "owner.json"
        expected = read_json(intent) if intent.is_file() and not intent.is_symlink() else {}
        binding = read_json(marker) if marker.is_file() and not marker.is_symlink() else {}
        expected_fields = {"run": str(evidence), "source": str(source), "candidate": candidate}
        belongs = all(binding.get(key) == expected_fields[key] == expected.get(key) for key in expected_fields)
        belongs = belongs and bool(expected.get("owner")) and binding.get("owner") == expected.get("owner")
        active = bool(binding.get("socket")) and live_socket_is_alive(Path(binding["socket"]))
        pending = bool(expected.get("pid") and expected.get("process")) and process_identity(expected["pid"]) == expected["process"]
        if active:
            if not belongs:
                raise LabError("live socket belongs to another run or uses an older handshake")
            if serve:
                raise LabError("this live run is already ready")
            return expected["owner"], "ready"
        if pending:
            if serve:
                raise LabError("this live run is already starting")
            return expected["owner"], "starting"
        if not serve:
            return None, "stopped"
        if os.path.lexists(marker):
            marker.unlink()
        owner = uuid.uuid4().hex
        atomic_write(intent, encoded({**expected_fields, "owner": owner, "pid": os.getpid(),
                                      "process": process_identity(os.getpid())}))
        return owner, "starting"


def run_adapter(arguments, *, execute=os.execve):
    if len(arguments) < 4:
        raise LabError("expected lab AREA --from-run PREVIEW_RUN COMMAND")
    area, _, argument, *command = arguments
    if area not in ("live", "gallery", "replay", "native"):
        raise LabError("unknown adapter")
    run, report, source, manifest = read_preview(argument, verify=False)
    evidence = run / "adapters" / area
    store = Store(run.parent.parent)
    overlay = store.root / "overlays" / report["candidate"]
    sparse = area == "live" and command[0] == "serve" and "--shared" in command
    if area != "live" or command[0] in ("serve", "prove"):
        with store.lock():
            if not (run / "result.json").is_file():
                raise LabError("preview was removed before the adapter started")
            leases = run / "leases"
            leases.mkdir(exist_ok=True)
            atomic_write(leases / f"{os.getpid()}.json", encoded({"pid": os.getpid(),
                                                                "process": process_identity(os.getpid())}))
    if area == "live" and command[0] != "serve":
        intent = evidence / "owner.json"
        if intent.is_file() and not intent.is_symlink():
            sparse = read_json(intent).get("source") == str(overlay)
    if sparse:
        source = overlay
    owner = None
    control_only = False
    if area == "live" and "--help" not in command and "-h" not in command and command[0] != "prove":
        action = command[0]
        if action == "request":
            intent = evidence / "owner.json"
            record = read_json(intent) if intent.is_file() and not intent.is_symlink() else {}
            if (record.get("run"), record.get("source"), record.get("candidate")) != (
                    str(evidence), str(source), report["candidate"]) or not record.get("owner"):
                raise LabError("no trusted live run owner for this request")
            owner, control_only = record["owner"], True
        elif action in ("serve", "status", "shot", "view", "touch", "type", "click", "dispose", "edit", "park", "resume"):
            owner, state = live_binding(evidence, report["candidate"], source, serve=action == "serve")
            if action != "serve" and state != "ready":
                if action == "status":
                    print(json.dumps({"ok": True, "state": state, "versions": []}))
                    return 0
                raise LabError(f"live session is {state}; wait for READY or start serve")
            control_only = action in ("status", "shot", "view", "touch", "type", "click", "dispose", "park", "resume") or (action == "edit" and "--from" in command)
    if not control_only:
        run, report, tree, manifest = read_preview(argument, materialize_source=not sparse)
        source = tree
    evidence.mkdir(parents=True, exist_ok=True)
    base, changes = preview_context(run, report, manifest)
    if sparse and not control_only:
        plan = store.candidate_plan(report["base"], report["candidate"])
        if plan is None:
            before = store.manifest(report["base"])
            payloads = {value: describe(tree / value) if value in manifest else (None, None)
                        for value in changed_paths(before, manifest)}
            delta = store.publish_plan(report["base"], report["candidate"], before, manifest, payloads)
        else:
            manifest, delta = plan
        verify_snapshot(base, report["base"]["digest"], LAB / "integration/sealed-base-index.json"
                        if (store.base_record(report["base"]) / "reference.json").is_file()
                        else store.root / "candidate-index/base.json")
        source = layer_snapshot(store, report["base"], report["candidate"], manifest, delta, sparse=True)
        if command[0] == "edit" and "--from" not in command:
            value = command[command.index("--file") + 1]
            if value not in manifest:
                raise LabError(f"the preview deletes {value}; supply a replacement with --from")
            command = [*command, "--from", str(file_at(source if value in delta else base, relpath(value)))]
    env = runtime_env(source, evidence, report["base"], report["candidate"], run, manifest, base, changes)
    if owner is not None:
        env["NSH_LAB_LIVE_OWNER"] = owner
    if sparse:
        env["NSH_LAB_SOURCE_MODE"] = "delta"
    executable = str(LAB / area / "lab")
    execute(executable, [executable, *command], env)


def main():
    if sys.argv[1:2] == ["_adapter"]:
        try:
            return run_adapter(sys.argv[2:])
        except (LabError, OSError, ValueError, KeyError, TypeError, RuntimeError) as error:
            print(f"lab: {error}", file=sys.stderr)
            return 2
    parser = argparse.ArgumentParser(prog="lab", description=__doc__,
                                     epilog="Mac and shared work: lab machines, lab shared --help. "
                                            "Adapters: live, gallery, replay, native.")
    parser.add_argument("--store", type=Path, default=Path(os.environ.get("NSH_LAB_STORE", DEFAULT_STORE)))
    commands = parser.add_subparsers(dest="command", required=True)
    base = commands.add_parser("base", help="copy a source tree into a new store")
    base.add_argument("label")
    base.add_argument("source", type=Path)
    edit = commands.add_parser("edit", help="record explicitly listed files against the original base")
    edit.add_argument("author")
    edit.add_argument("source", type=Path)
    edit.add_argument("paths", nargs="+")
    run = commands.add_parser("preview", help="compose author changes and optionally validate")
    run.add_argument("authors", nargs="*")
    run.add_argument("--baseline", action="store_true")
    run.add_argument("--thin", action="store_true", help="save the immutable delta without copying the full source")
    run.add_argument("--check", action="append", type=checker, default=[])
    run.add_argument("--timeout", type=positive, default=120, help="seconds per check")
    run.add_argument("--minimize", type=positive, default=16, help="maximum trials, including baseline and retry")
    commands.add_parser("status", help="show the base, author revisions, and last passing preview")
    commands.add_parser("verify", help="rehash the stored base and last passing preview")
    args = parser.parse_args()
    try:
        store = Store(args.store.resolve())
        if args.command == "base":
            name(args.label)
            check_base_paths(store.root, args.source.resolve())
            store.initialize()
            result, code = store.register_base(args.label, args.source), 0
        elif args.command == "preview":
            if args.baseline and args.authors:
                raise LabError("--baseline cannot be combined with author names")
            if len({label for label, _ in args.check}) != len(args.check):
                raise LabError("check names must be unique")
            result, code = preview(store, args)
        elif args.command == "edit":
            with store.lock():
                result, code = store.edit(args.author, args.source, args.paths), 0
        else:
            with store.lock():
                current = store.base()
                pointer = store.root / "last-good.json"
                last_good = read_json(pointer) if pointer.is_file() else None
                result = {"base": current, "authors": {author: store.delta(author)[0] for author in store.author_names()},
                          "last_good": last_good}
            if args.command == "verify":
                if scan(store.base_source(current), readonly=True) != store.manifest(current):
                    raise LabError("stored base differs from its manifest")
                if last_good:
                    read_preview(last_good["run"], materialize_source=False)
                result["verified"] = True
            code = 0
        print(json.dumps(result, indent=2, sort_keys=True))
        return code
    except (LabError, OSError, ValueError, RuntimeError) as error:
        print(f"lab: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
