# 06 — Modo Transacional Opt-in e Histórico de Desfazer/Refazer (`Ctrl+Z` / `Ctrl+Y`)

- **Status:** Planejado (fora do escopo da fase atual)
- **Escopo de jogo:** *Command & Conquer: Tiberian Sun* e *Firestorm*
- **Crates / áreas impactadas:** `crates/ts-mod-engine`, `src-tauri`, frontend Workbench (store global, StatusBar, estúdios `SHP Studio`, `INI Editor`, `MIX Explorer`)

## Motivação

Durante sessões intensas de modding (alterando múltiplos `.mix`, sprites `.shp`, cameos e seções de `rules.ini`/`art.ini`), cometer um erro no meio de uma sequência de alterações pode deixar o mod em estado inconsistente. Por outro lado, para ajustes rápidos e pontuais, exigir um fluxo burocrático de confirmação atrapalha a agilidade.

A solução é combinar um **Modo Transacional opt-in** (desligado por padrão para edições rápidas, ativável sob demanda para sessões maiores — análogo a `BEGIN / COMMIT / ROLLBACK` de bancos de dados) com um sistema global e por estúdio de **Desfazer / Refazer (`Ctrl+Z` / `Ctrl+Y`)**.

## Funcionalidades Planejadas

### 1. Modo Transacional Opt-in (`BEGIN` / `COMMIT` / `ROLLBACK`)
- **Desligado por padrão:** edições rápidas continuam gravando diretamente como hoje, sem fricção extra;
- **Ativação sob demanda:** controle explícito na StatusBar / barra superior do Workbench (ex.: *"Iniciar Transação"*), destacando visualmente que o aplicativo está em **modo staging** (com contador de operações pendentes);
- **Isolamento em Staging (Write Overlay):**
  - Enquanto a transação estiver ativa, nenhuma escrita toca os arquivos originais em disco;
  - Todas as mutações (inserção/remoção/substituição em `.mix`, edições em `.ini`, frames salvos no `SHP Studio`, macros de adição de assets) são gravadas em uma camada de **overlay em memória / diretório temporário de staging** acoplada ao VFS do `ts-mod-engine`;
  - O Workbench lê sempre do overlay primeiro, permitindo testar e visualizar o resultado combinado em tempo real antes de efetivar.
- **Commit Atômico:**
  - Ao clicar em **Confirmar Transação (Commit)**, exibe um resumo das operações pendentes (arquivos `.mix`/`.ini` afetados e validações básicas);
  - Grava todos os arquivos modificados em arquivos temporários irmãos (`<arquivo>.tmp_write`) com `sync_all()` e só promove os renames após todas as gravações e validações passarem;
  - Em caso de falha em qualquer etapa, aborta o commit, limpa os temporários e mantém o disco intacto.
- **Rollback Instantâneo:**
  - Botão **Cancelar / Descartar (Rollback)** descarta todo o overlay de staging de uma vez, restaurando o Workbench ao estado exato em disco sem nenhuma escrita efetuada;
  - Ao fechar o aplicativo com transação aberta, perguntar explicitamente se o usuário deseja **Fazer Commit**, **Descartar (Rollback)** ou **Cancelar fechamento**.

### 2. Desfazer / Refazer (`Ctrl+Z` / `Ctrl+Y` e `Ctrl+Shift+Z`)
- **Pilha de histórico por estúdio ativo:**
  - `SHP Studio`: desfazer/refazer pintura de pixels, preenchimento, troca de paleta/remap, inserção/remoção/reordenação de frames e geração de sombras;
  - `INI Editor`: undo/redo nativo de texto integrado ao estado sujo da aba;
  - `MIX Explorer` / `Dual Explorer`: desfazer/refazer operações estruturais (quando em modo transacional, remove/reaplica o passo no overlay sem custo de I/O em disco).
- **Integração com a Transação:**
  - Dentro de uma transação ativa, o histórico funciona como uma linha do tempo de passos auditáveis (ex.: *"1. Inserido cyborg.shp em conquer.mix"*, *"2. Editado [GAREAC] em rules.ini"*), permitindo desfazer o último passo com `Ctrl+Z` ou refazer com `Ctrl+Y` antes do Commit final;
- **Gestão de memória:**
  - Limite configurável de entradas / orçamento de RAM para snapshots binários pesados (buffers de frames SHP), usando diffs/deltas por frame em vez de clonar o arquivo inteiro sempre que possível.

## Encaixe na Arquitetura Existente

- **`crates/ts-mod-engine`**: camada `TransactionOverlay` sobre o VFS em camadas ([ADR-0003](../adr/0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md)), mantendo a lógica de staging, validação e commit atômico 100% testável via `cargo test --workspace`;
- **`src-tauri`**: comandos IPC `begin_transaction`, `get_transaction_summary`, `commit_transaction`, `rollback_transaction` (em `camelCase`);
- **Frontend Workbench**: indicador de estado transacional na StatusBar, painel/modal de revisão de Commit, e atalhos globais `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` roteados conforme o contexto focado;
- **Integração futura:** reutilizável diretamente pela engine de macros ([`04-macro-adicionar-asset.md`](04-macro-adicionar-asset.md)) para aplicar múltiplas alterações em `.mix` e `.ini` como uma única operação atômica.

## Critérios de Aceitação (Futuro)

- [ ] Com o modo transacional desligado, operações pontuais continuam sendo gravadas normalmente sem etapas extras.
- [ ] Com o modo transacional ativo, alterações em múltiplos `.mix` e `.ini` ficam visíveis no Workbench sem modificar nenhum arquivo no disco até o **Commit**.
- [ ] Ao acionar **Rollback** (ou em caso de erro durante o Commit), nenhum arquivo original em disco é alterado ou corrompido.
- [ ] `Ctrl+Z` e `Ctrl+Y` (e `Ctrl+Shift+Z`) desfazem e refazem ações de forma previsível tanto no `SHP Studio` quanto na pilha de operações da transação ativa.
- [ ] Cobrir staging, commit atômico e rollback em caso de erro simulado com testes unitários em `crates/ts-mod-engine`.
