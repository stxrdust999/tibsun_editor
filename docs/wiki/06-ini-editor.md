---
wiki_title: INI Editor
sidebar_order: 6
sidebar_group: Modules
---

The **INI Editor** is built for editing *Tiberian Sun* and *Firestorm* configuration files — most notably `rules.ini`, `art.ini`, and `firestrm.ini` — inside a CodeMirror-powered code view paired with real-time mod diagnostics.

## Non-Destructive INI Editing

Standard INI parsers discard comments, reorder keys, normalize line endings, or choke on Westwood's `+=` append operator. That breaks carefully organized mod files and creates noisy diffs.

`tibsun_editor` uses a custom **non-destructive CST/AST INI parser** that preserves every detail of the original file when reading and saving:

- **100% of comments (`;`)** stay in their exact positions, whether standalone or inline.
- **Line endings (`CRLF` or `LF`)** and blank lines are preserved as authored.
- **Original section and key order** remain untouched.
- **Westwood `+=` syntax** (used to append items to lists like `[BuildingTypes]` or `[VehicleTypes]`) is handled natively without losing entries.

## Cross-File Validation (`INI ↔ Assets`)

One of the most frustrating parts of *Tiberian Sun* modding is silent failure: a typo in `rules.ini` or `art.ini`, a missing cameo, or a mismatched sprite reference often causes invisible units, missing icons, or crashes with no helpful error message from the game.

When working with your game or mod files, the INI Editor runs real-time **cross-file validation** in the background and surfaces problems in the bottom diagnostics panel:

- Checks that `Image=` and `Art` references in `rules.ini` resolve to valid sections in `art.ini`.
- Verifies that referenced `.shp` sprites, `.vxl` / `.hva` voxel models, and `Cameo=` icons actually exist in the active virtual file system (VFS).
- Highlights missing or broken links immediately so you can fix them before launching the game.

## Frame Budget Calculation

*Tiberian Sun* calculates sprite frame indices dynamically from `art.ini` animation keys (such as `Start`, `LoopStart`, `LoopEnd`, `Frames`, `Facings`, and building damage states). If the configured animation range exceeds the actual number of frames in the `.shp` file — especially when accounting for paired `N / 2` shadow frames — the game renders glitches or crashes.

The INI Editor computes the **Frame Budget** automatically by comparing `art.ini` animation definitions against the real frame count of the linked `.shp` asset, flagging out-of-bounds definitions right inside the workbench.

## Related Pages

- [[SHP Studio|SHP-Studio]] — Inspect and adjust frame counts when Frame Budget diagnostics report a mismatch.
- [[CLI and Mod Workflows|CLI-and-Mod-Workflows]] — Understand how the layered VFS resolves `rules.ini`, `art.ini`, and `firestrm.ini` across vanilla, Firestorm, and mod folders.
