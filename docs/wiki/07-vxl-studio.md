---
wiki_title: VXL Studio
sidebar_order: 7
sidebar_group: Modules
---

**VXL Studio** is the 3D voxel model editor and viewer for *Tiberian Sun* and *Firestorm* `.vxl` units and their `.hva` animation skeletons. Instead of forcing you to edit 2D cross-section slices one layer at a time like legacy tools, it provides an interactive 3D viewport built on Three.js.

## 3D Viewport and Reference Grid

Opening a `.vxl` file loads the model into a hardware-accelerated 3D canvas with:
- A **voxel-aligned reference grid** showing X, Y, and Z axes so you can judge unit proportions accurately against the *Tiberian Sun* engine scale.
- Camera orbit, pan, and zoom controls, plus isometric angle inspection to preview how the vehicle or aircraft will read in-game.
- Live palette rendering with *Tiberian Sun* house remap (`16..31`) previewing.

## Face-Based 3D Voxel Editing

VXL Studio uses an intuitive, block-style workflow directly on the 3D model:
- **Add / Extrude:** click any exposed voxel face to place a new voxel adjacent to that face.
- **Remove:** click an existing voxel to carve it out.
- **Paint:** apply palette colors directly onto voxel surfaces.
- **Symmetry planes:** mirror edits across axes to build balanced hulls, wings, and turrets quickly.

## Importing `.vox` and `.obj` Models

If you prefer authoring models in external tools, VXL Studio includes a built-in import pipeline for:
- **MagicaVoxel (`.vox`)** — imports voxel grids directly while remapping colors to the active *Tiberian Sun* `.pal` palette.
- **Wavefront (`.obj`)** — voxelizes polygonal meshes into a `.vxl` volume fitted to *Tiberian Sun* bounds.

During import (and after editing), VXL Studio **quantizes colors to the Westwood palette** and **automatically recalculates Tiberian Sun lighting normals** so the model shades cleanly under the game's directional lighting tables without manual normal painting.

## `.hva` Section Hierarchy and Animations

In *Tiberian Sun*, multi-part vehicles (such as a tank hull, rotating turret, and recoiling barrel) pair a `.vxl` model with an `.hva` (Hierarchical Voxel Animation) file that stores per-section transformation matrices across frames.

VXL Studio inspects the `.hva` alongside the `.vxl`, letting you:
- Browse individual model sections (hull, turret, barrel, limbs, or props) in the contextual inspector.
- Inspect section transforms and scrub through `.hva` animation frames in 3D to verify alignment and pivot points before testing in-game.

## Related Pages

- [[Formats and Legacy Tools|Formats-and-Legacy-Tools]] — Background on Westwood `.vxl` / `.hva` formats and how legacy tools handled them.
- [[MIX Explorer|MIX-Explorer]] — Browse and open `.vxl` and `.hva` pairs directly from `.mix` archives.
