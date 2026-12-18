"""Prepare or run 50 ordinary Mac work leases. Requires an approved window."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import signal
import stat
import subprocess
import sys
import threading
import time

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration"))
from machine import setting
from early_status import EarlyStatus, communicate_owned, complete_phase, pid_limit_hits, probe_pid_headroom, spawn_status
from bound_status import status as bound_status

LAB = Path(__file__).resolve().parents[1]
if sys.platform == "darwin":
    from load_remote import remote, remote_scope, resources

SOURCE = "packages/nsh/src/ui/work-status-context-section.tsx"
ANCHOR = 'title={t("chat.workStatus.section.contextBreakdown")}'


class Draft:
    def __init__(self, client, receipt):
        self.generation = receipt["generation"]
        if not re.fullmatch(r"[a-f0-9]{32}", self.generation):
            raise ValueError("invalid draft generation")
        self.root = client / self.generation
        if receipt["edit"] != str(self.root / SOURCE):
            raise ValueError("unexpected draft source")
        self.identity = None
        with self.open(SOURCE) as stream:
            self.original = stream.read().decode()
            self.source = os.fstat(stream.fileno())

    @contextmanager
    def open(self, relative, write=False):
        # Walk known components by descriptor so a symlink swap cannot redirect a read or write.
        flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
        directory = os.open(LAB, flags)
        try:
            for part in self.root.relative_to(LAB).parts:
                child = os.open(part, flags, dir_fd=directory)
                os.close(directory)
                directory = child
            info = os.fstat(directory)
            if self.identity is None:
                self.identity = info
            if info.st_uid != os.getuid() or not os.path.samestat(info, self.identity):
                raise ValueError("draft was replaced")
            for part in Path(relative).parts[:-1]:
                child = os.open(part, flags, dir_fd=directory)
                os.close(directory)
                directory = child
            fd = os.open(Path(relative).name, os.O_NOFOLLOW | os.O_NONBLOCK |
                         (os.O_RDWR if write else os.O_RDONLY), dir_fd=directory)
        finally:
            os.close(directory)
        with os.fdopen(fd, "r+b" if write else "rb") as stream:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.getuid():
                raise ValueError("expected a private regular file")
            yield stream

    def write_text(self, text):
        with self.open(SOURCE, write=True) as stream:
            if not os.path.samestat(self.source, os.fstat(stream.fileno())):
                raise ValueError("draft source was replaced")
            stream.write(text.encode())
            stream.truncate()

    def frame(self, receipt, before):
        path = Path(receipt["before" if before else "after"])
        pattern = r"before(?:-[a-f0-9]{32})?\.png" if before else rf"after-r{int(receipt['revision'])}-[a-f0-9]{{32}}\.png"
        if (receipt["generation"] != self.generation or path.parent != self.root
                or not re.fullmatch(pattern, path.name)):
            raise ValueError("unexpected private frame")
        with self.open(path.name) as stream:
            return stream.read()


def target_root():
    return Path(setting("bb", "root")) if sys.platform == "darwin" else LAB


COUNT = 50
WORKERS = 4
GIB = 1024**3


def sample():
    mac = resources()
    swap = subprocess.check_output(["sysctl", "-n", "vm.swapusage"], text=True)
    vm = subprocess.check_output(["vm_stat"], text=True)
    used = float(re.search(r"used = ([\d.]+)M", swap)[1])
    pageouts = int(re.search(r"^Swapouts:\s+(\d+)", vm, re.M)[1])
    disk_pageouts = int(re.search(r"^Pageouts:\s+(\d+)", vm, re.M)[1])
    return {**mac, "mac_swap_mib": used, "mac_swapouts": pageouts, "mac_pageouts": disk_pageouts}


def guard(current, baseline):
    bb = current["bb"]
    return (current["mac_memory_free_pct"] >= 55 and current["mac_load"][0] < 6
            and current["mac_disk_bytes"] >= 12 * GIB
            and current["mac_swap_mib"] <= baseline["mac_swap_mib"]
            and current["mac_swapouts"] == baseline["mac_swapouts"]
            and current["mac_pageouts"] == baseline["mac_pageouts"]
            and bb["disk_bytes"] >= 16 * GIB and bb["available_kib"] >= 16 * 1024**2
            and bb["swap_free_kib"] >= baseline["bb"]["swap_free_kib"]
            and bb["load1"] < bb["cpus"] / 2)


def host():
    root = shlex.quote(str(target_root()))
    raw = remote("cd " + root + " && ./lab live host-status", text=True).strip()
    if raw.startswith("No live host"):
        return {"leases": 0, "versions": 0}
    return json.loads(raw)


def engine():
    code = """
