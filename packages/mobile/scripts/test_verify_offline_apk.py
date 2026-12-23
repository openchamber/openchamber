import hashlib
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

from verify_offline_apk import ARCHIVE_ENTRY, EXPECTED, MANIFEST_ENTRY, verify_apk


class VerifyOfflineApkTests(unittest.TestCase):
    def create_apk(self, path: Path, archive: bytes, *, sha256: str | None = None, size: int | None = None):
        digest = sha256 if sha256 is not None else hashlib.sha256(archive).hexdigest()
        archive_size = size if size is not None else len(archive)
        properties = dict(EXPECTED)
        properties.update({
            "archive_sha256": digest,
            "archive_size_bytes": str(archive_size),
            "expanded_size_bytes": "1048576",
        })
        manifest = "".join(f"{key}={value}\n" for key, value in properties.items()).encode()
        with zipfile.ZipFile(path, "w") as apk:
            apk.writestr(MANIFEST_ENTRY, manifest)
            apk.writestr(ARCHIVE_ENTRY, archive, compress_type=zipfile.ZIP_STORED)

    def test_accepts_matching_stored_runtime_asset(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "valid.apk"
            payload = b"\x1f\x8b" + b"runtime-data" * 32
            self.create_apk(apk, payload)
            result = verify_apk(apk)
            self.assertEqual(len(payload), result["archive_size_bytes"])
            self.assertEqual(hashlib.sha256(payload).hexdigest(), result["archive_sha256"])

    def test_rejects_runtime_asset_with_wrong_checksum(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "wrong-hash.apk"
            self.create_apk(apk, b"\x1f\x8b" + b"payload", sha256="0" * 64)
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                verify_apk(apk)

    def test_rejects_compressed_asset(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "compressed.apk"
            payload = b"\x1f\x8b" + b"payload" * 8
            digest = hashlib.sha256(payload).hexdigest()
            properties = dict(EXPECTED)
            properties.update({
                "archive_sha256": digest,
                "archive_size_bytes": str(len(payload)),
                "expanded_size_bytes": "1024",
            })
            manifest = "".join(f"{key}={value}\n" for key, value in properties.items()).encode()
            with zipfile.ZipFile(apk, "w") as archive:
                archive.writestr(MANIFEST_ENTRY, manifest)
                archive.writestr(ARCHIVE_ENTRY, payload, compress_type=zipfile.ZIP_DEFLATED)
            with self.assertRaisesRegex(ValueError, "stored without"):
                verify_apk(apk)

    def test_hyphenated_cli_entry_point_imports_the_verifier_module(self):
        with tempfile.TemporaryDirectory() as directory:
            apk = Path(directory) / "valid-cli.apk"
            self.create_apk(apk, b"\\x1f\\x8b" + b"runtime-data" * 8)
            cli = Path(__file__).with_name("verify-offline-apk.py")
            result = subprocess.run(
                [sys.executable, str(cli), str(apk)],
                check=False,
                capture_output=True,
                text=True,
            )
            self.assertEqual(0, result.returncode, msg=result.stderr)
            self.assertIn("APK offline runtime verification passed:", result.stdout)


if __name__ == "__main__":
    unittest.main()
