---
status: accepted
date: 2026-12-24
decision-makers: "Equipe tibsun_editor"
consulted: "Design de UX, Análise do XCC Mixer e Arquitetura do Workbench"
informed: "Todos os contribuidores do tibsun_editor"
---

# Adotar shadcn/ui (Base UI) e Explorer Dual-Pane com Drag & Drop

## Contexto e Declaração do Problema

Após a conclusão das Fases 0 a 4, o Workbench em 4 zonas ([ADR-0004](0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md)) consolidou os estúdios especializados (`MIX Explorer`, `SHP & Cameo Studio`, `Editor INI`, `Voxel Studio 3D` e `TMP Viewer`). Entretanto, o uso real em tarefas cotidianas de modding de *Tiberian Sun* / *Firestorm* evidenciou atritos ergonômicos que usuários do **XCC Mixer** resolviam com rapidez:

- **Falta de primitivos acessíveis de UI desktop:** tooltips nativos (`title="..."`), botões inline repetidos em cada linha/card do `MIX Explorer` (competindo por espaço horizontal com nomes de arquivos) e um `BottomPanel` de altura fixa (`h-48`) limitavam a densidade útil da interface;
- **Ausência de fluxo lado a lado entre Windows e `.mix`:** copiar sprites novos de uma pasta local do Windows para dentro de um `.mix` (ou extrair entradas para uma pasta de trabalho) exigia alternar entre diálogos do sistema operacional e o `MIX Packer`;
- **Risco silencioso em conjuntos de animação SHP:** em Tiberian Sun, construções frequentemente dividem sua renderização em múltiplos arquivos relacionados (`building.shp`, `building_a.shp`, `building_b.shp`, `building_x.shp`); editar e salvar/fechar apenas um deles sem aviso favorece dessincronização visual no jogo;
- **Ruído visual na navegação:** gatilhos duplicados de busca (`ActivityBar`, `TabBar` e `StatusBar`), breadcrumb dentro da sidebar estreita e chips técnicos (`ENC`/`SHA1`) fora da `StatusBar`.

Precisamos padronizar os primitivos interativos do Workbench e introduzir um fluxo Dual-Pane estilo XCC Mixer com Drag & Drop seguro, sem quebrar o layout de 4 zonas nem as invariantes binárias do formato `.mix` Westwood.

## Direcionadores da Decisão

* **Acessibilidade e ergonomia desktop:** tooltips com atraso controlado e atalhos (`<kbd>`), menus de contexto com navegação por teclado e painéis redimensionáveis sem reinventar primitivos do zero.
* **Produtividade equivalente ao XCC Mixer:** permitir visualizar uma pasta comum do Windows lado a lado com um arquivo `.mix`, suportando Drag & Drop bidirecional de cópia e extração.
* **Integridade binária absoluta ao gravar `.mix`:** qualquer inserção por Drag & Drop deve ser atômica em disco, preservar entradas existentes (nomeadas via LMD e anônimas via `id`), manter a ordenação obrigatória por `id as i32` crescente e preservar a flag `SHA-1` (`has_checksum`).
* **Segurança contra sobrescritas e edições parciais:** conflitos de nome no destino devem exigir confirmação explícita, e edições isoladas em famílias de `.shp` devem alertar o usuário antes de salvar ou fechar.
* **Compatibilidade com Tailwind CSS v4 e tema dark `zinc`/`amber`:** os componentes devem viver sob controle do repositório (`src/components/ui/`), sem `any` e sem dependências de runtime pesadas.

## Opções Consideradas

* **Opção 1: Adotar `shadcn/ui` (Base UI) + `react-resizable-panels` e implementar `Dual Explorer` como aba central com IPC dedicado (`fs_list_directory` e `mix_insert_files`)**
* **Opção 2: Construir tooltips, menus de contexto e painéis redimensionáveis manualmente em React/CSS puro e manter apenas o `MIX Packer` modal**
* **Opção 3: Substituir a sidebar esquerda permanentemente por dois painéis fixos estilo XCC Mixer**

## Resultado da Decisão