import hashlib, json, pathlib, re, runpy, subprocess, sys
lab = pathlib.Path(sys.argv[1])
root = (lab / 'live').resolve()
if (root / 'runtime-manifest.json').is_file():
    result = subprocess.run([lab / 'lab', 'live', 'preflight'], capture_output=True, text=True, timeout=25)
    try:
        report = json.loads(result.stdout)
    except ValueError:
        report = {'ok': False}
    print(json.dumps({'root': str(root), 'protocol': 'preflight-v1',
                      'deployment': report.get('identity'), 'resident': report.get('active'),
                      'preflight_ok': report.get('ok'), 'manifest': report.get('manifest'),
                      'exit': result.returncode, 'stderr': result.stderr, 'stdout': result.stdout}))
    sys.exit(0)
fingerprint = runpy.run_path(str(root / 'shared.py'))['fingerprint'](root)
unit = 'nsh-live-' + hashlib.sha256(str(root).encode()).hexdigest()[:12] + '.service'
result = subprocess.run(['systemctl', '--user', 'show', unit, '-p', 'Environment', '-p', 'MainPID'],
                        capture_output=True, text=True, check=True)
fields = dict(line.split('=', 1) for line in result.stdout.splitlines() if '=' in line)
pid = int(fields.get('MainPID', '0'))
match = re.search(r'(?:^|\\s)NSH_LAB_LIVE_OWNER=([0-9a-f]{64})(?:\\s|$)', fields.get('Environment', ''))
print(json.dumps({'root': str(root), 'deployment': fingerprint, 'unit': unit, 'pid': pid,
                  'resident': match[1] if pid and match else None,
                  'socket': (root / 'host/service.sock').is_socket()}))
"""
    return json.loads(remote(shlex.join(["python3", "-B", "-c", code, str(target_root())]), text=True))


def checked_store(key, *, fresh):
    # A remote run path can only be checked for redirection on the host that owns it.
    store = target_root() / "integration/workspaces" / key
    if sys.platform == "darwin":
        code = """
import sys
from pathlib import Path
store = Path(sys.argv[1])
if store.resolve() != store or (sys.argv[2] == 'fresh' and store.exists()):
    sys.exit('unexpected private workspace')
