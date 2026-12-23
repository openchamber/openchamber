#!/usr/bin/env python3
"""Verify the complete offline runtime embedded in a built Android APK."""

from __future__ import annotations

import hashlib
import re
import sys
import zipfile
from pathlib import Path

MANIFEST_ENTRY = "assets/offline-runtime/runtime-manifest.properties"
ARCHIVE_ENTRY = "assets/offline-runtime/openchamber-ubuntu-24.04.5-arm64.ocbundle"
EXPECTED = {
    "schema_version": "1",
    "ubuntu_version": "24.04.5",
    "node_version": "26.15.1",
    "bun_version": "1.4.5",
    "openchamber_version": "2.11.0",
    "runtime_revision": "4",
    "health_route_overlay": "1",
}


def parse_properties(data: bytes) -> dict[str, str]:
    properties: dict[str, str] = {}
    for raw_line in data.decode("utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith(("#", "!")):
            continue
        if "=" not in line:
            raise ValueError(f"Invalid runtime manifest line: {line!r}")
        key, value = line.split("=", 1)
        properties[key.strip()] = value.strip()
    return properties


def verify_apk(apk_path: Path) -> dict[str, int | str]:
    if not apk_path.is_file():
        raise FileNotFoundError(f"APK does not exist: {apk_path}")

    with zipfile.ZipFile(apk_path) as apk:
        try:
            manifest_info = apk.getinfo(MANIFEST_ENTRY)
            archive_info = apk.getinfo(ARCHIVE_ENTRY)
        except KeyError as missing:
            raise ValueError(f"APK is missing required offline runtime asset: {missing}") from missing

        manifest = parse_properties(apk.read(manifest_info))
        for key, expected in EXPECTED.items():
            if manifest.get(key) != expected:
                raise ValueError(
                    f"Runtime manifest {key} mismatch: "
                    f"expected {expected!r}, got {manifest.get(key)!r}"
                )

        expected_size = int(manifest.get("archive_size_bytes", "0"))
        expanded_size = int(manifest.get("expanded_size_bytes", "0"))
        expected_sha256 = manifest.get("archive_sha256", "")
        if expected_size <= 0 or expanded_size <= 0:
            raise ValueError("Runtime manifest contains invalid archive size metadata")
        if not re.fullmatch(r"[0-9a-f]{64}", expected_sha256):
            raise ValueError("Runtime manifest contains an invalid archive SHA-256")
        if archive_info.file_size != expected_size:
            raise ValueError(
                f"Embedded archive size mismatch: manifest={expected_size}, APK={archive_info.file_size}"
            )
        if archive_info.compress_type != zipfile.ZIP_STORED:
            raise ValueError("Embedded .tar.gz asset must be stored without a second compression pass")

        digest = hashlib.sha256()
        total_size = 0
        with apk.open(archive_info) as archive:
            magic = archive.read(2)
            if magic != b"\x1f\x8b":
                raise ValueError("Embedded runtime archive is not a gzip stream")
            digest.update(magic)
            total_size += len(magic)
            while True:
                chunk = archive.read(1024 * 1024)
                if not chunk:
                    break
                digest.update(chunk)
                total_size += len(chunk)

        actual_sha256 = digest.hexdigest()
        if total_size != expected_size:
            raise ValueError(f"Embedded archive stream size mismatch: expected={expected_size}, actual={total_size}")
        if actual_sha256 != expected_sha256:
            raise ValueError(
                f"Embedded archive SHA-256 mismatch: expected={expected_sha256}, actual={actual_sha256}"
            )

    return {
        "archive_size_bytes": total_size,
        "expanded_size_bytes": expanded_size,
        "archive_sha256": actual_sha256,
    }


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: verify-offline-apk.py <app-debug.apk>", file=sys.stderr)
        return 2
    result = verify_apk(Path(sys.argv[1]))
    print("APK offline runtime verification passed:")
    for key, value in result.items():
        print(f"  {key}={value}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
