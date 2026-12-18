"""Allowed paths for a native scene, independent of the lab CLI."""

import json
from pathlib import Path


def allowed_paths(scope, registry_path, manifest):
    """Return None for an unknown scope, otherwise the exact allowed source paths."""
    if not registry_path.is_file():
        return set() if scope.startswith("core-") or scope == "nsh-core-layout-and-mount" else None
    registry = json.loads(registry_path.read_bytes())
    if registry["schema"] != 1 or registry["area"] != "native":
        raise ValueError("unsupported native coverage registry")
    limits = registry["scopes"].get(scope)
    if limits is None:
        return set() if scope.startswith("core-") or scope == "nsh-core-layout-and-mount" else None
    prefix = "packages/nsh/patches/nsh/"
    whitelist = set(limits["paths"])
    required = limits["sha256"]
    if not whitelist <= required.keys():
        raise ValueError(f"native scope paths must have pinned hashes: {scope}")
    for path, hashes in required.items():
        if not path.startswith(prefix) or Path(path).name != path.removeprefix(prefix) or not hashes:
            raise ValueError(f"invalid native scope input: {path}")
        item = manifest.get(path)
        if not item or item[0] not in ("f", "x") or item[1] not in hashes:
            return set()
    return whitelist