"""
        remote(shlex.join(["python3", "-B", "-c", code, str(store), "fresh" if fresh else "existing"]))
    elif store.resolve() != store or (fresh and store.exists()):
        raise RuntimeError("unexpected private workspace")
    return store


def verify_engine(current, expected=None):
    if current.get("protocol") == "preflight-v1":
        manifest = current["manifest"]
        if (current["exit"] != 0 or current["preflight_ok"] is not True
                or not re.fullmatch(r"[a-f0-9]{64}", current["deployment"] or "")
                or current["resident"] not in (None, current["deployment"])
                or not isinstance(manifest, dict) or manifest.get("schema") != 1
                or not manifest.get("entry") or not manifest.get("files")):
            raise RuntimeError(f"live preflight refused or returned an invalid identity: {current}")
    else:
        if current["socket"] and current["resident"] is None:
            raise RuntimeError(f"live engine identity unavailable for active socket: {current}")
        if current["pid"] and current["resident"] != current["deployment"]:
            raise RuntimeError(f"resident live engine differs from deployed engine: {current}")
    if expected and any(current.get(key) != expected.get(key) for key in ("root", "deployment", "protocol")):
        raise RuntimeError(f"live engine changed during run: initial={expected}, current={current}")


def run(root, *, barrier_workers=WORKERS, labels=None, frame_check=None, time_args=("/usr/bin/time", "-l"),
        residency=None, frozen_park_seconds=900, smoke_retry=False, early_probe=True, lease_client=None):
    from ssh_session import work_scope
    root.mkdir(mode=0o700)
    frames = root / "frames"
    frames.mkdir()
    stop = threading.Event()
    pressure = threading.Event()
    attempted = {}
    states = {}
    pngs = []
    verified_frames = []
    errors = []
    journal_lock = threading.Lock()
    host_id = None
    stage = "startup"
    first_start = None
    barrier_input = {}
    barrier_success = set()
    barrier_receipts = {}
    barrier_returns = {}
    barrier_timeouts = set()
    post_checks = {}
    observed_states = {phase: {} for phase in ("post-wave", "eight-second", "after-quiet-pause")}
    early = None
    early_results = {}
    early_enabled = residency in ("parked", "mixed") and early_probe
    post_phases = ("post-wave", "eight-second", "after-quiet-pause") if residency else ()

    def record(kind, value):
        with journal_lock, (root / (kind + ".jsonl")).open("a") as log:
            log.write(json.dumps(value) + "\n")

    def record_engine(phase, expected=None):
        current = engine()
        record("engine", {"phase": phase, **current})
        verify_engine(current, expected)
        return current

    for phase in post_phases:
        for actor in range(1, COUNT + 1):
            record("residency", {"phase": phase, "actor": actor, "event": "planned"})

    try:
        baseline = sample()
        record("resources", baseline)
        initial = host()
        record("host", initial)
        host_id = initial.get("host")
        initial_engine = record_engine("preflight")
        if not guard(baseline, baseline) or initial["leases"] or initial["versions"]:
            raise RuntimeError("require quiet Mac and no BB live versions")
    except Exception as error:
        record("errors", {"phase": "preflight", "error": str(error)})
        (root / "result.json").write_text(json.dumps({"errors": [str(error)], "barrier": [],
                                                      "post_state": {phase: complete_phase(
                                                          phase, COUNT, observed_states[phase],
                                                          lambda _: f"preflight refused: {error}")
                                                          for phase in post_phases},
                                                      "barrier_overlap": {"peak_cli": None}}) + "\n")
        raise SystemExit(f"preflight refused: {error}")

    def check():
        if pressure.is_set():
            raise RuntimeError("pressure guard stopped admissions")

    def monitor():
        while not stop.is_set():
            try:
                current = sample()
                record("resources", {"phase": stage, **current})
                if not guard(current, baseline):
                    raise RuntimeError(f"resource guard refused sample: {current}")
            except Exception as error:
                record("errors", {"watchdog": str(error)})
                pressure.set()
                return
            stop.wait(4)

    def call(actor, verb, *args, code=0, cleanup=False, phase=None):
        if not cleanup:
            check()
        env = {**os.environ, "OPENCODE_SESSION_ID": f"{root.name}-{actor:02}", "PYTHONDONTWRITEBYTECODE": "1"}
        start = time.monotonic()
        try:
            command = [*time_args, LAB / "lab", "work", verb, *args]
            proc = subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                    text=True, start_new_session=True)
            spawned = time.monotonic()
            if phase == "barrier":
                record("barrier", {"event": "spawn", "actor": actor, "at": spawned})
            stdout, stderr = communicate_owned(proc, time.monotonic() + 420)
            exited = time.monotonic()
            if phase == "barrier" and stdout:
                try:
                    value = json.loads(stdout)
                    if isinstance(value, dict):
                        barrier_receipts[actor] = value
                except ValueError:
                    pass
            result = subprocess.CompletedProcess(command, proc.returncode, stdout, stderr)
        except subprocess.TimeoutExpired as error:
            if phase == "barrier":
                barrier_timeouts.add(actor)
            record("commands", {"actor": actor, "verb": verb, "phase": phase, "error": str(error),
                                "stdout": (error.stdout or b"").decode(errors="replace"),
                                "stderr": (error.stderr or b"").decode(errors="replace")})
            raise
        finally:
            if phase == "barrier" and "spawned" in locals():
                exited = locals().get("exited", time.monotonic())
                barrier_returns[actor] = exited
                if early and actor not in barrier_timeouts:
                    early.submit(actor, exited)
                record("barrier", {"event": "exit", "actor": actor, "at": exited,
                                   "code": proc.returncode})
        end = time.monotonic()
        rss = re.search(r"^\s*(\d+)\s+maximum resident set size", result.stderr, re.M)
        linux_rss = re.search(r"^work_peak_rss_kib=(\d+)$", result.stderr, re.M)
        cpu = re.search(r"^update_cpu=([\d.]+),([\d.]+)$", result.stderr, re.M)
        record("commands", {"actor": actor, "verb": verb, "phase": phase, "args": args,
                            "started": start, "spawned": spawned, "finished": end, "seconds": end - start,
                            "cli_cpu_seconds": {"user": float(cpu[1]), "system": float(cpu[2])} if cpu else None,
                            "cli_peak_rss_bytes": int(rss[1]) if rss else int(linux_rss[1]) * 1024 if linux_rss else None,
                            "exit": result.returncode, "stdout": result.stdout, "stderr": result.stderr})
        if result.returncode != code:
            detail = "\n".join(line for line in result.stderr.splitlines() if line.startswith("lab:"))
            raise RuntimeError(f"actor {actor}: {verb} returned {result.returncode}: "
                               f"{detail or result.stdout.strip() or result.stderr.strip() or 'no diagnostic'}")
        return json.loads(result.stdout)

    def frame(actor, receipt, label=None, phase="start"):
        data = states[actor]["edit"].frame(receipt, phase == "start")
        assert data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) > 1024
        file = f"{actor:02}-{phase}.png"
        (frames / file).write_bytes(data)
        row = {"actor": actor, "file": file, "sha256": hashlib.sha256(data).hexdigest(), "label": label}
        record("frames", row)
        if label:
            pngs.append(row)

    def start(actor):
        nonlocal first_start
        with journal_lock:
            if first_start is None:
                first_start = time.monotonic()
        key = "work-" + hashlib.sha256(f"agent:{root.name}-{actor:02}".encode()).hexdigest()[:24]
        store = checked_store(key, fresh=True)
        client = LAB / "integration/clients" / key.removeprefix("work-")
        if client.exists() or client.resolve() != client:
            raise RuntimeError(f"actor {actor}: expected fresh private store and client paths")
        attempted[actor] = key
        policy = (["--park-seconds", "0"] if residency == "active" else
                  ["--park-seconds", str(frozen_park_seconds)] if residency == "frozen" else [])
        value = call(actor, "start", SOURCE, "sidebar", "--idle", "1800", *policy)
        edit = Draft(client, value)
        original = edit.original
        assert Path(value["run"]).parent.parent.name == key and original.count(ANCHOR) == 1
        preview = Path(value["run"])
        assert preview.parent == store / "runs" and re.fullmatch(r"[0-9a-f]{32}", preview.name)
        if sys.platform != "darwin":
            assert preview.resolve() == preview
        states[actor] = {"edit": edit, "text": original, "rev": 0, "delta": None,
                         "last": value["before"], "run": value["run"]}
        frame(actor, value)
        if lease_client:
            from work import read_lease_json, work_lease_env

            saved = read_lease_json(store / "work.json")
            assert saved["run"] == str(preview) and saved["revision"] == value["revision"]
            original_lease = json.loads(work_lease_env(saved)["NSH_LAB_EXPECTED_WORK_LEASE"])
            control = preview / "adapters/live"
            assert control.resolve() == control
            source = store / "overlays" / original_lease["candidate"]
            intent = read_lease_json(control / "owner.json")
            assert intent["source"] == str(source) and intent["owner"] == original_lease["owner"]
            assert source.resolve() == source and source.is_dir()
            states[actor]["binding"] = (original_lease, source)

    def observe(actor, phase, *, anchor=None, deadline=None):
        row = {"actor": actor, "phase": phase, "started": time.monotonic(), "wall_start": time.time()}
        if anchor is not None:
            row["seconds_after_cli"] = row["started"] - anchor
        try:
            check()
            if phase == "eight-second" and (anchor is None or not 8 <= row["seconds_after_cli"] <= 10):
                raise RuntimeError("missed the eight-second observation window")
            command = [LAB / "lab", "live", "--from-run", states[actor]["run"], "status"]
            direct = phase == "eight-second" and lease_client is not None
            if phase == "eight-second" and sys.platform == "linux" and not direct:
                command = ["/usr/bin/time", "-f", "probe_cpu=%U,%S", *command]
                row["probe_cpu_status"] = "not-started"
            if sys.platform == "linux":
                relative = Path(Path("/proc/self/cgroup").read_text().strip().split("::", 1)[1]).relative_to("/")
                remaining = COUNT - len(barrier_returns) if phase == "eight-second" else 0
                group = Path("/sys/fs/cgroup") / relative
                if not probe_pid_headroom(group, remaining, 0 if direct else WORKERS, evidence=row,
                                          baseline_hits=pid_limit_hits(baseline["client_scope"]["pids.events"])):
                    raise RuntimeError("insufficient PID headroom for status and updates")
            check()
            deadline = time.monotonic() + 25 if deadline is None else deadline
            if direct:
                revision = barrier_receipts.get(actor, {}).get("revision")
                if type(revision) is not int:
                    raise RuntimeError("update response did not confirm a revision")
                row["probe_cpu_status"] = "thread"
                cpu = time.thread_time()
                try:
                    versions = bound_status(lease_client, *states[actor]["binding"], revision, deadline)
                finally:
                    row["probe_thread_cpu_seconds"] = time.thread_time() - cpu
            else:
                versions = cli_status(command, deadline, row)
            v = versions[0] if len(versions) == 1 else {}
            if v.get("version") != 1:
                raise RuntimeError("live status did not identify exactly version 1")
            flags = {key: v[key] for key in ("cold", "parked", "frozen", "quarantined")}
            kind = next((key for key in ("quarantined", "parked", "cold", "frozen") if flags[key]), "active")
            source = {"frozen": "freeze-checkpoint", "parked": "park-checkpoint",
                      "active": "current-dom"}.get(kind, "unverified")
            row.update(kind=kind, session=v.get("session"), revision=v["revision"], generation=v.get("generation"),
                       state_source=source,
                       selection=(v.get("state") or {}).get("selection"),
                       focused=(v.get("state") or {}).get("focused"), **flags)
        except Exception as error:
            row.update(kind="unavailable", error=str(error) or type(error).__name__)
        finally:
            row.update(observed=time.monotonic(), wall_finish=time.time())
            if anchor is not None:
                row["seconds_after_cli_end"] = row["observed"] - anchor
            if phase in observed_states:
                observed_states[phase][actor] = row
            record("residency", row)
        return row

    def cli_status(command, deadline, row):
        process = spawn_status(command, deadline)
        if "probe_cpu_status" in row:
            row["probe_cpu_status"] = "unavailable"
        try:
            stdout, stderr = communicate_owned(process, deadline)
        except subprocess.TimeoutExpired:
            if "probe_cpu_status" in row:
                row["probe_cpu_status"] = "unavailable-killed"
            raise RuntimeError("status timed out inside its observation window") from None
        cost = re.search(r"^probe_cpu=([\d.]+),([\d.]+)$", stderr, re.M)
        if cost:
            row.update(probe_cpu_status="measured", probe_user_cpu=float(cost[1]), probe_system_cpu=float(cost[2]))
        if process.returncode:
            raise RuntimeError(f"live status exited {process.returncode}: {stderr or stdout}")
        return json.loads(stdout)["versions"]

    def missing_state(actor, phase, error):
        return {"actor": actor, "phase": phase, "kind": "unavailable", "error": error}

    def observe_cohort(pool, actors):
        deadline = time.monotonic() + 135
        while True:
            cohort = list(pool.map(lambda actor: observe(actor, "pre-barrier-sample"), actors))
            kinds = {row["kind"] for row in cohort}
            invalid = {row["actor"]: state_findings(row, states[row["actor"]]["rev"]) for row in cohort}
            invalid = {actor: findings for actor, findings in invalid.items() if findings}
            if invalid:
                raise RuntimeError(f"pre-barrier state verification failed: {invalid}")
            if residency == "mixed" or kinds == {residency}:
                age = time.monotonic() - first_start
                if residency == "frozen" and age + 90 >= frozen_park_seconds:
                    raise RuntimeError(f"frozen cohort has less than 90 seconds before earliest possible park: age={age:.1f}")
                record("residency", {"phase": "barrier-input", "mode": residency, "states": cohort,
                                     "seconds_since_first_start": age})
                return {row["actor"]: row for row in cohort}
            if residency == "active" or time.monotonic() >= deadline:
                raise RuntimeError(f"cohort {residency} not established: {sorted(kinds)}")
            time.sleep(4)

    def change(actor, phase, invalid=False):
        state = states[actor]
        label = labels(actor, phase) if labels else f"Actor {actor:02} Round {phase:02}"
        if invalid:
            state["edit"].write_text(state["text"] + "\nexport const invalidLoadProof = (\n")
            value = call(actor, "update", code=1)
            assert value["status"] == "edit-rejected" and value["revision"] == state["rev"]
            assert value["delta"] == state["delta"] and value["last_good_frame"] == state["last"]
            assert "after" not in value
            return
        state["edit"].write_text(state["text"].replace(ANCHOR, f'title="{label}"'))
        value = call(actor, "update", phase="barrier" if phase == 3 else "paced")
        assert value["status"] == "ready" and value["revision"] == state["rev"] + 1
        assert value["delta"] and value["delta"] != state["delta"] and value["after"] != state["last"]
        frame(actor, value, label, f"round-{phase}")
        state.update(rev=value["revision"], delta=value["delta"], last=value["after"])

    def assert_host(count):
        nonlocal host_id
        status = host()
        record("host", status)
        record_engine(f"versions-{count}", initial_engine)
        host_id = host_id or status["host"]
        assert status["host"] == host_id and status["leases"] == count and status["versions"] == count
        assert status["memory"]["pssKiB"] < 25 * 1024**2

    def status(actor):
        value = call(actor, "status")
        assert value["status"] == "ready" and value["revision"] == states[actor]["rev"]
        assert not value["request"]

    def finish(actor):
        try:
            key = attempted[actor]
            checked_store(key, fresh=False)
            client = LAB / "integration/clients" / key.removeprefix("work-")
            if client.resolve() != client:
                raise RuntimeError("refusing cleanup through a redirected private path")
            value = call(actor, "close", "--clean", cleanup=True)
            assert value["status"] == "cleaned" and not value["kept"]
        except Exception as error:
            errors.append(f"cleanup actor {actor}: {error}")

    def interrupt(_signum, _frame):
        pressure.set()

    signal.signal(signal.SIGTERM, interrupt)
    signal.signal(signal.SIGINT, interrupt)
    watcher = threading.Thread(target=monitor)
    watcher.start()
    try:
        with ThreadPoolExecutor(WORKERS) as pool:
            low = 0
            for high in (*[count for count in (1, 5, 10, 20, 30, 40) if count < COUNT], COUNT):
                list(pool.map(start, range(low + 1, high + 1)))
                assert_host(high)
                low = high
                time.sleep(5)
            actors = list(range(1, COUNT + 1))
            stage = "paced"
            for actor in actors:
                change(actor, 1)
                time.sleep(0.4)
            change(1, 2, invalid=True)
            stage = "idle"
            record("host", {"phase": "idle-start", **host()})
            if residency != "active":
                time.sleep(65 if residency == "parked" else 20 if residency == "frozen" else 50)
            if residency:
                barrier_input = observe_cohort(pool, actors)
            record("host", {"phase": "idle-end", **host()})
        def release_barrier():
            nonlocal release
            if sys.platform == "linux":
                current = sample()
                record("resources", {"phase": "barrier-before-release", **current})
                if not guard(current, baseline):
                    raise RuntimeError("resource guard refused the pre-barrier sample")
            release = time.monotonic()
            if residency == "frozen" and release - first_start + 90 >= frozen_park_seconds:
                raise RuntimeError("insufficient frozen park margin at barrier release")
            record("barrier", {"event": "release", "at": release})

        release = time.monotonic()
        gate = threading.Barrier(COUNT, action=release_barrier) if barrier_workers == COUNT else None
        if gate is None:
            release_barrier()

        def barrier(actor):
            if gate:
                gate.wait(timeout=30)
            record("barrier", {"event": "admit", "actor": actor, "at": time.monotonic()})
            try:
                change(actor, 3)
            except Exception as error:
                record("barrier", {"event": "result", "actor": actor, "at": time.monotonic(), "error": str(error)})
                return str(error)
            barrier_success.add(actor)
            record("barrier", {"event": "result", "actor": actor, "at": time.monotonic()})

        stage = "wave"
        record("host", {"phase": "wave-start", **host()})
        if early_enabled:
            early = EarlyStatus(lambda actor, exited, deadline: observe(actor, "eight-second", anchor=exited,
                                                                         deadline=deadline), pressure)
        with ThreadPoolExecutor(barrier_workers) as pool:
            errors.extend(error for error in pool.map(barrier, actors) if error)
        try:
            if sys.platform == "linux":
                current = sample()
                record("resources", {"phase": "barrier-after-return", **current})
                if not guard(current, baseline):
                    raise RuntimeError("resource guard refused the post-barrier sample")
            record("host", {"phase": "wave-end", **host()})
        except Exception as error:
            pressure.set()
            errors.append(f"post-barrier resource check: {error}")
        stage = "verify"
        if residency:
            if early:
                early_results = early.join()
                early = None
            for phase in post_phases:
                if phase == "after-quiet-pause":
                    record("residency", {"phase": "quiet-pause-start", "at": time.monotonic(), "seconds": 20})
                    interrupted = pressure.wait(20)
                else:
                    interrupted = False
                if phase == "eight-second":
                    observations = []
                    for actor in actors:
                        result = early_results.get(actor)
                        if not early_enabled:
                            result = {"actor": actor, "phase": phase, "kind": "disabled"}
                        elif actor in barrier_timeouts:
                            result = missing_state(actor, phase, "update CLI timed out")
                        elif not result or "kind" not in result:
                            result = missing_state(actor, phase, (result or {}).get("error", "CLI exit not observed"))
                        observations.append(result)
                elif interrupted:
                    observations = [missing_state(actor, phase, "quiet pause interrupted by guard") for actor in actors]
                else:
                    with ThreadPoolExecutor(WORKERS) as pool:
                        observations = list(pool.map(lambda actor: observe(actor, phase), actors))
                assessed = []
                for row in observations:
                    actor = row["actor"]
                    if row["kind"] == "disabled":
                        assessed.append({**row, "checked": "disabled"})
                        continue
                    revision = barrier_receipts.get(actor, {}).get("revision", states[actor]["rev"])
                    before = barrier_input[actor]
                    findings = state_findings(row, revision)
                    if phase == "eight-second" and row.get("state_source") not in ("current-dom", None):
                        findings.append("no current DOM observation before freeze")
                    if phase == "eight-second" and row.get("state_source") == "current-dom" \
                            and row["seconds_after_cli_end"] > 10:
                        findings.append("eight-second status completed outside its observation window")
                    if actor in barrier_success and phase == "post-wave":
                        if residency in ("active", "frozen") and row.get("generation") != before["generation"]:
                            findings.append("browser generation changed")
                        elif residency == "parked" and (before["generation"] or not row.get("generation")):
                            findings.append("parked page did not reopen with a browser generation")
                    checked = "failed" if findings else "current" if row["state_source"] == "current-dom" else "checkpoint-only"
                    assessed.append({**row, "expected_revision": revision, "findings": findings, "checked": checked,
                                     "update_outcome": "timeout" if actor in barrier_timeouts else
                                     "exited" if actor in barrier_returns else "no-exit"})
                    if findings:
                        errors.append(f"{phase} actor {actor}: {', '.join(findings)}")
                    elif actor in barrier_success and phase == "post-wave":
                        verified_phase = {"active": "active-verified", "frozen": "thaw-in-place",
                                          "parked": "parked-verified", "mixed": "mixed-verified"}[residency]
                        record("residency", {"phase": verified_phase, "actor": actor, "before": before["kind"],
                                             "after": row["kind"], "generation": row["generation"]})
                post_checks[phase] = assessed
                record("residency", {"phase": phase + "-complete", "count": len(assessed),
                                     "window_start": min((row["started"] for row in assessed if "started" in row), default=None),
                                     "window_end": max((row["observed"] for row in assessed if "observed" in row), default=None)})
        if smoke_retry and not errors:
            actor = 1
            state = states[actor]
            identity = attempted[actor].removeprefix("work-")
            active = LAB / "integration/clients" / identity / "active.json"
            stale = json.loads(active.read_bytes())
            requests = Path(state["run"]) / "adapters/live/requests"
            receipts = lambda: {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in requests.glob("*.json")}
            before = receipts()
            # Model a stale local checkpoint after the server committed; keep the draft unchanged.
            stale["revision"] -= 1
            stale["delta"] = None
            from compose import atomic_write, encoded

            atomic_write(active, encoded(stale))
            retried = call(actor, "update", phase="lost-client-reply-retry")
            assert retried["revision"] == state["rev"] and retried["delta"] == state["delta"]
            assert receipts() == before, "retry published another durable receipt"
            frame(actor, retried, labels(actor, 3) if labels else f"Actor {actor:02} Round 03", "retry")
            record("residency", {"phase": "stale-client-retry", "actor": actor, "revision": retried["revision"],
                                 "delta": retried["delta"], "durable_receipts_unchanged": True})
        for phase in (1, 3):
            assert len({row["sha256"] for row in pngs if row["file"].endswith(f"-round-{phase}.png")}) == COUNT
        with ThreadPoolExecutor(WORKERS) as pool:
            list(pool.map(status, actors))
            assert_host(COUNT)
    except Exception as error:
        errors.append(str(error))
        record("errors", {"phase": "load", "error": str(error)})
        try:
            record_engine("refusal", initial_engine)
        except Exception as identity_error:
            errors.append(str(identity_error))
    finally:
        if early:
            early_results = early.join()
        for phase in post_phases:
            if phase not in post_checks:
                if phase == "eight-second":
                    for actor, row in early_results.items():
                        if "error" in row:
                            observed_states[phase].setdefault(actor, missing_state(actor, phase, row["error"]))
                post_checks[phase] = complete_phase(
                    phase, COUNT, observed_states[phase],
                    lambda actor: "update CLI timed out" if actor in barrier_timeouts else "run left before observation")
        probe_costs = [r for r in post_checks.get("eight-second", []) if "probe_user_cpu" in r]
        stop.set()
        watcher.join()
        # Limit cleanup separately and never stop the shared host itself.
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(finish, sorted(attempted)))
        keys = list(attempted.values())
        workspace_root = f"Path({str(target_root() / 'integration/workspaces')!r})"
        audit = f"""
