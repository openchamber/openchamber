"""Measured React layouts: read units again, compare them with the versioned archive, and tell what a new archive changes."""

import argparse
import json
import lzma
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

NSH = Path("packages/nsh")
ARCHIVE = NSH / "tools/test-layouts/react.jsonl.xz"
SCHEMES = ("dark", "light")
SHOWN = 12
# Chrome counted 147 and 149 glyphs for one shortened line. A larger change is a change of the text's drawing.
GLYPHS = 2
KIT = Path(__file__).resolve().parent
BASIC_FACES = {"Regular", "Bold", "Italic", "BoldItalic"}
# A fixture could not be read. The author's client keeps 1 for a difference and takes a traceback's 1 for a failure.
UNREADABLE = 2


def read(path):
    """{(unit, scheme): line}, in the archive's order."""
    lines = {}
    with lzma.open(path, "rt", encoding="utf-8") as archive:
        for line in archive:
            sample = json.loads(line)
            lines[sample["unit"], sample["scheme"]] = line
    return lines


def in_order(lines):
    """As the archive was made: by path, where `menu-item/` comes before `menu/`."""
    return dict(sorted(lines.items(), key=lambda item: "/".join(item[0])))


def write(path, lines):
    # The archive's own settings. The same layouts give the same bytes, so an unchanged unit leaves no trace in Git.
    path.write_bytes(lzma.compress("".join(lines.values()).encode(), preset=6))


def line_of(sample):
    return json.dumps(sample, separators=(",", ":"), ensure_ascii=False) + "\n"


def layout(unit, scheme):
    return NSH / "units" / unit / f"react.{scheme}.layout.json"


def flat(value, name=""):
    if isinstance(value, dict) and value:
        return {key: found for part, inner in value.items() for key, found in flat(inner, f"{name}.{part}" if name else part).items()}
    return {name: value}


def by_id(sample):
    """Elements by test id. An id that repeats gets a number, so none hides another."""
    nodes = {}
    for node in sample["nodes"]:
        name, count = node["testID"], 1
        while name in nodes:
            count += 1
            name = f"{node['testID']} ({count})"
        nodes[name] = node
    return nodes


def differences(old, new):
    """Every changed value in words."""
    before, after = by_id(old), by_id(new)
    lines = [f"root {name}: {flat(old['root']).get(name)} -> {value}" for name, value in flat(new["root"]).items() if flat(old["root"]).get(name) != value]
    lines += [f"gone: {name}" for name in before if name not in after] + [f"new: {name}" for name in after if name not in before]
    for name in before.keys() & after.keys():
        a, b = flat(before[name]), flat(after[name])
        lines += [f"{name} {field}: {a.get(field)} -> {b.get(field)}" for field in sorted(a.keys() | b.keys()) if a.get(field) != b.get(field)]
    return lines or ["the same elements in another order"]


def glyphs(sample):
    """The glyph counts, taken out of the sample."""
    return [font.pop("glyphs", 0) for node in sample["nodes"] for font in node.get("fonts") or []]


def only_glyphs(old, new):
    """Chrome counts the glyphs of a shortened line one way or the other from run to run. Text and widths are the same."""
    old, new = json.loads(json.dumps(old)), json.loads(json.dumps(new))
    before, after = glyphs(old), glyphs(new)
    return old == new and all(abs(a - b) <= GLYPHS for a, b in zip(before, after))


def faces(node):
    return [font["postScriptName"] for font in node.get("fonts") or []]


# Read with every weight, but none of their texts in such a weight says which font drew it.
UNSAID = {"provider-connect-picker", "use-file-toolbar"}


def all_fonts(sample):
    """Whether a stored layout was read after the worker got every weight of Noto. Widths depend on it."""
    return sample.get("unit") in UNSAID or any(face.startswith("Noto") and "-" in face and face.split("-")[1] not in BASIC_FACES for node in sample["nodes"] for face in faces(node))


def weight(node):
    return (node.get("font") or {}).get("weight")


def between(old, new):
    """Texts new since the old reading, or reworded, that ask for a weight only the full font set draws."""
    before = by_id(old)
    return [name for name, node in by_id(new).items() if node.get("text") and weight(node) not in (None, 400, 700)
            and (before.get(name, {}).get("text"), weight(before.get(name, {}))) != (node["text"], weight(node))]


def other_fonts(old, new):
    """How many texts that stayed the same were drawn with another font."""
    before = by_id(old)
    return sum(1 for name, node in by_id(new).items() if node.get("text") and before.get(name, {}).get("text") == node["text"]
               and weight(before[name]) == weight(node) and faces(before[name]) != faces(node))


def stored(lines, unit, scheme):
    """What the tests compare with now: a line of the archive or, for some units, a file in Git. None for a new unit."""
    if (unit, scheme) in lines:
        return json.loads(lines[unit, scheme])
    return json.loads(layout(unit, scheme).read_text()) if layout(unit, scheme).is_file() else None


