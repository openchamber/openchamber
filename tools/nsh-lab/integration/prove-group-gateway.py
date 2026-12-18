"""Check restart retirement and independent status validation without BB."""

import json
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from group_gateway import Follow
from group_views import Views


def fixture(views):
    run, candidate = "a"*32, "b"*64
    ticket = views.prepare("stable", run, candidate)
    assert views.forward_port("stable", run, candidate, "lease", lambda _: 63732) == 63732
    address = f"http://nsh-{ticket}.localhost:27000/?session=test"
    views.publish("stable", ticket, {"ready": True, "run": run, "candidate": candidate, "address": address,
                                    "socket": "/tmp/group.sock", "generation": "gen", "session": "test",
                                    "version": 1, "revision": 0, "upstream_port": 63732})
    return ticket, address, run, candidate


def main(root):
    views = Views(root)
    ticket, address, run, candidate = fixture(views)
    assert views.redirect("stable")[1]["Location"] == address
    with Follow(root, "test", 27000):
        # Simulate persisted state after a crash, before any new attach.
        assert views.redirect("stable")[0] == 503
        assert views.origin(ticket)[1]["upstream_port"] is None
        assert views.origin(ticket)[1]["forward_port"] == 63732
        assert views.forward_port("stable", run, candidate, "lease", lambda port: port) == 63732
        ticket, _, _, _ = fixture(views)
        assert views.resolve("stable") is not None
    assert views.resolve("stable") is None and views.origin(ticket)[1]["upstream_port"] is None

    valid = {"run": "/test/runs/" + run, "runId": run, "candidate": candidate,
             "explicit_origin": True, "lease": "new-lease"}
    invalid = [None, [], "wrong", {**valid, "lease": []}, {**valid, "candidate": {}},
               {**valid, "runId": "c"*32}, {**valid, "explicit_origin": False},
               {"run": valid["run"], "runId": run, "candidate": candidate,
                "ok": True, "ready": True, "version": 1, "revision": 0, "path": ["/"],
                "session": "test", "generation": "gen", "socket": "/tmp/live.sock"}]
    for bad in invalid:
        for bad_view, good_view in (("stable", "experimental"), ("experimental", "stable")):
            follow = Follow(root, "test", 27000)
            calls = []

            def attach(view, record):
                calls.append((view, record))
                follow.ended.set()

            response = {"live": {bad_view: bad, good_view: valid}}
            with patch.object(follow, "follow", side_effect=attach), \
                    patch("front.bb_command", return_value=["fixture"]), \
                    patch("group_gateway.subprocess.run", return_value=SimpleNamespace(stdout=json.dumps(response))):
                follow.run()
            assert calls == [(good_view, valid)]
    print(json.dumps({"restart_and_exit_unpublish": True, "reserved_port_retained": True,
                      "invalid_routes_isolated": len(invalid)*2}))


if __name__ == "__main__":
    with TemporaryDirectory() as directory:
        main(directory)
