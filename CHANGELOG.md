# Changelog

Completionist and Tier Maker have separate version numbers.

## Unreleased

### Tier Maker

- Rank studios in All studios or saved lists filtered by parent studio, tags, ratings and more. Studio cards and detail pages show placements. The detail picker updates that studio’s rating, while board changes wait for Review ratings.
- Scrolling back through a large board reuses recently viewed rows of thumbnails.
- Clickable tier labels use a subtle dotted shade on hover. In-tier drop areas show diagonal stripes in the destination tier’s color on the board’s gray background.
- Hovering, dragging and scrolling on large boards are smoother, especially when many thumbnails fit on screen.
- Opening a global board closes ranking gaps left by deleted or merged records once Stash confirms they are missing. Tier Maker keeps their positions in case the same IDs return. This does not change Stash ratings.
- On All scenes, All performers and All studios, select a tier label to rank its items in rows by proposed score. Drag to the adjacent tier above or below, or undo moves from this visit. Review ratings defaults to the open tier and any neighbors you moved items into. Only applying the review writes ratings.
- The tier picker shows a color swatch beside each tier name and a checkmark on the current tier, including on macOS.
- Picking a tier on a scene or performer detail page places the item at the end of that tier and updates its Stash rating, replacing any existing score. Other items keep their ratings. Removing the placement or using Undo leaves the rating in place.
- Scene and performer cards show a read-only badge with the saved tier name and color.
- Candidate cards have a subtle outline and a contrasting tray background so adjacent descriptions are easier to distinguish.
- Scene and performer details show the overall rank and matching saved lists as clickable pills. Select any pill to jump to the highlighted item on its board.
- Rankings use a single read-only lookup for common saved filters on local Stash 0.32 libraries. Other filters and unsupported database versions continue to use Stash’s search API.
- Removed the Tier Maker shortcut from Stash’s Scenes and Performers pages. Tier Maker remains available in the main navigation.

### Both plugins

- Both plugins now follow Stash’s theme colors in their libraries, controls, filters, and dialogs. Tier Maker’s ranking pills follow the theme, while board rows keep their alternating dark grays.
- Reorganized the interface into shared TSX components and feature modules.
- Added ready-to-install plugin folders under `dist/` alongside the existing ZIP downloads.
- Included the WTFPL v2 license in each plugin package.

## 2026-12-18 · Completionist 0.2.0 and Tier Maker 0.1.0

- Added Tree and Covers layouts, nested folders, and library artwork from local Stash records.
- Unified filter editing, naming, and saving across views and tier lists.

## 2026-12-17 · First plugin source

### Completionist 0.2.0

- Track performer and studio catalogs, compare them with local scenes, and save wishlists and filtered views.

### Tier Maker 0.1.0

- Rank scenes and performers on tier boards, save filtered lists, and review proposed Stash ratings before applying them.
