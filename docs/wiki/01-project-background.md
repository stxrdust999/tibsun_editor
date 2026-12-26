---
wiki_title: Project Background
sidebar_order: 1
sidebar_group: Overview
---

When I started modding *Command & Conquer: Tiberian Sun*, I quickly realized that the hardest part wasn't designing new units, buildings, or mechanics — it was fighting the toolchain. Even simple changes meant juggling four separate programs written in the late 1990s and early 2000s, each with its own quirks, file-handling habits, and blind spots.

## The Friction in My Day-to-Day Workflow

Adding or tweaking a single building or unit usually turned into a repetitive loop across disconnected apps:

- **Digging through `.mix` archives in XCC Mixer / XCC MIX Editor:** Browsing nested `.mix` packages meant staring at a rigid three-column interface with tiny previews. Every edit required extracting files to a scratch folder, opening them somewhere else, and manually repacking them afterward — hoping I didn't forget a file or pack it into the wrong archive.
- **Editing sprites in OS SHP Builder:** Working inside floating MDI windows made it easy to lose context. When zooming in to edit pixel by pixel, it was hard to tell how the strict 256-color palette, faction remap colors, or paired shadows would actually read at 1:1 scale in-game. Too often, a misaligned frame or broken shadow only showed up after repacking everything and launching *Tiberian Sun*.
- **Maintaining `rules.ini`, `art.ini`, and `firestrm.ini` in plain text editors:** Notepad and generic code editors have no idea what assets actually exist in your mod. A single typo in `Image=`, a missing cameo, or a mismatch between the number of frames in a `.shp` file and the sequence ranges declared in `art.ini` leads to invisible units, corrupted animations, or silent crashes at startup.
- **Guessing 3D results in 2D voxel editors:** Editing `.vxl` and `.hva` vehicle models slice by slice in 2D views forced me to mentally reconstruct what the tank or aircraft would look like in 3D, turning small visual tweaks into slow trial and error.

None of these tools talked to each other. The `.ini` editor didn't know how many frames a `.shp` had, the sprite editor didn't know which palette or `art.ini` sequence the file belonged to, and the archive browser didn't show how my mod files layered over the base game and *Firestorm*.

## Why Build a Dedicated Studio

The idea behind `tibsun_editor` was straightforward: bring the ergonomics of a modern IDE to *Tiberian Sun* modding. I wanted one desktop workbench where I could open a mod folder (or a single standalone file), see the combined game and mod file tree as the engine sees it, edit sprites, voxels, and `.ini` definitions side by side, and catch broken references or frame-budget errors immediately — before ever launching the game.

## Why Exclusively Tiberian Sun and Firestorm

Many community tools try to support the entire Westwood era — *Tiberian Dawn*, *Red Alert 1*, *Tiberian Sun*, *Red Alert 2 / Yuri's Revenge*, and even *Generals*. While broad support is useful, it also forces a lowest-common-denominator design where game-specific rules are left out or handled superficially.

By focusing **exclusively on Tiberian Sun and Firestorm**, `tibsun_editor` avoids carrying legacy format baggage (such as older LCW/Format80 encodings or `.big` archives) and can invest directly in the details that matter most to TS modders:

- Automatic palette selection (`Auto-PAL`) and accurate `16..31` faction remap previews.
- Native awareness of paired shadow frames (`N / 2`) and `art.ini` **Frame Budget** validation.
- First-class support for *Tiberian Sun* voxel normals and `.hva` hierarchies.
- A comment-preserving `.ini` parser that respects `;` comments, line endings, and `+=` lists.

To understand the file formats and classic utilities this studio builds upon, continue to [[Formats and Legacy Tools|Formats-and-Legacy-Tools]], or jump straight to [[Technical Overview|Technical-Overview]] to see how the app is put together.
