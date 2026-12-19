"""Restore missing React captures before running NSH tests or snapshots."""

import json
import lzma
import os
import re
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile


def unpack(units):
    units.mkdir(parents=True, exist_ok=True)
    if units.is_symlink():
        raise ValueError(f"Refusing symlink: {units}")
    seen = set()
    written = 0
    with lzma.open(Path(__file__).with_name("react.jsonl.xz"), "rt", encoding="utf-8") as captures:
        for line in captures:
            sample = json.loads(line)
            unit, scheme = sample["unit"], sample["scheme"]
            if not re.fullmatch(r"[a-z0-9-]+", unit) or scheme not in ("dark", "light"):
                raise ValueError("Invalid React capture name")
            if sample["source"] != "react" or not sample["nodes"] or (unit, scheme) in seen:
                raise ValueError(f"Invalid or duplicate capture: {unit} {scheme}")
            seen.add((unit, scheme))
            folder = units / unit
            path = folder / f"react.{scheme}.layout.json"
            folder.mkdir(exist_ok=True)
            if folder.is_symlink() or path.is_symlink():
                raise ValueError(f"Refusing symlink: {path}")
            if path.exists():
                if json.loads(path.read_bytes()) != sample:
                    raise ValueError(f"Conflicting React capture: {path}")
                continue
            # Publish only complete files. A concurrent writer wins without being overwritten.
            with NamedTemporaryFile(dir=folder, mode="w", encoding="utf-8") as output:
                output.write(line)
                output.flush()
                try:
                    os.link(output.name, path)
                except FileExistsError:
                    if path.is_symlink() or json.loads(path.read_bytes()) != sample:
                        raise ValueError(f"Conflicting React capture: {path}")
                    continue
            written += 1
    print(f"React layouts: {written} restored, {len(seen) - written} already present")


if __name__ == "__main__":
    if len(sys.argv) > 2:
        sys.exit("Usage: python3 unpack.py [units-directory]")
    unpack(Path(sys.argv[1]) if len(sys.argv) == 2 else Path(__file__).resolve().parents[2] / "units")
