# Roadmap — `tibsun_editor`

Acompanhamento versionado das fases de desenvolvimento do `tibsun_editor` (foco exclusivo em **Command & Conquer: Tiberian Sun / Firestorm**).

---

## Status por Fase

| Fase | Escopo Principal | Status |
| :--- | :--- | :--- |
| **Fase 0** | Monorepo Rust Cargo Workspace + Tauri v2 + Vite/React/TS + ADRs (`docs/adr/`) + `docs/todo/` | ✅ Concluída |
| **Fase 1** | `crates/ts-formats` (`PAL`, `SHP` RLE-Zero + quantizador PNG, `MIX` Blowfish/SHA-1/LMD/aninhados) + `crates/ts-cli` | ✅ Concluída |
| **Fase 2** | Workbench IDE 4 zonas + IPC binário (`tauri::ipc::Response`) + **MIX Explorer** (5.208 nomes TS/FS, sniffing, breadcrumb, Grid Thumbnails, Packer) + **SHP & Cameo Studio** (Canvas 2D, Live Preview 1:1/2:1, Sombras, Remap `16..31`) | ✅ Concluída |
| **Fase 3** | Parser INI CST/AST preservando comentários + **VFS em camadas** + Auto-detecção TS + **Auto-PAL (`Cpalet_filter`)** + **Validador de Frame Budget** + **Editor INI CodeMirror 6** (`Ctrl+Click` Go-to-Asset, lint inline, Outline) | ✅ Concluída |
| **Fase 4** | Codecs `VXL`, `HVA`, 36 normais TS, import `.vox`/`.obj`, `TMP` 48×24 + **Voxel Studio 3D** (Three.js, fundação grid pixelada, construção por face estilo Minecraft, Simetria X/Y, HVA Player) + **TMP Viewer Isométrico** | ✅ Concluída |
| **Fase 5** | **Pipeline de Projeto de Mod (`tibsun.mod.toml`)**: compilação incremental (`PNG → SHP`, `.ini`, `.mix` com LMD), file watcher e sync reversível com a pasta do jogo (backup/deactivate) | ⏳ Próxima fase |

---

## Próxima Fase — Detalhamento da Fase 5 (Pipeline de Projeto de Mod)

- [ ] **Manifesto `tibsun.mod.toml`** (`crates/ts-mod-engine/src/manifest.rs`): nome do mod, `game_dir`, paletas padrão por pasta/regra, alvos de empacotamento (`expand02.mix`, `ecache02.mix` ou arquivos soltos) e regras de compilação de sprites/cameos.
- [ ] **Compilação Incremental** (`crates/ts-mod-engine/src/builder.rs`): cache por hash de conteúdo para compilar apenas assets alterados (`PNG`/spritesheet → `.shp` RLE-Zero, empacotamento `.mix` com `local mix database.dat` e validação de Frame Budget pré-empacotamento).
- [ ] **File Watcher & Hot-Sync** (`src-tauri/`): monitoramento da pasta do projeto com recompilação automática e sincronização não-destrutiva na pasta do Tiberian Sun (com backup automático e botão `Desativar Mod` para restaurar a instalação limpa).
- [ ] **UI de Projeto de Mod** (`src/features/mod-project/`): criação/abertura de projeto `tibsun.mod.toml`, status de build incremental, histórico de sync e acionamento rápido de build/deploy/rollback.

---

## Melhorias & Backlog Pós-Fase 5

- **Refinamento de `Auto-Sombra Isométrica` (SHP Studio):** evoluir a projeção atual para gerar silhuetas isométricas mais fiéis ao ângulo de luz/volume do Tiberian Sun (e permitir edição assistida de sombra).
- **Renderizador 3D/VXL → SHP pré-renderizado:** pipeline para renderizar modelos 3D (`.vxl` / `.vox` / `.obj`) em câmera ortográfica isométrica do TS com iluminação direcional e sombra real, gerando sprites `.shp` autênticos sem desenho manual pixel-a-pixel.
- **Capturas de tela e GIFs no `README.md`:** registrar prints/GIFs reais do Workbench completo após o fechamento da Fase 5.
- **Suporte a Áudio (`.aud`, `.bag`/`.idx`, `.wav` IMA ADPCM):** detalhado em [docs/todo/01-audio-support.md](todo/01-audio-support.md).

---

## Referências

- [docs/adr/README.md](adr/README.md) — Architecture Decision Records (`0001`..`0004`)
- [docs/ai/implementation-plan.md](ai/implementation-plan.md) — Plano técnico bruto original da sessão de concepção
- [docs/todo/README.md](todo/README.md) — Backlog futuro
