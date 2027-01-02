# Backlog Técnico (`docs/todo/`)

Esta pasta reúne especificações de backlog para funcionalidades planejadas para fases futuras do **Tiberian Sun Editor (`tibsun_editor`)** que estão deliberadamente fora do escopo inicial, mas já possuem requisitos técnicos e referências mapeadas para evitar retrabalho arquitetural.

## Convenções

- Arquivos numerados sequencialmente no formato `NN-tema.md` (ex.: `01-audio-support.md`);
- Cada item descreve motivação, formatos/especificações técnicas envolvidas, referências a código legado (como XCC Utilities), impacto nos crates do workspace (`ts-formats`, `ts-mod-engine`, `ts-cli`, `src-tauri` e frontend) e critérios de aceitação;
- Quando um item sair do backlog e exigir decisão estrutural relevante, um ADR correspondente deve ser criado em [`docs/adr/`](../adr/README.md).

## Itens do Backlog

- [01 — Suporte de Áudio de Tiberian Sun / Firestorm (`.aud`, `.bag`/`.idx`, `.wav`)](01-audio-support.md) — `planejado`
- [02 — Refinamentos do Dual Explorer, Escrita MIX e Documentação](02-dual-explorer-e-mix-refinamentos.md) — `planejado`
- [03 — Servidor MCP Integrado ao `tibsun_editor`](03-mcp-server-integrado.md) — `planejado`
- [04 — Macros / Wizards de Adição de Assets (Construções e Entidades)](04-macro-adicionar-asset.md) — `planejado`
- [05 — Configurações do Aplicativo e Internacionalização (i18n)](05-configuracoes-e-i18n.md) — `concluído`
- [06 — Modo Transacional Opt-in e Histórico de Desfazer/Refazer (`Ctrl+Z` / `Ctrl+Y`)](06-modo-transacional-e-undo-redo.md) — `planejado`
- [07 — Melhorias e Correções Encontradas em Uso em Produção](07-melhorias-e-correcoes-de-uso-em-producao.md) — `concluído`
- [08 — Melhorias de Câmera 3D e Cor de Fundo no VXL Studio](08-vxl-studio-camera-e-fundo.md) — `planejado`
- [09 — Refinamento Geral de UI em Todos os Módulos](09-refinamento-geral-ui.md) — `planejado`
