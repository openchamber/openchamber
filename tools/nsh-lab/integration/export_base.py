#!/usr/bin/env python3
"""Read SHA-1 object stores and export a verified immutable source tree."""

import argparse
import functools
import hashlib
import json
import mmap
import os
from pathlib import Path
import shutil
import stat
import tempfile
import zlib


def oid(kind, data):
    return hashlib.sha1(kind + b" " + str(len(data)).encode() + b"\0" + data).digest()


def integer(data, offset, size=4):
    return int.from_bytes(data[offset:offset + size], "big")


def varint(data, offset):
    number = shift = 0
    while True:
        item = data[offset]
        offset += 1
        number |= (item & 127) << shift
        if not item & 128:
            return number, offset
        shift += 7


def apply_delta(base, delta):
    input_size, cursor = varint(delta, 0)
    output_size, cursor = varint(delta, cursor)
    if input_size != len(base):
        raise ValueError("invalid delta input size")
    result = bytearray()
    while cursor < len(delta):
        op = delta[cursor]
        cursor += 1
        if op & 128:
            fields = []
            for first, width in ((0, 4), (4, 3)):
                field = 0
                for i in range(width):
                    if op & (1 << (first + i)):
                        field |= delta[cursor] << (i * 8)
                        cursor += 1
                fields.append(field)
            position, length = fields
            length = length or 65536
            if position + length > len(base):
                raise ValueError("delta copy exceeds base")
            result.extend(base[position:position + length])
        elif op:
            result.extend(delta[cursor:cursor + op])
            cursor += op
        else:
            raise ValueError("invalid delta instruction")
    if len(result) != output_size:
        raise ValueError("invalid delta output size")
    return bytes(result)


class Pack:
    def __init__(self, path):
        self.index = path.read_bytes()
        if self.index[:8] != b"\xfftOc\0\0\0\2":
            raise ValueError(f"unsupported pack index: {path}")
        self.count = integer(self.index, 1028)
        with path.with_suffix(".pack").open("rb") as stream:
            self.data = mmap.mmap(stream.fileno(), 0, access=mmap.ACCESS_READ)
        if self.data[:4] != b"PACK" or integer(self.data, 4) not in (2, 3):
            raise ValueError(f"unsupported pack: {path}")
        if self.data[-20:] != self.index[-40:-20] or integer(self.data, 8) != self.count:
            raise ValueError(f"pack index does not match: {path}")

    def offset(self, key):
        lower = integer(self.index, 8 + (key[0] - 1) * 4) if key[0] else 0
        upper = integer(self.index, 8 + key[0] * 4)
        end = upper
        while lower < upper:
            middle = (lower + upper) // 2
            start = 1032 + middle * 20
            if self.index[start:start + 20] < key:
                lower = middle + 1
            else:
                upper = middle
        start = 1032 + lower * 20
        if lower == end or self.index[start:start + 20] != key:
            return None
        offset = integer(self.index, 1032 + self.count * 24 + lower * 4)
        if offset & 0x80000000:
            return integer(self.index, 1032 + self.count * 28 + (offset & 0x7fffffff) * 8, 8)
        return offset


class Objects:
    def __init__(self, roots):
        self.roots = list(roots)
        for root in self.roots:
            alternates = root / "info/alternates"
            if alternates.is_file():
                for item in alternates.read_text().splitlines():
                    path = (root / item).resolve()
                    if path not in self.roots:
                        self.roots.append(path)
        self.packs = [Pack(path) for root in self.roots for path in sorted(root.glob("pack/*.idx"))]

    def get(self, key):
        name = key.hex()
        for root in self.roots:
            loose = root / name[:2] / name[2:]
            if loose.is_file():
                header, data = zlib.decompress(loose.read_bytes()).split(b"\0", 1)
                kind, size = header.split(b" ")
                if int(size) != len(data):
                    raise ValueError(f"incorrect loose object size: {name}")
                break
        else:
            for pack in self.packs:
                offset = pack.offset(key)
                if offset is not None:
                    kind, data = self.unpack(pack, offset)
                    break
            else:
                raise ValueError(f"object unavailable: {name}")
        if oid(kind, data) != key:
            raise ValueError(f"object hash mismatch: {name}")
        return kind, data

    @functools.lru_cache(maxsize=64)
    def unpack(self, pack, offset):
        data = pack.data
        lead = data[offset]
        size = lead & 15
        kind = (lead >> 4) & 7
        cursor = offset + 1
        if lead & 128:
            extra, cursor = varint(data, cursor)
            size |= extra << 4
        if kind == 6:
            digit = data[cursor]
            cursor += 1
            distance = digit & 127
            while digit & 128:
                digit = data[cursor]
                cursor += 1
                distance = ((distance + 1) << 7) | (digit & 127)
            if distance == 0 or offset - distance < 12:
                raise ValueError("invalid offset delta")
            base_kind, base = self.unpack(pack, offset - distance)
        elif kind == 7:
            base_kind, base = self.get(data[cursor:cursor + 20])
            cursor += 20
        decoder = zlib.decompressobj()
        parts = []
        while not decoder.eof and cursor < len(data) - 20:
            end = min(cursor + 65536, len(data) - 20)
            parts.append(decoder.decompress(data[cursor:end]))
            cursor = end
        payload = b"".join(parts)
        if not decoder.eof or len(payload) != size:
            raise ValueError("invalid packed object size")
        if kind in (6, 7):
            return base_kind, apply_delta(base, payload)
        return {1: b"commit", 2: b"tree", 3: b"blob", 4: b"tag"}[kind], payload


