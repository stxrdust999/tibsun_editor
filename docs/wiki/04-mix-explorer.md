---
wiki_title: MIX Explorer
sidebar_order: 4
sidebar_group: Modules
---

The **MIX Explorer** is the file navigation and archive management hub of `tibsun_editor`. It lets you browse Westwood `.mix` archives (including nested `.mix` files inside other archives), inspect their contents, and move assets between local folders and archives without breaking the binary rules that *Tiberian Sun* and *Firestorm* expect.

## Browsing Archives and Name Resolution

Westwood `.mix` archives store entries by 32-bit hash ID rather than plain filenames. When you open a `.mix` file, `tibsun_editor` resolves entry names automatically using a three-step fallback chain:

1. **Local MIX Database (`local mix database.dat`):** reads the embedded filename table when present in the archive.
2. **Built-in Tiberian Sun name list:** matches remaining hash IDs against a curated dictionary of known *Tiberian Sun* and *Firestorm* asset names.
3. **Binary sniffing:** when an entry has no known name, inspects its raw header bytes to detect its asset type (such as SHP, PAL, VXL, TMP, or nested MIX) so you can still preview or extract it.

You can drill directly into nested `.mix` archives (for example, `expand01.mix` or `tibsun.mix` sub-archives), view archive flags such as Blowfish encryption (`ENC`) and SHA-1 integrity checksum (`SHA1`) in the status bar, and switch between list and thumbnail grid views.

## Dual-Pane Explorer and Drag & Drop

For everyday modding workflows — similar to classic XCC Mixer usage — you can open the **Dual Explorer** as a dedicated central tab. It places two independent, resizable panes side by side, each capable of displaying either a local Windows folder or an open `.mix` archive.

Both panes share full feature parity:
- Inline editable path bar with quick toolbar buttons (**Open folder**, **TS folder**, **Open .mix**, and **Refresh**).
- Search box and asset-type filter chips.
- Double-clicking a `.mix` inside a local folder opens it directly in that pane, with `..` returning to the parent folder.
- Clicking a pane focuses it so `.mix` files selected in the left sidebar open directly into the active pane.

Drag & Drop always uses **copy semantics** so source files are never silently lost:

| Direction | Behavior |
| :--- | :--- |
| **Local Folder → MIX** | Copies files into the target `.mix` archive while preserving the originals on disk. |
| **MIX → Local Folder** | Extracts selected entries directly to the destination folder. |
| **MIX → MIX** | Copies one or multiple selected entries (including from read-only nested `.mix` archives) into a physical `.mix` on disk. |

Whenever a copy or paste operation collides with an existing entry (by filename or hash ID), a confirmation dialog prompts you to either **Cancel** or **Replace**.

## Clipboard, Context Menu, Favorites, and Shortcuts

To keep file lists compact and readable, entry actions live in a keyboard-accessible **Context Menu** rather than repeated inline buttons. From the context menu — or via keyboard shortcuts — you can:

- Open an asset in its specialized studio ([[SHP Studio|SHP-Studio]], [[INI Editor|INI-Editor]], [[VXL Studio|VXL-Studio]], or [[TMP Viewer|TMP-Viewer]]) or set a `.pal` file as the active palette.
- Copy (`Ctrl+C`), paste (`Ctrl+V`), duplicate (`Ctrl+D`), rename (`F2`), delete (`Del`), or extract entries across local folders and `.mix` archives.
- Copy an entry's resolved filename or hexadecimal ID.

Each pane also includes a star toggle in its path bar to save frequently used folders or `.mix` files into the **Favorites** drawer at the top of the sidebar, alongside a dedicated **Quick Shortcuts** bar that you can customize and reorder independently of the main toolbar.

## Safe Archive Writing

Modifying a `.mix` archive is protected by strict Westwood engine invariants:

- **Sorted ID table:** every saved `.mix` has its entry table sorted in ascending signed 32-bit ID order (`id as i32`), which the game's binary search requires to locate assets reliably.
- **LMD and checksum preservation:** `local mix database.dat` is generated automatically so filenames remain readable, and existing SHA-1 checksum flags are preserved.
- **Atomic writes:** changes are written to a temporary sibling file first and swapped into place only after a complete write, preventing partial corruption.
- **Read-only nested protection:** editing in-memory nested `.mix` archives directly is intentionally blocked to avoid implicit recursive rewrites of parent archives; extract the nested archive first, edit it, and pack it back when ready.
- **Encrypted archive handling:** if you modify an originally Blowfish-encrypted `.mix`, the updated archive is saved unencrypted (fully compatible with *Tiberian Sun* / *Firestorm*) and logged clearly.

## Related Pages

- [[SHP Studio|SHP-Studio]] — Edit sprites opened directly from a `.mix` archive.
- [[CLI and Mod Workflows|CLI-and-Mod-Workflows]] — Pack, list, and extract `.mix` archives from the command line.
