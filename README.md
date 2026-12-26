# tibsun_editor

Modern desktop studio built with **Rust + Tauri v2 + React** for creating, inspecting, and packaging **Command & Conquer: Tiberian Sun / Firestorm** mods.

### The problem it solves

Modding Tiberian Sun today still means juggling **four disconnected 90s/2000s tools**:

- **XCC Mixer / MIX Editor** to browse nested `.mix` archives, extract, and repack files (inside a rigid 3-column UI with tiny previews);
- **OS SHP Builder** to edit `.shp` sprites in floating MDI windows, where zooming in to paint pixel-by-pixel makes you lose sight of the restricted 256-color palette and mistakes only surface after repacking into `.mix`;
- **Notepad / generic text editors** to edit `rules.ini`, `art.ini`, and `firestrm.ini`, frequently causing desync between asset filenames, INI tags, and the **actual `.shp` frame count vs. sequences/ranges declared in `art.ini`**;
- **2D slice-based voxel editors**, forcing modders to guess how `.vxl` / `.hva` models will look in 3D.

`tibsun_editor` unifies this workflow into a single **IDE-style Workbench** with a layered VFS (mod files + base game `.mix` archives), native Rust binary codecs, live cross-file validation (`INI ↔ SHP/VXL/Cameo`), and a hybrid pipeline (**Mod Project** mode with incremental builds + **Standalone** direct editing of `.mix`/`.shp`).

> *Workbench screenshots and GIFs will be added in an upcoming documentation pass.*

---

## Run in 3 commands

**Prerequisites:** Rust (`cargo` / `rustc`) and Node.js (`npm`).

```bash
git clone https://github.com/stxrdust999/tibsun_editor.git && cd tibsun_editor
npm install
npm run tauri dev
```

*(To test only the binary engine and `tibsun-cli` without launching the desktop app: `cargo test --workspace` or `cargo run -p ts-cli -- --help`.)*

---

## Stack & decisions: why X and not Y

Full Architecture Decision Records live in [docs/adr/](docs/adr/README.md). Summary of the main trade-offs:

| Choice (`X`) | Rejected alternative (`Y`) | Why `X` over `Y` |
| :--- | :--- | :--- |
| **Tauri v2 + Rust** | Electron / C++ MFC | Lightweight binary and low memory footprint without bundling a full Chromium runtime, while keeping binary parsing (`MIX`, Blowfish, `SHP` RLE-Zero, `VXL`) in native Rust with zero `unsafe`. |
| **Vite + React + TypeScript** | Next.js (`output: 'export'`) | Tauri has no Node server (Server Actions, SSR, and dynamic routes add zero value). Vite gives instant HMR and a natural SPA workflow for an IDE with persistent tabs. |
| **Binary IPC (`tauri::ipc::Response`)** | JSON / Base64 over IPC | `.shp` frames, Explorer thumbnails, and voxel buffers travel as raw bytes (`ArrayBuffer`), avoiding serialization bottlenecks on sprites with hundreds of frames. |
| **Rust Workspace (`ts-formats`, `ts-mod-engine`, `ts-cli`)** | Code coupled inside `src-tauri` | Keeps pure codecs 100% GUI-independent, enabling fast round-trip tests (`cargo test`) and CLI automation (`tibsun-cli`) replacing `XCC MIX/INI CLT`. |
| **Tiberian Sun / Firestorm exclusive focus** | Full Westwood era (TD, RA1, RA2, Generals) | Drops legacy format overhead (LCW/Format80, flagless MIX, `.big`) to go deep on paired shadows, `16..31` faction remap, `art.ini` Frame Budget, and TS `.vxl` normals. |
