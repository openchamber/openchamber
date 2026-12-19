"""Read the operator's machine map. SSH resolves aliases and credentials."""

import argparse
import json
import os
from pathlib import Path, PurePosixPath, PureWindowsPath
import re

ROLES = {"client", "bb", "gallery", "replay", "native", "windows", "capture", "servers"}
WINDOWS = {"msvc", "kits", "rustup", "gitBin", "vsDevCmd"}
PATHS = WINDOWS | {"root", "proof", "base", "stage", "nativeState", "gtkFrame", "gtkDependencies",
                   "workReference", "reactRef", "bundle", "chrome", "drive", "deps"}


class ConfigError(ValueError):
    pass


def windows_path(value):
    if not re.match(r"^[A-Za-z]:[/\\]", value):
        return False
    for part in re.split(r"[/\\]", value[3:]):
        if not part or part.endswith((" ", ".")) or re.search(r'[<>:"|?*]', part):
            return False
        device = part.split(".", 1)[0].rstrip(" ").upper()
        if re.fullmatch(r"CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[0-9¹²³]", device):
            return False
    return True


def config_path():
    path = Path(os.environ.get("NSH_LAB_CONFIG", Path.home() / ".config/nsh-lab/machine.json"))
    if not path.is_absolute():
        raise ConfigError("NSH_LAB_CONFIG must be an absolute path")
    if path.resolve().is_relative_to(Path(__file__).resolve().parents[1]):
        raise ConfigError("Keep the machine map outside the lab")
    return path


def ssh_options():
    """An `ssh_config` beside the machine map holds the workers' aliases without an edit of the user's own file."""
    path = config_path().parent / "ssh_config"
    return ["-F", str(path)] if path.is_file() else []


def _unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ConfigError("Duplicate machine map key")
        result[key] = value
    return result


def read_config():
    path = config_path()
    try:
        data = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_unique)
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise ConfigError(f"Cannot read {path}. See config/machine.example.json") from exc
    if not isinstance(data, dict) or not isinstance(data.get("machines"), dict):
        raise ConfigError("Expected a machines object")
    local = data.get("local")
    if not isinstance(local, str) or local not in data["machines"] or "local" in data["machines"]:
        raise ConfigError("Set local to a role defined in machines")
    for role, fields in data["machines"].items():
        if role not in ROLES or not isinstance(fields, dict):
            raise ConfigError("Invalid machine entry")
        for field, value in fields.items():
            if not isinstance(value, str) or not value.strip() or not value.isprintable():
                raise ConfigError(f"Expected a nonempty string for {role}.{field}")
            if field == "ssh" and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", value):
                raise ConfigError(f"Expected an SSH host alias for {role}")
            if field == "proofSha256" and not re.fullmatch(r"[0-9a-f]{64}", value):
                raise ConfigError(f"Expected a lowercase SHA-256 digest for {role}.proofSha256")
            if field in WINDOWS and role != "windows":
                raise ConfigError(f"Set {field} under windows only")
            if field in PATHS:
                target = PureWindowsPath(value) if role == "windows" else PurePosixPath(value)
                if (not target.is_absolute() or ".." in target.parts or not target.name
                        or role == "windows" and not windows_path(value)):
                    raise ConfigError(f"Expected an absolute directory for {role}.{field}")
    return data


def setting(role, field):
    config = read_config()
    if role == "local":
        role = config["local"]
    try:
        return config["machines"][role][field]
    except KeyError as exc:
        raise ConfigError(f"Missing machine setting: {role}.{field}") from exc


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role")
    parser.add_argument("field")
    args = parser.parse_args()
    if (args.role, args.field) == ("local", "ssh-options"):
        print("\n".join(ssh_options()))
        parser.exit()
    try:
        print(setting(args.role, args.field))
    except ConfigError as error:
        parser.error(str(error))
