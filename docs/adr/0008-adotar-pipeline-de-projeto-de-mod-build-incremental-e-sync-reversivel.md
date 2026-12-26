---
status: accepted
date: 2026-12-25
decision-makers: "Equipe tibsun_editor"
consulted: "Pipeline de Modding Tiberian Sun / Firestorm"
informed: "Todos os contribuidores do tibsun_editor"
---

# Adotar pipeline de projeto de mod, build incremental e sync reversível

## Contexto e Declaração do Problema

O [ADR-0003](0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md) estabeleceu a arquitetura multi-crate e o workflow híbrido do `tibsun_editor`, prevendo o **Modo Projeto de Mod** orientado por um manifesto `tibsun.mod.toml` ao lado da edição rápida de arquivos avulsos. Com os codecs binários (`PAL`, `SHP`, `MIX`, `INI`, `VXL`, `HVA`, `TMP`), o VFS em camadas, o Auto-PAL e o validador de Frame Budget já entregues nas Fases 1 a 4, o desenvolvimento estruturado de mods de *Tiberian Sun* / *Firestorm* ainda enfrenta quatro dores recorrentes:

1. **Recompilação manual e repetitiva de sprites e pacotes `.mix`:** a cada ajuste em um spritesheet `.png` ou regra em `rules.ini`/`art.ini`, o modder precisa re-quantizar paletas, regerar `.shp` em RLE-Zero e reempacotar `expand02.mix`/`ecache02.mix` manualmente.
2. **Conflito e manutenção frágil de `rules.ini` e `art.ini` completos:** copiar arquivos INI inteiros de milhares de linhas do jogo base (ou Firestorm) para alterar poucas unidades dificulta revisão em Git, mistura alterações do mod com conteúdo vanilla e exige controle manual de índices numéricos em listas de registro como `[BuildingTypes]` e `[VehicleTypes]`.
3. **Risco de corromper a instalação do Tiberian Sun durante testes:** copiar `.mix` e `.ini` manualmente para a pasta do jogo sobrescreve arquivos originais sem rastreamento, tornando trabalhoso ou arriscado reverter o jogo ao estado limpo.
4. **Ciclo lento entre edição e teste no jogo:** sem monitoramento automático de alterações no diretório do projeto, o modder precisa disparar build e cópia repetidamente a cada iteração.

Como estruturar o pipeline completo de projeto de mod — manifesto declarativo, estratégia de merge de INI, compilação incremental com validação prévia, sincronização reversível com a pasta do jogo e monitoramento de arquivos — preservando a pureza de `ts-mod-engine` e a fidelidade às regras do engine Westwood?

## Direcionadores da Decisão

* **Manifesto legível e versionável em Git:** descrever o projeto de mod em um arquivo declarativo simples (`tibsun.mod.toml`), mantendo artefatos de build e backups isolados em `.tibsun/` (ignorado no `.gitignore`).
* **Preservação lossless de INIs Westwood:** suportar arquivos INI delta mínimos que se fundem ao INI base do VFS sem perder comentários (`;`), quebras de linha (`CRLF`/`LF`) nem ordem original, mantendo opção de substituição completa (`override`) para projetos legados.
* **Compilação rápida e determinística:** evitar recompilar sprites `.png → .shp` inalterados usando cache por hash de conteúdo (SHA-1) e validar referências cruzadas e Frame Budget antes de empacotar o `.mix`.
* **Deploy 100% reversível na pasta do jogo:** nunca sobrescrever arquivos originais da instalação do Tiberian Sun sem backup prévio verificável, permitindo restaurar o jogo byte-a-byte em um clique ou comando CLI.
* **Pureza de camadas:** toda lógica de manifesto, merge INI, build incremental e sync deve viver em `crates/ts-mod-engine` (reutilizável por `ts-cli` e `src-tauri`), enquanto o File Watcher assíncrono com debounce fica restrito à camada desktop `src-tauri`.

## Opções Consideradas

