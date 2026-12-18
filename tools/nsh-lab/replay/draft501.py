"""Prepare an isolated one-file input for `lab edit draft501`."""
import sys
from pathlib import Path

source, destination = map(Path, sys.argv[1:])
name = Path("packages/nsh/src/chat/live-drafts.ts")
original = (source / name).read_bytes()
needle = b"persist(session), 500"
if original.count(needle) != 1:
    raise SystemExit("Expected one 500 ms live draft timer")
target = destination / name
target.parent.mkdir(parents=True, exist_ok=True)
with target.open("xb") as stream:
    stream.write(original.replace(needle, b"persist(session), 501"))
print(name)
