---
status: accepted
date: 2026-12-23
decision-makers: "Equipe tibsun_editor"
consulted: "Arquitetura de Modding Tiberian Sun / Firestorm"
informed: "Todos os contribuidores do tibsun_editor"
---

# Adotar arquitetura de crates e workflow híbrido de mod

## Contexto e Declaração do Problema

Modders de *Tiberian Sun* e *Firestorm* trabalham de duas maneiras complementares no dia a dia:
1. **Edição rápida de arquivo avulso:** abrir um `.shp`, `.vxl`, `.pal` ou `.mix` diretamente do disco para inspecionar, corrigir um frame ou converter rapidamente, sem precisar criar um projeto formal (como no OS SHP Builder e XCC Mixer);
2. **Desenvolvimento estruturado de mod:** gerenciar dezenas ou centenas de assets, sobrescritas de arquivos vanilla/Firestorm e configurações em `rules.ini` e `art.ini`, onde referências quebradas (como `Image=` apontando para SHP inexistente, cameos ausentes ou contagem de frames incompatível com sequências de infantaria) causam crashes silenciosos ou bugs visuais dentro do jogo.

Se toda a lógica de leitura binária, resolução de arquivos e validação ficar misturada dentro de `src-tauri`, perderemos reusabilidade, testabilidade isolada e capacidade de automação via linha de comando. Como estruturar os crates Rust e o modelo de trabalho de mods para atender ambos os fluxos com segurança e integridade?

## Direcionadores da Decisão

* **Separação estrita de responsabilidades:** parsers e serializers de formatos Westwood não podem depender de Tauri, WebView ou qualquer biblioteca de GUI.
* **Resolução fiel à precedência do engine TS:** o jogo carrega arquivos seguindo uma hierarquia de camadas (arquivos base do jogo, expansão Firestorm, `.mix` de expansão/mod e arquivos soltos no diretório).
* **Detecção precoce de erros de mod:** validar referências cruzadas entre `rules.ini`/`art.ini` e os assets reais antes de abrir o jogo, incluindo verificação de **Frame Budget** de arquivos `.shp`.
* **Automação e reprodutibilidade:** permitir builds, inspeções e validações de mod via terminal ou CI sem abrir a interface desktop.
* **Baixa fricção de entrada:** suportar abertura imediata de arquivos soltos sem obrigar a criação prévia de um projeto.

## Opções Consideradas

* **Opção 1: Workspace multi-crate (`ts-formats`, `ts-mod-engine`, `ts-cli`, `src-tauri`) + Workflow Híbrido (`tibsun.mod.toml` opcional e VFS em camadas)**
* **Opção 2: Crate monolítico único em `src-tauri` com modo somente-arquivo**
* **Opção 3: Workflow estritamente orientado a projeto (obrigando manifesto para qualquer edição)**

## Resultado da Decisão

Opção escolhida: **"Workspace multi-crate (`ts-formats`, `ts-mod-engine`, `ts-cli`, `src-tauri`) + Workflow Híbrido (`tibsun.mod.toml` opcional e VFS em camadas)"**, porque isola a lógica pura de formatos em `ts-formats`, centraliza inteligência de mod (VFS, manifesto, validação cruzada e Frame Budget) em `ts-mod-engine`, expõe tudo em `ts-cli` para automação e mantém o `src-tauri` como camada fina de integração desktop.

### Arquitetura de Crates

1. **`crates/ts-formats` (puro, sem GUI):**
   * Responsável exclusivamente por leitura, decodificação, codificação e escrita dos formatos de Tiberian Sun / Firestorm (`.mix` com hash Westwood/CRC, `.shp` TS com compressão RLE-zero, `.pal` 6-bit RGB, `.vxl` + `.hva`, `.pcx`, parser/AST preservando comentários de `.ini`).
   * Zero dependência de `tauri`, async runtime pesado ou estado de UI.