* **Opção 1: Manifesto `tibsun.mod.toml` + INI Delta com Merge CST/AST lossless (`ini_mode = "merge"` padrão / `"override"` opcional) + Build Incremental com cache SHA-1 + Sync reversível (`.tibsun/backup/`) + Watcher `notify` isolado em `src-tauri`**
* **Opção 2: Build monolítico sem cache com substituição destrutiva de INIs completos e cópia direta para a pasta do jogo**
* **Opção 3: Embutir o File Watcher (`notify`) e o loop de Hot-Sync diretamente dentro de `crates/ts-mod-engine`**

## Resultado da Decisão

Opção escolhida: **"Manifesto `tibsun.mod.toml` + INI Delta com Merge CST/AST lossless (`ini_mode = "merge"` padrão / `"override"` opcional) + Build Incremental com cache SHA-1 + Sync reversível (`.tibsun/backup/`) + Watcher `notify` isolado em `src-tauri`"**, porque entrega um ciclo de desenvolvimento moderno, rápido e seguro para mods de Tiberian Sun / Firestorm sem violar a separação de crates definida no [ADR-0003](0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md).

### Manifesto Declarativo `tibsun.mod.toml`

* Implementado em `crates/ts-mod-engine/src/manifest.rs` utilizando a crate `toml` (`0.8`).
* Organizado em quatro blocos explícitos:
  * `[mod]`: metadados do projeto (`name`, `version`, `author`, `description`, `game_dir`);
  * `[paths]`: diretórios de trabalho com padrões seguros (`assets_dir = "assets"`, `ini_dir = "ini"`, `build_dir = ".tibsun/build"`, `backup_dir = ".tibsun/backup"`);
  * `[build]`: parâmetros do pipeline (`target_mix = "expand02.mix"`, `ini_mode = "merge"`, `deploy_loose_ini = true`, `include_lmd = true`, `checksum = false`, `default_palette = "unittem.pal"`, `validate_before_pack = true`);
  * `[[sprites]]`: regras declarativas de compilação (`source`, `output`, `palette`, `compression` em `rle`/`scanline`/`raw`, `dither` em `none`/`floyd`, `columns` e `rows` para spritesheets).
* A inicialização de projeto (`init_scaffold`) cria `tibsun.mod.toml`, `assets/`, `ini/` e `.gitignore` ignorando `.tibsun/`, garantindo que cache de build e backups locais nunca poluam o repositório do mod.

### Estratégia de INI: `ini_mode = "merge"` (Padrão) vs `ini_mode = "override"`

* Implementada em `crates/ts-mod-engine/src/ini_merge.rs` sobre o parser CST/AST (`ts_formats::ini::IniDocument`), garantindo preservação integral de comentários (`;`), quebras de linha (`CRLF`/`LF`) e ordenação das seções originais.
* **Modo `merge` (padrão — INI Delta + Merge CST/AST lossless):**
  * O modder mantém em `ini/` apenas os trechos alterados ou adicionados (ex.: `rules.ini` e `art.ini` enxutos).
  * Durante o build, o motor localiza o INI base correspondente no `GameVfs` (com fallback seguro para o próprio delta caso não exista base no VFS) e aplica o merge estrutural:
    * Seções novas são anexadas ao final do documento base;
    * Em seções existentes, chaves já presentes têm o valor substituído preservando posição e comentário, chaves novas são inseridas na seção e chaves prefixadas com `!Chave` removem a entrada correspondente da seção base;
    * Em listas de registro do Tiberian Sun (`BuildingTypes`, `VehicleTypes`, `InfantryTypes`, `AircraftTypes`, `Animations`, `SuperWeaponTypes`, `Warheads`, `VoxelAnims`, `Particles`, `ParticleSystems`, `Projectiles`, `SmudgeTypes`, `OverlayTypes`, `TerrainTypes`), linhas `+=VALOR` no delta são resolvidas automaticamente para o próximo índice numérico livre na seção base, evitando duplicação caso o valor já esteja registrado.
  * Retorna um resumo auditável (`IniMergeSummary`) com contagem de seções adicionadas/atualizadas, chaves definidas/removidas e itens anexados em listas.
