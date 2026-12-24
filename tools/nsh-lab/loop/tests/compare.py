"""Every difference between a unit's stored React reading and NSH, in one run and without a test or a scenario of its own.
`loop compare UNIT...` runs this, and `loop test FILE` adds it for the units that FILE compares.

NSH draws the unit's harness fixture headless, as its test does. The reading is what `loop recapture` stored."""

import asyncio
from collections import Counter, defaultdict
import json
import os
from pathlib import Path
import re
import shutil
import sys

from engine import NSH, TOOLS, cut_off, run
from pool import Pool
from run import restore_layouts, turn
from visual_backlog import stored

MARK = "UNIT READING "
# Not 1, which is also how Python ends after an error of its own, and none of the codes of worker.py.
DIFFERENT, NO_READING = 10, 11
SCHEMES = "light", "dark"
# NSH rounds the absolute edges, as `expectReactBox` allows.
ROUNDING = 1
# The headless host measures texts in its own font, so a box around a text is some pixels wider or narrower than React's.
FONT, LETTER = 0.08, 4
# Measured on bold labels in a box of their own width.
HUGGED = 0.18
# More lines than this are the same mistake many times.
MOST = 100

READ = """import { test } from "nsh/test";
import type { App } from "nsh/test";
import light from "../../units/UNIT/react.light.layout.json";
import dark from "../../units/UNIT/react.dark.layout.json";
import { openUnit } from "../../tests/helpers/open-unit";
import { reactTextPieces } from "../../tests/helpers/react-text";

const attempt = <T,>(read: () => T): T | null => { try { return read(); } catch { return null; } };
type Node = { testID: string | null; text?: string | null };
/** The test host cuts off JS that runs for 2 s without a pause, and a unit can have hundreds of parts. */
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const read = async (app: App, nodes: readonly Node[]) => {
  const runs = app.texts();
  const parts: unknown[] = [];
  for (const { testID, text } of nodes) {
    await pause();
    const at = `id:${testID}`;
    const count = app.count(at);
    if (count !== 1) {
      parts.push({ count });
      continue;
    }
    const own = text ? runs.find((run) => run.trim() && text.startsWith(run.trim())) ?? text : null;
    parts.push({
      count, box: attempt(() => app.layout(at)), style: attempt(() => app.viewStyle(at)),
      shown: !text || app.value(at) === text || reactTextPieces(runs, text, ["Close"], () => true) !== null,
      span: own ? attempt(() => app.spanStyle(`${at} >> text:${own.trim()}`)) ?? attempt(() => app.spanStyle(at)) : null,
    });
  }
  return parts;
};
/** Last, because the pointer opens hints. "?" is no answer: something covers the part, or it is disabled. React's reading has
 * a fill for a disabled control too, which its page never shows. */
const hover = async (app: App, nodes: readonly Node[]) => {
  const fills: (string | null)[] = [];
  for (const { testID } of nodes) {
    await pause();
    const at = `id:${testID}`;
    let fill: string | null = "?";
    if (app.count(at) === 1) try { if (!app.enabled(at)) throw new Error("disabled"); await app.hover(at); fill = app.viewStyle(at)?.backgroundColor ?? null; } catch { fill = "?"; }
    fills.push(fill);
  }
  return fills;
};
for (const [scheme, react] of [["light", light], ["dark", dark]] as const) {
  test(scheme, async () => {
    const app = await openUnit("UNIT", { colorScheme: scheme });
    const unknown = app.texts().some((text) => text.startsWith("unknown unit"));
    const parts = await read(app, react.nodes);
    throw new Error("MARK" + JSON.stringify({ unknown, parts, hover: await hover(app, react.nodes) }));
  }, 120_000);
}
"""


def number(value):
    return f"{value:g}" if value == round(value) else f"{value:.1f}"


def hugs(node):
    """Whether the box is as wide as its one line of text asks for."""
    text = node.get("textBounds")
    return bool(text) and node["bounds"]["width"] - text["width"] <= 48 and node["bounds"]["height"] < 2 * (node["font"]["lineHeight"] or 0) + 8


def around(nodes, own):
    """The closest part that holds this one, by place, because the reading has no tree."""
    box, best = nodes[own]["bounds"], None
    for index, node in enumerate(nodes):
        outer = node["bounds"]
        if index == own or not (outer["x"] <= box["x"] + 0.5 and outer["y"] <= box["y"] + 0.5 and
                                outer["x"] + outer["width"] >= box["x"] + box["width"] - 0.5 and outer["y"] + outer["height"] >= box["y"] + box["height"] - 0.5):
            continue
        size, own_size = outer["width"] * outer["height"], box["width"] * box["height"]
        if size < own_size or size == own_size and index > own:
            continue
        if best is None or size <= nodes[best]["bounds"]["width"] * nodes[best]["bounds"]["height"]:
            best = index
    return best


