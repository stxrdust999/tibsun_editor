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
| **Fase 5** | **Pipeline de Projeto de Mod (`tibsun.mod.toml`)**: manifesto declarativo, INI Delta + Merge CST/AST lossless (`merge`/`override`), compilação incremental (`PNG → SHP`, `.ini`, `.mix` com LMD), file watcher com debounce e sync reversível com a pasta do jogo (backup/deactivate) | ✅ Concluída |

---

## Melhorias de UX & Dual-Pane Explorer (Fora do Planejamento Inicial)

Evoluções ergonômicas incorporadas após a Fase 4 para aproximar a produtividade de gerenciamento de arquivos do **XCC Mixer** dentro do Workbench em 4 zonas (detalhadas no [ADR-0005](adr/0005-adotar-shadcn-ui-base-ui-e-explorer-dual-pane-com-drag-and-drop.md)):

- [x] **Tooltips `shadcn/ui` (Base UI) na `ActivityBar`:** substituição de `title` nativos por tooltips posicionados à direita com rótulo e atalho de teclado (`<kbd>`).
- [x] **Pasta do Jogo sempre aberta por padrão no `MIX Explorer`:** lista de `.mix` detectados na instalação do Tiberian Sun expandida no topo da sidebar para abertura/foco em 1 clique, botão explícito `X` para fechar cada `.mix` aberto e modo simplificado quando o `Dual Explorer` está ativo (roteando cliques para o painel focado com badges `ESQ`/`DIR`).
- [x] **Context Menu `shadcn/ui` nos itens do `MIX Explorer`:** ações contextuais (*Entrar no MIX* / *Abrir no Estúdio* / *Ativar Paleta*, *Extrair / Salvar como...*, *Copiar nome* e *Copiar ID Hex*) em lista, grid e arquivos abertos, removendo botões inline e liberando espaço horizontal.
- [x] **Breadcrumb `shadcn/ui` fino (`h-4`) abaixo da `TabBar`:** trilha de navegação compacta (`WorkbenchBreadcrumbBar`) promovida para a área central e removida de dentro do `MIX Explorer`.
- [x] **Painel de Problemas e Logs redimensionável (`Resizable` `shadcn/ui`):** divisão vertical com `react-resizable-panels` permitindo ajustar livremente a altura do `BottomPanel`.
- [x] **Aba central `Dual Explorer` estilo XCC Mixer:** aba dedicada (`kind: "dual-explorer"`) com dois painéis independentes lado a lado com paridade completa (`Abrir pasta...`, `Pasta do TS`, `Abrir .mix`, `Atualizar`, barra de caminho editável inline, busca + chips de filtro por tipo, foco visual por painel e abertura in-pane de `.mix`), separados por alça redimensionável.
- [x] **Drag & Drop (cópia) entre painéis Windows ↔ MIX:** extração direta `MIX → Windows` e inserção `Windows → MIX` (`mix_insert_files`) com modal de confirmação de substituição em conflitos (case-insensitive) e escrita atômica preservando `local mix database.dat` (LMD), `SHA-1` e ordenação por `id as i32`.
- [x] **Drag & Drop direto `MIX → MIX` (`mix_copy_entries`):** cópia em lote de entradas (multi-seleção) diretamente entre painéis `.mix` no `Dual Explorer`, com bloqueio de drop no mesmo `.mix`, modal de confirmação de sobrescrita para conflitos por ID ou nome, preservação de entradas nomeadas (LMD) e anônimas por ID bruto, suporte a origem em MIX aninhado em memória e escrita atômica no `.mix` destino.
- [x] **Menu de contexto completo (`<Kbd>`), clipboard cruzado, Favoritos e Atalhos Rápidos no `Dual Explorer`:** primitivo `Kbd` (`src/components/ui/kbd.tsx`) exibindo atalhos (`Ctrl+C`, `Ctrl+V`, `Ctrl+D`, `F2`, `Del`) nos menus contextuais; comandos IPC dedicados para manipulação de arquivos e entradas (`fs_copy_files`, `fs_rename_entry`, `fs_duplicate_files`, `mix_rename_entry`, `mix_duplicate_entries`); clipboard interno cruzado (`Windows ↔ MIX` e `MIX ↔ MIX`); sistema de **Favoritos** (estrela no input de caminho + drawer `Favoritos` no topo do `MIX Explorer`) e barra de **Atalhos Rápidos mapeáveis e organizáveis** separada dos 3 botões fixos da toolbar.
- [x] **Alerta de conjunto de animação SHP:** guarda (`shpFamilyGuard`) ao salvar ou fechar um `.shp` alterado que pertence a um conjunto relacionado (`building.shp` ↔ `building_a.shp`, `building_b.shp`, `building_x.shp`), avisando quando apenas um arquivo do conjunto foi modificado.
- [x] **Chips `ENC` e `SHA1` na `StatusBar`:** indicadores de criptografia Blowfish e checksum SHA-1 do `.mix` ativo movidos para a barra inferior, entre a pasta do jogo e a contagem de MIX abertos.
- [x] **Deduplicação da busca:** remoção dos gatilhos redundantes da `TabBar` e `StatusBar`, mantendo apenas o botão da `ActivityBar` e o atalho global `Ctrl+P`.

