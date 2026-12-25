"""Drive the same native test host and bundler as NSH 0.9.0, one process and scratch directory per file."""

import asyncio
import contextlib
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import tempfile

ROOT = Path.cwd()
NSH = ROOT / "packages/nsh"
HOST = Path(os.environ.get("CARGO_TARGET_DIR", NSH / ".nsh/target")) / "debug/nsh-app-openchamber-native-test"
TOOLS = Path(os.environ.get("LOOP_WORK", ROOT)).parent.parent / "tools"
COMPILER = Path(os.environ.get("NSH_TEST_BUNDLER", TOOLS / "test_bundle"))
if (NSH / "scripts/nsh-compiler.sh").exists():
    # The one with the compiler patches of this checkout. None if it is not built, which `run.py` says before the first test.
    found = subprocess.run(["sh", str(NSH / "scripts/nsh-compiler.sh"), str(COMPILER)], stdout=subprocess.PIPE, text=True)
    COMPILER = None if found.returncode else Path(found.stdout.strip())
HARNESS = NSH / "harness/Harness.tsx"
# Each test opens the app anew, and collecting its garbage and freeing it object by object took 40% of the host's processor time. With
# this the host first collects while it works at so many MiB, and drops the heap at once (patches/nsh/test-heap-at-once.patch). On
# 12 costly files on 25 December: 132 to 161 s of the host instead of 195, for limits from 16 to 128, and no clear difference in memory.
HEAP = "32"
I18N = {
    "directory-action-indicator", "mobile-session-list", "notification-settings", "right-sidebar-tabs",
    "session-bulk-actions", "session-sidebar", "session-work-settings", "main-layout", "mobile-walkthrough-screen",
    "open-chamber-page", "session-goal-checker-field", "session-project-collection",
    "draft-welcome", "mobile-sessions-sheet", "parallel-composer-strip", "run-overview", "session-placeholder",
    "vs-code-layout", "render-composer-form",
}
HOST_APIS = {"knowledge-composer", "plans-section", "project-notes-todo-panel", "todos-section",
             "composer-draft-targets", "render-composer-form", "error-response-details", "attached-overlay-scrollbar",
             "overlay-scrollbar", "notes-section"}
PAGES = {
    "session-project-collection-bulk": ["session-project-collection"],
    "session-bulk-actions-keys": ["session-bulk-actions"],
    "pages-header-tooltip": ["session-sidebar-header-presentation"],
    "settings-forms-refresh": ["settings-view-refresh", "environment-variables-editor", "guest-integrations-section"],
    "commands-agent-selector-dots": ["commands-agent-selector"],
    "extension-install": ["extensions-page"],
    "open-chamber-page-layout": ["open-chamber-page"],
    "walkthrough-blocker-text": ["walkthrough-blocker"],
    "walkthrough-view-source": ["walkthrough-view"],
    "screens": ["screens"],
    "date-time-open": ["date-time"],
    "number-input-mobile": ["number-input"],
    "primitives-a-completion": ["about-logo", "about-dialog", "attached-overlay-scrollbar",
                                "action-toolbar", "context-usage-display", "code-mirror-editor", "command-palette"],
    "nsh-driver-input-click": ["session-search-input"],
}