import json
from pathlib import Path
root = {workspace_root}
print(json.dumps({{key: [n for n in ('runs','plans','overlays','candidates','authors','blobs')
    if (root/key/n).is_dir() and any((root/key/n).iterdir())] +
    [n for n in ('work.json','launching.json','pending-edit.json') if (root/key/n).exists()]
    for key in {keys!r}}}))
"""
        leftovers = {}
        scopes = []
        try:
            leftovers = json.loads(remote("python3 -c " + shlex.quote(audit), text=True))
            scopes = [key for key in keys if work_scope(LAB, key).exists()]
            assert not scopes and not any(leftovers.values()), "run-owned work artifacts remain"
            after = host()
            record("host", after)
            assert after["leases"] == 0 and after["versions"] == 0, "live host still has active versions"
            check()
        except Exception as error:
            errors.append(str(error))
        try:
            record_engine("final", initial_engine)
        except Exception as error:
            errors.append(str(error))
        if frame_check and pngs:
            try:
                verified_frames = frame_check(frames, pngs)
            except Exception as error:
                errors.append(f"pixel verification: {error}")
        rows, overlap = read_barrier(root / "barrier.jsonl")
        if barrier_workers == COUNT and not errors and overlap["peak_cli"] != COUNT:
            errors.append(f"50-way barrier only overlapped {overlap['peak_cli']} live CLI calls")
        if frame_check and len(verified_frames) != len(pngs):
            errors.append(f"independent PNG check verified {len(verified_frames)} of {len(pngs)} marked frames")
        result = {"residency_mode": residency, "barrier": rows, "barrier_overlap": overlap,
                  "barrier_png": summarize_barrier_png(rows, pngs, verified_frames),
                  "post_state": post_checks, "early_probe_enabled": early_enabled,
                  "bound_probe_thread_cpu_seconds": sum(
                      row.get("probe_thread_cpu_seconds", 0) for row in post_checks.get("eight-second", [])),
                  "early_probe_cpu": {"measured": len(probe_costs),
                                      "unavailable_killed": sum(
                                          row.get("probe_cpu_status") == "unavailable-killed"
                                          for row in post_checks.get("eight-second", [])),
                                      "user_seconds": sum(v["probe_user_cpu"] for v in probe_costs),
                                      "system_seconds": sum(v["probe_system_cpu"] for v in probe_costs)},
                  "frames": pngs, "errors": errors, "leftovers": leftovers, "local_scopes": scopes}
        (root / "result.json").write_text(json.dumps(result, indent=2) + "\n")
    if errors:
        raise SystemExit(f"run did not pass; see {root / 'result.json'}")


def state_findings(row, expected_revision):
    if row["kind"] == "unavailable":
        return [row["error"]]
    findings = []
    if row["revision"] != expected_revision:
        findings.append(f"revision {row['revision']} differs from {expected_revision}")
    if row["kind"] in ("cold", "quarantined"):
        findings.append(f"version is {row['kind']}")
    if row["kind"] == "active" and not row["generation"]:
        findings.append("active version has no generation")
    if row["selection"] != [3, 12, "backward"]:
        findings.append(f"selection differs: {row['selection']}")
    if row["kind"] == "active" and row["focused"] is not True:
        findings.append("active field lost focus")
    return findings


def read_barrier(path):
    release = None
    actors = {}
    if path.exists():
        for line in path.read_text().splitlines():
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue  # A killed process may leave one incomplete line.
            if row["event"] == "release":
                release = row["at"]
            else:
                actors.setdefault(row["actor"], {})[row["event"]] = row
    events = sorted(
        (row[k]["at"], change)
        for row in actors.values() for k, change in (("spawn", 1), ("exit", -1)) if k in row
    )
    active, peak = 0, 0
    seconds = {}
    for i, (at, delta) in enumerate(events):
        active += delta
        peak = max(peak, active)
        if i + 1 < len(events):
            seconds[active] = seconds.get(active, 0) + events[i + 1][0] - at
    rows = []
    if release is not None:
        for actor in range(1, COUNT + 1):
            actors.setdefault(actor, {})
    for actor, events_by_kind in sorted(actors.items()):
        record = {"actor": actor, "events": events_by_kind}
        for event, key in (("admit", "queued_seconds"), ("spawn", "spawn_delay_seconds"),
                           ("exit", "cli_completed_seconds"), ("result", "completed_seconds")):
            if release is not None and event in events_by_kind:
                record[key] = events_by_kind[event]["at"] - release
        rows.append(record)
    return rows, {"peak_cli": peak if events else None, "seconds_by_cli_count": seconds,
                  "unfinished_cli": active, "complete": bool(events) and active == 0}


def summarize_barrier_png(rows, pngs, verified):
    by_actor = {row["actor"]: row for row in pngs if row["file"].endswith("-round-3.png")}
    checked = {(row["file"], row["label"], row["sha256"]) for row in verified}
    summary = {"verified": [], "failed": [], "unfinished": [], "unverified": []}
    for row in rows:
        actor = row["actor"]
        events = row["events"]
        outcome = events.get("result")
        exit_event = events.get("exit")
        frame = by_actor.get(actor)
        if (outcome and outcome.get("error")) or (exit_event and exit_event["code"] != 0):
            summary["failed"].append({"actor": actor, "error": (outcome or {}).get("error"),
                                      "exit": (exit_event or {}).get("code")})
        elif not outcome or not exit_event:
            summary["unfinished"].append(actor)
        elif (frame and "completed_seconds" in row
              and (frame["file"], frame["label"], frame["sha256"]) in checked):
            summary["verified"].append({**frame, "seconds_to_correct_png": row["completed_seconds"]})
        else:
            summary["unverified"].append(actor)
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--approved-window", action="store_true")
    parser.add_argument("--recover-barrier", type=Path)
    parser.add_argument("output", nargs="?", type=Path)
    args = parser.parse_args()
    if args.recover_barrier:
        rows, overlap = read_barrier(args.recover_barrier / "barrier.jsonl")
        files = args.recover_barrier / "frames.jsonl"
        frames = []
        if files.exists():
            for line in files.read_text().splitlines():
                try:
                    frames.append(json.loads(line))
                except json.JSONDecodeError:
                    continue
        checks = args.recover_barrier / "verified-pixels.json"
        verified = json.loads(checks.read_text()).get("verified", []) if checks.exists() else []
        print(json.dumps({"barrier": rows, "barrier_overlap": overlap,
                          "barrier_png": summarize_barrier_png(rows, frames, verified)}, indent=2))
    elif args.approved_window:
        if not __debug__ or sys.platform != "darwin":
            parser.error("use a Mac client with Python assertions enabled or the dedicated BB runner")
        if not args.output or not re.fullmatch(r"work-50-[a-z0-9-]{8,}", args.output.name):
            parser.error("choose a fresh evidence directory named work-50-<unique-token>")
        with remote_scope():
            run(args.output.absolute())
    else:
        if sys.platform != "darwin":
            parser.error("use the dedicated BB runner on Linux")
        with remote_scope():
            print(json.dumps({"resources": sample(), "host": host(), "engine": engine(), "actors": COUNT,
                              "max_concurrent_cli": WORKERS, "load_started": False}, indent=2))