---

## Fase 5 — Pipeline de Projeto de Mod (Concluída)

Detalhamento das entregas da Fase 5 (decisão arquitetural registrada no [ADR-0008](adr/0008-adotar-pipeline-de-projeto-de-mod-build-incremental-e-sync-reversivel.md)):

- [x] **Manifesto `tibsun.mod.toml`** (`crates/ts-mod-engine/src/manifest.rs`): nome do mod, `game_dir`, diretórios configuráveis (`[paths]`), paletas padrão, modo INI (`merge`/`override`), alvos de empacotamento (`expand02.mix`, `ecache02.mix` ou arquivos soltos), regras de compilação de sprites/cameos (`[[sprites]]`) e scaffold inicial (`init_scaffold`).
- [x] **INI Delta + Merge CST/AST Lossless** (`crates/ts-mod-engine/src/ini_merge.rs`): modo `ini_mode = "merge"` (padrão) aplicando arquivos INI delta sobre a base do `GameVfs` preservando 100% dos comentários (`;`), `CRLF`/`LF` e ordem original, suportando remoção `!Chave` e resolvendo `+=` em listas de registro TS (`[BuildingTypes]`, `[VehicleTypes]`, etc.) sem duplicatas, além da opção `ini_mode = "override"`.
- [x] **Compilação Incremental** (`crates/ts-mod-engine/src/builder.rs`): cache SHA-1 em `.tibsun/build/cache.json` para compilar apenas assets alterados (`PNG`/spritesheet/pasta de PNGs → `.shp` RLE-Zero/Scanline/Raw, empacotamento `.mix` com `local mix database.dat` e validação cruzada + Frame Budget pré-empacotamento).
- [x] **Sync Reversível & CLI de Mod** (`crates/ts-mod-engine/src/sync.rs` e `crates/ts-cli/src/commands/mod_project.rs`): sincronização não-destrutiva para a pasta do Tiberian Sun com backup automático em `.tibsun/backup/` (`sync_state.json` + arquivos originais), ação `Desativar Mod` restaurando byte-a-byte e subcomando `ts-cli mod` (`init`, `build`, `validate`, `sync`, `deactivate`).
- [x] **File Watcher & Hot-Sync** (`src-tauri/`): monitoramento da pasta do projeto com `notify` e debounce (ignorando `.tibsun/`), emitindo eventos para recompilação automática e sincronização opcional (`Hot-Sync`) sem acoplar `ts-mod-engine` à camada desktop.
- [x] **UI de Projeto de Mod** (`src/features/mod-project/`): criação/abertura de projeto `tibsun.mod.toml`, edição visual do manifesto e regras `[[sprites]]`, status de build incremental com resumo de merges INI e diagnósticos no inspetor contextual, histórico de sync e acionamento rápido de build/deploy/rollback.

---

## Melhorias & Backlog Pós-Fase 5

- [x] **Capturas de tela no `README.md`:** 6 screenshots reais do Workbench (SHP Studio, Voxel Studio, Dual Explorer, TMP Viewer e INI Editor) adicionados em `docs/screenshots/` com `README.md` atualizado em `en-US`.
- [x] **Configurações do Aplicativo e Internacionalização (`pt-BR` / `en-US`):** botão de Configurações na `ActivityBar` (`Ctrl+,`), modal com seções (Geral/Idioma, Caminhos & Jogo, Editores, Integrações) e camada `src/i18n/` tipada com Zustand ([ADR-0009](adr/0009-adotar-configuracoes-globais-e-i18n-tipado-com-zustand.md)).
- [ ] **Refinamento de `Auto-Sombra Isométrica` (SHP Studio):** evoluir a projeção atual para gerar silhuetas isométricas mais fiéis ao ângulo de luz/volume do Tiberian Sun (e permitir edição assistida de sombra).
- [ ] **Renderizador 3D/VXL → SHP pré-renderizado:** pipeline para renderizar modelos 3D (`.vxl` / `.vox` / `.obj`) em câmera ortográfica isométrica do TS com iluminação direcional e sombra real, gerando sprites `.shp` autênticos sem desenho manual pixel-a-pixel.
- [ ] **Suporte a Áudio (`.aud`, `.bag`/`.idx`, `.wav` IMA ADPCM):** detalhado em [docs/todo/01-audio-support.md](todo/01-audio-support.md).

---

## Referências

- [docs/adr/README.md](adr/README.md) — Architecture Decision Records (`0001`..`0009`)
- [docs/ai/implementation-plan.md](ai/implementation-plan.md) — Plano técnico bruto original da sessão de concepção
- [docs/todo/README.md](todo/README.md) — Backlog futuro