Opção escolhida: **"Adotar `shadcn/ui` (Base UI) + `react-resizable-panels` e implementar `Dual Explorer` como aba central com IPC dedicado (`fs_list_directory` e `mix_insert_files`)"**, porque combina primitivos acessíveis sob código-fonte próprio com o fluxo de produtividade do XCC Mixer, preservando intacta a arquitetura de 4 zonas do Workbench.

### Primitivos `shadcn/ui` (Base UI) e Ergonomia do Workbench

* **Base de componentes (`components.json`, `src/lib/utils.ts`, `src/components/ui/`):** adoção dos primitivos `Tooltip`, `ContextMenu`, `Breadcrumb` (baseados em `@base-ui/react`), `Resizable` (baseado em `react-resizable-panels`) e `Kbd` (`src/components/ui/kbd.tsx`, usado nos itens de `<ContextMenu>` para sinalizar atalhos de teclado como `Ctrl+C`, `Ctrl+V`, `Ctrl+D`, `F2` e `Del`), estilizados no tema escuro `zinc-950/900` + `amber-400/500`.
* **`ActivityBar` e deduplicação da busca:** todas as ações passam a exibir `<Tooltip>` à direita com rótulo e atalho; os botões redundantes de busca da `TabBar` e `StatusBar` são removidos, mantendo apenas a `ActivityBar` e o atalho global `Ctrl+P`.
* **`MIX Explorer` mais limpo e contextual:** seção **Pasta do Jogo** sempre expandida por padrão no topo; botão explícito `X` para fechar cada `.mix` em **Arquivos Abertos**; ações de linha/card (*Entrar no MIX* / *Abrir no Estúdio* / *Ativar Paleta*, *Extrair / Salvar como...*, *Copiar nome*, *Copiar ID Hex*) migradas para `<ContextMenu>`, removendo botões inline. Quando a aba `Dual Explorer` está ativa, a sidebar simplifica-se para exibir apenas **Pasta do Jogo** e **Arquivos Abertos** (com badges `ESQ`/`DIR` e indicador do painel focado), roteando cliques diretamente para o painel focado (`focusedDualPane` / `dualPaneAssignments` em `useMixStore`).
* **`WorkbenchBreadcrumbBar` (`h-4`) e `StatusBar`:** breadcrumb compacto movido para logo abaixo da `TabBar`; chips `ENC` (Blowfish) e `SHA1` (checksum) do `.mix` ativo exibidos na `StatusBar` entre a pasta do jogo e a contagem de MIX abertos.
* **`BottomPanel` redimensionável:** envolto junto à área central em `<ResizablePanelGroup orientation="vertical">` com `<ResizableHandle withHandle />`.

### Aba Central Dual-Pane (`dual-explorer`) e Drag & Drop

* **Isolamento como aba (`TabItem.kind === "dual-explorer"`):** aberta pela `ActivityBar` ou cabeçalho do `MIX Explorer`, composta por `<ResizablePanelGroup orientation="horizontal">` com dois painéis independentes com **paridade total de controles** (`Abrir pasta...`, `Pasta do TS`, `Abrir .mix`, `Atualizar`, barra de caminho editável inline com `Enter`/`Escape`, busca e chips de filtro por tipo). Clicar em um painel foca-o (`border-t-2 border-amber-400` + badge `Focado`) para receber `.mix` clicados na sidebar, e o duplo clique em um `.mix` listado dentro de uma pasta abre o arquivo **no próprio painel** (com `..` retornando à pasta de origem).
* **Listagem de pastas locais (`fs_list_directory`):** novo comando IPC em `src-tauri/src/commands/fs_browse.rs` que retorna `DirectoryListingDto` (`currentPath`, `parentPath`, `entries` ordenadas com pastas primeiro e extensão/tipo inferidos para assets de TS).
* **Inserção atômica em `.mix` (`mix_insert_files`):** novo comando IPC em `src-tauri/src/commands/mix.rs` que:
  1. Valida que o `.mix` alvo possui caminho físico em disco (`path: Some(...)`); **MIX aninhados em memória (`path === null`) são rejeitados na v1** com mensagem orientando extrair/empacotar, evitando regravação recursiva implícita da cadeia pai;
  2. Reconstrói o arquivo via `MixBuilder` com `with_lmd(true)` e `with_checksum(loaded.archive.has_checksum())`, copiando entradas existentes nomeadas (`add_file`) e anônimas (`add_file_by_id`) e adicionando/sobrescrevendo os arquivos arrastados;
  3. Se o `.mix` original for criptografado com Blowfish (`isEncrypted === true`), grava a versão atualizada **sem criptografia** (100% compatível com Tiberian Sun / Firestorm) e registra aviso no log;
  4. Grava em arquivo temporário irmão (`<mix>.tmp_write`) e substitui o original de forma atômica, reabrindo o `MixArchive` no `AppState`.