* **Modo `override`:** copia integralmente os arquivos `.ini` de `ini_dir` para o stage de saída sem fundir com a base do VFS, atendendo mods que já versionam `rules.ini`/`art.ini` completos.

### Compilação Incremental com Cache SHA-1 e Validação Pré-Empacotamento

* Implementada em `crates/ts-mod-engine/src/builder.rs`.
* Mantém um índice de cache em `.tibsun/build/cache.json` calculando o hash **SHA-1** das entradas de cada regra `[[sprites]]` (arquivo PNG único, spritesheet `columns × rows` ou diretório ordenado de PNGs), dos bytes da paleta resolvida e das opções de compilação (`compression`, `dither`, `columns`, `rows`).
* Sprites cujo hash SHA-1 não mudou e cuja saída compilada permanece válida são reutilizados sem reprocessamento (`skipped_sprites`); apenas itens alterados (ou quando `force_rebuild = true`) são quantizados via `ts_formats::pal::quantize_rgba` e gravados como `.shp` (`compiled_sprites`).
* Quando `validate_before_pack = true`, o builder monta a visão atualizada do VFS (base + assets do mod + sprites compilados) e executa a validação cruzada e de **Frame Budget** (`validate_ini_against_vfs`) sobre os INIs finais antes de empacotar, devolvendo os diagnósticos estruturados no `ModBuildReport`.
* Ao final, empacota os artefatos em `.tibsun/build/stage/<target_mix>` usando `MixBuilder` (respeitando ordenação por `id as i32`, inclusão opcional de `local mix database.dat` e checksum SHA-1) e grava INIs soltos no stage quando `deploy_loose_ini = true`.

### Sync Reversível com Backup Automático e `Desativar Mod`

* Implementado em `crates/ts-mod-engine/src/sync.rs`.
* Persiste metadados de estado e histórico de ações em `.tibsun/backup/sync_state.json` e preserva cópias originais em `.tibsun/backup/files/`.
* Ao executar `sync_mod_to_game`:
  * Antes da primeira sobrescrita de qualquer arquivo pré-existente na pasta alvo do Tiberian Sun, uma cópia exata é salva em `.tibsun/backup/files/`;
  * Os artefatos gerados em `.tibsun/build/stage/` são copiados para o diretório do jogo e registrados em `deployed_files`.
* Ao executar **`Desativar Mod`** (`deactivate_mod`):
  * Todos os arquivos implantados exclusivamente pelo mod são removidos da pasta do jogo;
  * Todos os arquivos previamente existentes são restaurados byte-a-byte a partir de `.tibsun/backup/files/`, devolvendo a instalação ao estado original limpo e registrando a ação no histórico de sync.

### File Watcher com Debounce Isolado em `src-tauri`

* O monitoramento de sistema de arquivos utiliza a crate `notify` (`8`) exclusivamente dentro de `src-tauri`, mantendo `crates/ts-mod-engine` e `crates/ts-formats` livres de threads de watcher, eventos de UI ou dependências de Tauri.
* O watcher monitora as pastas de origem do projeto (`tibsun.mod.toml`, `assets_dir`, `ini_dir`), ignora alterações internas de `.tibsun/` para evitar loops recursivos e aplica debounce antes de emitir eventos tipados (`mod-project:fs-changed` e `mod-project:auto-build`) ao frontend.
* Quando o modo **Hot-Sync** está ativo, após um build incremental bem-sucedido disparado pelo watcher, o backend aciona automaticamente `sync_mod_to_game` e publica o status atualizado na UI.

### Consequências