2. **`crates/ts-mod-engine` (motor de mod e validação):**
   * Depende de `ts-formats`.
   * Implementa o **VFS (Virtual File System) em camadas** com ordem determinística de precedência (ex.: camada base Tiberian Sun → camada expansão Firestorm → pacotes `.mix` do mod → arquivos soltos no workspace do mod).
   * Lê e valida o manifesto declarativo **`tibsun.mod.toml`** (metadados do mod, caminhos de instalação base, camadas `.mix`, pontos de entrada `rules.ini`/`art.ini` e regras de empacotamento).
   * Executa **validação cruzada `rules.ini` / `art.ini` ↔ assets**: verifica se entradas de unidades, estruturas, projéteis e efeitos possuem `Image=` válido, se o respectivo `.shp`/`.vxl`/`.hva` existe no VFS, se cameos (`Cameo=`) e paletas existem, e se sequências (`Sequence=`) estão consistentes.
   * Executa validação de **Frame Budget de SHP**: calcula e confere se o total de frames do `.shp` corresponde ao esperado pela categoria/sequência no `art.ini` (incluindo metade de sombras quando aplicável, facings de infantaria/veículos, frames de dano e construção), alertando sobre frames faltantes, excedentes ou desalinhados que causariam corrupção visual no engine.
3. **`crates/ts-cli` (ferramenta de linha de comando):**
   * Depende de `ts-formats` e `ts-mod-engine`.
   * Permite inspecionar `.mix`/`.shp`/`.vxl`, extrair/empacotar arquivos, rodar validação completa de um projeto `tibsun.mod.toml` em CI e executar conversões em lote.
4. **`src-tauri` (adaptador desktop):**
   * Depende de `ts-formats` e `ts-mod-engine`.
   * Apenas expõe comandos IPC tipados, gerencia sessões abertas (arquivo avulso ou projeto) e entrega buffers binários via `tauri::ipc::Response`.

### Workflow Híbrido de Mod

* **Modo Arquivo Avulso:** o usuário abre qualquer `.shp`, `.vxl`, `.pal`, `.mix` ou `.ini` diretamente; o editor cria uma sessão efêmera com paleta padrão/selecionável sem exigir `tibsun.mod.toml`.
* **Modo Projeto de Mod:** ao abrir uma pasta contendo `tibsun.mod.toml` (ou inicializar um novo projeto), o `ts-mod-engine` monta o VFS completo em camadas, ativa navegação unificada (vanilla + overrides), habilita diagnóstico contínuo de `rules.ini`/`art.ini` ↔ assets e permite empacotamento reproduzível de saída (`.mix` / pasta de distribuição).

### Não-Objetivos

* Não executar o executável do jogo nem injetar código em memória (hook/DLL patching tipo Ares/Phobos está fora do escopo do editor);
* Não criar formato proprietário fechado para substituir os formatos nativos da Westwood — `tibsun.mod.toml` é apenas um manifesto leve de projeto em TOML legível por humanos e versionável em Git.

### Consequências

* Bom, porque `ts-formats` pode ser testado exaustivamente com testes unitários, golden files e fuzzing sem depender de ambiente gráfico ou WebView;
* Bom, porque o VFS em camadas reflete fielmente o que o jogador verá no Tiberian Sun / Firestorm, destacando visualmente arquivos sobrescritos pelo mod;
* Bom, porque a validação cruzada e o Frame Budget de SHP eliminam uma das maiores fontes de crashes e bugs visuais silenciosos em mods de TS;
* Bom, porque `ts-cli` viabiliza pipelines de CI para mods da comunidade;
* Ruim, porque a divisão em 4 membros do workspace adiciona fronteiras de tipos e conversões entre camadas (ex.: erros de domínio → erros serializáveis de IPC);
* Ruim, porque manter a semântica exata de `rules.ini` e `art.ini` (incluindo herança, includes e particularidades do engine TS) exige evolução incremental bem testada do validador;
* Neutro, porque qualquer nova funcionalidade de formato deve ser implementada primeiro em `ts-formats` / `ts-mod-engine` antes de ser exposta na UI.

## Plano de Implementação

* **Caminhos afetados**:
  * `Cargo.toml` (definição de workspace e dependências compartilhadas)
  * `crates/ts-formats/Cargo.toml` e `crates/ts-formats/src/`
  * `crates/ts-mod-engine/Cargo.toml` e `crates/ts-mod-engine/src/` (módulos `vfs`, `manifest`, `validator`, `frame_budget`)
  * `crates/ts-cli/Cargo.toml` e `crates/ts-cli/src/`
  * `src-tauri/Cargo.toml` e `src-tauri/src/` (camada fina de comandos IPC)
