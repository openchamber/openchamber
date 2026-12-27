"""Runs on the build server for `self-test`, in a folder of its own: python3 self_test.py [FILE...]."""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

LAB = Path(__file__).resolve().parent
# Each test in these has a home of its own and mostly waits.
APART = "queue_test.py", "build_test.py"
JOBS = 24  # Most of them wait for a clock and use no processor.


def main(asked):
    top, home = LAB.parents[1], Path.home()
    bun = shutil.which("bun") or next(str(path) for path in [home / ".bun/bin/bun", *home.glob("oc-workers/*/tools/bin/bun")] if path.exists())
    env = {**os.environ, "HOME": str(top / "tmp"), "TMPDIR": str(top / "tmp"), "PATH": f"{home}/oc-workers/nsh-proof/tools/usr/bin:{Path(bun).parent}:{os.environ['PATH']}",
           **{f"GIT_{who}_{what}": "t@t" for who in ("AUTHOR", "COMMITTER") for what in ("NAME", "EMAIL")}}
    files = [LAB / file for file in asked] or [*LAB.glob("loop/tests/test_*.py"), *LAB.glob("loop/tests/test_*.mjs"), *LAB.glob("land/*_test.py")]
    tasks = []
    for file in files:
        if file.name in APART:
            for part in re.split(r"^class ", file.read_text(), flags=re.M)[1:]:
                tasks += [["python3", "-W", "ignore", "-B", str(file), f"{part[:part.index('(')]}.{name}"] for name in re.findall(r"^    def (test_\w+)", part, re.M)]
        else:
            tasks.append(["node", "--test", str(file)] if file.suffix == ".mjs" else ["python3", "-W", "ignore", "-B", str(file)])

    def run(task):
        began = time.time()
        done = subprocess.run(task, cwd=LAB, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
        return time.time() - began, " ".join([Path(task[-2] if "." in task[-1] and "/" not in task[-1] else task[-1]).name, *([task[-1]] if "/" not in task[-1] else [])]), done
    began, bad, took, failed = time.time(), 0, [], []
    with ThreadPoolExecutor(JOBS) as pool:
        for seconds, name, done in pool.map(run, tasks):
            took.append((seconds, name))
            if done.returncode:
                failed.append((name, tasks[len(took) - 1], done))
    # Many wait for a clock or for who comes first, so what failed among 24 others runs once more alone. Both answers are printed.
    for name, task, done in failed:
        again = run(task)[2]
        bad += bool(again.returncode)
        print(f"{'FAILED twice' if again.returncode else 'FAILED among others, passed alone'} {name}\n{(again if again.returncode else done).stdout[-2500:]}", flush=True)
    print("Slowest: " + ", ".join(f"{name} {seconds:.0f} s" for seconds, name in sorted(took, reverse=True)[:5]))
    print(f"{f'{bad} of {len(tasks)} failed' if bad else 'lab tests pass'} in {time.time() - began:.0f} s")
    return bool(bad)


if __name__ == "__main__":
    try:
        code = main(sys.argv[1:])
    finally:
        if LAB.parents[2].name == "lab-room":  # Here, because the one who started it may be gone by now.
            shutil.rmtree(LAB.parents[1], ignore_errors=True)
    if not code and LAB.parents[2].name == "lab-room":
        LAB.parents[1].with_name(f"{LAB.parents[1].name}.passed").touch()
    sys.exit(code)
