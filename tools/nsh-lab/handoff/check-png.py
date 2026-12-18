"""Exercise local full-frame byte verification and preserve the remote path."""

import base64
import json
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch

sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "integration"))
import work
import frame_delta


with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    reference = (Path(sys.argv[1]).read_bytes() if len(sys.argv) > 1 else
                 frame_delta.encode(3, 1, bytes(range(9))))
    image = base64.b64encode(reference).decode()
    frame = {"image": image}
    with patch.object(frame_delta, "create", side_effect=AssertionError("local frame used rectangle")):
        work.compact_frame({"frame": frame}, {"local_full_frame": True, "base_frame": "previous.png"})
    assert frame["full_sha"] == work.digest(reference)
    target = Path(work.download_image(dict(frame), root, "correct.png", require_sha=True))
    assert target.read_bytes() == reference
    for value in ({"image": image}, {"image": image, "full_sha": "0" * 64}):
        try:
            work.download_image(value, root, "reject.png", require_sha=True)
        except work.LabError:
            assert not (root / "reject.png").exists()
        else:
            raise AssertionError("bad or absent hash was accepted")
    with patch.object(work, "frame_file", return_value=target), patch.object(
            frame_delta, "create", return_value={"box": [0, 0, 3, 1]}) as create:
        remote = {"image": image, "path": str(root / "frame.png")}
        work.compact_frame({"frame": remote}, {"base_frame": "v1-r1-123.png"})
        create.assert_called_once_with(reference, reference)
        assert "rectangle" in remote and "image" not in remote
print(json.dumps({"local_full_exact": True, "no_rectangle_calls_local": True,
                  "missing_or_wrong_hash_refused": True, "remote_rectangle_unchanged": True}))
