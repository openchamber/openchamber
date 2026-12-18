"""Validate the screen extractor's wire format and restore its private-data-free inputs."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile

LIMIT = 4 * 1024 * 1024
SEALED = "db59d811ca64214932db838846bacfc771f7b90177f2ba0a1094baf5f893972d"


def check(condition):
    if not condition:
        raise ValueError("Invalid screen metadata")


def unique(items):
    obj = dict(items)
    check(len(items) == len(obj))
    return obj


def slug(value):
    return isinstance(value, str) and re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_.:-]{1,78}", value)


def validate(data):
    check(len(data) <= LIMIT)
    obj = json.loads(data.decode("utf-8"), object_pairs_hook=unique)
    check(type(obj) is dict and obj.keys() == {"screens", "scriptCount", "reachCount", "reachIds"})
    for key in ("scriptCount", "reachCount"):
        check(type(obj[key]) is int and 0 <= obj[key] <= 1_000_000)
    ids = obj["reachIds"]
    check(type(ids) is list and len(ids) <= obj["reachCount"] and all(map(slug, ids)) and ids == sorted(set(ids)))
    screens = obj["screens"]
    check(type(screens) is list and len(screens) == 52)
    for screen in screens:
        check(type(screen) is dict and screen.keys() == {"num", "screen", "card", "rows"})
        num, name = screen["num"], screen["screen"]
        check(type(num) is int and slug(name) and re.fullmatch("[a-zA-Z][a-zA-Z0-9_-]+", name))
        directory = "7-model-picker" if num == 7 else name
        cards = [f"screens/{directory}/CARD.md"]
        if num == 52:
            cards.append(f"screens/{directory}/final/CARD.md")
        check(screen["card"] in cards and type(screen["rows"]) is list)
        last = 0
        for row in screen["rows"]:
            check(type(row) is dict and row.keys() == {"line", "id", "files"})
            check(type(row["line"]) is int and last < row["line"] <= 1_000_000)
            last = row["line"]
            check(row["id"] is None or slug(row["id"]))
            files = row["files"]
            check(type(files) is list and all(isinstance(f, str) and re.fullmatch(
                r"[a-zA-Z0-9_][a-zA-Z0-9_-]{0,249}\.tsx?", f) for f in files) and files == sorted(set(files)))
    check({s["num"] for s in screens} == set(range(1, 53)) and len({s["screen"] for s in screens}) == 52)
    return obj


def restore(root):
    cards = [json.loads(p.read_bytes(), object_pairs_hook=unique) for p in (root / "screens").rglob("CARD.json")]
    lines = (root / "states/REACH.tsv").read_text().splitlines()
    check(lines[0] == "state")
    data = (json.dumps(dict(screens=sorted(cards, key=lambda c: c["num"]),
                            scriptCount=int((root / "states/count").read_text()),
                            reachCount=len(lines)-1, reachIds=sorted(set(lines[1:]) - {""}))) + "\n").encode()
    validate(data)
    check(hashlib.sha256(data).hexdigest() == SEALED)
    return data


def store(data, directory):
    validate(data)
    with tempfile.NamedTemporaryFile(dir=directory, delete=False) as tmp:
        tmp.write(data)
    try:
        os.replace(tmp.name, directory / "screens.json")
    finally:
        Path(tmp.name).unlink(missing_ok=True)


if __name__ == "__main__":
    store(restore(Path(sys.argv[1]).resolve(strict=True)), Path(__file__).resolve().parent)
