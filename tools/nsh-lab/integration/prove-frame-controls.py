"""Check exact frame dimensions, bounds, and an incapable Mac client."""

import base64
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
from unittest.mock import patch
import contextlib

import frame_delta
import front
import work


def denied(operation, message):
    try:
        operation()
    except ValueError as error:
        assert message in str(error)
    else:
        raise AssertionError("invalid rectangle accepted")


def main():
    width, height = 1360, 850
    rgb = bytes((31, 12, 46)) * width * height
    target = rgb[:390] + bytes((255, 255, 255)) + rgb[393:]
    previous = frame_delta.encode(width, height, rgb)
    next_png = frame_delta.encode(width, height, target)
    swapped = frame_delta.encode(height, width, rgb)
    assert frame_delta.decode(swapped)[2] == frame_delta.decode(previous)[2]
    rectangle = frame_delta.create(previous, next_png)
    assert frame_delta.decode(frame_delta.restore(previous, rectangle)) == (width, height, target)
    denied(lambda: frame_delta.restore(swapped, rectangle), "dimensions changed")
    denied(lambda: frame_delta.restore(swapped, {**rectangle, "width": height, "height": width}), "base pixels changed")
    denied(lambda: frame_delta.restore(previous, {**rectangle, "box": [0, 0, width*3+1, height]}), "invalid rectangle")

    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        scope, _ = work.private_directory(root)
        generation = "f" * 32
        draft = scope / generation
        draft.mkdir()
        edit = draft / "source.tsx"
        edit.write_text("private source")
        (scope / "active.json").write_text(json.dumps({"generation": generation, "edit": str(edit),
                                                       "frame_reference": "v1-r0-1.png"}))
        args = SimpleNamespace(dir=root, command="update", reload=False)
        payload = {"status": "ready", "generation": generation, "revision": 1, "delta": "proof",
                   "frame": {"path": "v1-r1-2.png", "image": base64.b64encode(next_png).decode("ascii")}}

        def rpc(command, *, input, **kwargs):
            assert command == ["work-update"]
            request = json.loads(input)
            assert "base_frame" not in request
            return SimpleNamespace(returncode=0, stdout=json.dumps(payload).encode())

        with patch.object(frame_delta, "png", side_effect=OSError("libpng unavailable")), \
                patch.object(front, "in_bb", return_value=False), \
                patch.object(front, "bb_command", return_value=["work-update"]) as routed, \
                patch.object(work.subprocess, "run", side_effect=rpc) as ssh, \
                contextlib.redirect_stdout(io.StringIO()) as output:
            assert work.client(args) == 0
        assert routed.call_count == ssh.call_count == 1
        result = json.loads(output.getvalue())
        assert result["mac_profile"]["frame"] == "full" and Path(result["after"]).read_bytes() == next_png
    print(json.dumps({"identity_includes_dimensions": True, "out_of_bounds_rejected": True,
                      "missing_libpng_full_png_rpcs": 1}, indent=2))


if __name__ == "__main__":
    main()
