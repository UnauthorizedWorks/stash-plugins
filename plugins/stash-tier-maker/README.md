# Tier Maker for Stash

Rank scenes and performers by dragging native Stash cards into tiers. There is one shared scene ranking and one shared performer ranking per installation. Tier lists narrow what you see and keep their own candidate batches.

## Install

Follow the [plugin source instructions](../../README.md#install) and choose **Tier Maker**. Open it from the main navigation after refreshing the browser. It works independently of Completionist and requires no external API key.

## Browse your library

The main link opens the library. **Scenes** and **Performers** each have their own folders, tier lists and link to the full board. Use **+** in a section to create a tier list in the current folder. Opening the library leaves both candidate batches untouched.

- The sidebar starts in **Tree** and home starts in **Covers**. Switch either pane with its top-left menu. The browser remembers each choice separately for Tier Maker. Drag the sidebar divider to resize it, double-click to reset it, or focus it and use the arrow keys.
- Covers places folders and tier lists together in each section. Click a folder to browse it, or expand it in place with its chevron. Search finds saved names and filter entities across subfolders. The sort arrow reverses name order, keeping folders first.
- Use the folder-plus button to create a folder or **… → New subfolder** to nest one. Drag folders and tier lists between panes within the same section. Drop on a folder or breadcrumb, or use **… → Move…**. Select multiple entries with Ctrl or Command, or use Shift for a range. Removing a folder moves its immediate contents up one level.
- Artwork uses up to four local images in Covers and two in Tree. Performers come first, followed by studios and tags. Missing performers and studios have placeholders. Tags without images are skipped.

## Rank items

- Choose **All scenes** or **All performers**. Existing ratings do not seed the board. The bottom strip starts with up to 25 random unplaced matches.
- When you return to either full board, your saved tiers and unfinished batch appear while Stash checks for changes. You can preview tiles and drag loaded items during this check. Counts, sorting, new batches and rating review become available once matching finishes.
- Use **Sort by** to draw the first 25 from the full matching pool. Both boards support O-count, play count, play time, Stash rating and date added. **Play time** uses recorded playback time. For performers it adds up the time played across all their scenes, including shared scenes. Performers also support scene count and name. Scenes also support title, release date and last played. The arrow reverses the order. Each tier list remembers its sort, and changing the order keeps skipped items deferred.
- Each candidate shows its sort value in the draggable header. Play time is shown as hours, minutes and seconds. Performer play counts use distinct play timestamps across their scenes. Name and title sorts highlight the existing heading. Random has no sort value.
- Use the position buttons beside **Candidates** to dock cards on the left, bottom or right. In a narrow side panel these become one position picker. The toolbar shortens labels to stay on one row. Scroll the cards directly when the scroll arrows are hidden. Drag the divider to resize the panel. Side panels automatically fit more columns as you widen them. The browser remembers the side width and bottom height separately. Double-click the divider to reset it, or focus it and use the arrow keys to resize. Narrow boards temporarily use the bottom strip.
- A resized bottom tray fits as many equal-height rows as space allows, filling each column from top to bottom. Scroll inside a long description to see more.
- Drag a candidate by the title bar with the grip. The native card retains normal navigation and preview behavior. The most preferred item goes first, reading left to right and top to bottom. Drop on either side of a thumbnail to insert a card. Scroll near the board edge while dragging, or hover over a colored tier shortcut to jump there.
- Rows grow with their contents. Only tiles near the viewport are mounted. Use the size slider or collapse the candidate strip for more room.
- Click a ranked scene or performer to open its native Stash card. It stays open until you click outside it or press **Escape**. Clicking another tile switches the card.
- Hover over a ranked tile to see its proposed rating, or over a tier label to see its rating range. Keyboard focus shows the same values.
- Each move saves immediately. Drag a tile back to the strip to unplace it. **Undo** reverses recent moves on the current global ranking, including moves made in other tier lists. A failed or conflicting save stops the queue. Reload to reconcile before continuing.
- Skip individual candidates with the forward icon. **Next 25** defers the rest and draws fresh matches. After the last batch, **Revisit skipped** starts another pass. A tier list resumes its own unfinished batch. Changes to the library enter the pool on refresh and between batches.
- While the tray is open, Tier Maker preloads one upcoming batch of cards and thumbnails. **Next 25** shows those cards immediately and rechecks Stash in the background. The batch can adjust if the library changed. Preloading alone never advances your saved position.
- **Undo skip** brings back the last card you skipped. **Previous batch** returns to the cards you left unranked when you advanced. Both actions keep placements intact and exclude items that no longer match. You can step back repeatedly until you start a new pass. Skips from older versions are grouped into batches of up to 25.

## Filter and save

Choose **New tier list** or the **+** beside Scenes or Performers. The name updates with the filters until you type your own. Choose **Use suggested name** to resume automatic naming. Select a folder and click **Create tier list** to save and open the new list with its own candidate batch.

Choose **Filters** to edit the current search. Click **Add filter** to choose a field or type to search. Each × removes one filter. When there are several, **Clear filters** removes them together. After editing a tier list, check **Use suggested name on save** to update its title the next time you save. Click a filter chip to edit its rule, × to remove it immediately, or **+N** to see rules that don't fit. The editor shows a live count of all matches, including ranked and skipped items. **Apply** opens the results on a temporary board. **Cancel** leaves the board alone.

Each field appears once. All rules must match. Use **between** for an inclusive range, enter a duration in seconds, `m:ss` or `h:mm:ss`, and enter ratings on Stash's 1–100 scale. Scene and performer boards have their own searchable field lists.

Use **+** to include and **−** to exclude a name. **Any** matches any included name and **All** requires every included name. Exclusions apply in either mode. Selecting a studio includes its branch. Remove individual children to narrow it down. Gender shortcuts in the performer picker narrow suggestions only. On performer boards, **Appears with** supports positive selections only. The **Gender** rule can combine several values, including **Not set**.

For an advanced search, use **Open in Tier Maker** on Stash's Scenes or Performers page. Compatible rules can be edited directly. Complex conditions remain together as a read-only Stash rule which you can remove explicitly.

**Save** asks for a name and folder the first time, with an editable suggestion. On an existing tier list, it updates the filters in one click. Use **… → Save as…** to make a copy or **Revert changes** to reopen the saved results. If you leave a modified tier list, choose to save, discard the edits or keep editing.

Tier lists remember their query and candidate progress. Deleting a tier list leaves placements intact. A move in a filtered tier list changes the global order. A card placed before a visible neighbor goes directly before it globally. The last visible position follows the last matching card. An empty row appends to that global tier.

Click the tier list title above the board to rename it. Press **Enter** or click away to save, or press **Escape** to cancel. Drop a tier list on its section heading, **All scenes** or **All performers** to return it to the top level.

## Links and browser history

Each board and tier list has a bookmarkable URL. Renaming a tier list or changing its folder keeps that URL. Refresh, Back and Forward restore the selected tier list. Use the main Tier Maker link to return to the library. A deleted tier list's link opens the corresponding full board.

The browser remembers whether you hid the sidebar and which folders you collapsed. Each tab keeps its own sidebar scroll position as you switch lists, refresh or return from other Stash pages.

Temporary searches include their filter values after `#` in the URL. Anyone with the link can read those values. Save the tier list to get a shorter URL containing only the board type and tier list ID.

## Edit tiers and apply ratings

Use **Edit tiers** to change labels, colors, order and score cutoffs. The plus button splits the range above that row. Removing a populated tier requires a destination. Editing tiers preserves placements and clears the move history.

**Review ratings…** previews scores using global positions, even within a filtered tier list. A single item gets the midpoint. The first and last items get the upper and lower bounds. Other scores are spaced evenly and rounded to the closest tenth, with halves rounded up. Tied scores retain exact order inside Tier Maker.

The preview defaults to the current tier list. Choose the whole board or exclude previously rated items if desired. Only confirming the preview writes Stash ratings.

Tier Maker processes up to 20 changes at a time. It checks the board revision and current Stash ratings before each batch, skips conflicts, then reads back every submitted rating by ID. If verification fails it stops without retrying the write. Stash does not provide an atomic compare-and-set. Avoid simultaneous rating edits in other apps.

Keep the tab open during application. **Stop after this batch** lets any submitted batch finish verification and prevents the next write. Reopen the review to see what remains. Undo, unplacement and uninstall never reverse native rating writes.

## Storage, updates and removal

The plugin owns `data/tier-maker.sqlite3` and possible WAL sidecars. It stores local IDs, order, tiers, recent moves, tier lists and session progress. It reads card metadata through the browser's Stash connection. Restoring into an unrelated Stash library with different IDs is unsupported.

The native relay starts this installation's Python worker on the first request. The worker reuses its SQLite connection over a private Unix socket in `.ipc/`. It exits when Stash stops, the backend changes, or ten idle minutes elapse. A request after a crash starts a fresh worker. The relay never automatically replays a submitted write.

From this plugin’s source directory, run `python3 scripts/backup.py /path/to/stash-tier-maker /path/to/new-backup.sqlite3` for a consistent SQLite snapshot. Keep backups outside the installation. Use **Installed Plugins** for updates while the board is idle.

To migrate from a manual installation, back up the database and move the old plugin directory outside the plugins folder with Stash stopped. Restart Stash and install from the plugin source. To restore, stop Stash and put the backup in a clean `data/` directory as `tier-maker.sqlite3`. Never copy a live `.ipc/` directory.

For removal, close the board, back up your data and uninstall from **Installed Plugins**. To erase saved data, stop Stash and remove only the remaining `stash-tier-maker/` folder. Native ratings already written to Stash remain in your library.

## Development

See [building and testing](../../README.md#development). The UI build combines the TypeScript modules in the order listed in `scripts/build.mjs`. Runtime checks use synthetic requests and private temporary sockets.