def check_name(name):
    if name.lower() in (b"", b".", b"..", b".git") or b"/" in name:
        raise ValueError(f"unsafe entry name: {name!r}")


def export(objects, key, directory):
    kind, tree = objects.get(key)
    if kind != b"tree":
        raise ValueError(f"expected tree at {directory}")
    offset = 0
    while offset < len(tree):
        end = tree.index(b"\0", offset)
        mode, name = tree[offset:end].split(b" ", 1)
        check_name(name)
        key = tree[end + 1:end + 21]
        path = directory / os.fsdecode(name)
        if mode == b"40000":
            path.mkdir()
            export(objects, key, path)
        elif mode in (b"100644", b"100755", b"120000"):
            kind, content = objects.get(key)
            if kind != b"blob":
                raise ValueError(f"expected blob at {path}")
            if mode == b"120000":
                path.symlink_to(os.fsdecode(content))
            else:
                with path.open("xb") as stream:
                    stream.write(content)
                path.chmod(0o555 if mode == b"100755" else 0o444)
        else:
            raise ValueError(f"unsupported mode {mode!r} at {path}")
        offset = end + 21
    directory.chmod(0o555)


def verify(directory, counts):
    entries = []
    for path in directory.iterdir():
        name = os.fsencode(path.name)
        check_name(name)
        flags = path.lstat().st_mode
        if stat.S_ISDIR(flags):
            mode, key, sort = b"40000", verify(path, counts), name + b"/"
        elif stat.S_ISLNK(flags):
            target = os.readlink(path)
            if os.path.isabs(target) or not (path.parent / target).resolve().is_relative_to(counts["root"]):
                raise ValueError(f"symlink escapes export: {path}")
            mode, key, sort = b"120000", oid(b"blob", os.fsencode(target)), name
            counts["symlinks"] += 1
        elif stat.S_ISREG(flags):
            mode = b"100755" if flags & stat.S_IXUSR else b"100644"
            key, sort = oid(b"blob", path.read_bytes()), name
            counts["files"] += 1
            counts["executable"] += mode == b"100755"
        else:
            raise ValueError(f"unsupported filesystem entry: {path}")
        if mode != b"120000" and flags & 0o222:
            raise ValueError(f"export entry is writable: {path}")
        entries.append((sort, mode + b" " + name + b"\0" + key))
    counts["directories"] += 1
    return oid(b"tree", b"".join(entry for _, entry in sorted(entries)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tree")
    parser.add_argument("destination", type=Path)
    parser.add_argument("objects", nargs="*", type=Path, help="object directories; omit to verify an existing export")
    args = parser.parse_args()
    expected = bytes.fromhex(args.tree)
    destination = args.destination.absolute()
    if len(expected) != 20:
        parser.error("expected a full SHA-1 tree hash")
    if args.objects:
        if os.path.lexists(destination):
            parser.error("export already exists")
        temporary = Path(tempfile.mkdtemp(prefix=".source-", dir=destination.parent))
    else:
        temporary = destination
    try:
        if args.objects:
            export(Objects([path.resolve() for path in args.objects]), expected, temporary)
        if temporary.is_symlink() or temporary.stat().st_mode & 0o222:
            raise ValueError("export root must be a read-only directory")
        counts = {"root": temporary.resolve(), "files": 0, "directories": 0, "executable": 0, "symlinks": 0}
        actual = verify(temporary, counts)
        del counts["root"]
        if actual != expected:
            raise ValueError(f"export tree is {actual.hex()}, expected {args.tree}")
        if args.objects:
            temporary.rename(destination)
        print(json.dumps({"tree": actual.hex(), "path": str(destination), **counts}, sort_keys=True))
    finally:
        if args.objects and temporary.exists():
            for directory, _, _ in os.walk(temporary):
                Path(directory).chmod(0o700)
            shutil.rmtree(temporary)


if __name__ == "__main__":
    main()