def harness(file, work, dependencies):
    """Keep the harness wrapper and only its relevant registrations. Most units have never been in its map."""
    dependencies.add(HARNESS)
    source = HARNESS.read_text()
    unit = file.name.split(".")[0]
    imports, rows = [], []
    pages = PAGES.get(unit, [unit])
    src = os.path.relpath(NSH / "src", work)
    if HOST_APIS.union(I18N).intersection(pages):
        imports.append(f'import "{src}/host/install";')
    if {"mobile-session-list", "mobile-sessions-sheet", "session-placeholder", "parallel-composer-strip",
        "run-overview", "vs-code-layout", "draft-welcome", "render-composer-form"}.intersection(pages):
        tests = os.path.relpath(NSH / "tests/app", work)
        imports.append(f'import {{ installScreenProviders }} from "{tests}/screen-providers"; installScreenProviders("/work/app");')
    elif I18N.intersection(pages):
        imports.append(f'import {{ bridgeI18n }} from "{src}/state/i18n-bridge"; bridgeI18n();')
    for name in pages:
        path = NSH / "harness/fixtures" / f"{name}.tsx"
        if not path.exists():
            return HARNESS
        registration = NSH / "units" / name / "registration.md"
        block = source
        dependencies.add(registration)
        exported = re.findall(r"export (?:function|const) (\w+Fixture)\b", path.read_text())
        for block in (source, registration.read_text().split("reference/react")[0] if registration.exists() else ""):
            entries = re.findall(rf'import {{([^}}]+)}} from "\./fixtures/{re.escape(name)}"', block)
            symbols = [symbol.strip() for entry in entries for symbol in entry.split(",") if symbol.strip()]
            matches = [line for line in block.splitlines() if line.strip().startswith(("[", "...")) and
                       any(re.search(rf"\b{symbol}\b", line) for symbol in symbols)]
            if matches:
                for names, module in re.findall(r'import {([^}]+)} from "(\.\./src/[^"]+)"', block):
                    if any(re.search(rf"\b{symbol.strip()}\b", line) for symbol in names.split(",")
                           if symbol.strip() for line in matches):
                        imports.append(f'import {{ {names} }} from "{os.path.relpath(HARNESS.parent / module, work)}";')
                break
        if not matches and len(exported) == 1:
            symbols = exported
            matches = [f'["{name}", {symbols[0]}],']
        if not matches:
            return HARNESS
        imports.append(f'import {{ {", ".join(symbols)} }} from "{os.path.relpath(path, work)}";')
        rows.extend(matches)
    entry = work / "Harness.tsx"
    entry.write_text('\n'.join(['import { Text, View, host, mount } from "nsh";', *dict.fromkeys(imports),
                                "const fixtures = new Map([", *rows, "]);", source[source.index("function Harness()"):]]))
    return entry


async def spawn(*args, **kwargs):
    return await asyncio.create_subprocess_exec(*args, cwd=NSH, stdin=asyncio.subprocess.PIPE,
                                                stdout=asyncio.subprocess.DEVNULL if args[0] == HOST else asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                                                limit=16 << 20, **kwargs)


def cut_off(message):
    """What the host's own message leaves out: it gives JS two seconds of processor time at a stretch (`Limits::default` of the engine)."""
    return ("Most likely the test computed for more than 2 s without a pause, and the test host cut it off. "
            "Between two parts: await new Promise((resolve) => setTimeout(resolve, 0))") if "(JS stopped)" in message or message.strip() == "interrupted" else ""


class Lost(Exception):
    """A process of the test went away for a reason outside the test."""


def check_killed(child, name):
    if child.returncode == -signal.SIGKILL:
        raise Lost(f"the {name} was killed (SIGKILL), most likely because the worker ran out of memory")
    if child.returncode == -signal.SIGTERM:
        raise Lost(f"the {name} was told to stop (SIGTERM) by systemd or a person")


async def stop(child):
    if child.returncode is None:
        child.kill()
    await child.communicate()


async def build(event, file, work, dependencies):
    entry = Path(event["entry"]).resolve()
    dependencies.add(entry)
    if entry == HARNESS:
        entry = harness(file, work, dependencies)
    if entry.is_dir():
        config = entry / "nsh.json"
        dependencies.add(config)
        entry /= json.loads(config.read_text()).get("entry", "App.tsx") if config.exists() else "App.tsx"
    command = {**event, "entry": str(entry), "id": 1, "out": str(work / event["kind"])}
    # `nsh test` writes this one together with the host. `.nsh/rust-describe` belongs to `nsh check` and `nsh package`
    # and may describe other Rust than the host has.
    child = await spawn(COMPILER, ".nsh/rust/description.json",
                        env={**os.environ, "RAYON_NUM_THREADS": "2", "TOKIO_WORKER_THREADS": "2"})
    try:
        output, error = await child.communicate(json.dumps(command).encode() + b"\n")
        check_killed(child, "bundler")
    finally:
        await stop(child)
    if child.returncode or not output:
        raise RuntimeError(f"bundler exited {child.returncode}: {error.decode(errors='replace')}")
    answer = json.loads(output)
    dependencies.update(Path(path) for path in answer["watch"] if not Path(path).is_relative_to(work))
    return answer["reply"]


# Which app each test file opens first, learned from its last run. Beside the pool, so that a landing has the same.
ENTRIES = Path(os.environ.get("NSH_TEST_POOL", TOOLS.parent / "test-pool")).with_name("test-entries")


def learned(file):
    return ENTRIES / f"{hashlib.sha256(str(file.relative_to(ROOT)).encode()).hexdigest()[:20]}.json"


