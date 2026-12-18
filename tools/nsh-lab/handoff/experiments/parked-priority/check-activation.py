"""Check trace rejection without any browser or BB resources."""
from copy import deepcopy
from phases import verify_activation

start = 100


def event(name, ms, session="first", command="edit", **fields):
    return dict(event=name, ns=start*10**9+ms*10**6, session=session, command=command, **fields)


deadline = event("deadline", 12003)["ns"]
events = [
    event("request", 1, parked=True, revision=1),
    event("activation", 2, wave="control", releaseNs=start*10**9, arm="warm-first-12"),
    event("priority", 3, deadline=deadline),
    event("admitted", 4, warm=True),
    event("queue", 5, "next"),
    event("follower-wait", 6, "next"),
    event("checked", 7, command="shot", revision=2, verified=True),
    event("release", 8, command="shot", reason="verifiedPNG", deadline=deadline),
    event("reply", 9, command="shot", revision=2, ok=True),
    event("follower-released", 10, "next"),
    event("admitted", 11, "next"),
]
verify_activation(events, start, "warm-first-12", "control")
for name, inject in (
    ("foreign admission before release", lambda rows: rows.append(event("admitted", 7, "third"))),
    ("release precedes checked PNG", lambda rows: rows[6].update(ns=event("checked", 9)["ns"])),
    ("premature deadline", lambda rows: rows[7].update(reason="deadline")),
    ("wrong barrier marker", lambda rows: rows[1].update(wave="foreign")),
):
    rows = deepcopy(events)
    inject(rows)
    try:
        verify_activation(rows, start, "warm-first-12", "control")
    except AssertionError:
        print(f"{name}: refused")
    else:
        raise AssertionError(f"{name}: accepted")
