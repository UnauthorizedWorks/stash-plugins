# Unreleased

## Completionist

- Start with a two-step tour. Check your StashBox setup, sync your library or browse immediately. Replay the tour in Settings.
- Trackers show a clickable Stash ID and link to the matching local performer or studio. Choosing a remote result reuses an existing exact match and its artwork. Library sync checks older unlinked trackers, too.
- Explore and collection pages share one first-sync prompt. The Refresh menu now contains only tracker actions.
- Open Explore under Views. Create a tracker by searching Stash or explicitly searching one StashBox source. Creating a local profile is optional.
- Refresh checks for scene changes. The adjacent menu includes rankings and the full catalog. Settings opens on Catalog, and Library activity shows the last successful check and when the next tracker is due.
- Library sync notices edits even when the scene count stays the same. Incomplete pages leave the last good ownership snapshot in place. Whisparr requires a completed library sync before sending wishlist entries.
- Settings → Data adds local backups, restore, cleanup and diagnostic downloads. Restoring first backs up the current collection, cancels pending work and requires a new library sync. Backups exclude Whisparr credentials.
- Date added sorting uses an index to avoid rereading full scene metadata.
- New from Trackers shows missing releases across all trackers. Sort by release date or date added to StashBox. Use the calendar button to include unreleased and undated scenes.
- Explore Latest Releases, Trending Scenes and full remote catalogs without subscribing. Save individual reviews, track remote profiles and optionally create them in Stash.
- Trending Performers shows searchable portraits, gender filters and scene cards for each performer’s appearances in the top 100 trending scenes. Save the default gender filter in Settings → Display.
- Create brings trackers and views together. Search for a tracker by name, type or source when creating a view.
- Refresh controls now share a per-source request limit. Background checks default to every six hours and resume on the first Stash visit after a restart. Authenticated servers without background access check on visits. Rankings refresh on demand.
- Cleanup preserves wishlisted and ignored scenes even when no tracker matches them.
- Browser actions open at the pointer or menu button. You can delete a saved view there after confirmation.
- A Back to top button appears at the bottom right as you scroll through Completionist scenes.
- Completionist remembers your scroll position and collapsed groups in this browser for each saved view, tracker and the wishlist.
- Completionist scene lists now scroll continuously in trackers, saved views, grouped results and the wishlist. Status buttons, grouping and search stay visible while scrolling. The current studio or co-performer stays pinned below the controls. Click its header to collapse the group or use Collapse all to browse just the headers.
- Completionist can group scenes by studio or coappearance and filter co-performers by gender. Each section shows a completion count and status bar. Scenes with several co-performers appear in each relevant section and count once toward overall progress.
- Saved Completionist views remember grouping, gender selections and group searches. Group search now sits with the grouping controls, and section headers no longer have a “Show only” button.
- Completionist uses Stash’s settings gear. Library activity is now a Settings tab. Hover over progress counts to see percentages. The Completed folder count lines up with other folders.
- Completionist separates performer and studio trackers into tabs and sorts views and trackers by name or completion percentage. Hover over a row or cover to switch counter formats. Settings → Display lets you show percentages first.
- Completionist settings now open in the main pane with separate Whisparr and Catalog sections. The Catalog section lets you adjust the interval between StashBox requests.
- Completionist can send missing StashDB wishlist scenes to Whisparr Eros v3, on demand or automatically for new additions. Configure the connection, root folder, quality profile and optional search on add in Completionist settings. Sync leaves existing Whisparr entries alone. The plugin backup excludes the Whisparr connection file, so reconnect after restoring to a new installation.

# 2026-12-28 — Tier Maker 0.2.1

- New Feature: "Help me rank" allows you to put a single scene/performer/studio into a series of matches so that you can place it quickly within a tier list (or globally across all tier lists).
- New Feature: Stash cards integration. Tiers can now be shown in Stash cards (like ratings are, in vanilla) and the appearance can be fully customized in the newly added Settings menu!
- Enhancement: Some UI enhancements and minor redesigns, cleaning stuff up, etc.

---

Initial release