* **Cópia direta atômica `MIX → MIX` (`mix_copy_entries`):** comando IPC dedicado em `src-tauri/src/commands/mix.rs` para copiar entradas em lote de um `.mix` origem (incluindo MIX aninhados abertos em memória, apenas como leitura) para um `.mix` destino físico em disco:
  1. Rejeita cópia para o mesmo `.mix` (`source_mix_id === target_mix_id`) e rejeita destino em memória (`path === null`), preservando a regra de segurança da v1 contra regravação recursiva implícita;
  2. Reconstrói o `.mix` destino via `MixBuilder` com `with_lmd(true)` e `with_checksum(loaded.archive.has_checksum())`, preservando entradas existentes (nomeadas via `add_file` e anônimas via `add_file_by_id`) e transferindo os bytes crus das entradas selecionadas mantendo o nome no LMD quando conhecido ou o ID bruto quando anônima;
  3. Mantém a mesma política de gravação sem criptografia Blowfish quando o destino era criptografado (com aviso no log) e escrita atômica via arquivo temporário irmão (`<mix>.tmp_write`) seguida de reabertura do `MixArchive` no `AppState`.
* **Semântica de Drag & Drop (sempre cópia):** `Pasta do Windows → MIX` copia os arquivos preservando os originais no Windows; `MIX → Pasta do Windows` extrai diretamente via `mixExtractEntry`; `MIX → MIX` copia um ou múltiplos itens selecionados entre painéis via `mix_copy_entries`, bloqueando o drop sobre o mesmo `.mix` e reutilizando o modal de confirmação (`Cancelar` / `Substituir`) sempre que houver conflito no destino por ID ou por nome (case-insensitive).
* **Operações de manipulação via IPC (`fs_copy_files`, `fs_rename_entry`, `fs_duplicate_files`, `mix_rename_entry`, `mix_duplicate_entries`):** ampliação dos comandos IPC em `src-tauri/src/commands/fs_browse.rs` (cópia, renomeação e duplicação de entradas locais no sistema de arquivos) e `src-tauri/src/commands/mix.rs` (renomeação e duplicação de entradas em `.mix` físico em disco, preservando reconstrução atômica via `<mix>.tmp_write`, LMD, flag `SHA-1` e ordenação por `id as i32`).
* **Clipboard interno cruzado e menu de contexto completo:** clipboard compartilhado no `Dual Explorer` suportando colagem cruzada `Windows ↔ MIX`, `Windows ↔ Windows` e `MIX ↔ MIX` com confirmação de conflitos, integrado ao `<ContextMenu>` (com badges `<Kbd>`) e aos atalhos de teclado `Ctrl+C` (copiar), `Ctrl+V` (colar), `Ctrl+D` (duplicar), `F2` (renomear) e `Del` (excluir).
* **Favoritos e Barra de Atalhos Rápidos:** botão de estrela integrado ao input de caminho de cada painel para favoritar pastas ou arquivos `.mix` (sincronizado com um drawer `Favoritos` no topo do `MIX Explorer`), combinado a uma barra dedicada de **Atalhos Rápidos mapeáveis e organizáveis** posicionada separadamente dos 3 botões fixos da toolbar (`Abrir pasta...`, `Pasta do TS`, `Abrir .mix`).

### Guarda de Conjunto de Animação SHP

