---
status: accepted
date: 2026-12-25
decision-makers: "Equipe tibsun_editor"
consulted: "Fluxo de Release Desktop Tauri v2 e GitHub Actions"
informed: "Todos os contribuidores do tibsun_editor"
---

# Adotar CI e release automatizado com Release Please e Tauri Action

## Contexto e Declaração do Problema

O `tibsun_editor` é uma aplicação desktop Tauri v2 com Rust Cargo Workspace e frontend Vite/React/TypeScript ([ADR-0002](0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md)). Conforme o projeto amadurece, precisamos disponibilizar instaladores/executáveis Windows no **GitHub Releases** de forma previsível, rastreável e com `CHANGELOG.md` sempre atualizado.

Entretanto, um fluxo de entrega ingênuo introduz dois problemas opostos:

- **Custo e ruído de build a cada commit:** compilar um binário desktop Tauri v2 + Cargo Workspace em runner `windows-latest` é uma operação pesada e lenta. Disparar esse build a cada commit banal na `main` (documentação, ajustes pequenos ou commits intermediários) desperdiça minutos de GitHub Actions e gera artefatos descartáveis;
- **Sobrecarga manual de branching e versionamento:** manter uma branch `dev` separada com registros temporários de tarefas (`task-logs/`) para montar manualmente PRs para a `main`, além de atualizar versões manualmente em múltiplos arquivos (`package.json`, `Cargo.toml` e `src-tauri/tauri.conf.json`), cria atrito operacional e risco de dessincronização entre manifestos.

Precisamos de um pipeline automatizado de CI e Release sobre a branch `main` única que valide código de forma leve em cada alteração relevante, acumule notas de versão continuamente em um Release PR automático e só execute o build pesado de empacotamento Windows quando uma versão for efetivamente publicada.

## Direcionadores da Decisão

* **Fluxo enxuto em branch `main` única:** eliminar a necessidade de manter branch `dev` e logs temporários de tarefas para compor releases.
* **Build pesado sob demanda de release:** executar `tauri-apps/tauri-action` em `windows-latest` somente quando o PR de release for mergeado, evitando desperdício de minutos de CI em commits comuns.
* **CI leve e rápido no dia a dia:** validar Rust e frontend em um workflow dedicado (`ci.yml`) com `paths-ignore` para arquivos que não afetam código/build (como `docs/**` e `*.md`).
* **Sincronização atômica de versões:** garantir que `package.json`, `Cargo.toml` (`$.workspace.package.version`) e `src-tauri/tauri.conf.json` (`$.version`) permaneçam sempre alinhados sem edição manual.
* **Zero dependência de PAT (Personal Access Token):** operar exclusivamente com o `GITHUB_TOKEN` nativo do GitHub Actions, sem segredos pessoais expirando ou acoplados a uma conta individual.
* **Compatibilidade estrita com SemVer automático:** padronizar mensagens de commit para cálculo determinístico de `major`/`minor`/`patch` e geração automática do `CHANGELOG.md`.

## Opções Consideradas

* **Opção 1: Branch `main` única + `googleapis/release-please-action` + `tauri-apps/tauri-action` no mesmo `release.yml` (`needs: release-please`) + CI leve separado (`ci.yml`) com `paths-ignore` + Conventional Commits puro sem emojis**
* **Opção 2: Branch `main` única + tags manuais `v*` com atualização manual de versões**
* **Opção 3: Branch `dev` → `main` com Pull Request manual e registros temporários de tarefas**

## Resultado da Decisão

Opção escolhida: **"Branch `main` única + `googleapis/release-please-action` + `tauri-apps/tauri-action` no mesmo `release.yml` (`needs: release-please`) + CI leve separado (`ci.yml`) com `paths-ignore` + Conventional Commits puro sem emojis"**, porque automatiza versionamento, changelog e empacotamento Windows mantendo o desenvolvimento contínuo na `main`, sem exigir PAT customizado e sem disparar builds Tauri a cada commit.

### Sincronização Automática de Versões

* O `release-please` gerencia a versão atual via `.release-please-manifest.json` e `release-please-config.json` (usando `release-type: "node"` para atualizar `package.json` nativamente).
* Via `extra-files`, o mesmo PR de release sincroniza automaticamente:
  * `Cargo.toml` no caminho JSONPath `$.workspace.package.version` (propagando a versão para os crates do workspace que herdam `version.workspace = true`);
  * `src-tauri/tauri.conf.json` no caminho JSONPath `$.version` (garantindo que o instalador e os metadados do binário Tauri reflitam a mesma versão da tag).

### Encadeamento no Mesmo Workflow (`needs: release-please`) sem PAT

