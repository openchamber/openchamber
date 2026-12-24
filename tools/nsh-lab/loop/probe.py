"""One session in which an agent takes steps in React and NSH, one at a time: the server's part of `loop probe`.

The steps are lines of a scenario. probe.mjs does them in each app, and here both answers become one text. What was kept can be
saved as a scenario file, or played again on fresh chats after an edit."""

from concurrent.futures import ThreadPoolExecutor
import json
import os
import re
import socket
import time

SIDES = "react", "nsh"
REGIONS = ("open", "open menu or dialog"), ("page", "page")
MOST, FEW = 60, 12
SLOW = 1500


def names(values, most=MOST):
    return " ".join(json.dumps(value, ensure_ascii=False) for value in values[:most]) + (f" and {len(values) - most} more" if len(values) > most else "")


def listed(answers, side, region, what):
    return ((answers[side]["here"] or {}).get(region) or {}).get(what, []) if answers else []


def pieces(name):
    """The words without spaces, apart where an app cut them."""
    return [piece for piece in re.sub(r"\s+", "", name).split("…") if piece]


def grouped(name, others, control):
    """Whether these, which only the other app shows in the same part of the screen, are the same words cut or split elsewhere."""
    if control and len("".join(pieces(name))) < 4:
        return False  # "On" is in too many words.
    whole, own = "".join("".join(pieces(other)) for other in others), "".join(pieces(name))
    return bool(own) and all(piece in whole for piece in pieces(name)) or any(
        "…" in other and len("".join(pieces(other))) > 7 and all(piece in own for piece in pieces(other)) for other in others)


def screen(answers, before=None, everything=False):
    """What there is to press and read in both apps: what changed since the last look. What only one of them has is
    named once, unless the other shows the same words cut, split or grouped in another way. With `everything` that too."""
    lines, quiet, split = [], 0, 0
    if any(answers[side]["here"] is None for side in SIDES):
        return [f"  the page of {side} did not answer" for side in SIDES if answers[side]["here"] is None]
    for region, title in REGIONS:
        for what, word in (("controls", "to press"), ("texts", "to read")):
            now, was = ({side: listed(some, side, region, what) for side in SIDES} for some in (answers, before))
            new = [name for name in now["react"] if name in now["nsh"] and not (name in was["react"] and name in was["nsh"])]
            if new:
                lines.append(f"  {title}, {word}{', new' if any(was.values()) else ''}: {names(new)}")
            for side, other in (SIDES, SIDES[::-1]):
                alone = [name for name in now[side] if name not in now[other]]
                known = [name for name in alone if name in was[side] and name not in was[other]]
                same = [name for name in alone if not everything and name not in known and grouped(name, [name for name in now[other] if name not in now[side]], what == "controls")]
                quiet, split = quiet + len(known), split + len(same)
                if alone := [name for name in alone if name not in known and name not in same]:
                    lines.append(f"  DIFF  {title}, {word}, only in {side}: {names(alone, MOST if everything or now[other] else FEW)}")
            gone = [name for name in was["react"] if name in was["nsh"] and not any(name in now[side] for side in SIDES)]
            if gone:
                lines.append(f"  {title}, no longer there: {names(gone, 12)}")
    if quiet or split:
        lines.append(f"  Not shown: {quiet} differences from before this step, {split} parts whose words the other app groups in another way. loop probe look names all")
    return lines


def unlike(answers, before):
    return any(line.startswith("  DIFF") for line in screen(answers, before))


def told(answers, before=None, whole=True, everything=False):
    """(lines, whether the step worked in both apps)."""
    lines, notes = [], {side: dict(answers[side]["notes"]) for side in SIDES}
    for key in dict.fromkeys([*notes["react"], *notes["nsh"]]):
        left, right = (notes[side].get(key) for side in SIDES)
        lines += [f"  same  {key}: {str(left)[:600]}"] if left == right else [f"  DIFF  {key}", *(f"        {side:5} {str(notes[side].get(key))[:600]}" for side in SIDES)]
    failed = [side for side in SIDES if answers[side].get("error")]
    for side in failed:
        lines.append(f"  FAILED in {side}: {answers[side]['error']}")
        if near := ((answers[side]["here"] or {}).get("near")):
            lines.append(f"        near what was looked for: {'; '.join(near)}")
    for side in SIDES:
        if answers[side]["page"]:
            lines.append(f"  errors of the page in {side}: {'; '.join(answers[side]['page'])[:900]}")
    focus = {side: answers[side]["focus"] for side in SIDES}
    if whole and (not before or any(focus[side] != before[side]["focus"] for side in SIDES)):
        lines.append(f"  keyboard focus: {focus['react']}" if focus["react"] == focus["nsh"] else f"  DIFF  keyboard focus: react {focus['react']} | nsh {focus['nsh']}")
    return [*lines, *(screen(answers, before, everything) if whole else [])], not failed


