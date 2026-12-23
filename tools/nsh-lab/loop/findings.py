"""What failed in a log of `check:changed`: `findings.py LOG`. The loop shows it to the author, the landing in its report, where a
file that is only named in an old warning would count as a suspect."""

from pathlib import Path
import re
import sys


def findings(report):
    """What failed in the output of `check:changed`, without the thousand warnings that were there before."""
    lines = report.splitlines()
    failed = next((line for line in reversed(lines) if line.startswith("✗ Failed: ")), "")
    if not failed:
        return lines[-40:]
    shown, section, left, rest = [], "", 0, []
    for line in lines:
        if line.startswith("▶ "):
            section, left = line[2:], 0
        named = section and section in failed
        if section.endswith("lint"):  # Also `UI lint`, a part of it.
            # A warning starts with an exclamation mark, an error with a cross. Its code follows.
            if mark := re.search(r"(?:^|: ) *([×x!⚠]) ", line):
                left = 0 if mark[1] in "!⚠" else 14
                rest = [] if left else rest
            if left:
                shown.append(line)
                left -= 1
            elif named and line.strip() and not re.search(r": *(?:[0-9]+ \||[|:`,!]|help:|note:)", line):
                rest = [*rest[-24:], line]
        elif named and line.strip():
            shown.append(line)
    # Lint also has checks of ours, which name what is wrong in words of their own.
    return [*(shown if any(re.search(r"(?:^|: ) *[×x] ", line) for line in shown) or "lint" not in failed else [*rest, *shown])[-80:], failed]


if __name__ == "__main__":
    print("\n".join(findings(Path(sys.argv[1]).read_text(errors="replace"))))
