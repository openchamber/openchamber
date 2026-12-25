"""One entry for the units that `loop compare --native` draws on page DOM and in the GTK window.
    python3 -B native_entry.py UNIT...

The fixtures are the harness's own. In the browser <PageRoot> turns the whole harness into elements of the page; natively it
gives back its child, so both sides run the same file."""

from pathlib import Path
import shutil
import sys

from compare import NO_READING
from engine import HARNESS, NSH, PAGES, harness

FOLDER, NAME = NSH / ".nsh/compare-native", "__native__"
# The bundler reads the nsh.json beside its entry. The worker deletes this file when it has bundled it.
ENTRY = NSH / "compare-native.tsx"
# The browser's player has no way to give an app `host.params`, so the page's address names the unit there.
UNIT, ASKED = 'host.params.unit ?? ""', 'host.params.unit ?? new URLSearchParams(pageSeam()?.root.ownerDocument.defaultView.location.search ?? "").get("unit") ?? ""'
MOUNT, PAGED = "mount(Harness);", 'mount(() => <PageRoot surface="settings">{() => <Harness />}</PageRoot>);'


def registered(units):
    """The harness of only these units, or None if one of them is not registered: the whole harness comes back then."""
    PAGES[NAME] = units
    made = harness(Path(f"{NAME}.test.tsx"), FOLDER, set())
    return None if made == HARNESS else made


def main(units):
    shutil.rmtree(FOLDER, ignore_errors=True)
    FOLDER.mkdir(parents=True)
    if missing := [unit for unit in units if not registered([unit])]:
        print(f"The harness has no fixture for {' '.join(missing)}: see packages/nsh/harness/fixtures", flush=True)
        return NO_READING
    made = registered(units)
    text = made.read_text()
    for wanted in (UNIT, MOUNT):
        if text.count(wanted) != 1:
            sys.exit(f"harness/Harness.tsx has no single `{wanted}` any more, so native_entry.py has to learn its new form")
    page = "../../src/web/page"
    made.write_text(f'import {{ PageRoot }} from "{page}/page-root";\nimport {{ pageSeam }} from "{page}/seam";\n' + text.replace(UNIT, ASKED).replace(MOUNT, PAGED))
    ENTRY.write_text('import "./.nsh/compare-native/Harness";\n')
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
