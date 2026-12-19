# Changelog

Completionist and Tier Maker have separate version numbers.

## Unreleased

### Tier Maker

- Scene and performer details show the overall rank and matching saved lists as clickable pills. Select any pill to jump to the highlighted item on its board.
- Rankings use a single read-only lookup for common saved filters on local Stash 0.32 libraries. Other filters and unsupported database versions continue to use Stash’s search API.
- Removed the Tier Maker shortcut from Stash’s Scenes and Performers pages. Tier Maker remains available in the main navigation.

### Both plugins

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
