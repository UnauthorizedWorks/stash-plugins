# Stash plugins

## Releases

- Update [CHANGELOG.md](CHANGELOG.md) for every new version of either plugin, in the same change as the manifest version bump. Include the release date, plugin name, exact version, and a short summary of user-visible changes. Call out compatibility, migration, backup or rating changes when relevant.
- Keep pending changes under Unreleased. At release time, move the relevant entries into a dated section and leave unrelated changes pending. Check each version against its plugin manifest. A shared change can affect both plugins.
- Run the full build and tests before release. Check both ZIPs and the generated index. GitHub Pages publishes successful builds on main.

## Development

- Use Node.js 24 and Python 3.13 with the build dependencies in requirements-build.txt. Install the locked JavaScript dependencies with `npm ci --ignore-scripts`.
- Use `npm run typecheck` and `npm run test:ui` for focused checks. Run `npm run build` before `npm test` to test the packaged plugins.
- Keep common UI code in shared/ui and server startup code in runtime. Each plugin must install and run independently.
- Keep fixtures fictional. Never publish real Stash records, paths, account details, credentials or database files.
- Treat dist/ and _site/ as generated output. Preserve unrelated local files there. Use an isolated test library for tests that write ratings or plugin state.