* **Dependências**:
  * `thiserror` para erros tipados em `ts-formats` e `ts-mod-engine`
  * `serde`, `serde_json` (e `toml` quando o parser de `tibsun.mod.toml` for implementado em `ts-mod-engine`)
  * `byteorder` para leitura/escrita little-endian determinística em `ts-formats`
* **Padrões a seguir**:
  * Fluxo unidirecional de dependências: `ts-formats` ← `ts-mod-engine` ← (`ts-cli`, `src-tauri`);
  * `ts-formats` opera sobre traits `std::io::Read` / `std::io::Write` / slices `&[u8]` sempre que possível, sem acoplamento ao sistema de arquivos quando desnecessário;
  * Toda regra de validação retorna diagnósticos estruturados (severidade, arquivo, seção/chave INI, asset relacionado, mensagem acionável).
* **Padrões a evitar**:
  * Não adicionar `tauri` ou crates de UI em `ts-formats` ou `ts-mod-engine`;
  * Não duplicar lógica de resolução de arquivos ou validação INI no frontend TypeScript;
  * Não mutar arquivos originais vanilla/Firestorm dentro do VFS — escritas sempre ocorrem na camada do mod ou em arquivo explicitamente salvo pelo usuário.
* **Configuração**:
  * Manifesto de projeto opcional na raiz de cada mod: `tibsun.mod.toml`.

### Verificação

- [ ] `crates/ts-formats`, `crates/ts-mod-engine` e `crates/ts-cli` existem no workspace e compilam independentemente de `src-tauri`.
- [ ] `crates/ts-formats/Cargo.toml` não possui dependências de GUI (`tauri`, `winit`, etc.).
- [ ] O grafo de dependências respeita `ts-formats` ← `ts-mod-engine` ← (`ts-cli`, `src-tauri`) sem ciclos.
- [ ] `ts-mod-engine` possui módulos dedicados para VFS em camadas, manifesto `tibsun.mod.toml`, validação cruzada `rules.ini`/`art.ini` ↔ assets e cálculo de Frame Budget de SHP com testes unitários dedicados (a serem concluídos nas fases de implementação).

## Prós e Contras das Opções

### Opção 1: Workspace multi-crate + Workflow Híbrido

Separação em crates de domínio + CLI + shell Tauri, suportando arquivos avulsos e projetos com `tibsun.mod.toml`.

* Bom, porque maximiza testabilidade, reuso e clareza arquitetural desde a Fase 0;
* Bom, porque atende tanto o usuário casual (editar um `.shp` rápido) quanto equipes de mods grandes (VFS + validação + CLI);
* Ruim, porque requer disciplina para manter APIs internas limpas entre crates.

### Opção 2: Crate monolítico único em `src-tauri` com modo somente-arquivo

Toda a lógica de parsing e manipulação dentro de `src-tauri`, operando apenas sobre arquivos abertos individualmente.

* Bom, porque reduz o número inicial de arquivos `Cargo.toml`;
* Ruim, porque acopla parsers ao ciclo de build do Tauri e impede facilmente uma CLI limpa;
* Ruim, porque não resolve o problema central de validação cruzada entre `rules.ini`/`art.ini` e assets nem a visualização de overrides em camadas;
* Rejeitada por limitar severamente a escalabilidade técnica e o diferencial de validação do editor.

### Opção 3: Workflow estritamente orientado a projeto

Exigir que todo usuário crie um `tibsun.mod.toml` e configure um projeto antes de abrir qualquer arquivo.

* Bom, porque garante que o VFS e o contexto completo estejam sempre disponíveis;
* Ruim, porque cria atrito alto para tarefas rápidas (inspecionar um `.mix` ou ajustar um `.shp` avulso), afastando usuários acostumados à agilidade do XCC Mixer e OS SHP Builder;
* Rejeitada em favor do modelo híbrido que combina abertura instantânea com recursos avançados de projeto sob demanda.

## Mais Informações

* Relacionado ao [ADR-0002](0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md) (stack desktop Tauri v2 + Cargo Workspace).
* Relacionado ao [ADR-0004](0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md) (como o Workbench consome o VFS e exibe diagnósticos no painel inferior).
* Backlog de áudio futuro em [`docs/todo/01-audio-support.md`](../todo/01-audio-support.md) deverá seguir a mesma separação (`ts-formats` para codecs `.aud`/`.bag`/`.idx` e `ts-mod-engine`/`ts-cli` para indexação e conversão em lote).
