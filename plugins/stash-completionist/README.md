# Completionist for Stash

Track performer and studio collections against your configured StashBox catalogs. See which scenes you have, review what is missing and build a wishlist. Once imported, catalog metadata stays available while the remote source is offline.

## Install and update

Follow the [plugin source instructions](../../README.md#install) and choose **Completionist**. Open it from the main navigation after refreshing the browser.

Before an update, pause jobs and make a backup. Use **Installed Plugins** to update in place. To migrate a manual installation, stop Stash, move the old plugin folder outside the plugins directory and restart Stash. Install the managed package. With Stash stopped, copy the old `data/` directory into the new installation before opening Completionist. Do not move the `.ipc/` directory or replace the new application files.

### Local worker

The first backend operation starts a private Python worker. Each subsequent operation launches a small native relay and uses the existing worker through `.ipc/worker.sock`. The plugin opens no TCP port and uses no service manager. Each request keeps its own Stash client and SQLite connection so slow jobs can overlap reads and respect the existing backup/reset locks. The worker retires when Stash exits, after ten idle minutes, or when backend Python files change. In-flight operations drain. A later request recovers from a crash automatically. Check the saved state if a request is interrupted, since writes are never automatically resubmitted by the relay.

Completionist checks for queued and running jobs every two seconds while visible, even if the sidebar is collapsed. It also checks when you return to the tab or open **Library activity**. Job progress leaves the current page alone. Updated counts and scenes appear automatically when a job finishes or an import begins its rankings pass.

## Use

1. Choose **Add Tracker**, search your library, and select a configured StashBox (StashDB is preferred). The entity must already have an ID for that source in Stash. Multiple mappings are shown explicitly.
2. A complete catalog imports in small background batches. Co-stars, tags and studios are cached automatically. Offline thumbnail caching is optional. Studio trackers include descendants by default. Choose exact-studio tracking when adding one if preferred.
3. Use **Sync now** when prompted on first use or when Stash’s scene count changes. To catch edits that leave the count unchanged, open **Library activity** using the history icon beside **Add tracker** and select **Sync now**. The count includes all local scenes. Availability requires a media file and an exact endpoint and remote scene ID match. Multiple copies count once.
4. Review missing scenes as **unreviewed**, **wishlisted**, or **ignored**. Choices apply everywhere within that source. Available scenes cannot be reviewed. Their prior preference returns if their last local copy disappears after a sync.
5. Choose **Add view**, select a tracker, and add filters. The name updates as you edit until you type your own. Choose **Use suggested name** to resume automatic naming. Pick a folder and press **Create view**. You can also use **Filters** on a tracker, then **Apply** and **Save**.
6. Use **Check for New Scenes** for a short newest-update-first scan, or **Refresh Catalog** for a full reconciliation. No per-scene hooks or scheduled remote scans run.

In **K+M/N**, K counts available scenes, M counts missing wishlisted scenes and N counts all matching scenes except ignored missing ones. Unreviewed scenes count toward N. Partial imports are labelled incomplete. Status filtering changes visible cards, not the completion denominator.

Owned cards use Stash's native scene card, including local hover previews and existing UI patches. Missing cards show the thumbnail and details when available. If a native component fails after a Stash/plugin upgrade, a fallback card still provides the local scene link and a visible diagnostic.

## Storage and removal

```text
stash-completionist/
├── stash-completionist.yml
├── backend/
├── ui/
├── .runtime.lock
├── .ipc/                         # private socket and worker locks, never back up
└── data/
    ├── completionist.sqlite3       # may have SQLite -wal/-shm companions
    ├── thumbnails/<source-key>/<hashed-scene-id>.<extension>
    └── tmp/                       # worker locks and atomic image-write files
```

The plugin hashes source keys and thumbnail names before building local paths. The manifest exposes **only** `data/thumbnails/` as static assets. Database, temporary files, source credentials, and backend code are not exposed by that mapping. Thumbnail access follows Stash's own asset-route authentication behavior.

**Remove tracker** cancels its jobs and deletes its views. Cached scenes and review history remain. Before uninstalling, cancel outstanding jobs, close Completionist tabs, and use **Installed Plugins** to uninstall.

Stash 0.32 [removes files listed in the package manifest](https://github.com/stashapp/stash/blob/v0.32.0/pkg/pkg/manager.go). Local databases and thumbnails can remain after uninstall. To remove them permanently, stop Stash and delete only the dedicated `stash-completionist/` folder after saving any backups elsewhere.

For a consistent backup, pause all Completionist jobs and run `python3 scripts/backup.py /path/to/stash-completionist` from this plugin’s source directory. It acquires the lifecycle lock and puts a SQLite backup plus thumbnails under the plugin's own `data/backups/`. Backups are also removed by Reset/full removal. Copy a backup elsewhere yourself if you want it to survive uninstall. To restore, stop Stash, replace the database from a backup, remove stale `-wal/-shm` companions and restore its thumbnail tree. This release uses schema version 1 and refuses newer versions.

## Background jobs and limits

Stash's job queue is serial. Each catalog task fetches one page (25 scenes), each local-sync task reads 500 scenes, and each image task downloads up to 25 images before queueing a continuation. Closing the browser does not stop this. Pause/cancel uses durable tokens. Hard process termination cannot partially commit a page. After a Stash restart, use **Recover / resume** on interrupted work.

Default pacing is one request/second with one catalog fetcher per source. Check the provider’s limits before starting a large import. The backend `settings` operation accepts a `request_interval` in seconds for providers that require slower traffic. HTTP 429/temporary errors use exponential backoff and jitter. Short delays retry automatically, while longer delays pause with a resume-after time so Stash's shared queue is not monopolized. Rate limiting also applies to image requests. Failed thumbnails can be retried explicitly.

StashBox currently offers update sorting but not a timestamp filter. New scans use a five-minute timestamp overlap and only advance a completed watermark. Sources lacking update sorting fall back to full paging. Full refreshes separately verify previously cached records missed by pagination before removing membership. Source deletions and changed relationships require full refresh. Initial remote pagination and local sync are not server snapshots. Counts changing mid-scan restart the traversal, and highly active libraries/catalogs may need another refresh after edits settle. No cross-source merge or fuzzy match is attempted.

Opening Completionist reads trackers, views, and source names directly from the plugin database. **Add Tracker** requests the current source list from Stash when you open the dialog. The collection and scene list retry interrupted reads twice and show **Retry** if loading still fails. Retrying keeps the requested view and page. Offline means Stash is reachable while StashBox is not. No remote API keys are stored in SQLite or sent back to the browser.

## Browse your library

The main link opens **Views**. Use **Trackers** to see performers and studios separately. Switching tabs keeps your place in each list. The history icon beside **Add tracker** opens **Library activity**, with the most recent jobs and last library sync.

- Use the top-left menu in either pane to switch between **Tree** and **Covers**. The sidebar starts in Tree and home starts in Covers. Completionist remembers each choice, sidebar width and collapsed folders on this device. Drag the divider to resize or double-click to reset.
- At the top of **Views**, open **Wishlisted** to see wishlisted scenes across all trackers. **Completed** links to views with at least one non-ignored scene, a complete catalog import and every non-ignored scene available. These links update with your counts. Open a link to edit the original view in its existing folder.
- Covers puts folders and views in the same grid. Click a folder to open it or use the chevron in Tree to expand it in place. Search includes subfolders and filter names. The sort arrow reverses name order within folders and views, keeping the two shortcuts pinned.
- Create a folder from the folder-plus button or use **… → New subfolder**. Drag views or folders between panes. Drop on a folder, a breadcrumb or **Views** to move to that location. Use **… → Move…** for a folder picker. Select multiple entries with Ctrl or Command, or use Shift for a range. Removing a folder moves its immediate contents up one level.
- Covers use up to four local Stash images. Tree icons use the first two. The tracked performer or studio comes first. Other filters match local records by source endpoint and StashBox ID. Missing performers and studios get placeholders. Tags without artwork are skipped. Browsing covers makes no requests to StashBox.

## Interface controls

Completion counts turn green when all non-ignored scenes are available, yellow for partial availability, and omit `+0`. Both layouts show the same breakdown as the main progress bar. Green means available, pink means wishlisted, gray means unreviewed, and yellow means ignored. The sidebar shows unfinished jobs with progress and approximate ETAs. Hover over a tree row or focus it with the keyboard to show its actions. ETA includes recent queue time. New-scene scans may finish earlier than the estimate.

Review icons update immediately and save in order in the background. Failures restore the last saved choice and display an error. Hide ignored affects scene browsing, not completion totals. Native Stash switches control this option and descendant studios. Pagination appears above and below scenes, with 25, 50, 100, or a custom 1–500 items. Filters keep search first and distinguish “any of” selections in suggested view names.

Thumbnail workers process up to 25 images per Stash task, then yield immediately. Sequential image requests have a 250 ms minimum start interval, independent of metadata request pacing. Each image is checkpointed. Pause/cancel is checked between downloads. HTTP rate-limit responses retain their backoff behavior. Existing queued jobs use the new worker automatically.

### Remote images by default

Cards and details prefer existing local thumbnails, otherwise lazy-load the cached remote image URL directly in the browser. Images therefore require the image host to be reachable unless already cached locally. Metadata and reviews remain local. Imports and catalog refreshes do not automatically download images. Use **Cache thumbnails for offline use** on an individual tracker to explicitly populate its offline cache. Clearing the cache returns cards to remote URLs.

### View editing

The locked chip shows the performer or studio tracked by this view. **Clear filters** keeps that tracker. Click **Add filter** to choose a field or type to search. Each × removes one filter. Completionist fetches choices for each picker on demand and reuses them until the catalog or review data changes. To rename a view along with its filters, check **Use suggested name on save** before applying.

Click a filter chip to edit that rule, × to remove it, or **+N** to show the rest. The live count uses cached StashBox data and the current status selections. **Apply** changes results and **Cancel** discards the editor draft. Choose from title, performers, studios, tags, release date and any duration, code and details fields provided by the source. Enter duration in seconds, `m:ss` or `h:mm:ss`. Ranges include both ends.

All rules must match. **+** includes a name and **−** excludes it. Performers and tags support **Any** or **All** for included names. Studio selections include their descendants and you can remove individual children. The four status buttons stay outside the editor. They are saved with the view and affect which scenes you see without changing the completion calculation.

Click a view’s title to rename it. Press **Enter** or click away to save the name immediately. **Escape** cancels the rename. Use **Save** to keep filter changes or **… → Save as…** to make a copy. Copies start in the original folder. The three-dot menu also contains Revert changes, Move, Rename, Delete and catalog actions. Filter edits are marked unsaved. Sidebar navigation offers Save and leave, Discard changes, or Keep editing. Leaving the route or closing the tab also warns.

### Cached popularity and trending
New trackers automatically fetch supported rankings after the initial catalog completes. Existing trackers use **Refresh rankings** in the actions menu. Subsequent updates are manual. This task requests scene IDs in 25-item pages, one paced request per batch, using the standard pause/resume/cancel controls. Previous rankings stay visible until all supported passes finish. Rankings are snapshots of a changing upstream order, not live scores. Interrupted or failed refreshes never replace the previous snapshot.

Popularity and Trending sort cached tracker rankings, including in views. Unranked scenes sort last. The global Wishlisted page does not offer these sorts. Ranking refreshes do not import scenes or update library records. A normal catalog refresh does not refresh existing rankings. If the source lacks both sorts, the task reports that limitation. Ranking state lives in the plugin SQLite database and is removed by Reset Completionist or complete plugin removal.

## Development

See [building and testing](../../README.md#development). Start with [ui/index.ts](ui/index.ts). [ui/views/](ui/views/) connects the shared [library browser](../../shared/ui/browser/) and [view editor](../../shared/ui/filters/) to saved views and trackers. [ui/scenes/](ui/scenes/) handles scene results and details.

The UI uses Stash's React instance and the existing `runPluginOperation` interface. Each scheduled job requires a valid persisted token. Tests use temporary databases and synthetic Stash and StashBox responses.
