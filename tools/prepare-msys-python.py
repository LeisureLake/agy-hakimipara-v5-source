"""Install the pinned test-only POSIX interpreter locally without changing Windows."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile

TOOLS = Path(__file__).resolve().parent
BASE = TOOLS.parent / ".data" / "posix-py"
PACKAGES = json.loads((TOOLS / "msys-python-packages.json").read_text(encoding="utf-8"))
REPO = "https://repo.msys2.org/msys/x86_64/"
DECOMPRESS = "process.stdout.write(require('node:zlib').zstdDecompressSync(require('node:fs').readFileSync(process.argv[1])))"


def matches(file, expected):
    return file.is_file() and hashlib.sha256(file.read_bytes()).hexdigest() == expected


def install(name, digest):
    if Path(name).name != name or not name.endswith(".pkg.tar.zst"):
        raise ValueError(name)
    archive = BASE / name
    if not matches(archive, digest):
        subprocess.run(
            ["curl.exe", "--retry", "2", "--max-time", "120", "--proto", "=https",
             "--proto-redir", "=https", "-fsSL", REPO + name, "-o", archive],
            check=True,
        )
    if not matches(archive, digest):
        raise ValueError(f"SHA-256 mismatch for {name}")

    data = subprocess.check_output(["node", "-e", DECOMPRESS, str(archive)])
    with tarfile.open(fileobj=io.BytesIO(data)) as package:
        for entry in package:
            if not entry.isfile():
                continue
            member = entry.name
            if member.startswith("usr/bin/"):
                if not (member.endswith(".dll") or member.startswith("usr/bin/python")):
                    continue
            elif not member.startswith("usr/lib/python3."):
                continue
            target = BASE / member
            if not target.resolve().is_relative_to(BASE.resolve()):
                raise ValueError(member)
            target.parent.mkdir(parents=True, exist_ok=True)
            content = package.extractfile(entry).read()
            if not target.exists() or target.read_bytes() != content:
                target.write_bytes(content)
    print("Verified", name)


if __name__ == "__main__":
    BASE.mkdir(parents=True, exist_ok=True)
    for filename, sha256 in PACKAGES.items():
        install(filename, sha256)
    subprocess.run([str(BASE / "usr/bin/python3.exe"), "--version"], check=True)
