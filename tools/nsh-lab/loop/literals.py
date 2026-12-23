"""A preview shortcut for edits to string props. Pair always uses the ordinary compiler."""
import json
from pathlib import Path
import re
import shutil
import sys
import subprocess

VALUE = re.compile(rb'\b(testID|accessibilityLabel|title|placeholder)(: *|=)"([A-Za-z0-9 _.,!?/-]{4,150})"')


def slots(source):
    return {(match.start(3), match.end(3)): match[3] for match in VALUE.finditer(source)}


def compile_template(root, out, bundle):
    originals, markers, files = {}, {}, {}
    try:
        for file in sorted((root / "src").rglob("*.ts*")):
            if file.suffix not in (".ts", ".tsx") or file.is_symlink():
                continue
            text = file.read_bytes()
            edits = slots(text)
            if not edits:
                continue
            originals[file] = text
            for (start, end), value in reversed(list(edits.items())):
                marker = f"OCSlot{len(markers):08d}".encode()
                markers[marker] = (str(file.relative_to(root)), start, end, value)
                text = text[:start] + marker + text[end:]
            file.write_bytes(text)
        bundle(out)
    finally:
        for file, original in originals.items():
            file.write_bytes(original)
    positions = {}
    for chunk in out.glob("*.js"):
        data = chunk.read_bytes()
        for match in re.finditer(rb"OCSlot\d{8}", data):
            marker = match[0]
            if marker not in markers:
                raise ValueError("Ambiguous preview template")
            positions.setdefault(marker, []).append((chunk.name, match.start()))
        chunk.write_bytes(re.sub(rb"OCSlot\d{8}", lambda m: markers[m[0]][3], data))
    for marker, where in positions.items():
        path, start, end, value = markers[marker]
        files.setdefault(path, []).append([start, end, value.decode(), where])
        source = out / "sources" / path
        if not source.exists():
            source.parent.mkdir(parents=True, exist_ok=True)
            source.write_bytes(originals[root / path])
    (out / "slots.json").write_text(json.dumps(files))


def preview(template, root, output, changes):
    if not changes or len(changes) != 1 or not changes[0].startswith("packages/nsh/src/") or not (template / "slots.json").exists():
        return False
    path = changes[0].removeprefix("packages/nsh/")
    before = template / "sources" / path
    after = root / path
    if not before.is_file() or not after.is_file():
        return False
    original, changed = before.read_bytes(), after.read_bytes()
    old, new = slots(original), slots(changed)
    if len(old) != len(new) or VALUE.sub(rb'\1\2""', original) != VALUE.sub(rb'\1\2""', changed):
        return False
    replacements = {start: value for ((start, _), old_value), value in zip(old.items(), new.values()) if value != old_value}
    files = json.loads((template / "slots.json").read_text())
    if not replacements or not replacements.keys() <= {item[0] for item in files.get(path, [])}:
        return False
    edits = {}
    for name, entries in files.items():
        for start, _, text, locations in entries:
            for chunk, pos in locations:
                edits.setdefault(chunk, []).append((pos, text.encode(), replacements.get(start) if name == path else None))
    output.mkdir()
    chunks = [file for file in template.iterdir() if file.name == "bundle.json" or file.suffix == ".js"]
    # Files of root, which only root can link. Under loop --own-kit they are on another mount.
    if subprocess.run(["sudo", "-n", "cp", "-l", "-t", str(output), *map(str, chunks)], stderr=subprocess.DEVNULL, check=False).returncode:
        shutil.rmtree(output)
        output.mkdir()
        for file in chunks:
            shutil.copy(file, output / file.name)
    for chunk, entries in edits.items():
        if not any(entry[2] for entry in entries):
            continue
        file = output / chunk
        data, delta, result, cursor = file.read_bytes(), 0, [], 0
        for pos, value, new_value in sorted(entries):
            pos += delta
            delta += len(value) - len(b"OCSlot00000000")
            if data[pos:pos + len(value)] != value:
                shutil.rmtree(output)
                return False
            if new_value:
                result.extend((data[cursor:pos], new_value))
                cursor = pos + len(value)
        file.unlink()
        file.write_bytes(b"".join([*result, data[cursor:]]))
    return True


if __name__ == "__main__":
    root = Path.cwd()
    out = Path(sys.argv[2])
    compile_template(root, out, lambda folder: subprocess.run(
        [sys.argv[1], root / "bundle.tsx", root / ".nsh/rust-describe/description.json", folder], check=True))