def beside(nodes, own):
    """For a part that sticks out of what it belongs to, such as a button on a corner: the larger part that it covers most of."""
    box, best, most = nodes[own]["bounds"], None, 0
    for index, node in enumerate(nodes):
        outer = node["bounds"]
        if outer["width"] * outer["height"] <= box["width"] * box["height"]:
            continue
        wide, high = (min(outer[axis] + outer[size], box[axis] + box[size]) - max(outer[axis], box[axis]) for axis, size in (("x", "width"), ("y", "height")))
        if wide > 0 and high > 0 and wide * high > most:
            best, most = index, wide * high
    return best


def holder(nodes, own):
    found = around(nodes, own)
    return beside(nodes, own) if found is None else found


def level(one, other):
    """Whether two boxes stand in one row."""
    return one["y"] < other["y"] + other["height"] and other["y"] < one["y"] + one["height"]


def above(nodes, own, roots):
    """The closest of the parts that stand by themselves on the fixture's page and end above this one."""
    top = nodes[own]["bounds"]["y"]
    ends = [(nodes[index]["bounds"]["y"] + nodes[index]["bounds"]["height"], index) for index in roots if index != own and nodes[index]["bounds"]["height"]]
    return max((end for end in ends if end[0] <= top + 0.5), default=(0, None))[1]


def alike(left, right):
    """The rule of react-box.ts for colors."""
    return left == right or stored(left) is not None and stored(left) == stored(right)


def differences(nodes, parts, hover=(), unsure=None, unplaced=None):
    """[(part, property, React, NSH)] of one theme, in the order of the screen. `unsure` gets [(px, part)] of those further left or
    right than the font explains for sure, and `unplaced` the parts whose place cannot be compared."""
    unsure, unplaced = [] if unsure is None else unsure, [] if unplaced is None else unplaced
    rows, moved, ids = [], defaultdict(float), Counter(node["testID"] for node in nodes)
    order = sorted(range(len(nodes)), key=lambda index: (nodes[index]["bounds"]["y"], nodes[index]["bounds"]["x"]))
    holders = [holder(nodes, index) for index in range(len(nodes))]
    roots = [index for index, outer in enumerate(holders) if outer is None]
    for index in order:
        node, part = nodes[index], parts[index]
        name, react = node["testID"], node["bounds"]
        def add(what, wanted, found):
            rows.append((name, what, wanted, found))
        if not name or ids[name] > 1:  # React's reading names several parts alike, so nobody can tell which is which.
            continue
        if part["count"] > 1:
            add("part", "once", f"{part['count']} with this id")
            continue
        box, style = part.get("box"), part.get("style") or {}
        if not part["count"] or not box:
            if react["height"]:
                add("part", f"{number(react['width'])} × {number(react['height'])}", "not drawn")
            continue
        if abs(box["height"] - react["height"]) >= ROUNDING:
            add("height", number(react["height"]), number(box["height"]))
        fill, area = style.get("backgroundColor"), react["width"] * react["height"]  # Without an area neither app paints a fill.
        if style and area and not alike(fill, node["background"]):
            add("fill", node["background"] or "none", fill or "none")
        wanted = ((node.get("states") or {}).get("hover") or {}).get("background")
        # A wrong fill at rest is named above. Under the pointer only what changes there says something new.
        if area and index < len(hover) and hover[index] != "?" and not alike(hover[index], wanted) and (not alike(wanted, node["background"]) or not alike(hover[index], fill)):
            add("fill under the pointer", wanted or "none", hover[index] or "none")
        if style and abs(style["effectiveOpacity"] - node["effectiveOpacity"]) > 1e-4:
            add("opacity", number(node["effectiveOpacity"]), f"{style['effectiveOpacity']:.3g}")
        if not part["shown"]:
            add("text", json.dumps(node["text"], ensure_ascii=False)[:70], "not on screen")
        elif span := part.get("span"):
            font = node["font"]
            if not alike(span["color"], node["color"]):
                add("text color", node["color"], span["color"])
            for what, wanted, found in (("text size", font["size"], span["fontSize"]), ("text weight", font["weight"], span["fontWeight"]),
                                        ("line height", font["lineHeight"], span.get("lineHeight"))):
                if wanted and found and abs(float(wanted) - float(found)) > 0.05:
                    add(what, number(float(wanted)), number(float(found)))
        # Place and width inside the part around it. What only follows an earlier part is not named again.
        outer = holders[index]
        frame = parts[outer].get("box") if outer is not None else None
        if frame:
            given = nodes[outer]["bounds"]
            for what, axis, size in (("top", "y", "height"), ("left", "x", "width")):
                wanted, found = react[axis] - given[axis], box[axis] - frame[axis]
                key = outer, axis, round(react["y"]) if axis == "x" else None
                off, grown = found - wanted, box[size] - react[size]
                if abs(grown) >= ROUNDING and abs(off + grown / 2) < ROUNDING:
                    continue  # The size is named above, and the middle is where React has it, as in a part that is drawn scaled.
                # `moved` holds only what the table names. Anything else must not excuse the next part.
                if abs(off - moved[key]) >= ROUNDING:
                    if abs(off) >= (max(LETTER, FONT * wanted) if axis == "x" else ROUNDING):
                        add(f"{what} in {nodes[outer]['testID']}", number(wanted), number(found))
                        moved[key] = off
                    elif abs(off) > LETTER:
                        unsure.append((off, name))
                    else:
                        moved[key] = 0
        elif outer is not None:
            unplaced.append(name)  # The part around it is not drawn or has no id of its own.
        elif any(other != index and level(nodes[other]["bounds"], react) for other in roots):
            unplaced.append(name)  # States that stand in one row are moved by the texts between them.
        else:
            # Both pages begin in the same corner.
            off = box["x"] - react["x"]
            if abs(off) >= max(LETTER, FONT * react["x"]):
                add("left on the page", number(react["x"]), number(box["x"]))
            elif abs(off) > LETTER:
                unsure.append((off, name))
            upper = above(nodes, index, roots)
            last, own_last = (nodes[upper]["bounds"], parts[upper].get("box")) if upper is not None else (dict(y=0, height=0), dict(y=0, height=0))
            if not own_last:
                unplaced.append(name)
            else:
                wanted, found = (place["y"] - edge["y"] - edge["height"] for place, edge in ((react, last), (box, own_last)))
                # At React's own height it is right, whatever an open menu above it does.
                if abs(found - wanted) >= ROUNDING and abs(box["y"] - react["y"]) >= ROUNDING:
                    add(f"space below {nodes[upper]['testID']}" if upper is not None else "top on the page", number(wanted), number(found))
        if abs(box["width"] - react["width"]) > max(LETTER, (HUGGED if hugs(node) else FONT) * react["width"]):
            add("width", number(react["width"]), number(box["width"]))
    return rows