* Ao salvar (em `ShpStudio.tsx`) ou fechar uma aba SHP alterada (em `TabBar.tsx`), `shpFamilyGuard.ts` identifica arquivos `.shp` irmãos pelo radical base no MIX de origem ou pasta em disco (ex.: `building.shp` ↔ `building_a.shp`, `building_b.shp`, `building_x.shp`).
* Quando apenas um arquivo do conjunto foi modificado na sessão (`modifiedShpNames` em `useWorkbenchStore`), exibe `ShpFamilyAlertModal` listando os irmãos não alterados com opções **`Voltar`** e **`Salvar` / `Fechar`**.

### Consequências

* Bom, porque oferece fluxo Dual-Pane estilo XCC Mixer sem sacrificar o espaço dos demais estúdios (SHP, INI, Voxel, TMP);
* Bom, porque `ContextMenu`, `Tooltip`, `Breadcrumb` e `Resizable` aumentam a densidade de informação e a acessibilidade sem código boilerplate frágil;
* Bom, porque a escrita atômica em `mix_insert_files` e o modal de conflito protegem os `.mix` do usuário contra corrupção ou sobrescrita acidental;
* Bom, porque o alerta de conjunto SHP previne inconsistências sutis entre sprites de construção e suas animações acopladas;
* Ruim, porque adiciona novas dependências frontend (`@base-ui/react`, `clsx`, `tailwind-merge`, `react-resizable-panels`);
* Ruim, porque MIX aninhados em memória ainda exigem extração/empacotamento manual na v1 (trade-off intencional de segurança).

## Plano de Implementação

* **Caminhos afetados**:
  * Configuração `shadcn/ui` e aliases: `tsconfig.json`, `vite.config.ts`, `package.json`, `components.json`, `src/lib/utils.ts`, `src/App.css`, `src/components/ui/{tooltip,context-menu,breadcrumb,resizable}.tsx`
  * Backend Rust (IPC): `src-tauri/src/commands/fs_browse.rs`, `src-tauri/src/commands/mix.rs`, `src-tauri/src/commands/mod.rs`, `src-tauri/src/lib.rs`
  * Contrato IPC e stores: `src/types/ipc.ts`, `src/services/tauri/commands.ts`, `src/stores/useWorkbenchStore.ts`, `src/stores/useMixStore.ts`
  * Shell do Workbench: `src/components/workbench/{ActivityBar,TabBar,WorkbenchBreadcrumbBar,BottomPanel,WorkbenchLayout,StatusBar}.tsx`
  * MIX Explorer & Dual Explorer: `src/features/mix-explorer/MixExplorer.tsx`, `src/features/mix-explorer/components/{MixEntryList,MixThumbnailGrid,WindowsFolderPane,DualExplorerView}.tsx` (e remoção de `MixBreadcrumbBar.tsx`)
  * Guarda de família SHP: `src/features/shp-studio/utils/shpFamilyGuard.ts`, `src/features/shp-studio/components/ShpFamilyAlertModal.tsx`, `src/features/shp-studio/ShpStudio.tsx`
* **Dependências**:
  * Frontend: `@base-ui/react`, `clsx`, `tailwind-merge`, `react-resizable-panels`
  * Backend: reutiliza `crates/ts-formats` (`MixBuilder`, `MixArchive`) sem novas crates externas
* **Padrões a seguir**:
  * DTOs Rust com `#[serde(rename_all = "camelCase")]` espelhados 1:1 em `src/types/ipc.ts` e `src/services/tauri/commands.ts`;
  * Zero `unsafe` em Rust e zero `any` em TypeScript;
  * Ordenação crescente por `id as i32` e preservação de LMD/SHA-1 em `mix_insert_files`.
* **Padrões a evitar**:
  * Não executar escrita direta sobre o `.mix` sem arquivo temporário + substituição atômica;
  * Não silenciar conflitos de nome ao soltar arquivos do Windows sobre um `.mix`;
  * Não duplicar gatilhos de busca fora da `ActivityBar` / `Ctrl+P`.

### Verificação

