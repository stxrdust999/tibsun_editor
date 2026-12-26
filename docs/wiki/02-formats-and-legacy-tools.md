---
wiki_title: Formats and Legacy Tools
sidebar_order: 2
sidebar_group: Overview
---

Modding *Command & Conquer: Tiberian Sun* and *Firestorm* means working with a set of specialized binary and text formats created by Westwood Studios. Understanding how these formats fit together — and where the classic community tools struggle — makes it much easier to see how `tibsun_editor` streamlines the workflow.

## Tiberian Sun Asset Formats

### `.mix` — Archive Containers
`.mix` files are Westwood's package archives (similar in spirit to uncompressed `.zip` files) that bundle game assets together. *Tiberian Sun* uses nested `.mix` archives extensively — for example, `tibsun.mix` and `expand01.mix` contain other `.mix` files inside them.

Instead of storing plain filenames in the main header, a `.mix` archive indexes entries by a **32-bit hash ID** and requires entries to be sorted by signed 32-bit ID (`i32`) so the game engine can locate files via binary search. Human-readable filenames are recovered through an embedded `local mix database.dat` file, known-filename dictionaries, or binary sniffing. Archives can also use optional Blowfish header encryption and checksums.

### `.pal` — 256-Color Palettes
Almost all 2D graphics in *Tiberian Sun* use indexed 8-bit color, meaning each pixel stores a number from `0` to `255` that points into a `.pal` palette file. Westwood palettes are 768 bytes long (`256` colors × 3 channels) using **6-bit RGB values (`0..63`)**.

Two palette rules are essential in *Tiberian Sun*:
- **Index `0` is always transparent.** Any pixel set to `0` is invisible in-game.
- **Indices `16..31` are the faction remap range.** Pixels using these 16 indices are dynamically recolored by the engine to match each player's house color (such as GDI gold or Nod red).

Different asset types rely on specific palettes — for example, `unittem.pal` for units and buildings in temperate theater, `isotem.pal` for isometric terrain, and `cameo.pal` for sidebar icons.

### `.shp` — 2D Sprites and Animations
`.shp` files store multi-frame 2D sprites used for buildings, infantry, animations, projectiles, and sidebar cameos. *Tiberian Sun* `.shp` files support multiple per-frame compression modes: uncompressed raw (`0`/`1`), scanline-length (`2`), and **RLE-Zero (`3`)**, which efficiently compresses transparent gaps.

A key *Tiberian Sun* convention is **paired shadows (`N / 2`)**: for most buildings and infantry sprites, the first half of the frames contains the visible artwork and the second half contains the matching shadow silhouette frames. Keeping the total frame count aligned with `art.ini` (including idle, active, damaged, buildup, and shadow frames) is critical — a single missing or extra frame shifts every subsequent animation in the file.

### `.vxl` and `.hva` — 3D Voxel Models and Animations
Unlike buildings and infantry, *Tiberian Sun* vehicles, tanks, and aircraft are rendered as 3D volumetric pixel models:
- **`.vxl`** stores the 3D voxel geometry (sections, dimensions, palette color indices, and *Tiberian Sun*-specific surface normals for lighting).
- **`.hva`** stores the animation frames as hierarchical transformation matrices, telling the engine how each section (chassis, turret, barrel, legs) moves or rotates over time.

### `.tmp` — Isometric Terrain Tiles
`.tmp` files contain the isometric ground tiles that make up *Tiberian Sun* maps (cliffs, roads, shores, tib fields, and terrain transitions). Each file packs multiple diamond-shaped cells rendered on a 2:1 isometric grid, along with height/elevation data and optional extra graphics.

### `.ini` — Game Rules and Art Definitions
All gameplay logic and asset wiring live in plain-text `.ini` files — primarily `rules.ini`, `art.ini`, `firestrm.ini`, and `artfs.ini`. These files define unit stats, weapons, tech trees, and links to binary assets via keys like `Image=`, `Cameo=`, and `Sequence=`. Because mods rely heavily on comments (`;`), exact section ordering, line endings, and list-append operators (`+=`), editing them safely requires preserving the original file structure rather than rewriting it from scratch.

## The Classic Modding Stack (XCC Utilities & Friends)

For more than two decades, the *Tiberian Sun* community has relied on a classic set of Windows utilities:

- **XCC Mixer** and **XCC MIX Editor:** The standard tools for browsing nested `.mix` archives, extracting assets, converting basic formats, and repacking `.mix` files.
- **OS SHP Builder:** The go-to sprite editor for creating, importing, and editing `.shp` frames, palettes, and shadows.
- **Voxel Section Editor (VXLSE):** The classic editor for `.vxl` and `.hva` vehicle models, built around 2D layer/slice editing.
- **Notepad / Notepad++:** Used for manually editing `rules.ini`, `art.ini`, and expansion `.ini` files.

These tools kept the community alive for years and remain important historical references, but using them together today comes with clear practical drawbacks:

- **Fragmented workflow:** Moving between four separate apps for a single asset means constant manual extracting, saving, and repacking.
- **Aging desktop UX:** Legacy MFC/Delphi interfaces rely on rigid layouts, tiny previews, or floating MDI windows that make comparing assets and checking 1:1 in-game appearance awkward.
- **Zero cross-file awareness:** None of the classic tools check whether an `art.ini` entry matches a `.shp` file's actual frame count, whether a cameo exists, or which `.mix` layer overrides another.
- **Slow 3D iteration:** Editing voxel models through flat 2D slices makes it hard to judge proportions and lighting until you test them inside the game.

`tibsun_editor` replaces this scattered workflow with dedicated, integrated studios inside a single workbench: [[MIX Explorer|MIX-Explorer]], [[SHP Studio|SHP-Studio]], [[INI Editor|INI-Editor]], [[VXL Studio|VXL-Studio]], and [[TMP Viewer|TMP-Viewer]]. To see how the application is architected under the hood, read [[Technical Overview|Technical-Overview]].