def sources(unit):
    """The NSH files and the React file of a unit, by its registration."""
    text = (NSH / "units" / unit / "registration.md")
    text = text.read_text() if text.exists() else ""
    modules = re.findall(r'"module": "(src/[^"]+)"', text)
    react = re.findall(r'^ *"((?:components|hooks|pages)/[^"]+\.tsx)": \{', text, re.M)
    fixture = NSH / "harness/fixtures" / f"{unit}.tsx"
    if fixture.exists():
        modules += [f"src/{name}.tsx" for name in re.findall(r'from "\.\./\.\./src/([^"]+)"', fixture.read_text())]
    return [path for name in dict.fromkeys(modules) if ".states" not in name and (path := NSH / name).exists()], react


def drawn(name, files):
    """Where NSH gives a part its id: the longest ending of it that stands in a source as a word of its own."""
    words = name.split("-")
    for start in range(len(words)):
        tail = re.escape("-".join(words[start:]))
        for path in files:
            for line, text in enumerate(path.read_text().splitlines(), 1):
                if re.search(rf'["`\-}}]{tail}["`]', text) and re.search(r"testID|part\(|id", text):
                    return f"{path.relative_to(NSH)}:{line}"
    return ""


def nearby(files):
    """Also the files beside them that they import: a part can belong to a shared control."""
    found = list(files)
    for path in files:
        for name in re.findall(r'from "(\.[^"]+)"', path.read_text()):
            for ending in (".tsx", ".ts"):
                if ".states" not in name and (other := (path.parent / f"{name}{ending}").resolve()).exists() and other not in found:
                    found.append(other)
    return found


