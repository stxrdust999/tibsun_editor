---
wiki_title: CLI and Mod Workflows
sidebar_order: 9
sidebar_group: Modules
---

`tibsun_editor` supports two complementary ways to work: an interactive desktop workbench with a **hybrid single-file / mod-project workflow**, and a standalone command-line tool (`tibsun-cli`) for inspection and batch automation.

## Hybrid Desktop Workflow

Modders switch constantly between quick one-off inspections and full mod development. The desktop workbench accommodates both without forcing heavy project setup:

### Quick Single-File Mode
You can open any standalone `.mix`, `.shp`, `.vxl`, `.tmp`, `.pal`, or `.ini` file directly from disk. It opens immediately in its dedicated studio with sensible defaults (including Auto-PAL selection) so you can inspect, convert, or edit a single asset in seconds.

### Game / Mod Folder Mode (Layered VFS)
When you point `tibsun_editor` to your *Tiberian Sun* / *Firestorm* directory (and optionally a mod folder), it builds a **layered Virtual File System (VFS)** that mirrors how the game engine resolves assets at runtime:

1. **Mod layer (highest priority):** your loose mod files and custom `.mix` archives.
2. **Firestorm layer:** expansion assets and `firestrm.ini` overrides.
3. **Vanilla Tiberian Sun layer (lowest priority):** base game archives.

Because edits live in your mod layer, **original game files are never overwritten**. This layered view also powers cross-file validation in the [[INI Editor|INI-Editor]], automatic palette lookup in [[SHP Studio|SHP-Studio]], and Frame Budget checks across all assets.

## Command-Line Interface (`tibsun-cli`)

All core binary format codecs live in pure Rust libraries shared between the desktop app and `tibsun-cli`. That means you can inspect archives, convert sprites, or build asset pipelines from scripts and CI without launching the GUI.

### MIX Commands (`tibsun-cli mix`)

| Subcommand | Purpose |
| :--- | :--- |
| `mix list <file>` | Print archive flags, entry count, and the full entry table. |
| `mix extract <file> -o <dir> [--filter <text>]` | Extract entries from a `.mix` archive, optionally filtering by name or hex ID substring. |
| `mix pack <input_dir> -o <output.mix> [--no-lmd] [--checksum]` | Pack all files in a directory into a properly ID-sorted `.mix` archive (includes `local mix database.dat` by default and optional SHA-1 checksum). |

### SHP Commands (`tibsun-cli shp`)

| Subcommand | Purpose |
| :--- | :--- |
| `shp info <file>` | Display sprite dimensions, frame count, compression breakdown, and paired `N / 2` shadow detection. |
| `shp export-png <file> --pal <palette.pal> -o <dir>` | Export every frame as `frame_NNNN.png` using the given 768-byte Westwood palette. |
| `shp import-png <inputs...> --pal <palette.pal> -o <out.shp> [--compression rle\|scanline\|raw] [--dither none\|floyd]` | Quantize and pack one or more PNG frames into a `.shp` sprite with configurable compression and optional Floyd-Steinberg dithering. |

### PAL Commands (`tibsun-cli pal`)

| Subcommand | Purpose |
| :--- | :--- |
| `pal info <file>` | Validate a 768-byte Westwood `.pal` file and inspect sample colors plus the `16..31` faction remap range. |
| `pal to-jasc <file> -o <output.pal>` | Convert a binary Westwood `.pal` file to JASC-PAL text format for external editors. |
| `pal from-jasc <file> -o <output.pal>` | Convert a JASC-PAL text file back into a 768-byte binary Westwood `.pal` file. |

## Example Automation Flow

```bash
# 1. Inspect a vanilla MIX archive and extract only SHP files
tibsun-cli mix list tibsun.mix
tibsun-cli mix extract tibsun.mix -o ./extracted --filter .shp

# 2. Export frames of a sprite to PNG using the unit palette
tibsun-cli shp export-png ./extracted/tank.shp --pal unittem.pal -o ./frames

# 3. Re-import edited PNG frames with RLE-Zero compression and pack a mod MIX
tibsun-cli shp import-png ./frames/frame_*.png --pal unittem.pal -o ./mod_build/tank.shp --compression rle
tibsun-cli mix pack ./mod_build -o expandmd99.mix --checksum
```

## Related Pages

- [[Home|Home]] — Return to the Wiki overview.
- [[Technical Overview|Technical-Overview]] — Learn how the shared Rust crates power both the desktop workbench and `tibsun-cli`.
- [[MIX Explorer|MIX-Explorer]] — Perform interactive archive browsing and Dual-Pane Drag & Drop in the desktop app.