* Bom, porque `ini_mode = "merge"` reduz drasticamente o ruído de diffs em Git e elimina conflitos manuais de índices em `[BuildingTypes]`/`[VehicleTypes]` sem perder comentários dos INIs originais;
* Bom, porque o cache SHA-1 em `.tibsun/build/cache.json` torna builds incrementais quase instantâneos durante iterações frequentes em sprites e INIs;
* Bom, porque o sync reversível com `.tibsun/backup/` e `Desativar Mod` elimina o medo de corromper a instalação local do Tiberian Sun;
* Bom, porque manter `notify` em `src-tauri` preserva `ts-mod-engine` puro, determinístico e 100% utilizável pela `ts-cli` (`ts-cli mod init|build|validate|sync|deactivate`);
* Ruim, porque o modo `merge` requer que o `game_dir` (ou o VFS base) tenha acesso aos INIs vanilla/Firestorm para produzir o merge completo (mitigado por fallback seguro quando não há base no VFS e pela opção explícita `ini_mode = "override"`);
* Ruim, porque o File Watcher com Hot-Sync exige cuidado estrito de filtragem contra `.tibsun/` e debounce para não disparar múltiplos builds em rajadas de salvamento do sistema operacional.

## Plano de Implementação

* **Caminhos afetados**:
  * Workspace e dependências: `Cargo.toml` (`toml = "0.8"`, `notify = "8"`), `crates/ts-mod-engine/Cargo.toml`, `crates/ts-cli/Cargo.toml`, `src-tauri/Cargo.toml`
  * Motor de projeto de mod: `crates/ts-mod-engine/src/manifest.rs`, `crates/ts-mod-engine/src/ini_merge.rs`, `crates/ts-mod-engine/src/builder.rs`, `crates/ts-mod-engine/src/sync.rs`, `crates/ts-mod-engine/src/lib.rs`
  * CLI: `crates/ts-cli/src/commands/mod_project.rs`, `crates/ts-cli/src/commands/mod.rs`, `crates/ts-cli/src/main.rs`
  * Adaptador Tauri e File Watcher: comandos IPC `mod_project_*` e módulo de watcher com `notify` em `src-tauri/src/`
  * Frontend Workbench (4 zonas): `src/types/ipc.ts`, `src/services/tauri/commands.ts`, `src/stores/useModProjectStore.ts`, `src/stores/useWorkbenchStore.ts`, `src/features/mod-project/` (`ModProjectView.tsx`, `components/ModProjectInspector.tsx`, `components/NewProjectForm.tsx`) e integração em `ActivityBar`, `WorkbenchLayout`, `TabBar`, `WorkbenchBreadcrumbBar` e `StatusBar`
* **Dependências**:
  * `toml = "0.8"` em `ts-mod-engine` para serialização/desserialização de `tibsun.mod.toml`
  * `sha1` e `image` em `ts-mod-engine` para cache incremental de build e leitura de PNG/spritesheets
  * `notify = "8"` exclusivamente em `src-tauri` para File Watcher com debounce
* **Padrões a seguir**:
  * Preservar o contrato IPC `camelCase` (`#[serde(rename_all = "camelCase")]`) espelhado 1:1 em `src/types/ipc.ts`;
  * Sempre usar `IniDocument` (CST/AST lossless) em `ini_merge.rs`, preservando comentários (`;`), `CRLF`/`LF` e ordem;
  * Sempre usar `MixBuilder` com ordenação `id as i32` crescente e LMD habilitado por padrão no empacotamento `.mix`;
  * Nunca sobrescrever arquivo pré-existente em `game_dir` sem antes gravar sua cópia original em `.tibsun/backup/files/`.
* **Padrões a evitar**:
  * Não importar `notify`, `tauri` ou código de GUI dentro de `crates/ts-mod-engine` ou `crates/ts-formats`;
  * Não monitorar a pasta `.tibsun/` no File Watcher (risco de loop infinito de rebuild);
  * Não substituir `IniDocument` por parsers INI destrutivos (`HashMap` plano que descarta comentários e ordem).
* **Configuração**:
  * Manifesto na raiz do projeto de mod: `tibsun.mod.toml`;
  * Artefatos transitórios e backups locais em `.tibsun/build/` e `.tibsun/backup/` (listados em `.gitignore`).

### Verificação

