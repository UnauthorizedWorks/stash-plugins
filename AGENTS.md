# Stash plugins

## Working preferences

- Never use the Unicode middle dot (U+00B7) in UI text, documentation or messages. Use spacing, separate labels or ordinary punctuation instead.
- Keep the code tidy. Write UI in TSX and split large files into focused components, hooks and helpers by feature. Reuse the browser, navigation, folder, creation and filter controls in `shared/ui` across both plugins.
- Make a checkpoint commit before risky changes, especially broad theme or layout work. Keep unrelated edits out of that checkpoint.
- Preserve existing behavior and responsiveness. Measure slow paths on a populated library. Batch lookups, avoid per-card and per-list requests where possible, and keep plugin work off Stash's initial render path.
- The maintainer writes the README copy and takes release screenshots. Leave those to them unless asked. Keep the WTFPL v2 license. Target Linux and macOS. Windows support is out of scope.

## UI and plugin boundaries

- Follow Stash's theme, including custom themes. Reuse the shared palette and native controls. Keep Tier Maker's alternating dark gray and gray board rows, contrasting candidate tray and user-selected tier colors.
- Keep the UI compact. Omit redundant headings, helper text and empty-state messages when the remaining controls are self-explanatory. Check desktop and mobile layouts, keyboard navigation, and both numeric and star ratings.
- Tier Maker and Completionist must work independently. Keep rankings, tier badges and placement logic in Tier Maker. Leave browsing cards read-only and keep the “Open in Tier Maker” shortcut off Stash pages.
- Show actual placements on cards and detail pages. Keep rankings as inline pills. The detail picker appends to the chosen tier and updates only that item's Stash rating. Undo and removal leave ratings alone. Board moves keep rating writes in the explicit Review ratings flow.

## Releases

- Update [CHANGELOG.md](CHANGELOG.md) for every new version of either plugin, in the same change as the manifest version bump. Include the release date, plugin name, exact version, and a short summary of user-visible changes. Call out compatibility, migration, backup or rating changes when relevant.
- Keep pending changes under Unreleased. At release time, move the relevant entries into a dated section and leave unrelated changes pending. Check each version against its plugin manifest. A shared change can affect both plugins.
- Run the full build and tests before release. Check both ZIPs and the generated index. GitHub Pages publishes successful builds on main.
- Keep installation simple. The build produces standalone folders and binaries in `dist/` and generates `_site/index.yml` with the ZIPs and checksums. Users should never need the build toolchain. Keep the interactive demo off GitHub Pages.
- Before public releases, test fresh installs on an isolated Stash instance. Add the source URL, install, reload plugins, enable them, refresh the browser and open each plugin. Check each plugin alone and both together.

## Development

- Use Node.js 24 and Python 3.13 with the build dependencies in requirements-build.txt. Install the locked JavaScript dependencies with `npm ci --ignore-scripts`.
- Use `npm run typecheck` and `npm run test:ui` for focused checks. Run `npm run build` before `npm test` to test the packaged plugins.
- Keep server startup code in `runtime/` and plugin-specific code under `plugins/<plugin-id>/`.
- Keep fixtures fictional. Never publish real Stash records, paths, account details, credentials or database files.
- For screenshot work, use a populated local Stash library with fictional, suggestive but non-explicit parody titles and artwork, and distinct studio logos. Keep demo tooling minimal and reuse the actual plugins.
- Treat `dist/` and `_site/` as generated output. Preserve unrelated local files there. Use an isolated test library for tests that write ratings or plugin state.
- For deployments to the maintainer's Stash instance, use the locally configured connection. Keep connection details out of Git. Back up the files being replaced, preserve plugin data and verify the live installation with read-only checks.
