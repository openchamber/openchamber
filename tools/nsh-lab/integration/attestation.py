"""Sign completed proof VM receipts and verify them on bb."""

from pathlib import Path
import subprocess
import tempfile

from compose import LabError, encoded
from machine import config_path


NAMESPACE = "openchamber-nsh-lab-probe"
REMOTE = {"gallery", "replay"}


def sign(area, receipt):
    if area not in REMOTE:
        raise LabError("only proof VMs sign remote receipts")
    key = config_path().parent / "probe-identity" / "ed25519"
    if key.is_symlink() or not key.is_file() or key.stat().st_mode & 0o077:
        raise LabError(f"{area} proof signing key is unavailable")
    result = subprocess.run(["ssh-keygen", "-Y", "sign", "-q", "-f", str(key), "-n", NAMESPACE],
                            input=encoded(receipt), capture_output=True, timeout=15)
    if result.returncode:
        raise LabError(f"{area} could not sign the completed proof receipt")
    return {"receipt": receipt, "signature": result.stdout.decode("ascii")}


def verify(area, envelope):
    if area not in REMOTE or not isinstance(envelope, dict):
        raise LabError("expected a signed proof VM receipt")
    allowed = config_path().parent / "trusted-probes" / f"{area}.signers"
    if allowed.is_symlink() or not allowed.is_file() or allowed.stat().st_mode & 0o022:
        raise LabError(f"the {area} proof signing identity is unavailable")
    payload = envelope["receipt"]
    signature = envelope["signature"].encode("ascii")
    if not signature.startswith(b"-----BEGIN SSH SIGNATURE-----\n") or len(signature) > 4096:
        raise LabError(f"invalid {area} proof receipt signature")
    with tempfile.NamedTemporaryFile() as stream:
        stream.write(signature)
        stream.flush()
        result = subprocess.run(["ssh-keygen", "-Y", "verify", "-q", "-f", str(allowed), "-I", area,
                                 "-n", NAMESPACE, "-s", stream.name],
                                input=encoded(payload), capture_output=True, timeout=15)
    if result.returncode:
        raise LabError(f"the {area} result did not come from its proof VM")
    return payload