class Ahead:
    """The app of a test file, bundled before its first test starts. The host lets a test bundle it, and its 30 seconds count that too: on
    a busy machine that took most of them, and a test failed that had hardly begun."""
    def __init__(self, file, work):
        self.file, self.work, self.entry, self.ready, self.stored, self.opened = file, work, None, None, None, False

    async def build(self):
        with contextlib.suppress(OSError, ValueError, TypeError, KeyError):
            event = json.loads(learned(self.file).read_text())
            self.stored = dict(event)
            event["entry"] = str(ROOT / event["entry"])
            if not Path(event["entry"]).exists():
                return
            found = set()
            try:
                self.ready = await build(event, self.file, self.work, found), found
            except RuntimeError:  # The test may not open it any more. If it does, the bundler says the same then.
                return
            self.entry = event

    async def take(self, event, dependencies):
        """The reply for this app. Only the first one, because the next bundle of the file overwrites it."""
        entry, self.entry, self.opened = self.entry, None, True
        if entry == event:
            dependencies.update(self.ready[1])
            return self.ready[0]
        with contextlib.suppress(OSError, ValueError):  # A trial kit may not write there.
            made = {**event, "entry": str(Path(event["entry"]).relative_to(ROOT))}
            if made != self.stored:
                ENTRIES.mkdir(exist_ok=True)
                part = learned(self.file).with_suffix(f".{os.getpid()}")
                part.write_text(json.dumps(made))
                part.replace(learned(self.file))
        return await build(event, self.file, self.work, dependencies)

    def forget(self):
        """The file came to its end and opened no app any more."""
        if self.stored and not self.opened:
            with contextlib.suppress(OSError):
                learned(self.file).unlink()


async def execute(file, work, results, dependencies, logs, opened):
    request = dict(protocol=5, bytecode_version="quickjs-ng-0.16.2+0fdea21/bc28/le", files=[str(file)],
                   work_dir=str(work), filter=None, trace=False, verbose=False, page_host=None)
    # Others may open their page only in a later test, also through a helper.
    pageless = file.suffix == ".ts" and not re.search(r"\bopen\(", file.read_text())
    ahead = Ahead(file, work)
    host = await spawn(HOST, json.dumps(request), env={**os.environ, "NSH_TEST_HEAP": HEAP})
    try:
        async for line in host.stderr:
            try:
                event = json.loads(line)
            except ValueError:
                logs.append(line.decode(errors="replace"))
                continue
            if not isinstance(event, dict) or "nsh_test" not in event:
                logs.append(line.decode(errors="replace"))
                continue
            kind = event["nsh_test"]
            if kind == "build":
                if event["kind"] == "app":
                    reply = await (build(event, file, work, dependencies) if ahead.opened else ahead.take(event, dependencies))
                    opened()
                else:
                    reply = await build(event, file, work, dependencies)
                    if reply.get("built") != "failed":  # Then no test runs.
                        await ahead.build()
                try:
                    host.stdin.write(json.dumps(reply).encode() + b"\n")
                    await host.stdin.drain()
                except ConnectionError:
                    await host.wait()
                    check_killed(host, "test host")
                    if host.returncode < 0:
                        raise RuntimeError(f"native runner exited {host.returncode}") from None
                    raise Lost("the test host gave up waiting for its bundle, most likely because the worker was overloaded") from None
            elif kind == "result":
                if pageless or ahead.entry:
                    opened()
                result = event["result"]
                if result["failure"] and logs:
                    result["logs"] = logs.copy()
                results.append(result)
                logs.clear()
            elif kind == "failed":
                raise RuntimeError(event["message"])
            elif kind == "log":
                logs.append(event["message"])
        await host.wait()
        check_killed(host, "test host")
        if host.returncode:
            raise RuntimeError(f"native runner exited {host.returncode}")
        if not results:
            raise RuntimeError("no tests registered")
        ahead.forget()
    finally:
        await stop(host)


async def run(file, timeout, opened=lambda: None):
    """`opened` is called once the page of this file is bundled, which takes most of the memory, or if it has none."""
    results, dependencies, logs = [], {file}, []
    with tempfile.TemporaryDirectory(dir=NSH / ".nsh") as scratch:
        try:
            async with asyncio.timeout(timeout):
                await execute(file, Path(scratch), results, dependencies, logs, opened)
        except Exception as error:
            lost = isinstance(error, Lost)
            message = f"INFRASTRUCTURE: {error}" if lost else f"file exceeded {timeout}s" if isinstance(error, TimeoutError) else str(error) or repr(error)
            if logs:
                message += "\n" + "\n".join(logs)
            results.append(dict(name="[file]", status="Failed", failure={"message": message}, logs=logs, **({"lost": True} if lost else {})))
    return results, sorted(str(path.relative_to(ROOT)) for path in dependencies if path.is_relative_to(ROOT))
