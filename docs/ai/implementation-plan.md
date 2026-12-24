# Plano de Arquitetura e Produto — `tibsun_editor`

> [!NOTE]
> Documento vivo de planejamento para iteração contínua. Nenhum arquivo do repositório será criado até a aprovação explícita da fase que decidirmos iniciar.

---

## 1. Diagnóstico dos Gargalos Atuais (Por que o Workflow Legado Trava)

A análise do código-fonte do **OS SHP Builder 3.3x** (`Delphi/VCL`) e do **XCC Utilities** (`C++/MFC`), somada às dores reais de uso diário, evidencia cinco gargalos centrais que o `tibsun_editor` precisa eliminar na raiz:

````carousel
![OS SHP Builder 3.37 — UI MDI com janelinhas soltas, sidebar rígida e opções de cameo/templates escondidas em menus no topo](C:/Users/artpl/.gemini/antigravity/brain/4b9d8cd9-daa4-42a7-8b32-402e07b73e11/.user_uploaded/media_1798035836739_6bb36ae8.jpg)
<!-- slide -->
![XCC Mixer 1.46 — 3 colunas rígidas (2 de navegação pouco ergonômicas) e preview lateral mínimo](C:/Users/artpl/.gemini/antigravity/brain/4b9d8cd9-daa4-42a7-8b32-402e07b73e11/.user_uploaded/media_1798035857296_d5dfbaf0.jpg)
````

### Mapa Dor → Solução no `tibsun_editor`

| Gargalo Atual | Causa Raiz nas Ferramentas Legadas | Solução Arquitetural & de UX no `tibsun_editor` |
| :--- | :--- | :--- |
| **1. Ping-pong entre 4 apps** (XCC Mixer, OS SHP Builder, Notepad, Windows Explorer) | Cada formato vive em um `.exe` isolado; exige extrair → editar → converter → reempacotar no `.mix` → descobrir erro só no jogo. | **Workbench único estilo IDE** com **VFS em camadas** (arquivos do mod + `.mix` do jogo na mesma árvore). Edição, preview, validação e build/sync acontecem no mesmo app. |
| **2. Dessincronização Assets ↔ INIs** (`rules.ini`, `art.ini`, `firestrm.ini`) | Edição em texto puro sem consciência dos binários: nomes de tags errados, `Image=`/`Cameo=` quebrados e **descompasso entre o total de frames do `.shp` e os intervalos/sequências declarados no `art.ini`**. | **Validador Cruzado em tempo real** no Rust (`ts-mod-engine`) que lê o `frame_count` real do `.shp` (com ou sem sombras pareadas) e valida cada `Start`, `Length`, `LoopStart/End`, `ActiveAnim*` e `[InfantrySequence]` do `art.ini`, além de **reproduzir as sequências do INI direto no SHP Studio**. |
| **3. Perda de contexto ao editar SHP com zoom alto** | Sprites de baixa resolução + paleta de 256 cores só fazem sentido visual quando o olho mistura os pixels em escala `1×/2×`; no zoom alto vira ruído abstrato. | **Mini-Preview Live 1:1 / 2:1 sempre visível** (estilo Aseprite) atualizado em tempo real a cada pincelada — com opção de rodar a animação em loop no preview 1:1 enquanto você edita o frame parado no zoom, sobre fundo isométrico real do TS (temperate/snow) + *onion-skinning* + camada de referência. |
| **4. UI legada confusa** (MDI no SHP Builder; 2 colunas + preview minúsculo no XCC Mixer) | Ferramentas de cameo/templates escondidas em menus superiores; navegação em 2 painéis sem busca fuzzy, sem thumbnails e com preview estático pequeno. | **Layout Workbench com Abas + `Ctrl+P` (Quick Open)** em qualquer `.mix` ou pasta; **modo Lista ou Grid de Thumbnails** no Explorer; **Inspetor Contextual** à direita que adapta os controles ao tipo de arquivo aberto (Cameo Studio, Paleta/Remap, Propriedades MIX, Outline INI). |
| **5. Edição de Voxels (`.vxl`/`.hva`) limitada a fatias 2D** | Ferramentas antigas exigem "imaginar o 3D" editando camadas 2D isoladas, sem feedback imediato de volume, iluminação ou animação `.hva`. | **Voxel Studio 3D em WebGL (Three.js)** com visualização real em 3D, tabela de 36 normais do TS, player de `.hva` e evolução para **edição direta em 3D** (adicionar/remover/pintar voxels por face, espelhamento simétrico, auto-cálculo de normais e fatias 2D sincronizadas em tempo real com a viewport 3D). |