- [x] `cargo test --workspace` passa com **0 warnings**, incluindo testes unitários de `fs_list_directory`, `fs_copy_files`, `fs_rename_entry`, `fs_duplicate_files` e round-trip de `mix_insert_files`, `mix_copy_entries`, `mix_rename_entry` e `mix_duplicate_entries` (preservando entradas nomeadas, anônimas por ID bruto, LMD, origem em MIX aninhado e ordenação `id as i32`).
- [x] Tooltips `shadcn/ui` aparecem na `ActivityBar`, existe apenas um botão de busca e o `WorkbenchBreadcrumbBar` (`h-4`) funciona abaixo da `TabBar`.
- [x] `MIX Explorer` abre com **Pasta do Jogo** expandida por padrão, drawer `Favoritos` no topo, botão `X` em **Arquivos Abertos**, `ContextMenu` com `<Kbd>` sem botões inline e modo simplificado com roteamento por painel focado quando o `Dual Explorer` está ativo.
- [x] `BottomPanel` redimensiona livremente via `ResizableHandle` e `StatusBar` exibe os chips `ENC` e `SHA1` entre a pasta do jogo e `N MIX aberto(s)`.
- [x] Aba `Dual Explorer` oferece paridade total nos painéis Esquerdo/Direito (caminho editável inline com botão estrela de favoritos, barra dedicada de Atalhos Rápidos mapeáveis/organizáveis separada dos 3 botões fixos da toolbar, filtros por tipo, abertura in-pane de `.mix`), clipboard interno cruzado (`Windows ↔ MIX` e `MIX ↔ MIX`) com atalhos `Ctrl+C`/`Ctrl+V`/`Ctrl+D`/`F2`/`Del` e Drag & Drop Windows ↔ MIX e MIX → MIX (em lote, com bloqueio de drop no mesmo MIX e modal de confirmação em conflitos por ID ou nome).
- [x] Salvar ou fechar um único `.shp` alterado de um conjunto de animação exibe `ShpFamilyAlertModal` com os irmãos não alterados.

## Prós e Contras das Opções

### Opção 1: `shadcn/ui` (Base UI) + `react-resizable-panels` + Aba Central `Dual Explorer`

Integra primitivos acessíveis mantidos no próprio repositório e encapsula o fluxo Dual-Pane em uma aba central dedicada com comandos IPC próprios.

* Bom, porque preserva o layout de 4 zonas para todos os outros estúdios;
* Bom, porque o código dos componentes em `src/components/ui/` é totalmente customizável para o tema do Workbench;
* Ruim, porque introduz uma aba específica a mais para alternar quando o usuário quer gerenciar arquivos em dois painéis.

### Opção 2: Primitivos manuais em CSS/React e manutenção apenas do `MIX Packer` modal

Evitaria dependências adicionais, mantendo o empacotamento restrito ao modal existente.

* Bom, porque mantém `package.json` menor;
* Ruim, porque menus de contexto, tooltips e resize acessíveis feitos à mão geram bugs de posicionamento/foco e mantêm o atrito de copiar arquivos soltos para `.mix`;
* Rejeitada por comprometer diretamente a produtividade de modding comparada ao XCC Mixer.

### Opção 3: Substituir a sidebar esquerda por dois painéis fixos estilo XCC Mixer

Transformaria a Zona Esquerda permanentemente em um gerenciador de dois painéis.

* Bom, porque deixa os dois painéis sempre visíveis;
* Ruim, porque consome largura horizontal excessiva e espreme o `SHP Studio`, `Editor INI` e `Voxel Studio 3D`;
* Rejeitada por violar a previsibilidade espacial definida no [ADR-0004](0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md).

## Mais Informações

* Relacionado ao [ADR-0002](0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md) (contrato IPC Tauri v2 e frontend Vite/React/TypeScript).
* Relacionado ao [ADR-0004](0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md) (layout em 4 zonas do Workbench).
* Entregas consolidadas na seção **"Melhorias de UX & Dual-Pane Explorer (Fora do Planejamento Inicial)"** de [`docs/roadmap.md`](../roadmap.md).
