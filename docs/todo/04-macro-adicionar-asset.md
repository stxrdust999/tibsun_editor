# 04 — Macros / Wizards de Adição de Assets (Construções e Entidades)

- **Status:** Planejado (fora do escopo da fase atual)
- **Escopo de jogo:** *Command & Conquer: Tiberian Sun* e *Firestorm*
- **Crates / áreas impactadas:** `crates/ts-mod-engine`, `crates/ts-formats`, `crates/ts-cli`, `src-tauri`, frontend Workbench (`src/features/asset-macros/` ou modal/aba dedicada)

## Motivação

Adicionar um novo asset completo em *Tiberian Sun* / *Firestorm* (especialmente uma nova construção) exige coordenar manualmente dezenas de pontos distribuídos entre múltiplos arquivos `.mix` e `.ini`: registro no índice `[BuildingTypes]`, criação das seções em `rules.ini` e `art.ini`, empacotamento do cameo no MIX de interface, envio dos sprites da construção e do buildup (`*MK`) para os MIXes de teatro (`isotemp.mix`, `isosnow.mix` ou `expand*.mix`/`ecache*.mix`), além de eventuais animações ativas.

Qualquer divergência de nome, extensão de teatro (`.tem`/`.sno`/`.shp`), índice ou paleta faz o asset aparecer invisível ou causar crash no jogo. Uma **engine de macros orientada a formulários (Wizards)** elimina esse trabalho repetitivo e reduz erros humanos, mantendo total controle via preview antes de gravar em disco.

## Fluxo Principal — Macro "Adicionar Construção (`BuildingType`)"

### 1. Formulário Estruturado (Wizard)
- **Presets / Templates iniciais:** modelos pré-preenchidos para tipos comuns de construção em Tiberian Sun (ex.: Usina de Energia, Quartel/Fábrica, Torreta Defensiva, Silo/Refinaria, Superarma) que populam chaves padrão editáveis;
- **Identificação e Gameplay (`rules.ini` / `firestrm.ini`):**
  - Identificador interno (ex.: `GAREAC`, validado contra colisões no `[BuildingTypes]` e convenções do engine);
  - Nome exibido (`Name=`), facção/lado (`Owner=GDI,Nod`), pré-requisitos (`Prerequisite=`), nível tecnológico (`TechLevel=`), custo (`Cost=`), energia (`Power=`), pontos de vida (`Strength=`), armadura (`Armor=`), visão (`Sight=`), adjacência (`Adjacent=`), `AIBuildThis=`, entre outros campos configuráveis;
  - Bloco opcional de **chaves extras livres** (texto INI cru) para propriedades específicas não cobertas pelos campos padrão do formulário.
- **Mídia e Roteamento Automático de `.mix`:**
  - **Cameo** (`.shp` 64×48, paleta `cameo.pal`) → anexado por padrão ao `conquer.mix` (ou MIX de override do mod, configurável);
  - **Sprites da construção por teatro:**
    - Teatro *Temperate* (`.tem` ou `.shp` com `NewTheater=yes`) → `isotemp.mix` (ou MIX de override do mod);
    - Teatro *Snow* (`.sno`) → `isosnow.mix` (ou MIX de override do mod);
    - Opção de aplicar o mesmo `.shp` em ambos os teatros ou usar sprite genérico (`Theater=no`).
  - **Buildup (`<ID>MK`):** `.tem`/`.sno`/`.shp` de animação de construção → `isotemp.mix` / `isosnow.mix` (ou MIX alvo), configurando `Buildup=`, `DemandLoadBuildup=true` e `FreeBuildup=true` no `art.ini`;
  - **Animações ativas / overlays opcionais:** suporte a anexar `.shp` adicionais (`ActiveAnim`, `ActiveAnimTwo`, `BibShape`, `TurretAnim`, etc.) com geração das respectivas entradas em `art.ini` e `[Animations]` no `rules.ini`.
- **Arte e Metadados Visuais (`art.ini` / `artfs.ini`):**
  - `Cameo=`, `Foundation=` (ex.: `2x2`, `3x2`, `3x3`), `Height=`, `NewTheater=yes`, `Remapable=yes`, `Buildup=`, offsets e chaves de animação.

### 2. Perfis de Destino (Mod Direto vs. Pacote de Expansão)
Permitir configurar no perfil do projeto/macro onde os arquivos são gravados:
- **Modo Vanilla / Patch Direto:** injeta diretamente nos arquivos selecionados (`conquer.mix`, `isotemp.mix`, `isosnow.mix`, `rules.ini`, `art.ini`);
- **Modo Mod / Expansão (`expand01.mix` / `ecache*.mix`):** concentra os novos SHPs em um MIX de override do mod (evitando modificar os MIXes originais do jogo) e grava os INIs soltos na pasta do mod.

