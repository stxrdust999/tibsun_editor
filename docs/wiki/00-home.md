---
wiki_title: Home
sidebar_order: 0
---

Welcome to the **tibsun_editor** Wiki.

**tibsun_editor** is a modern desktop studio built with **Rust**, **Tauri v2**, and **React** for creating, inspecting, validating, and packaging mods exclusively for *Command & Conquer: Tiberian Sun* and its *Firestorm* expansion.

Instead of jumping between four disconnected legacy utilities from the late 1990s and early 2000s, `tibsun_editor` brings archive browsing, sprite editing, INI editing, 3D voxel inspection, and terrain viewing together into a single IDE-style workbench.

## Core Capabilities

- **Unified 4-Zone Workbench:** Navigate game archives and mod files on the left, open specialized studios in central tabs, inspect contextual properties on the right, and review live validation diagnostics at the bottom.
- **Layered Virtual File System (VFS):** Browse your mod's loose files, custom `.mix` packages, *Firestorm* assets, and vanilla *Tiberian Sun* archives in the exact precedence order used by the game engine.
- **Native Rust Binary Codecs:** Fast, memory-safe reading and writing for `.mix`, `.shp`, `.pal`, `.vxl`, `.hva`, `.tmp`, `.pcx`, and comment-preserving `.ini` files.
- **Real-Time Cross-Validation:** Catch broken `Image=` or `Cameo=` links and `.shp` frame-count mismatches against `art.ini` sequences before launching the game.
- **Hybrid Mod Workflow:** Open standalone files immediately for quick edits, or work inside a structured mod project (`tibsun.mod.toml`) with incremental packaging and CLI automation.

## Wiki Navigation

### Overview
- [[Project Background|Project-Background]] — Why `tibsun_editor` exists and the modding workflow problems that inspired it.
- [[Formats and Legacy Tools|Formats-and-Legacy-Tools]] — A practical guide to Tiberian Sun file formats and the classic XCC/Westwood tooling stack.
- [[Technical Overview|Technical-Overview]] — A concise, plain-language look at the architecture and technology stack behind the editor.

### Studios & Editors
- [[MIX Explorer|MIX-Explorer]] — Browsing nested `.mix` archives, dual-pane file management, and repacking.
- [[SHP Studio|SHP-Studio]] — Editing 2D sprites, palettes, faction remap colors, and paired shadows.
- [[INI Editor|INI-Editor]] — Editing `rules.ini`, `art.ini`, and `firestrm.ini` with live asset validation.
- [[VXL Studio|VXL-Studio]] — Inspecting and working with 3D `.vxl` voxel models and `.hva` animations.
- [[TMP Viewer|TMP-Viewer]] — Viewing isometric terrain tile packs.

### Automation & Workflows
- [[CLI and Mod Workflows|CLI-and-Mod-Workflows]] — Using `tibsun-cli`, `tibsun.mod.toml` projects, and repeatable mod builds.

## Quick Start

To run `tibsun_editor` locally from source, make sure you have **Rust** (`cargo` / `rustc`) and **Node.js** (`npm`) installed:

```bash
git clone <repository-url> && cd tibsun_editor
npm install
npm run tauri dev
```

To use the headless engine and command-line tools without opening the desktop app:

```bash
cargo test --workspace
cargo run -p ts-cli -- --help
```
