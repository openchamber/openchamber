"""Index measured React differences from a complete NSH report."""

import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import re

from baseline import cause, incomplete

AREAS = (
    ("chat", r"chat|message|transcript|markdown|tool-|assistant|permission|question|turn-|part-|attachment"),
    ("composer", r"composer|draft|prompt|autocomplete|mention|model-|agent-"),
    ("sessions", r"session|sidebar|work-status|worktree|context-panel|context-rail|multirun"),
    ("mobile", r"mobile|phone|tablet"),
    ("accounts", r"account|auth|sign-in|connection|machine|passkey|device|setup|enrolment|server|trust"),
    ("settings", r"setting|provider|theme|preference|appearance|usage|notification|shortcut|skill|quota"),
    ("files and git", r"file|git|diff|commit|branch|pull-request|repository|patch|review|editor|code-|symbol"),
    ("projects and tasks", r"workflow|todo|task|plan|tracker|project|note|knowledge|run-|issue"),
    ("workspace", r"browser|terminal|tab-|window|header|navigation|panel|workspace|dock|space-"),
    ("sharing", r"share|walkthrough|reference|comment|received-|page-"),
)
VISUAL = {"height", "width", "fill", "background", "backgroundColor", "hover", "active", "opacity",
          "effectiveOpacity", "color", "border", "radius", "padding", "x", "y", "left", "right", "top", "bottom",
          "font", "family", "size", "lineHeight", "fontSize", "fontWeight"}
COLORS = {"fill", "background", "backgroundColor", "hover"}
MISSING = {"missing": True}  # printed as undefined
ABSENT = {"absent": True}  # not printed at all


def area(component):
    return next((key for key, pattern in AREAS if re.search(pattern, component)), "other UI")


def decode(value):
    # NSH prints JavaScript undefined as an unquoted token. Never confuse it with a null fill.
    return json.loads(re.sub(r'("(?:\\.|[^"\\])*")|\bundefined\b',
                             lambda m: m[1] or '{"missing":true}', value))


def stored(color):
    """As the canvas that React's colors are read from keeps them: premultiplied, 8 bits a channel."""
    if not isinstance(color, str) or not re.fullmatch(r"#(?:[\da-fA-F]{6}|[\da-fA-F]{8})", color):
        return None
    red, green, blue, alpha = bytes.fromhex(color[1:].ljust(8, "f"))
    return *((channel * alpha * 2 + 255) // 510 for channel in (red, green, blue)), alpha


def alike(key, left, right):
    """The rules of react-box.ts."""
    if key == "height":
        if left == MISSING or left is None:
            return right == 0
        return all(type(v) in (int, float) for v in (left, right)) and abs(left - right) < 1
    return key in COLORS and stored(left) is not None and stored(left) == stored(right)


def equal(left, right):
    # Python counts True as 1, at any depth.
    return json.dumps(left, sort_keys=True) == json.dumps(right, sort_keys=True) or (
        type(left) in (int, float) and type(right) in (int, float) and left == right)


def pairs(actual, expected, gone=MISSING):
    return [(key, actual.get(key, gone), expected.get(key, gone)) for key in sorted(actual.keys() | expected.keys())]


def differences(actual, expected, prefix=""):
    for key, left, right in pairs(actual, expected):
        if equal(left, right):
            continue
        if key in ("bounds", "textBounds", "style") and isinstance(left, dict) and isinstance(right, dict):
            yield from differences(left, right, prefix + key + ".")
        elif key in VISUAL:
            if key in actual and alike(key, left, right):
                continue
            yield prefix + key, left, right


def build(report):
    rows, missing, unresolved = [], [], []
    for file, run in sorted(report.items()):
        if incomplete(run):
            raise ValueError(f"Incomplete results: {file}")
        component = Path(file).name.split(".test.")[0]
        for item in run["results"]:
            if not item["failure"]:
                continue
            message, name = cause(item), item["name"]
            match = re.fullmatch(r"expected (\{.*\}) to equal (\{.*\})", message)
            mode = re.search(r"\b(light|dark)\b", name, re.I)
            visual = re.search(r'"(?:heightMatches|height|width|x|y|fill|background|opacity|color|hover)":|#[\da-f]{6}', message, re.I)
            if not visual or not message.startswith("expected "):
                continue
            source = dict(file=file, test=name)
            if match and mode:
                try:
                    actual, expected = map(decode, match.groups())
                except ValueError:
                    actual, expected = {}, {}
                if actual and all(equal(left, right) or alike(key, left, right)
                                  for key, left, right in pairs(actual, expected, ABSENT)):
                    continue
                state = next((expected.get(k) for k in ("testID", "id", "part", "target", "state")
                              if isinstance(expected.get(k), str)), None)
                props = list(differences(actual, expected))
                measured = [(key, left, right) for key, left, right in props
                            if not isinstance(left, bool) and not isinstance(right, bool)]
                if state and measured:
                    for prop, left, right in measured:
                        target = missing if MISSING in (left, right) else rows
                        target.append(dict(area=area(component), component=component, state=state,
                                           theme=mode[1].lower(), property=prop, nsh=left, react=right, **source))
                    if len(measured) == len(props) and actual.get("heightMatches") == expected.get("heightMatches"):
                        continue
            unresolved.append(dict(**source, message=message))
    for group in (rows, missing):
        group.sort(key=lambda r: tuple(r[k] for k in ("area", "component", "state", "theme", "property", "test")))
    return dict(counts=dict(Counter(row["area"] for row in rows)), differences=rows,
                missingMeasurements=missing, unresolved=unresolved)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with gzip.open(args.report, "rt") as stream:
        backlog = build(json.load(stream))
    args.output.write_text(json.dumps(backlog, indent=2, ensure_ascii=False) + "\n")
    print(len(backlog["differences"]), "differences;", len(backlog["missingMeasurements"]), "missing measurements;",
          len(backlog["unresolved"]), "unresolved assertions")
    print(backlog["counts"])
