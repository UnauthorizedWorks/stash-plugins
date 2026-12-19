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

Both plugins use Stash's React instance. The build bundles the shared code into each plugin, so users can install either one independently. Node.js, TypeScript and Zig are only needed for development.

- [shared/ui/browser/](shared/ui/browser/) owns the library, sidebar, breadcrumbs, folders, drag and drop, and artwork cache.
- [shared/ui/filters/](shared/ui/filters/) owns the filter editor, pickers, naming dialog, view actions and unsaved changes prompt.
- [Completionist](plugins/stash-completionist/ui/index.ts) and [Tier Maker](plugins/stash-tier-maker/ui/index.tsx) each supply their own data, routes and save operations. Their `ui/views/` directories connect these to the shared components. Scene browsing and the tier board live in their respective plugin directories.
- [runtime/](runtime/) supplies the server launcher, worker and native relay. Each directory in [plugins/](plugins/) contains its own manifest, Python backend and tests.

From the repository root, use Node.js 24 and Python 3.13 to reproduce the release build.

```sh
python3 -m venv .venv
. .venv/bin/activate
npm ci --ignore-scripts
python -m pip install -r requirements-build.txt
npm run build
npm test
```

For UI work, use `npm run typecheck`, `npm run test:ui` and `npm run format`. Run `npm run build:ui` to bundle TSX and CSS into `dist/<plugin-id>/ui/` with esbuild. This shortcut only updates the UI files.

Run the full build before installing or running `npm test`. It produces two standalone folders, `dist/stash-completionist/` and `dist/stash-tier-maker/`. Each includes a manifest, compiled UI, Python backend, launcher and four relay binaries for Linux and macOS on x86-64 and ARM64. For a manual install, copy the complete folder into Stash's plugins directory. Keep live data outside `dist/`.

The same build writes the matching ZIPs, source index with checksums and landing page to `_site/`. Test fixtures, development dependencies and local data stay out of the downloads.

To release an update, bump the affected plugin's manifest version. The [Pages workflow](.github/workflows/pages.yml) tests the packages and publishes the index and ZIPs on pushes to `main`. Stash compares release dates for updates. The builder uses the latest commit touching that plugin's runtime inputs, including shared code, so documentation edits do not trigger upgrades.
