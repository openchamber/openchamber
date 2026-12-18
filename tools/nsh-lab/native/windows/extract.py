"""Extract a test package once, without following archive links or stale files."""
from pathlib import Path, PureWindowsPath
import stat
import sys
from zipfile import ZipFile
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "integration"))
from machine import windows_path


def extract(archive, destination):
    with ZipFile(archive) as package:
        seen = set()
        for item in package.infolist():
            name = item.filename.removesuffix("/")
            parts = name.split("/")
            if (parts[0] != "OpenChamber NSH Test" or "\\" in name or not windows_path("C:/" + name)
                    or any(not part or part.endswith((" ", ".")) for part in parts)
                    or stat.S_ISLNK(item.external_attr >> 16)
                    or PureWindowsPath(name) in seen):
                raise ValueError("Unexpected package member")
            seen.add(PureWindowsPath(name))
        destination.mkdir()
        package.extractall(destination)


if __name__ == "__main__":
    extract(Path(sys.argv[1]), Path(sys.argv[2]))