---

## 2. Escopo Acordado

- **Jogo alvo:** Exclusivo **Tiberian Sun / Firestorm** (sem overhead de compatibilidade de TD, RA1, RA2 ou Generals).
- **Stack:** **Tauri v2 + Rust Cargo Workspace + Vite + React + TypeScript** (Tailwind CSS, Zustand, CodeMirror 6, Three.js).
- **Fluxo de Trabalho Híbrido:**
  - **Modo Projeto de Mod (`tibsun.mod.toml`)**: pasta limpa com fontes modernos (`PNG`/spritesheets, `.ini`, `.pal`, `.vxl`/`.hva`) + build incremental automático para `.shp`/`.mix` (com `local mix database.dat`) + sync reversível para a pasta do jogo.
  - **Modo Avulso**: abrir, inspecionar, editar e salvar qualquer `.mix`, `.shp`, `.pal`, `.tmp`, `.vxl`, `.hva` ou `.ini` diretamente do disco.

---

## 3. Arquitetura do Sistema

```mermaid
flowchart TB
    subgraph Frontend ["Frontend (Vite + React + TypeScript)"]
        UI_WB["Workbench IDE (Abas, Quick Open Ctrl+P, Inspetor Contextual, Diagnósticos)"]
        UI_MIX["Asset & MIX Explorer (Árvore + Grid de Thumbnails + Packer)"]
        UI_SHP["SHP & Cameo Studio (Canvas 2D + Live Preview 1:1 + Sequências INI)"]
        UI_INI["INI / Rules / Art Editor (CodeMirror 6 + Frame Budget + Go-to-Asset)"]
        UI_VXL["VXL/HVA Studio 3D (Three.js) & TMP Isometric Viewer"]
    end

    subgraph Tauri ["src-tauri (Ponte IPC Tauri v2)"]
        CMD["Commands JSON (metadados, ações, diagnósticos, build)"]
        BIN["ipc::Response Binário (RGBA / Voxel Buffers sem Base64)"]
        WATCH["File Watcher & Hot-Sync"]
    end

    subgraph RustWorkspace ["Rust Workspace (crates/)"]
        MOD["ts-mod-engine (VFS em camadas, Build Pipeline, Validador INI↔Assets/Frames)"]
        FMT["ts-formats (Codecs puros TS/FS: MIX, SHP, PAL, TMP, VXL, HVA, INI)"]
        CLI["ts-cli (CLI para automação e CI)"]
    end

    UI_WB --> CMD
    UI_SHP --> BIN
    UI_VXL --> BIN
    UI_MIX --> CMD
    UI_INI --> CMD
    WATCH --> UI_WB

    CMD --> MOD
    BIN --> MOD
    WATCH --> MOD
    CLI --> MOD
    MOD --> FMT
```

### Princípios Arquiteturais
1. **Separação estrita Core vs. UI**: toda lógica de formato binário vive em `crates/ts-formats` (sem dependência de Tauri ou GUI), permitindo testes automatizados rápidos e reutilização direta no `ts-cli`.
2. **IPC Binário Zero-Overhead**: frames decodificados de SHP, thumbnails do Explorer e geometria de voxels trafegam via `tauri::ipc::Response` (`ArrayBuffer` cru), evitando conversão JSON/Base64.
3. **VFS em Camadas (Resolução fiel ao Tiberian Sun)**:
   `Pasta do Mod (overrides/fontes)` → `expand01..99.mix` → `ecache*.mix` → `tibsun.mix` / `firestrm.mix` (com suporte transparente a `.mix` aninhados).

---

## 4. Design de UX — Otimizando a Interface do Workbench

Para substituir o modelo MDI do OS SHP Builder e as 3 colunas rígidas do XCC Mixer, o `tibsun_editor` adotará um **Workbench unificado em 4 zonas fixas e redimensionáveis**:

