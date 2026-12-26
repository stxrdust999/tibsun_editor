---
wiki_title: TMP Viewer
sidebar_order: 8
sidebar_group: Modules
---

The **TMP Viewer** displays *Tiberian Sun* and *Firestorm* `.tmp` isometric terrain tiles. Unlike flat 2D sprites, terrain tiles in Tiberian Sun combine an isometric diamond ground surface with optional elevated geometry and depth buffers so units can pass cleanly behind cliffs, bridges, and ramps.

## What the TMP Viewer Decodes

When you open a `.tmp` file (either standalone or from inside a theater `.mix` archive such as `isotemp.mix` or `isosnow.mix`), the viewer decodes and renders all core tile layers:

| Layer | Purpose in Tiberian Sun |
| :--- | :--- |
| **Base Isometric Diamond** | The core `48×24` isometric ground tile (or multi-tile grid) that forms the map surface. |
| **Extra Graphics** | Optional overhanging or elevated pixels extending above the base diamond, used for cliffs, rocks, ramps, and terrain structures. |
| **Z-Data (Depth Buffer)** | Per-pixel height/depth values that tell the engine whether units and projectiles should render in front of or behind parts of the tile. |

## Theater Palette Rendering

Terrain tiles are tightly coupled to their theater palette (such as Temperate `isotem.pal` or Snow `isosno.pal`). The TMP Viewer integrates with **Auto-PAL** to pick the appropriate theater palette automatically when available, while letting you switch palettes from the right-hand contextual inspector to inspect how a tile looks under different theater lighting conditions.

## Multi-Tile Inspection

Many `.tmp` files contain grids of multiple sub-tiles (for example, large cliff formations, roads, or river bends). The TMP Viewer assembles the full tile layout and exposes individual sub-tile metadata (dimensions, height offsets, extra-data presence, and Z-data presence) in the inspector so you can verify terrain assets quickly without launching a map editor.

## Related Pages

- [[MIX Explorer|MIX-Explorer]] — Browse theater `.mix` archives to locate `.tmp` terrain tiles.
- [[SHP Studio|SHP-Studio]] — Edit indexed-color sprites and overlays that sit on top of terrain.
