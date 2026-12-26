---
wiki_title: Technical Overview
sidebar_order: 3
sidebar_group: Overview
---

`tibsun_editor` is designed around a simple split: **Rust handles all the heavy binary work**, while **React and TypeScript handle the user interface**. The two sides are connected by **Tauri v2**, allowing raw image and model bytes to move directly to the screen without slow text conversions.

## High-Level Architecture

```mermaid
flowchart LR
    UI["Workbench UI (React + TypeScript)"] <-->|"Binary IPC (Raw Bytes)"| IPC["Tauri v2 Shell (src-tauri)"]
    IPC <--> Engine["Rust Engine (ts-formats & ts-mod-engine)"]
    Engine <--> Files["Game & Mod Files (.mix, .shp, .vxl, .ini)"]
```

Metadata (like file trees, headers, and validation messages) travels as lightweight structured data, while heavy payloads (decoded `.shp` frames, thumbnails, `.tmp` renders, and `.vxl` geometry) travel as raw binary buffers (`ArrayBuffer`).

## Technology Stack

### Tauri v2 (Desktop Shell)
- **What it does:** Wraps the app in a native desktop window and bridges the frontend UI with the Rust backend.
- **Why we chose it:** Unlike Electron, Tauri uses the operating system's built-in WebView instead of bundling a full Chromium browser. That keeps the installer small and memory usage low. Just as important, Tauri v2 supports direct **Binary IPC**, letting Rust send raw pixel and voxel buffers straight to the UI without encoding them as JSON or Base64.

### Rust Workspace (3 Core Crates)
All file parsing, writing, and mod validation live in a Rust workspace with **zero `unsafe` code**, completely separated from the desktop UI:

- **`ts-formats`:** Pure binary and text codecs for *Tiberian Sun* formats (`.mix`, `.shp`, `.pal`, `.vxl`, `.hva`, `.tmp`, `.pcx`, and a structure-preserving `.ini` parser). Because it has no GUI dependencies, every codec is fast and covered by automated round-trip tests.
- **`ts-mod-engine`:** The modding brain built on top of `ts-formats`. It mounts the **layered Virtual File System (VFS)** (vanilla game → *Firestorm* → mod `.mix` archives → loose mod files), reads the `tibsun.mod.toml` project manifest, runs cross-validation between `rules.ini` / `art.ini` and actual assets, and checks `.shp` **Frame Budgets**.
- **`ts-cli` (`tibsun-cli`):** A command-line tool that reuses `ts-formats` and `ts-mod-engine` directly, letting modders inspect archives, validate projects, and automate builds from a terminal or CI pipeline without opening the desktop app.

### React, TypeScript, and Vite (Frontend Workbench)
- **What it does:** Renders the 4-zone IDE workbench — Activity Bar, left Explorer, central studio tabs, right Inspector, and bottom diagnostics panel.
- **Why we chose it:** A desktop editor is a single-page application that lives entirely in memory, so server-focused frameworks like Next.js would only add unnecessary complexity. **Vite** gives near-instant reloads during development, **React** makes building complex interactive panels straightforward, and strict **TypeScript** (no `any`) keeps every data contract cleanly aligned with Rust.

### Three.js (3D Voxel Viewport)
- **What it does:** Powers the interactive 3D WebGL viewport inside [[VXL Studio|VXL-Studio]].
- **Why we chose it:** Instead of forcing modders to guess how a vehicle looks from 2D slices, Three.js renders `.vxl` models and `.hva` animations in real time with smooth camera orbit, lighting, and faction remap colors.

### CodeMirror (INI Code Editor)
- **What it does:** Powers [[INI Editor|INI-Editor]] for editing `rules.ini`, `art.ini`, and `firestrm.ini`.
- **Why we chose it:** *Tiberian Sun* `.ini` files can be tens of thousands of lines long. CodeMirror handles large text files smoothly while supporting custom syntax highlighting, inline validation markers, and quick navigation between linked sections.

### Zustand (UI State Management)
- **What it does:** Manages client-side workbench state — open tabs, active studio tools, selected palettes, zoom levels, and panel layouts.
- **Why we chose it:** Zustand is minimal and predictable, keeping UI state clean and fast while leaving heavy file caches, VFS indexing, and binary buffers on the Rust side where they belong.

## Single-File Mode vs. Mod Project Mode

Because the Rust engine is decoupled from the UI, `tibsun_editor` supports two workflows seamlessly:

- **Single-File Mode:** Open any `.mix`, `.shp`, `.vxl`, `.tmp`, `.pal`, or `.ini` directly from disk for quick inspection or edits — no setup required.
- **Mod Project Mode:** Open a folder containing a `tibsun.mod.toml` manifest to unlock the full layered VFS, live cross-file validation, and reproducible `.mix` packaging.

To learn more about working with projects and the command-line tool, see [[CLI and Mod Workflows|CLI-and-Mod-Workflows]].