### 3. Dry-Run (Preview) e Escrita Segura
Antes de aplicar qualquer alteração em disco, a macro gera um **Plano de Execução (`AssetMacroPlan`)** exibido ao usuário para revisão:
- **Lista de operações em `.mix`:** mostra cada arquivo `.mix` afetado, as entradas que serão adicionadas e alertas destacados caso alguma entrada já exista e vá ser sobrescrita;
- **Diff de `.ini`:** exibe o trecho exato que será inserido em `[BuildingTypes]` (próximo índice numérico livre ou operador `+=`), na nova seção `[<ID>]` do `rules.ini` e nas seções do `art.ini`;
- **Garantias de integridade:**
  - Manipulação dos `.ini` estritamente pelo parser **CST/AST lossless** (`crates/ts-formats/src/ini/`), preservando 100% dos comentários (`;`), quebras de linha (`CRLF`/`LF`) e ordem original;
  - Escrita atômica nos `.mix` via `MixBuilder` com ordenação crescente por `id as i32` e preservação/atualização de `local mix database.dat` (`0x366E051F`);
  - Backup automático ou staging antes de substituir arquivos originais em disco.

## Expansão Futura da Engine de Macros

A mesma arquitetura de *spec declarativa + dry-run + executor transacional* poderá ser estendida posteriormente para outros tipos de assets de Tiberian Sun / Firestorm:
- **Adicionar Infantaria (`[InfantryTypes]`):** SHP de infantaria (`conquer.mix`), cameo e seções `rules.ini`/`art.ini`;
- **Adicionar Veículo (`[VehicleTypes]`):** `.vxl` + `.hva` (incluindo torre/cano `tur`/`barl`), cameo e seções `rules.ini`/`art.ini`;
- **Adicionar Aeronave (`[AircraftTypes]`):** `.vxl`/`.hva`, cameo e seções de regras/arte;
- **Adicionar Arma / Projétil / Warhead:** criação encadeada das seções `[Weapon]`, `[Projectile]` e `[Warhead]`;
- **Clonar Asset Existente:** lê um `[<ID>]` existente do VFS, duplica entradas de arte/regras sob um novo ID e abre no formulário para ajuste rápido.

## Encaixe na Arquitetura Existente

- **`crates/ts-mod-engine`**: novo módulo `asset_macros` com definição de DTOs/specs (`BuildingMacroInput`, `AssetMacroPlan`, `MixWriteOp`, `IniPatchOp`), cálculo de próximo índice livre em listas INI, validação de colisões de IDs/arquivos e executor atômico sem dependência de GUI ([ADR-0003](../adr/0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md));
- **`crates/ts-formats`**: reutilização direta de `mix::MixBuilder` e `ini` (CST lossless) sem lógica de UI;
- **`crates/ts-cli`**: subcomando opcional `macro apply <manifest.toml|json> [--dry-run]` para automação e pipelines reprodutíveis;
- **`src-tauri`**: comandos IPC `preview_building_macro` e `apply_building_macro` seguindo contrato `camelCase`;
- **Frontend Workbench**: ponto de entrada no Workbench (ação no Explorer / Command Palette / nova aba de Macro) com formulário por etapas, drag-and-drop dos `.shp`/`.tem`/`.sno`, pré-visualização rápida do cameo/sprite e tela de revisão de diff antes de confirmar.

## Critérios de Aceitação (Futuro)

- [ ] Preencher o formulário de **Adicionar Construção** anexando cameo, sprite de construção (Temperate/Snow) e buildup, e visualizar o preview completo (entradas `.mix` + diff de `rules.ini` e `art.ini`) antes de gravar.
- [ ] Inserir corretamente as entradas nos `.mix` configurados (`conquer.mix`, `isotemp.mix`, `isosnow.mix` ou MIX de override) mantendo ordenação `id as i32` e `local mix database.dat` íntegro.
- [ ] Injetar as novas seções e índices em `rules.ini` e `art.ini` preservando 100% dos comentários (`;`), quebras de linha e formatação existente.
- [ ] Bloquear ou exigir confirmação explícita em caso de colisão de ID no `[BuildingTypes]` ou sobrescrita de entrada já existente no `.mix`.
- [ ] Cobrir geração do plano, detecção de colisões e round-trip de escrita `.mix`/`.ini` com testes unitários em `crates/ts-mod-engine`.
