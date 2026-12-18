# Stash plugins

Install either plugin from the same [Stash plugin source](https://unauthorizedworks.github.io/stash-plugins/).

| Plugin | What it does |
| --- | --- |
| [Completionist](plugins/stash-completionist/) | Compare your library with a StashBox catalog, track missing scenes by performer or studio, and save wishlists and filtered views. |
| [Tier Maker](plugins/stash-tier-maker/) | Drag scenes and performers into custom tiers. Preview the resulting ratings before applying them to Stash. |

## Install

Copy this URL into Stash.

```text
https://unauthorizedworks.github.io/stash-plugins/index.yml
```

1. Open **Settings → Plugins → Available Plugins → Add Source**.
2. Paste the URL. Use `UnauthorizedWorks` for the name and `unauthorizedworks` for the local path. Save the source.
3. Select **Completionist**, **Tier Maker**, or both and install. Reload plugins and refresh the browser to see the new navigation links.

Use **Installed Plugins** for updates. If you previously installed a plugin manually, back up its data and move the old copy out of the plugins directory before switching sources. Keep only one copy of each plugin ID.

## Server requirements

- Built for Stash 0.32.0. Use Linux or macOS 13+ (x86-64 or ARM64). Both packages select the server architecture automatically.
- The Stash process needs `python3` (3.10+ with SQLite), `sh`, `uname`, and permission to write and execute files in its plugin directory. With Docker, check these inside the container.
- Completionist needs a configured StashBox endpoint and matching IDs in your library. Tier Maker runs independently.

Stash stores each plugin's database under its own installation directory. Back up that data before updates or removal. See the individual guides for backup, restore and migration instructions.

## Development

Each directory in [plugins/](plugins/) contains a manifest, Python backend, TypeScript and CSS, tests, and maintenance scripts. [runtime/](runtime/) supplies the launcher and worker copied into each package. Neither plugin needs the other installed.

From the repository root, use Node.js 24 and Python 3.13 to reproduce the release build.

```sh
python3 -m venv .venv
. .venv/bin/activate
npm ci --ignore-scripts
python -m pip install -r requirements-build.txt
python scripts/build.py
sh scripts/test.sh
```

The build bundles the shared UI helpers and filter controls from `runtime/ui.ts`, `runtime/facets.ts` and `runtime/facets.css` with each plugin. Node strips TypeScript for the local tests. The release build minifies JavaScript and CSS with esbuild, compiles four standalone relays per plugin with Zig and writes the site to `_site/`. Each ZIP contains only the manifest, backend, runtime, JavaScript and CSS. Test fixtures and local data stay out of the downloads.

To release an update, bump the affected plugin's manifest version. The [Pages workflow](.github/workflows/pages.yml) tests the packages and publishes the index and ZIPs on pushes to `main`. Stash compares release dates for updates. The builder uses the latest commit touching that plugin's runtime inputs, including shared code, so documentation edits do not trigger upgrades.
