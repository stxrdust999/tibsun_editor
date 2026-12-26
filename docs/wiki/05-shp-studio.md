---
wiki_title: SHP Studio
sidebar_order: 5
sidebar_group: Modules
---

**SHP Studio** is the sprite and cameo editor for *Tiberian Sun* and *Firestorm* `.shp` files. It replaces scattered floating MDI windows with a single workspace where drawing tools, palette controls, frame timelines, and real-scale previews stay synchronized at all times.

## SHP Compression and Format Support

*Tiberian Sun* uses the `SHP (TS)` indexed-color sprite format, where every pixel references an index (`0..255`) in a 256-color Westwood `.pal` palette and index `0` is always transparent. SHP Studio reads and writes all three native frame compression modes:

| Mode | Description |
| :--- | :--- |
| **Raw (`0/1`)** | Uncompressed pixel bytes for the frame bounding box. |
| **Scanline-Length (`2`)** | Row-encoded scanlines storing line lengths. |
| **RLE-Zero (`3`)** | Run-length encoding for transparent (`0`) runs, standard for most sprites. |

## Simultaneous 1:1 and 2:1 Pixel-Perfect Live Preview

A common pitfall in pixel art editing is adding fine details at high zoom that turn into visual noise at the game's native resolution. SHP Studio solves this with a **Live Preview** panel that renders the active frame or animation simultaneously at:

- **`1:1` native scale** — the exact size the sprite appears in *Tiberian Sun*.
- **`2:1` integer scale** — double size with crisp nearest-neighbor scaling (`pixelated`, never blurry bilinear smoothing).

Both previews update in real time as you draw on the zoomed canvas, with playback controls and onion skinning available in the bottom frame strip.

## Auto-PAL Selection and House Remap Simulation

Selecting the right palette manually for every sprite slows down browsing and editing. SHP Studio integrates **Auto-PAL**, which automatically selects the most appropriate palette based on the asset's name and context (such as `unittem.pal` for units and structures, `cameo.pal` for sidebar icons, theater palettes for terrain-matched sprites, or UI palettes for interface elements). You can override the palette at any time from the contextual inspector on the right.

For units and buildings that adapt to the owning player's color, indices **`16..31`** form the *Tiberian Sun* faction remap range. SHP Studio lets you preview **House Remap** colors live (GDI gold, Nod red, and other faction colors) without altering the underlying palette indices stored in the `.shp`.

## Paired Shadows and Auto-Shadow

In *Tiberian Sun*, unit and building sprites store their shadows in the second half of the same `.shp` file: if a sprite has `N` frames, frames `0..(N/2 - 1)` contain the artwork and frames `(N/2)..(N - 1)` contain the matching shadow masks.

SHP Studio understands this `N / 2` convention natively:
- Displays artwork and shadow frames clearly in the timeline and preview.
- Includes **Auto-Shadow** generation to project isometric shadows automatically from artwork frames, saving repetitive manual work when creating new buildings or units.

## Animation Family Guard

Buildings in *Tiberian Sun* often split their visuals across multiple related files (for example, `building.shp`, `building_a.shp`, `building_b.shp`, and `building_x.shp`). If you edit and save or close only one file in an animation family, SHP Studio detects sibling `.shp` files in the same archive or folder and alerts you so you do not accidentally ship desynchronized building animations.

## Cameo Creation Workflow (`60×48`)

Creating sidebar icons (Cameos) traditionally required switching between external image editors, template layers, and palette converters. SHP Studio integrates a dedicated **Cameo workflow**:

1. Start from built-in *Tiberian Sun* / *Firestorm* `60×48` templates (including standard frame borders, label bars, and veterancy/superweapon styling).
2. Import external images (`PNG`, `JPG`, `PCX`) with assisted cropping and composition over the template.
3. Quantize automatically to `cameo.pal` and export directly as a ready-to-use `.shp` file.

## Related Pages

- [[MIX Explorer|MIX-Explorer]] — Locate and open `.shp` files inside `.mix` archives.
- [[INI Editor|INI-Editor]] — Validate `art.ini` frame counts against your `.shp` sprites via Frame Budget diagnostics.
- [[CLI and Mod Workflows|CLI-and-Mod-Workflows]] — Batch convert `.shp` frames to and from PNG using `tibsun-cli`.