* No GitHub Actions, tags e releases criadas utilizando o `GITHUB_TOKEN` padrão **não disparam** eventos `on: push: tags:` ou `on: release:` em outros workflows (proteção nativa contra loops recursivos).
* Para evitar a criação e manutenção de um Personal Access Token (PAT) ou GitHub App dedicado, o job `build-windows` vive no **mesmo workflow** `.github/workflows/release.yml` com `needs: release-please` e condição `if: ${{ needs.release-please.outputs.release_created == 'true' }}`.
* Assim, em pushes normais na `main`, apenas o job leve `release-please` executa (abrindo ou atualizando o Release PR); quando o mantenedor faz merge do Release PR, o `release-please` cria a tag e o GitHub Release, retorna `release_created == 'true'` e aciona imediatamente o `build-windows` (`tauri-apps/tauri-action`) para compilar e anexar os artefatos Windows ao release recém-criado usando apenas o `GITHUB_TOKEN` nativo.

### Conventional Commits Puro sem Emojis

* O parser padrão do `googleapis/release-please-action` exige que o tipo Conventional Commits (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`, `ci:`, `test:`, `perf:`, com escopo opcional e `!` / `BREAKING CHANGE` para quebras) esteja **na posição 0** da primeira linha da mensagem de commit.
* Prefixos de gitmoji (ex.: `✨ feat: ...`) quebram o reconhecimento automático de commits pelo `release-please`, impedindo o bump correto de SemVer e omitindo entradas do `CHANGELOG.md`.
* Portanto, neste repositório fica adotado **Conventional Commits puro em pt-BR, sem emojis/gitmoji** (ex.: `feat(shp-studio): adiciona leitura SHP`), sobrescrevendo localmente a convenção de gitmoji da skill `stardust-commits` e registrando a regra explicitamente em `AGENTS.md`.

### Escopo Inicial Windows e CI Leve Separado

* **Escopo inicial do build de release:** focado exclusivamente em **Windows (`windows-latest`)**, plataforma principal dos jogadores e modders de Command & Conquer: Tiberian Sun. A estrutura do job em `release.yml` permite expansão futura para uma matriz com Linux e macOS caso haja demanda.
* **CI leve separado (`.github/workflows/ci.yml`):** roda em `push` para `main` e `pull_request`, utilizando `paths-ignore` para ignorar alterações puramente documentais (`docs/**`, `**.md`, etc.) e executando verificações rápidas de integridade (testes/check do workspace Rust e checagem do frontend) sem empacotamento desktop completo.

### Pré-requisito de Configuração no Repositório GitHub

* Para que o `release-please` consiga abrir e atualizar automaticamente o Release PR usando o `GITHUB_TOKEN`, é obrigatório habilitar nas configurações do repositório GitHub:
  * **Settings → Actions → General → Workflow permissions →** marcar **"Allow GitHub Actions to create and approve pull requests"**.

### Consequências

* Bom, porque elimina a manutenção de branch `dev` e logs manuais de tarefas sem perder controle sobre o momento exato de publicar uma release;
* Bom, porque builds pesados de Tauri em `windows-latest` rodam apenas no merge do Release PR, economizando tempo e cota de GitHub Actions;
* Bom, porque mantém `package.json`, `Cargo.toml` (`$.workspace.package.version`), `src-tauri/tauri.conf.json` (`$.version`) e `CHANGELOG.md` sempre sincronizados automaticamente;
* Bom, porque funciona integralmente com `GITHUB_TOKEN` nativo, sem gerenciar tokens PAT ou segredos pessoais;
* Ruim, porque exige disciplina estrita de **Conventional Commits puro sem emojis** em todos os commits na `main` (um prefixo fora do padrão faz o commit ser ignorado no cálculo de versão e changelog);
* Ruim, porque requer ativação manual prévia da permissão *"Allow GitHub Actions to create and approve pull requests"* nas configurações do repositório GitHub.

## Plano de Implementação

* **Caminhos afetados**:
  * Configuração do Release Please: `release-please-config.json`, `.release-please-manifest.json`
  * Workflows do GitHub Actions: `.github/workflows/ci.yml`, `.github/workflows/release.yml`
  * Regras do repositório: `AGENTS.md`
  * Documentação arquitetural: `docs/adr/0007-adotar-ci-e-release-automatizado-com-release-please-e-tauri-action.md`, `docs/adr/README.md`
* **Dependências**:
  * Actions oficiais no GitHub Actions: `googleapis/release-please-action` e `tauri-apps/tauri-action` (sem novas dependências NPM ou Cargo no código da aplicação).
* **Padrões a seguir**:
  * Configurar `extra-files` em `release-please-config.json` apontando para `Cargo.toml` (`$.workspace.package.version`) e `src-tauri/tauri.conf.json` (`$.version`);
  * Manter `build-windows` no mesmo `.github/workflows/release.yml` condicionado a `needs.release-please.outputs.release_created == 'true'` usando `GITHUB_TOKEN` com permissões mínimas (`contents: write`, `pull-requests: write`);
  * Isolar o CI contínuo em `.github/workflows/ci.yml` com `paths-ignore` para documentação;
  * Escrever todos os commits do repositório em **Conventional Commits puro em pt-BR, sem emojis**.
* **Padrões a evitar**:
  * Não separar `build-windows` em outro workflow acionado por `on: push: tags` esperando disparo via `GITHUB_TOKEN` (não dispara sem PAT);
  * Não prefixar mensagens de commit com gitmoji/emojis neste repositório;
  * Não disparar `tauri-apps/tauri-action` em pushes comuns ou pull requests de rotina na `main`.

### Verificação

- [ ] Permissão **"Allow GitHub Actions to create and approve pull requests"** habilitada em **Settings → Actions → General** no repositório GitHub.
- [ ] Push de commit documental (`docs: ...` alterando apenas `docs/**` ou `*.md`) não dispara `.github/workflows/ci.yml` devido ao `paths-ignore`.
- [ ] Push de commit `feat:` ou `fix:` na `main` dispara `.github/workflows/ci.yml` e faz `.github/workflows/release.yml` abrir/atualizar automaticamente o Release PR sem executar o job `build-windows`.
- [ ] O Release PR gerado atualiza atomicamente `.release-please-manifest.json`, `CHANGELOG.md`, `package.json`, `Cargo.toml` (`workspace.package.version`) e `src-tauri/tauri.conf.json` (`version`).
- [ ] Merge do Release PR faz `release-please` criar a tag e o GitHub Release (`release_created == 'true'`), aciona o job `build-windows` em `windows-latest` e anexa os instaladores Windows ao GitHub Release automaticamente.
- [x] `AGENTS.md` e `docs/adr/README.md` atualizados refletindo o ADR-0007 e a regra de Conventional Commits puro sem emojis.

## Prós e Contras das Opções

### Opção 1: Branch `main` única + `googleapis/release-please-action` + `tauri-apps/tauri-action` + CI leve separado + Conventional Commits puro

Automatiza o ciclo completo de versionamento, changelog e build Windows na `main` com `release-please` e `tauri-action` no mesmo workflow, separando a validação diária em `ci.yml`.

* Bom, porque combina fluxo diário simples na `main` com controle explícito de publicação via merge do Release PR;
* Bom, porque sincroniza automaticamente os 3 manifestos de versão (`package.json`, `Cargo.toml`, `tauri.conf.json`) e o `CHANGELOG.md`;
* Bom, porque dispensa PAT ao encadear `build-windows` com `needs: release-please`;
* Ruim, porque impõe Conventional Commits puro sem emojis na posição 0 das mensagens de commit.

### Opção 2: Branch `main` única + tags manuais `v*` com atualização manual de versões

Mantém apenas a branch `main` e dispara o build Tauri quando um mantenedor atualiza manualmente os arquivos de versão, escreve o changelog e faz push de uma tag `vX.Y.Z`.

* Bom, porque não exige configuração do `release-please` nem restrição estrita de parser nas mensagens de commit;
* Ruim, porque atualizar manualmente `package.json`, `Cargo.toml`, `src-tauri/tauri.conf.json` e `CHANGELOG.md` é repetitivo e propenso a esquecimentos ou versões divergentes entre frontend, crates Rust e instalador Tauri;
* Rejeitada pela fragilidade e trabalho manual recorrente a cada release.

### Opção 3: Branch `dev` → `main` com Pull Request manual e registros temporários de tarefas

Desenvolve continuamente em `dev`, acumula arquivos temporários de tarefas (`task-logs/`) e consolida manualmente um PR para `main` a cada entrega.

* Bom, porque separa explicitamente trabalho em andamento de código publicado na `main`;
* Ruim, porque adiciona sobrecarga operacional contínua (manutenção de duas branches, criação/limpeza de `task-logs/`, composição manual de notas de entrega e bump manual de versões) desproporcional ao fluxo enxuto do projeto;
* Rejeitada por atrito operacional excessivo frente à automação nativa do `release-please`.

## Mais Informações

* Relacionado ao [ADR-0002](0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md) (stack desktop Tauri v2, Cargo Workspace e Vite/React/TypeScript cujos manifestos de versão são sincronizados).
* Regra operacional de commits registrada em [`AGENTS.md`](../../AGENTS.md).
