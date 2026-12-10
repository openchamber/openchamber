import collections
import json
from pathlib import Path
import re
import sys

path = Path(sys.argv[1])
events = json.loads(path.read_text())["traceEvents"]
start, end = (next(event["ts"] for event in events if event["name"] == marker)
              for marker in ("OpenChamberScrollStart", "OpenChamberScrollEnd"))
counts = collections.Counter()
processes = {}
damage = collections.Counter()
for event in events:
    if event["name"] == "process_name":
        processes[event["pid"]] = event["args"]["name"]
    if not start <= event.get("ts", -1) <= end or event.get("ph") not in ("X", "I", "i", "B"):
        continue
    name = event["name"]
    if re.search(r"Frame|Layeriz|Tile|Raster|Swap|Paint|Commit|Damage|Present", name, re.I):
        counts[(event["pid"], name)] += 1
    if "damage_rect" in event.get("args", {}):
        damage[str(event["args"]["damage_rect"])] += 1

print(f"Scroll interval {(end - start) / 1_000_000:.3f} s")
for (pid, name), count in counts.most_common():
    if count >= 5:
        print(f"{count:6} {processes.get(pid, pid)!s:24} {name}")
print("damage rects", dict(damage.most_common(12)))