- [x] `crates/ts-mod-engine/src/manifest.rs` implementa leitura, gravação, validação e scaffold de `tibsun.mod.toml` usando `toml` sem dependências de GUI.
- [x] `crates/ts-mod-engine/src/ini_merge.rs` executa merge CST/AST lossless preservando comentários/ordem, suportando remoção `!Chave` e resolvendo `+=` em listas de registro TS sem duplicatas.
- [x] `crates/ts-mod-engine/src/builder.rs` implementa compilação incremental com cache SHA-1 em `.tibsun/build/cache.json`, validação pré-empacotamento (Frame Budget / referências INI) e empacotamento via `MixBuilder`.
- [x] `crates/ts-mod-engine/src/sync.rs` realiza backup prévio em `.tibsun/backup/` e restaura arquivos originais byte-a-byte via `deactivate_mod`.
- [x] `src-tauri` isola o File Watcher com `notify` e debounce, emitindo eventos tipados para a UI e acionando Hot-Sync opcionalmente.
- [x] `crates/ts-cli` expõe o subcomando `mod` (`init`, `build`, `validate`, `sync`, `deactivate`) reutilizando 100% de `ts-mod-engine`.
- [x] `src/features/mod-project/` integra o gerenciamento do projeto de mod no Workbench em 4 zonas com inspetor contextual e status na `StatusBar`.

## Prós e Contras das Opções

### Opção 1: Manifesto `tibsun.mod.toml` + INI Delta com Merge CST/AST + Build Incremental SHA-1 + Sync Reversível + Watcher em `src-tauri`

Pipeline modular com núcleo puro em `ts-mod-engine`, CLI completa, merge lossless de INIs delta, cache incremental por conteúdo, backup/rollback automático e File Watcher isolado na camada desktop.

* Bom, porque oferece experiência completa tanto via GUI (Workbench + Hot-Sync) quanto via terminal/CI (`ts-cli mod`);
* Bom, porque reduz o tamanho e o conflito de manutenção dos INIs do mod via `ini_mode = "merge"`, mantendo `override` para compatibilidade;
* Bom, porque protege integralmente a instalação local do Tiberian Sun com restauração byte-a-byte;
* Ruim, porque introduz mais módulos e estados persistidos localmente (`.tibsun/build/cache.json` e `.tibsun/backup/sync_state.json`) que exigem testes rigorosos de idempotência e invalidação.

### Opção 2: Build monolítico sem cache com substituição destrutiva de INIs completos e cópia direta para a pasta do jogo

Recompila todos os sprites a cada build, exige cópias integrais de `rules.ini`/`art.ini` e copia arquivos diretamente sobre a instalação do jogo sem controle de backup.

* Bom, porque exige menos código inicial de cache, merge e rastreamento de estado;
* Ruim, porque degrada a performance de iteração em mods com dezenas de spritesheets `.png`;
* Ruim, porque força versionamento de INIs monolíticos difíceis de manter e coloca em risco a instalação limpa do Tiberian Sun;
* Rejeitada por comprometer diretamente a segurança e a produtividade do fluxo de modding.

### Opção 3: Embutir o File Watcher (`notify`) e o loop de Hot-Sync diretamente dentro de `crates/ts-mod-engine`

Colocar o monitoramento de arquivos, threads de debounce e orquestração de Hot-Sync dentro do crate de domínio `ts-mod-engine`.

* Bom, porque centralizaria toda a lógica relacionada a projetos de mod em um único crate;
* Ruim, porque polui `ts-mod-engine` com dependências de sistema operacional de eventos de FS e estado concorrente de longa duração desnecessários para chamadas pontuais da `ts-cli` e testes determinísticos;
* Rejeitada para preservar `ts-mod-engine` como biblioteca pura, síncrona e previsível, mantendo o watcher acoplado apenas ao ciclo de vida do processo desktop em `src-tauri`.

## Mais Informações

* Relacionado ao [ADR-0003](0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md) (arquitetura multi-crate e definição inicial do Workflow Híbrido de Mod com `tibsun.mod.toml`).
* Relacionado ao [ADR-0004](0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md) (integração da aba de Projeto de Mod e do seu Inspetor Contextual no Workbench em 4 zonas).
* Acompanhamento da entrega registrado em [`docs/roadmap.md`](../roadmap.md).
