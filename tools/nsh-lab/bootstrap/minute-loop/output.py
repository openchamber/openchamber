"""Write new synthetic state modules only into a caller-owned directory."""
import os
from pathlib import Path
import re


def write(name, source):
    root = Path(os.environ["NSH_STATES"])
    if (not root.is_absolute() or root.resolve(strict=True) != root or not root.is_dir()
            or root.is_relative_to(Path(__file__).resolve().parents[2])
            or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,120}", name)):
        raise ValueError("Expected an external NSH_STATES directory and a safe module name")
    with (root / (name + ".mjs")).open("x", encoding="utf-8") as stream:
        stream.write(source)
