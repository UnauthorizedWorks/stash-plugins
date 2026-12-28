"""Build standalone plugin folders in dist/ and the Stash source in _site/."""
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
DIST = ROOT / "dist"
RUNTIME = ROOT / "runtime"
# Do not glob the checkout. Only the runtime files listed here go into a package.
PLUGINS = {
    "stash-completionist": ("clients", "explore", "jobs", "logos", "whisparr", "whisparr_sync", "main", "maintenance", "profiles", "refresh", "remote", "scheduler", "store"),
    "stash-tier-maker": ("main", "rank_snapshot", "appearance"),
}
TARGETS = {
    "linux-x86_64": "x86_64-linux-musl",
    "linux-arm64": "aarch64-linux-musl",
    "darwin-x86_64": "x86_64-macos.13.0",
    "darwin-arm64": "aarch64-macos.13.0",
}


def release_date(plugin):
    # Stash compares UTC dates for updates. Re-running CI must not announce a release.
    paths = [f"plugins/{plugin}/{path}" for path in (plugin + ".yml", "backend", "ui")]
    result = subprocess.run(
        ["git", "log", "-1", "--format=%ct", "--", *paths, "runtime", "shared/ui", "LICENSE",
         "scripts/build-ui.mjs", "scripts/build.py", "requirements-build.txt",
         "tsconfig.json", "package.json", "package-lock.json"],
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


def package(plugin, modules, output):
    root = ROOT / "plugins" / plugin
    folder = output / plugin
    backend = folder / "backend"
    backend.mkdir()
    slug = plugin.removeprefix("stash-")
    manifest = root / f"{plugin}.yml"
    metadata = yaml.safe_load(manifest.read_text())
    subprocess.run(["node", "--check", folder / "ui" / f"{slug}.js"], check=True)
    files = {
        "LICENSE": ROOT / "LICENSE",
        manifest.name: manifest,
        **{f"backend/{name}.py": root / "backend" / f"{name}.py" for name in modules},
        **{f"ui/{slug}.{ext}": folder / "ui" / f"{slug}.{ext}" for ext in ("css", "js")},
        "backend/worker.py": RUNTIME / "worker.py",
        "backend/launch.sh": RUNTIME / "launch.sh",
    }
    for platform in TARGETS:
        binary = backend / f"relay-{platform}"
        compile_relay(plugin, platform, binary)
        files[f"backend/{binary.name}"] = binary

    path = output / f"{plugin}.zip"
    with zipfile.ZipFile(path, "w") as archive:
        # Stash already creates a directory named after the plugin ID.
        for name, source in files.items():
            if source.is_symlink() or not source.is_file():
                raise ValueError(f"Expected a regular file at {source}")
            target = folder / name
            data = source.read_bytes()
            if source != target:
                target.write_bytes(data)
            mode = 0o755 if name == "backend/launch.sh" or name.startswith("backend/relay-") else 0o644
            target.chmod(mode)
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = (0o100000 | mode) << 16
            archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)
    return {
        "id": plugin, "name": metadata["name"], "version": metadata["version"],
        "date": release_date(plugin), "path": path.name,
        "sha256": sha256(path.read_bytes()).hexdigest(),
        "metadata": {"description": metadata["description"]},
    }


def publish_folders(output):
    # Check both destinations before replacing either. Never remove a database
    # or other local files if someone has used dist/ as a live installation.
    targets = [DIST / plugin for plugin in PLUGINS]
    for target in targets:
        if target.is_symlink():
            raise ValueError(f"Unexpected symlink in build output: {target}")
        if target.exists():
            for existing in [target, *target.rglob("*")]:
                fresh = output / existing.relative_to(DIST)
                if existing.is_symlink() or not fresh.exists() or existing.is_dir() != fresh.is_dir():
                    raise ValueError(f"Unexpected path in build output: {existing}")
    for target in targets:
        if target.exists():
            target.rename(output / f"old-{target.name}")
        (output / target.name).rename(target)
        print(target)


def main():
    subprocess.run(["node", "node_modules/typescript/bin/tsc"], cwd=ROOT, check=True)
    DIST.mkdir(exist_ok=True)
    SITE.mkdir(exist_ok=True)
    allowed = {"index.html", "index.yml", *(f"{plugin}.zip" for plugin in PLUGINS)}
    for entry in SITE.iterdir():
        if entry.name not in allowed or entry.is_symlink() or not entry.is_file():
            raise ValueError(f"Unexpected file in Pages directory: {entry}")
    with tempfile.TemporaryDirectory(dir=ROOT) as temp:
        output = Path(temp)
        subprocess.run(["node", "scripts/build-ui.mjs", output], cwd=ROOT, check=True)
        index = [package(plugin, modules, output) for plugin, modules in PLUGINS.items()]
        (output / "index.yml").write_text(yaml.safe_dump(index, sort_keys=False, width=160))
        (output / "index.html").write_bytes((ROOT / "site/index.html").read_bytes())
        publish_folders(output)
        for name in sorted(allowed):
            (output / name).replace(SITE / name)
            print(SITE / name)


if __name__ == "__main__":
    main()
