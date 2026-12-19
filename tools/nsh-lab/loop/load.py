"""On BB: python3 -B kit/load.py 30. Time independent edits through the worker up to the published bundle."""
from concurrent.futures import ThreadPoolExecutor
import io
import json
import os
from pathlib import Path
import statistics
import subprocess
import sys
import tarfile
import threading
import time

root = Path(__file__).resolve().parent.parent
count = int(sys.argv[1])
if len(sys.argv) == 2:
    group = str(os.getpid())
    sys.exit(subprocess.call(["systemd-run", "--user", "--quiet", "--collect", "--wait", "--pipe",
                              f"--slice=nshbuilds-load{group}.slice", sys.executable, "-B", str(Path(__file__).resolve()), str(count), group]))
group = sys.argv[2]
gate = threading.Barrier(count, timeout=90)
prefix = f"load-{group}-"
source = "packages/nsh/src/app/composer/live-forms.ts"
memory = Path(f"/sys/fs/cgroup/user.slice/user-{os.getuid()}.slice/user@{os.getuid()}.service/nshbuilds.slice/nshbuilds-load{group}.slice")
stop = threading.Event()
samples = []


def measure():
    while not stop.is_set():
        try:
            stats = dict(line.split() for line in (memory / "memory.stat").read_text().splitlines())
            samples.append((int(stats["anon"]), int((memory / "memory.peak").read_text())))
        except FileNotFoundError:
            pass
        stop.wait(.1)


def edit(i):
    name = prefix + str(i)

    def call(verb, data=b""):
        return subprocess.check_output([sys.executable, "-B", str(root / "kit/worker.py"), name, verb], input=data, timeout=140)

    try:
        state = json.loads(call("start"))
        text = subprocess.check_output(["git", "-C", root.parent / "nsh-land/repo", "show", f"{state['tip']}:{source}"])
        tag = f"composer-live-form-{name}".encode()
        content = text.replace(b'"composer-live-form"', b'"' + tag + b'"')
        assert text != content
        data = io.BytesIO()
        request = dict(before=state["tree"], after=name, gone=[], changes=[source], tip=state["tip"])
        with tarfile.open(fileobj=data, mode="w") as tar:
            for path, value in [("request.json", json.dumps(request).encode()), ("files/" + source, content), ("complete", name.encode())]:
                info = tarfile.TarInfo(path)
                info.size = len(value)
                tar.addfile(info, io.BytesIO(value))
        gate.wait()
        start = time.monotonic()
        call("bundle", data.getvalue())
        site = root / "work" / name / "site"
        generation = json.loads((site / "swarm-build.json").read_text())["version"]
        assert generation in (site / "index.html").read_text()
        assert any(tag in file.read_bytes() for file in (site / generation).glob("*.js"))
        return time.monotonic() - start
    finally:
        call("close")


watch = threading.Thread(target=measure)
watch.start()
try:
    with ThreadPoolExecutor(count) as pool:
        times = sorted(pool.map(edit, range(count)))
    print(json.dumps(dict(clients=count, median=statistics.median(times), p95=times[int(count * .95)], maximum=max(times),
                          peakAnonGiB=max(a for a, _ in samples) / 2**30, peakIncludingCacheGiB=max(b for _, b in samples) / 2**30)))
finally:
    stop.set()
    watch.join()