def record(folder, units, every_font=False, errors=False, replace_fonts=False):
    """Each unit with the fonts it was read with before, so a difference is the fixture's or React's. A new unit gets all."""
    lines = read(ARCHIVE)
    groups = {True: [], False: []}
    for unit in units:
        known = [old for scheme in SCHEMES if (old := stored(lines, unit, scheme))]
        groups[every_font or not known or any(map(all_fonts, known))].append(unit)
    unread = set()
    for full, members in groups.items():
        if members:
            fonts = {} if full else {"FONTCONFIG_FILE": str(KIT / "basic-fonts.conf")}
            said = folder / "unread.json"
            said.unlink(missing_ok=True)
            subprocess.run(["node", str(KIT / "recapture.mjs"), str(folder), *(["--allow-page-errors"] if errors else []), *members], env={**os.environ, **fonts}, check=False)
            if not said.exists():
                print("The reader broke off, so nothing was stored.")
                sys.exit(UNREADABLE)
            unread |= set(json.loads(said.read_text()))
    unread |= {unit for unit in groups[False] if unit not in unread and hidden(folder, unit, lines)}
    if unread:
        (folder / "failed").touch()
    # The others are whole. Until 24 December one fixture that failed threw away the readings of all that were named with it.
    unread |= compare(folder, [unit for unit in units if unit not in unread], lines, replace_fonts)
    if unread:
        (folder / "not-read").write_text("".join(f"{unit}\n" for unit in units if unit in unread))


def hidden(folder, unit, lines):
    """A fixture that starts to use a weight its old fonts lack would be stored too light or too bold, and too narrow or wide."""
    for scheme in SCHEMES:
        path, old = folder / f"{unit}.{scheme}.json", stored(lines, unit, scheme)
        if path.is_file() and old and (found := between(old, json.loads(path.read_text()))):
            print(f"FAILED {unit} {scheme}: {', '.join(found[:3])} new or reworded, in a weight the fonts of the old reading lack. Read the unit with --all-fonts. Its other widths can change too.")
            return True
    return False


def compare(folder, units, lines, replace_fonts=False):
    """Says what each read changes. What the author has to store goes to `files`, under its path in the checkout. Returns the units
    that were read with other fonts, which are not stored."""
    files, changed, refused = folder / "files", 0, set()
    for unit in units:
        # Both themes or none: a new dark layout beside an old light one would mislead.
        if not replace_fonts and any((unit, scheme) not in lines and (old := stored(lines, unit, scheme)) and other_fonts(old, json.loads((folder / f"{unit}.{scheme}.json").read_text()))
                                     for scheme in SCHEMES):
            refused.add(unit)
        for scheme in SCHEMES:
            sample = json.loads((folder / f"{unit}.{scheme}.json").read_text())
            old, tracked = stored(lines, unit, scheme), (unit, scheme) not in lines and layout(unit, scheme).is_file()
            if sample == old:
                print(f"same  {unit} {scheme}: byte for byte what is stored ({len(sample['nodes'])} elements)")
                continue
            if old and only_glyphs(old, sample):
                print(f"same  {unit} {scheme}: only Chrome's glyph counts moved, kept what is stored ({len(sample['nodes'])} elements)")
                continue
            if unit in refused:
                pass
            elif tracked:
                # This unit's reference is a file of its own in Git, mostly with a picture. The archive must not repeat it.
                picture = layout(unit, scheme).with_name(f"react.{scheme}.png")
                for path, read_as in ((layout(unit, scheme), "json"), *([(picture, "png")] if picture.is_file() else [])):
                    (files / path).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(folder / f"{unit}.{scheme}.{read_as}", files / path)
            else:
                changed += 1
                lines[unit, scheme] = line_of(sample)
            if old is None:
                print(f"NEW   {unit} {scheme}: {len(sample['nodes'])} elements")
                continue
            found = differences(old, sample)
            if tracked and not replace_fonts and (count := other_fonts(old, sample)):
                print(f"FONTS {unit} {scheme}: {count} unchanged texts were read with other fonts. Storing this reading needs --replace-fonts.")
            print(f"DIFF  {unit} {scheme}: {len(found)} differences")
            for text in found[:SHOWN]:
                print(f"        {text}")
            if len(found) > SHOWN:
                print(f"        and {len(found) - SHOWN} more")
    if changed:
        (files / ARCHIVE).parent.mkdir(parents=True, exist_ok=True)
        write(files / ARCHIVE, in_order(lines))
    return refused


def changed(old):
    """The files a new archive changes once unpacked, for selecting tests by what they import."""
    before, after = read(old), read(ARCHIVE)
    print(json.dumps([str(layout(*key)) for key in before.keys() | after.keys() if before.get(key) != after.get(key)]))


def forget():
    """Before another archive arrives: remove what this one unpacked. Anything else with such a name stays.
    An archive cut short unpacked only what comes before the cut, and must not stand in the way of a whole one."""
    try:
        with lzma.open(ARCHIVE, "rt", encoding="utf-8") as archive:
            for line in archive:
                sample = json.loads(line)
                if not re.fullmatch(r"[a-z0-9-]+", sample["unit"]):
                    raise ValueError(f"no name of a unit: {sample['unit']}")
                path = layout(sample["unit"], sample["scheme"])
                if path.is_file() and not path.is_symlink() and path.read_bytes() == line.encode():
                    path.unlink()
    except (EOFError, FileNotFoundError, ValueError, lzma.LZMAError) as error:
        print(f"The archive of React layouts here was not whole ({error}). A new one replaces it.")
    (NSH / ".nsh/react-layouts.digest").unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["record", "changed", "forget"])
    parser.add_argument("arguments", nargs="*")
    parser.add_argument("--all-fonts", action="store_true")
    parser.add_argument("--allow-page-errors", action="store_true")
    parser.add_argument("--replace-fonts", action="store_true")
    args = parser.parse_intermixed_args()
    os.chdir(os.environ["LOOP_REPO"])
    if args.action == "record":
        record(Path(args.arguments[0]), args.arguments[1:], args.all_fonts, args.allow_page_errors, args.replace_fonts)
    elif args.action == "changed":
        changed(Path(args.arguments[0]))
    else:
        forget()
