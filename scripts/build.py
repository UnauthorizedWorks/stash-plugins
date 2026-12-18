"""Build a GitHub Pages directory containing only the plugin source and its packages."""
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

import yaml

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "_site"
RUNTIME = ROOT / "runtime"
# Do not glob the checkout. Only the runtime files listed here go into a package.
PLUGINS = {
    "stash-completionist": ("clients", "jobs", "main", "store"),
    "stash-tier-maker": ("main",),
}
TARGETS = {
    "linux-x86_64": "x86_64-linux-musl",
    "linux-arm64": "aarch64-linux-musl",
    "darwin-x86_64": "x86_64-macos.13.0",
    "darwin-arm64": "aarch64-macos.13.0",
}


def release_date(plugin):
    # Stash compares UTC dates for updates. Re-running CI must not announce a release.
    paths = [f"plugins/{plugin}/{path}" for path in
             (plugin + ".yml", "backend", "ui", "scripts/build.mjs")]
    result = subprocess.run(
        ["git", "log", "-1", "--format=%ct", "--", *paths, "runtime",
         "scripts/build.py", "requirements-build.txt", "package.json", "package-lock.json"],
        cwd=ROOT, capture_output=True, text=True, check=False,
    )
    stamp = result.stdout.strip()
    date = datetime.fromtimestamp(int(stamp), timezone.utc) if stamp else datetime.now(timezone.utc)
    return date.strftime("%Y-%m-%d %H:%M:%S")


def compile_relay(plugin, platform, output):
    extra = ["-static"] if platform.startswith("linux-") else []
    subprocess.run([
        sys.executable, "-m", "ziglang", "cc", "-target", TARGETS[platform],
        *extra, "-Os", "-s", "-Wall", "-Wextra", "-Werror", f'-DPLUGIN_ID="{plugin}"',
        str(RUNTIME / "bridge.c"), "-o", str(output),
    ], check=True)


def add_file(archive, name, path, mode=0o644):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"Expected a regular file at {path}")
    entry = zipfile.ZipInfo(name)
    entry.create_system = 3
    entry.external_attr = (0o100000 | mode) << 16
    archive.writestr(entry, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)


def package(plugin, modules, output):
    root = ROOT / "plugins" / plugin
    slug = plugin.removeprefix("stash-")
    manifest = root / f"{plugin}.yml"
    metadata = yaml.safe_load(manifest.read_text())
    subprocess.run(["node", "scripts/build.mjs", output], cwd=root, check=True)
    subprocess.run(["node", "--check", output / f"{slug}.js"], cwd=root, check=True)
    path = output / f"{plugin}.zip"
    with zipfile.ZipFile(path, "w") as archive:
        # Stash already creates a directory named after the plugin ID.
        add_file(archive, manifest.name, manifest)
        for module in modules:
            name = f"backend/{module}.py"
            add_file(archive, name, root / name)
        for ext in ("css", "js"):
            name = f"{slug}.{ext}"
            add_file(archive, f"ui/{name}", output / name)
        add_file(archive, "backend/worker.py", RUNTIME / "worker.py")
        add_file(archive, "backend/launch.sh", RUNTIME / "launch.sh", 0o755)
        for platform in TARGETS:
            binary = output / f"relay-{platform}"
            compile_relay(plugin, platform, binary)
            add_file(archive, f"backend/{binary.name}", binary, 0o755)
    return {
        "id": plugin, "name": metadata["name"], "version": metadata["version"],
        "date": release_date(plugin), "path": path.name,
        "sha256": sha256(path.read_bytes()).hexdigest(),
        "metadata": {"description": metadata["description"]},
    }


def main():
    SITE.mkdir(exist_ok=True)
    allowed = {"index.html", "index.yml", *(f"{plugin}.zip" for plugin in PLUGINS)}
    for entry in SITE.iterdir():
        if entry.name not in allowed or entry.is_symlink() or not entry.is_file():
            raise ValueError(f"Unexpected file in Pages directory: {entry}")
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        output = Path(temp)
        index = [package(plugin, modules, output) for plugin, modules in PLUGINS.items()]
        (output / "index.yml").write_text(yaml.safe_dump(index, sort_keys=False, width=160))
        (output / "index.html").write_bytes((ROOT / "site/index.html").read_bytes())
        for name in sorted(allowed):
            (output / name).replace(SITE / name)
            print(SITE / name)


if __name__ == "__main__":
    main()