# Steps that can stand in the file as they are. Any other gets a function of its own, as in the session: a `return` ends only that step,
# its names are its own, and a line that begins with a bracket does not go on with the line before.
PLAIN = re.compile(r"(?:await side\.\w+|note)\((?:(?!//)[^\n;])*\)")


def scenario(name, options, steps):
    """The kept steps as a file for `loop pair`, which waits between them as the session did."""
    given = {key: value for key, value in options.items() if key not in ("setup", "query")}
    lines = [f"export const scenarios = [{{ name: {json.dumps(name)}," + "".join(f" {key}: {json.dumps(value)}," for key, value in given.items())]
    if options.get("setup"):
        lines.append(f"  setup: async ({{ state, sessions, kind, net }}) => {{\n{options['setup']}\n  }},")
    if options.get("query"):
        lines.append(f"  query: () => {json.dumps(options['query'])},")
    lines += ["  run: async (side, { sessions, state, kind, note, shot, net, wait, react }) => {", "    await side.still({ quiet: 1500, limit: 15_000 });"]
    for step in map(str.strip, steps):
        # Lines of a longer step keep their place: they can be inside a string.
        lines += [f"    {step};" if PLAIN.fullmatch(step) else f"    await (async () => {{\n{step}\n    }})();", "    await side.still();"]
    return "\n".join([*lines, "  },", "}]", ""])


class Session:
    def __init__(self, folder, copy=None):
        """`copy` is a second file with the steps, for when the place is moved to a new base or closed."""
        self.folder, self.home, self.copy = folder, folder / "probe", copy
        self.file = self.home / "session.json"

    def read(self):
        if self.file.exists():
            return json.loads(self.file.read_text())
        if self.copy and self.copy.exists():
            return dict(json.loads(self.copy.read_text()), ended="its place was closed or moved to a newer base")
        return {}

    def save(self, **more):
        self.home.mkdir(exist_ok=True)
        now = {**self.read(), **more}
        kept = [(self.file, now)]
        if self.copy:
            self.copy.parent.mkdir(exist_ok=True)
            kept.append((self.copy, {key: now[key] for key in ("options", "steps") if key in now}))
        for file, what in kept:
            part = file.with_name(f".{os.getpid()}-{file.name}")
            part.write_text(json.dumps(what))
            part.replace(file)

    def moved(self):
        """Somebody works with it now."""
        (self.home / "moved").touch()

    def quiet(self):
        """Seconds since then."""
        return time.time() - (self.home / "moved").stat().st_mtime

    def ask(self, side, task, wait):
        with socket.socket(socket.AF_UNIX) as line:
            line.settimeout(wait)
            stand = os.open(self.folder / "stands" / side, os.O_RDONLY)  # The path of a socket may have 107 letters.
            try:
                line.connect(f"/proc/self/fd/{stand}/probe.sock")
            finally:
                os.close(stand)
            line.sendall(json.dumps(task).encode() + b"\n")
            data = b""
            while part := line.recv(1 << 16):
                data += part
        if not data:
            raise ConnectionError(f"{side} ended")
        return json.loads(data)

    def both(self, task, wait=120):
        with ThreadPoolExecutor() as pool:
            return dict(zip(SIDES, pool.map(lambda side: self.ask(side, task, wait), SIDES)))

    def step(self, code, before):
        """One step in both apps: (answers, the step as it is kept). One app can take longer to draw, so what differs is looked at twice."""
        answers = self.both({"code": code})
        if not any(answers[side].get("error") for side in SIDES) and unlike(answers, before):
            later = self.both({"code": f"await wait({SLOW})"})
            if screen(later, before) != screen(answers, before):
                code = f"{code}\nawait wait({SLOW})"
            answers = {side: {**later[side], **{key: answers[side].get(key) for key in ("notes", "error")}, "page": [*answers[side]["page"], *later[side]["page"]]} for side in SIDES}
        return answers, code

    def opened(self, alive, limit=120):
        """The first screen, once both apps have one."""
        end = time.time() + limit
        while True:
            if all((self.folder / "stands" / side / "probe.sock").exists() for side in SIDES):
                return self.both({})
            if not alive():
                return None
            if time.time() > end:
                raise TimeoutError
            time.sleep(0.2)

    def play(self, steps):
        """Kept steps, one after the other, until one fails. (Whether all worked, the last answers)"""
        last = None
        for number, step in enumerate(steps, 1):
            last = self.both({"code": step})
            lines, worked = told(last, whole=False)
            print(f"{number}. {step.strip()}", *lines, sep="\n", flush=True)
            if not worked:
                print(f"Stopped at step {number} of {len(steps)}. All stay kept: correct the app and play them `again`, or leave the last ones out with `drop`.", flush=True)
                return False, last
        return True, last