def report(unit, nodes, readings, everything=False):
    """The lines for the author and how many differences there are."""
    themes, unsure, unplaced = defaultdict(list), [], []
    for scheme in SCHEMES:
        for name, what, wanted, found in differences(nodes[scheme], *readings[scheme], *((unsure, unplaced) if scheme == "light" else ())):
            themes[name, what].append((scheme, wanted, found))
    files, react = sources(unit)
    lines = [f"# {unit}: {len(themes)} differences in {len({name for name, _ in themes})} of {len(nodes['light'])} parts",
             *([f"NSH: {' '.join(str(path.relative_to(NSH)) for path in files)}"] if files else []), *([f"React: {' '.join(f'packages/ui/src/{path}' for path in react)}"] if react else [])]
    if unnamed := sum(count for name, count in Counter(node["testID"] for node in nodes["light"]).items() if not name or count > 1):
        lines.append(f"Not compared: {unnamed} parts without an id of their own in React's reading")
    near, groups = nearby(files), defaultdict(list)
    for (name, what), rows in themes.items():
        if len(rows) == 2 and rows[0][1:] == rows[1][1:]:
            rows = [("", *rows[0][1:])]
        for scheme, wanted, found in rows:
            # A mistake shows once for every state in which the fixture draws the part.
            place = drawn(name, near)
            groups[(what.split(" in ")[0], wanted, found, scheme, place) if place else (name, what, wanted, found, scheme)].append((name, what, wanted, found, scheme, place))
    table = [(f"{rows[0][0]}{f' +{len(rows) - 1}' if len(rows) > 1 else ''}", *rows[0][1:]) for rows in groups.values()]
    shown = table if everything else table[:MOST]
    if table:
        shown = [("part (+ others alike)", "property", "React", "NSH", "theme", "drawn at"), *shown]
        widths = [min(60, max(len(row[column]) for row in shown)) for column in range(6)]
        lines += ["  ".join(cell.ljust(width) for cell, width in zip(row, widths)).rstrip() for row in shown]
    if len(table) > MOST and not everything:
        lines.append(f"{len(table) - MOST} more lines, all of them with: loop compare {unit} --all")
    # Last, where they are read. An empty table must not hide what it does not know.
    if unsure:
        far = sorted(dict((name, off) for off, name in unsure).items(), key=lambda item: -abs(item[1]))
        lines.append(f"Look at these yourself: {len(far)} parts are further left (-) or right than in React, which can be the other font of this host: "
                     + ", ".join(f"{name} {off:+.0f} px" for name, off in (far if everything else far[:5])) + (" and more with --all" if len(far) > 5 and not everything else ""))
    if unplaced:
        lines.append(f"Place not compared: {len(unplaced)} parts, because they share a row of the fixture's page or the part around them cannot be read: {', '.join(unplaced if everything else unplaced[:5])}{' and more with --all' if len(unplaced) > 5 and not everything else ''}")
    return lines, len(themes)


async def compare(units, everything):
    folder, failed = NSH / ".nsh/compare", 0
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    copy = Path(os.environ.get("LOOP_WORK", NSH)).name
    with Pool(os.environ.get("NSH_TEST_POOL", TOOLS.parent / "test-pool"), copy, 1) as pool:
        await turn(pool)
        for unit in units:
            file = folder / f"{unit}.test.tsx"
            file.write_text(READ.replace("UNIT", unit).replace("MARK", MARK))
            results, _ = await run(file, 360)
            nodes = {scheme: json.loads((NSH / "units" / unit / f"react.{scheme}.layout.json").read_text())["nodes"] for scheme in SCHEMES}
            readings, missing = {}, False
            for result in results:
                message = (result["failure"] or {}).get("message", "")
                if MARK in message:
                    reading = json.JSONDecoder().raw_decode(message.split(MARK, 1)[1])[0]
                    missing = missing or reading["unknown"]
                    if not reading["unknown"]:
                        readings[result["name"]] = reading["parts"], reading["hover"]
            if set(readings) != set(SCHEMES):
                why = ["The harness has no fixture for it."] if missing else [(result["failure"] or {}).get("message", "")[:1500] for result in results if result["name"] not in readings]
                why += filter(None, [cut_off("\n".join(why))])
                print(f"# {unit}: not compared\n" + "\n".join(why), flush=True)
                failed = failed or NO_READING
                continue
            lines, count = report(unit, nodes, readings, everything)
            print("\n".join(lines), flush=True)
            failed = DIFFERENT if count else failed
    return failed


def units_of(files):
    """The units whose React reading these tests compare with NSH."""
    found = []
    for file in files:
        path = NSH / file.removeprefix("packages/nsh/")
        text = path.read_text() if path.exists() else ""
        found += re.findall(r"units/([a-z0-9-]+)/react\.", text)
    return list(dict.fromkeys(found))


def main(arguments):
    units = [unit for unit in arguments if unit != "--all"]
    restore_layouts(set())
    if arguments[:1] == ["--tests"]:
        units = units_of(arguments[1:])
        if not units:
            return 0
        print("\nEverything in which the units of the failed tests differ from React, whatever the tests check:", flush=True)
        if len(units) > 3:
            print(f"Only the first three. The others: loop compare {' '.join(units[3:])}", flush=True)
        units = units[:3]
        arguments = []
    unknown = [unit for unit in units if not (NSH / "units" / unit / "react.light.layout.json").exists()]
    for unit in unknown:
        close = sorted(path.parent.name for path in (NSH / "units").glob("*/react.light.layout.json") if set(unit.split("-")) & set(path.parent.name.split("-")))
        print(f"There is no React reading of {unit}. Units with a word of it: {' '.join(close[:40]) or 'none'}", flush=True)
    units = [unit for unit in units if unit not in unknown]
    code = asyncio.run(compare(units, "--all" in arguments)) if units else NO_READING
    return code or (NO_READING if unknown else 0)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
