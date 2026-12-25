# AGENTS.md — `tibsun_editor`

Regras específicas deste repositório para qualquer agente ou sessão de desenvolvimento.

---

## 1. Escopo & Invariantes Arquiteturais

- **Foco exclusivo em Tiberian Sun / Firestorm:** não adicionar código, branches ou compatibilidade para TD, RA1, RA2/YR ou Generals.
- **Separação estrita de camadas:** `crates/ts-formats` e `crates/ts-mod-engine` **nunca** importam Tauri ou dependências de GUI — toda lógica de domínio deve ser testável via `cargo test --workspace` e reutilizável pela `ts-cli`.
- **IPC binário obrigatório (`tauri::ipc::Response`):** buffers pesados (frames RGBA de SHP, índices de pixel, thumbnails, renders de TMP e geometria/voxels de VXL) devem trafegar como bytes crus (`ArrayBuffer`), nunca como JSON ou Base64.
- **Contrato IPC camelCase:** todo DTO Rust exposto ao frontend usa `#[serde(rename_all = "camelCase")]` e deve espelhar 1:1 os tipos em `src/types/ipc.ts` e wrappers em `src/services/tauri/commands.ts`.
- **Segurança de tipos e memória:** **zero `unsafe`** em Rust e **zero `any`** em TypeScript.

---

## 2. Regras de Domínio Westwood / Tiberian Sun

- **MIX (`crates/ts-formats/src/mix/`):**
  - Ao gravar `.mix`, as entradas **devem** ser ordenadas por `id as i32` crescente (requisito da busca binária da engine Westwood).
  - `MixBuilder` deve incluir `local mix database.dat` (`0x366E051F`) por padrão.
  - Resolução de nomes segue a precedência: `LMD → ts_known_names.txt → sniffing binário`.
- **PAL & Remap (`crates/ts-formats/src/pal/`):**
  - Formato Westwood 6-bit RGB (`0..63`, 768 bytes); índice `0` é sempre transparência; índices `16..31` são a faixa de remap de facção TS.
  - Preservar `Auto-PAL` (`Cpalet_filter` em `ts-mod-engine::palette_selector`) ao abrir assets.
- **SHP (`crates/ts-formats/src/shp/`):**
  - Preservar suporte a compressões `0/1` (raw), `2` (scanline-length) e `3` (RLE-Zero) e convenção de sombras pareadas (`N / 2`).
- **INI (`crates/ts-formats/src/ini/`):**
  - O parser é CST/AST e **deve preservar 100% dos comentários (`;`), quebras de linha (`CRLF`/`LF`), ordem original e operador `+=`**. Nunca substituir por parser destrutivo.

---

## 3. ADRs e Documentação Viva (`docs/adr/` e `docs/todo/`)

- **Consultar antes de alterar arquitetura:** antes de adicionar uma dependência relevante, criar um novo subsistema ou mudar um padrão estabelecido, leia `docs/adr/README.md` e os ADRs `accepted`.
- **Registrar novas decisões:** qualquer decisão arquitetural nova ou modificação em decisão pré-existente exige um ADR em `docs/adr/` (formato MADR 4.0 em pt-BR) com atualização do índice `docs/adr/README.md`.
- **Backlog fora da fase atual:** ideias futuras (como suporte a áudio em `docs/todo/01-audio-support.md`) vão para `docs/todo/`, evitando TODOs órfãos espalhados pelo código.

---

## 4. Convenções de UI / Workbench (`src/`)

- **Layout fixo em 4 zonas:** ActivityBar, Explorer à esquerda, Abas centrais, Inspetor Contextual à direita + BottomPanel/StatusBar — sem janelas MDI flutuantes nem controles principais escondidos em menus de topo.
- **Isolamento por feature:** cada editor/viewer (`mix-explorer`, `shp-studio`, `ini-editor`, `vxl-studio`, `tmp-viewer`) vive em `src/features/<feature>/`, registra seu `TabItem.kind` em `useWorkbenchStore` e provê sua 4ª zona contextual.
- **Idioma e código:** textos de UI em **pt-BR**; identificadores e termos técnicos em inglês; sem `{}` em `if`/`else` de linha única; DocBlocks concisos seguindo `docblock-padrao`.

---

## 5. Testes, Verificação e Commits

- **Rust e paridade com CI:** todo codec binário novo (`vxl`, `hva`, `tmp`, etc.) exige testes unitários **round-trip**; ao final de toda implementação que toque código Rust ou workflows, executar localmente os mesmos checks automatizados do CI (`cargo test --workspace` e `cargo clippy --workspace --all-targets -- -D warnings`) garantindo **0 warnings** antes de commitar/dar push, evitando quebrar o GitHub Actions.
- **Frontend:** ao final de alterações no frontend, garantir paridade com os checks do CI (`npx tsc --noEmit` e `npm run build` no workflow) apenas quando solicitado ou via validação local do usuário em `npm run tauri dev` (não rodar `npm run lint:check` nem `npm run build` automaticamente sem pedido explícito).
- **Commits:** usar **Conventional Commits puro em pt-BR, sem emojis/gitmoji** (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`, `ci:`, `test:`, `perf:`), com escopo opcional (ex.: `feat(shp-studio): adiciona leitura SHP`) e commits granulares. O parser do `release-please` exige o tipo na posição 0 da mensagem para calcular SemVer e gerar o `CHANGELOG.md` automaticamente — esta regra sobrescreve o gitmoji da skill `stardust-commits` neste repositório.
- **README:** seguir `stardust-readme` (4 seções + description/topics no GitHub).
