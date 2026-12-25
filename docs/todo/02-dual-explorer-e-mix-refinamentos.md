# 02 — Refinamentos do Dual Explorer, Escrita MIX e Documentação

- **Status:** Planejado (dívida técnica / polimento pós-Drag & Drop `MIX → MIX`)
- **Crates / áreas impactadas:** `src-tauri` (`commands/mix.rs`), frontend (`mix-explorer`), `docs/`

## Objetivo

Consolidar pequenos refinamentos técnicos e de ergonomia identificados durante a implementação do Drag & Drop direto `MIX → MIX` ([ADR-0005](../adr/0005-adotar-shadcn-ui-base-ui-e-explorer-dual-pane-com-drag-and-drop.md)), mantendo a codebase enxuta e consistente.

## Itens Previstos

### 1. Helper interno de gravação atômica de `.mix` em `src-tauri/src/commands/mix.rs`
- Extrair um helper interno `commit_mix_builder_to_loaded_mix` reunindo o bloco hoje duplicado entre `insert_files_into_loaded_mix`, `delete_entries_from_loaded_mix` e `copy_entries_between_loaded_mixes`:
  - escrita em arquivo temporário irmão (`<mix>.tmp_write`) com `sync_all()`;
  - liberação do handle aberto em `AppState` antes do `fs::rename` (requisito do Windows);
  - fallback de remoção + recuperação do arquivo original em caso de erro;
  - reabertura de `MixArchive` e atualização do `AppState` retornando `MixInfoDto`.

### 2. Mensagem contextual no rodapé de Drag Over do `DualMixPane`
- Em `src/features/mix-explorer/components/DualExplorerView.tsx`, diferenciar o texto exibido no rodapé durante `isDragOver` conforme a origem do payload ativo:
  - `"Solte para inserir em <destino>"` quando a origem for `windows-files`;
  - `"Solte para copiar em <destino>"` quando a origem for `mix`.

### 3. Sincronização do índice de ADRs em `docs/roadmap.md`
- Atualizar a referência `0001..0005` na linha 57 de `docs/roadmap.md` para refletir todos os ADRs atuais em `docs/adr/` (incluindo `ADR-0006`).

## Critérios de Aceitação

- [ ] `insert_files_into_loaded_mix`, `delete_entries_from_loaded_mix` e `copy_entries_between_loaded_mixes` reutilizam o mesmo helper de gravação atômica sem alterar comportamento nem quebrar os testes de `cargo test --workspace` (0 warnings).
- [ ] O rodapé de drag over no `DualMixPane` exibe o verbo adequado (`inserir` vs. `copiar`) conforme a origem do drag.
- [ ] `docs/roadmap.md` referencia corretamente a faixa atual de ADRs em `docs/adr/`.