```text
┌────┬──────────────────────┬──────────────────────────────────────────┬─────────────────────────┐
│    │ EXPLORER (Unificado) │ ABAS ABERTAS: [gdiweap.shp] [art.ini]    │ INSPETOR CONTEXTUAL     │
│ A  │ [Mod] [MIX] [Busca]  ├──────────────────────────────────────────┤                         │
│ c  │                      │                                          │ ┌─────────────────────┐ │
│ t  │ ▾ tibsun.mix         │           CANVAS PRINCIPAL               │ │ LIVE PREVIEW 1:1/2:1│ │
│ i  │   ▾ conquer.mix      │     (Zoom 400%-3200% pixel-perfect       │ │ [▶ Play] [Terreno]  │ │
│ v  │     ▪ gdiweap.shp    │      com grid, onion-skin, sombras       │ │ [Facção: GDI/Nod]   │ │
│ i  │     ▪ weapicon.shp   │      e camada de referência)             │ └─────────────────────┘ │
│ t  │   ▾ local.mix        │                                          │                         │
│ y  │     ▪ rules.ini      │                                          │ PALETA (unittem.pal)    │
│    │     ▪ art.ini        │                                          │ [0: Transp] [16-31:Rem] │
│ B  │                      ├──────────────────────────────────────────┤ [Rampas agrupadas]      │
│ a  │ [Lista | Thumbnails] │ TIMELINE / SEQUÊNCIAS DO art.ini         │                         │
│ r  │                      │ [0..15] [Sombras: 16..31] [Walk|Fire]    │ CAMEO / FERRAMENTAS     │
├────┴──────────────────────┴──────────────────────────────────────────┴─────────────────────────┤
│ PAINEL INFERIOR: [Problemas (3)] [Build & Sync Log] [Diff do Mod]                              │
│ ⚠ art.ini:142 [GDIWEAP] ActiveAnimStart+Length (18) excede frames de gdiweap.shp (15 frames)   │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Detalhes de Ergonomia por Módulo

#### A. Asset & MIX Explorer (substituindo o XCC Mixer)
- **Navegação unificada em 1 árvore + `Ctrl+P` (Quick Open)**: em vez de duas colunas concorrentes de disco e MIX, a sidebar alterna/unifica **Projeto do Mod** e **MIX Explorer** (incluindo `.mix` aninhados como pastas normais).
- **Modo Lista vs. Modo Grid de Thumbnails**: ao abrir uma pasta/MIX cheia de sprites ou cameos, um clique alterna para uma grade visual de thumbnails renderizados com a paleta certa (auto-detectada pelo tipo/extensão).
- **Ações sem atrito**: duplo clique abre o arquivo direto em uma aba do editor (sem extrair manualmente para pasta temporária); drag-and-drop insere/substitui arquivos no `.mix` ou converte `PNG → SHP` automaticamente.

#### B. SHP & Cameo Studio (substituindo o OS SHP Builder)
- **Live Preview 1:1 / 2:1 acoplado ao Inspetor**: resolve diretamente o problema de perder a noção visual no zoom alto. Enquanto você edita pixel-a-pixel em `800%`, o preview ao lado mostra o resultado real em `1×` ou `2×` — podendo inclusive rodar a animação em loop e sobrepor o sprite em um **tile de terreno real do TS** (Temperate/Snow) com a **cor de facção** selecionada.
- **Paleta inteligente por rampas + Remap**: além da grade 16×16 tradicional, destaque visual claro do índice `0` (transparência) e da faixa `16..31` (cores remapeáveis de facção) com preview instantâneo de GDI/Nod/cores customizadas.
- **Painel de Cameo de primeira classe**: ao abrir/criar um cameo (`60×48`), o Inspetor Contextual expõe diretamente os presets de bevel TS, backgrounds, barra de texto, fonte pixelada e ícone de veterania — nada escondido em menus de topo.
- **Sombras pareadas conscientes**: visualização simultânea (sprite + sombra translúcida sobreposta), gerador de auto-sombra isométrica e sincronização automática ao inserir/remover frames para nunca quebrar o pareamento `N / 2`.
- **Pipeline PNG/Spritesheet não-destrutivo**: importar PNG único, sequência ou spritesheet com preview em tempo real da quantização para a paleta TS (dithering configurável + trava de cores de remap).

#### C. INI / Rules / Art Editor (substituindo o Notepad)
- **CodeMirror 6 com gramática TS INI**: syntax highlighting, folding de seções `[...]`, busca rápida de seções e preservação integral de comentários (`;`).
- **Validação de Frame Budget & Referências Cruzadas**:
  - Verifica se `Image=`, `Cameo=`, `Buildup=`, `ActiveAnim=` existem no VFS (mod ou `.mix` do jogo).
  - **Cruza os números de frame do `art.ini` com o `.shp` real**: valida `Start + Length`, `LoopStart/LoopEnd`, `Shadow` e todas as linhas de `[InfantrySequence]` (`Ready`, `Guard`, `Walk`, `FireUp`, `Die1`, etc.), apontando exatamente qual tag está fora dos limites do arquivo SHP.
- **Hover & `Ctrl+Click` para Asset**: passar o mouse sobre `Image=GDIWEAP` ou `Cameo=WEAPICON` mostra preview imediato; `Ctrl+Click` abre o `.shp`/`.vxl` em uma nova aba.

#### D. Voxel Studio 3D (`.vxl` / `.hva`) & TMP Viewer
- **Fase 4A (Viewer 3D + Inspeção HVA)**: renderização WebGL (`Three.js` com `InstancedMesh`), iluminação fiel usando a tabela de 36 normais do Tiberian Sun, player de animação `.hva` frame-a-frame, controle de rotação de turret/seções e preview de remap de facção.
- **Fase 4B (Edição 3D de Voxels estilo construção por blocos + Importação)**:
  - **Fundação Grid Pixelada 3D**: base quadriculada correspondente às dimensões de cada cubo/voxel do modelo para referência espacial clara de onde começar a construir.
  - **Construção direta em 3D ("estilo Minecraft")**: rotacionar livremente a câmera 3D, clicar em uma face de um voxel adjacente (raycasting por normal da face) para empilhar o próximo bloco, remover blocos, pintar cores/remap por face, com espelhamento simétrico nos eixos e recálculo automático de normais TS.
  - **Importação de modelos externos**: pipeline de importação de `.vox` (MagicaVoxel) e `.obj` com voxelização e quantização automática para a paleta do TS.
- **TMP Viewer**: renderização isométrica 48×24 completa com toggle de `ExtraData`, `Z-Data`, `Height/Ramp` e cor de radar.

---

## 5. Especificação Técnica dos Crates Rust

### `crates/ts-formats`
Codecs binários puros baseados nas especificações do XCC (`cc_structures.h`, `mix_file.cpp`, `mix_decode.cpp`, `shp_ts_file.h`, `vxl_file.h`, `hva_file.h`, `tmp_ts_file.h`) e OS SHP Builder (`Shp_File.pas`, `Palette.pas`, `SHP_Shadows.pas`, `SHP_Cameo.pas`):

- **`mix`**: leitura/escrita de `.mix` TS/FS (flags `checksum` SHA-1 20 bytes e `encrypted` Blowfish com chave pública Westwood de 80 bytes → 56 bytes), hash CRC32 de nomes, acesso por sub-range (`Read + Seek`) para MIX aninhados, leitura/escrita de `local mix database.dat` (LMD) e tabela embutida de nomes conhecidos do TS/FS.
- **`pal`**: `.pal` Westwood 6-bit RGB (768 bytes), JASC-PAL 8-bit, remap de facção (índices `16..31`) e quantizador perceptivo `RGBA → u8` preservando transparência (`0`).
- **`shp`**: header TS (8 bytes) + headers de frame (24 bytes), codecs de compressão `0/1` (raw), `2` (scanline-length) e `3` (RLE-Zero), cálculo automático de bounding box e cor de radar, sombras pareadas e composição de cameos.
- **`ini`**: parser CST/AST específico de Tiberian Sun preservando comentários, espaços e ordem original; extrator estruturado de referências e sequências de frames (`art.ini` / `rules.ini` / `firestrm.ini`).
- **`vxl` & `hva`**: leitura/escrita de seções, spans, normais TS (36 vetores) e matrizes de transformação `3×4` por frame.
- **`tmp`**: leitura de tiles isométricos 48×24 TS (`ExtraData`, `Z-Data`, altura, tipo de terreno, rampa e radar RGB).

### `crates/ts-mod-engine`
- **`manifest.rs`**: configuração `tibsun.mod.toml` (diretório do jogo, paletas padrão por tipo, regras de build de PNG→SHP, empacotamento em `.mix` alvo).
- **`vfs.rs`**: índice unificado em memória sobre pasta do mod + `.mix` do jogo + `.mix` aninhados.
- **`validator.rs`**: engine de diagnósticos cruzados (referências de arquivo, existência de `.vxl`/`.hva`, validação de **Frame Budget** entre `art.ini`/`[InfantrySequence]` e `frame_count` real dos `.shp`).
- **`builder.rs`**: compilação incremental por hash de conteúdo + geração de `.mix` com LMD + sync seguro e reversível com o diretório do jogo.

---

## 6. Roadmap Incremental

| Status | Fase | Entregável Principal | Valor Desbloqueado |
| :---: | :--- | :--- | :--- |
| `[x]` | **Fase 0** | Scaffold do Monorepo (Cargo Workspace + Tauri v2 + Vite/React/TS/Tailwind) + ADRs iniciais em `docs/adr/` | Base limpa e pronta para desenvolvimento contínuo |
| `[x]` | **Fase 1** | `ts-formats` (`PAL`, `MIX`, `SHP` + quantizador PNG↔SHP) + `ts-cli` com testes round-trip | Motor binário confiável, validável contra arquivos reais do TS |
| `[x]` | **Fase 2** | Workbench IDE + **MIX Explorer & Packer** (árvore + grid de thumbnails + `Ctrl+P`) + **SHP & Cameo Studio** (Canvas 2D + **Live Preview 1:1** + Sombras + Remap + Import PNG) | Substitui OS SHP Builder e XCC Mixer/MIX Editor em uma única interface |
| `[x]` | **Fase 3** | Parser INI + VFS em camadas + **Validador Cruzado (incluindo Frame Budget & Sequências)** + **Editor CodeMirror 6** com preview/Go-to-Asset e player de sequências no SHP Studio | Elimina o Notepad e a dessincronização entre INI e sprites |
| `[x]` | **Fase 4A** | Parsers `VXL`, `HVA`, `TMP` + **Viewer 3D WebGL (Three.js)** com normais TS e animação `.hva` + **TMP Viewer Isométrico** | Visualização 3D real de voxels e inspeção completa de terrenos |
| `[x]` | **Fase 4B** | **Voxel Editor 3D** (pintura/adição/remoção em 3D + espelhamento + auto-normais + fundação grid + gravação `.vxl` + import `.vox`/`.obj`) | Elimina a edição cega em 2D de voxels |
| `[ ]` | **Fase 5** | **Pipeline de Projeto de Mod** (`tibsun.mod.toml`, compilação incremental PNG→SHP/MIX, file watcher e sync reversível para a pasta do jogo) | Workflow contínuo moderno com hot-sync para testar no jogo |

---

## 7. Impact Check (Estrutura Prevista em `c:/www/tibsun_editor`)

```text
c:/www/tibsun_editor/
├── Cargo.toml
├── package.json / tsconfig.json / vite.config.ts
├── docs/adr/                          # ADRs obrigatórios (0001..0003)
├── crates/
│   ├── ts-formats/                    # pal, mix, shp, ini, vxl, hva, tmp
│   ├── ts-mod-engine/                 # manifest, vfs, validator, builder
│   └── ts-cli/                        # CLI de automação
├── src-tauri/                         # Comandos IPC JSON + ipc::Response binário + Watcher
└── src/
    ├── stores/                        # Zustand (workspace, tabs, palette, shpEditor, diagnostics)
    ├── services/tauri/                # Wrappers IPC tipados + decoders de ArrayBuffer
    ├── components/workbench/          # Layout 4 zonas, Quick Open, Inspector, Diagnostics
    └── features/
        ├── mix-explorer/              # Árvore + Grid Thumbnails + Drag-and-drop Packer
        ├── shp-studio/                # Canvas 2D, Live Preview 1:1, Timeline/Sequências, Cameo
        ├── ini-editor/                # CodeMirror 6 + Frame Budget + Go-to-Asset
        ├── vxl-studio/                # Three.js Viewer 3D + Editor Voxel 3D + HVA Player
        ├── tmp-viewer/                # Canvas 2D isométrico 48x24
        └── mod-project/               # tibsun.mod.toml, Build & Sync
```

---

## 8. Decisões Confirmadas (Fechadas)

- **Voxels 3D (Fase 4B):** edição direta em 3D com fundação grid pixelada + empilhamento de blocos clicando na face adjacente ("estilo Minecraft") + importação de modelos externos (`.vox` / `.obj`).
- **Cameos:** templates base/padrão embutidos no sistema + importação de templates/backgrounds customizados pelo usuário.
- **Áudio (`.aud` / `.bag` / `.idx` / `.wav`):** registrado em `docs/todo/` como backlog futuro, mantendo o foco principal em gráficos, MIX, VXL/TMP e INI.
- **Status:** Aprovado pelo usuário — **Fase 0 (Scaffold + Documentação/ADRs/TODO)** em execução via `/swarm`.
