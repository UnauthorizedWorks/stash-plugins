# Trying Completionist

On first launch, **Sync and continue** checks which scenes you own. It reads StashBox IDs from scenes with files in Stash. It leaves files, metadata and ratings alone. Choose **Sync later** to start browsing immediately. You can replay the two-step introduction from **Settings → Take tour**.

If no source appears, add a StashBox endpoint and API key in Stash settings. Return to the tour and select **Check again**.

## Find your first scene

1. Open **Views → Explore**. Choose a source, then browse Latest Releases, Trending Scenes or Trending Performers. The remote total covers the catalog. Completionist requests one page at a time and shares the first 100 trending scenes with the performer list. **Settings → Display → Trending Performers** saves the default gender filter in this browser.
2. Open a scene to browse the performer or studio catalog. Use the heart to save a missing scene. Wishlist and ignore choices follow the scene across all trackers on that source.
3. Choose **Create → Tracker** to follow a performer or studio. Typing searches Stash. Press the source search button to send your query to that StashBox. Completionist links an existing Stash profile when exactly one profile matches the source and Stash ID. A remote-only tracker works without a local record. **Also create the profile in Stash** lets Completionist create a missing profile.
4. **New from Trackers** combines your trackers and shows missing releases, including your wishlist. The calendar includes upcoming and undated scenes. **Create → View** saves filters for one tracker.

## Keep the lists current

- **Library activity → Sync now** checks which scenes you have and matches unlinked trackers to local profiles. Run it after changing a file or fixing Stash IDs.
- **Refresh** checks for new or edited scenes on the selected tracker, checks all trackers in combined views or refreshes the current Explore page. Use its arrow for rankings or full catalog reconciliation.
- **Settings → Catalog** controls automatic checks. The default is six hours. Checks are staggered and respect source limits. After restarting Stash, visit it once to wake the worker. If background access is unavailable, the plugin shows that checks run during visits.
- **Whisparr** is optional. Before your first successful library sync, wishes are saved locally. After syncing, choose **Sync wishlist** to send eligible earlier wishes. Automatic sync applies to new additions.

## Before updating or restoring

Pause active jobs in **Library activity**. Choose **Settings → Data → Back up now**. Copy the backup from the plugin’s `data/backups/` directory to a separate location before resetting or removing the plugin. Each backup includes the database and cached thumbnails. It excludes the Whisparr connection.

**Restore** creates a safety backup and replaces the current collection with the selected snapshot. Pending work is cancelled. Sync your library again before sending wishlist items to Whisparr. A restore leaves existing Stash profiles and Whisparr entries alone.

## Reporting problems

Include the Stash version, steps to reproduce and what you expected to happen. **Settings → Data → Download diagnostics** exports software versions, aggregate counts and refresh status. Review it before sharing. Omit private records, installation paths, credentials and database files.
