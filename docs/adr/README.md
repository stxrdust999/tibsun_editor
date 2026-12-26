# Architecture Decision Records (ADR)

Um Architecture Decision Record (ADR) registra uma decisão arquitetural relevante do **Tiberian Sun Editor (`tibsun_editor`)**, documentando o contexto, as restrições, as alternativas avaliadas, a decisão escolhida, suas consequências e o plano concreto de implementação.

## Convenções

- Diretório: `docs/adr/`
- Nomenclatura: arquivos numerados sequencialmente no formato `NNNN-titulo-com-hifens.md` (ex.: `0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md`)
- Idioma: português (`pt-BR`), mantendo em inglês apenas identificadores de código, caminhos e termos técnicos
- Valores de status: `proposed`, `accepted`, `rejected`, `deprecated`, `superseded`
- Formato padrão: MADR 4.0 estendido com seções `## Plano de Implementação` e `### Verificação` orientadas a agentes de código

## Fluxo de Trabalho

1. Crie um novo ADR com status `proposed` (preferencialmente via script `new_adr.js --dir docs/adr --template madr --update-index`).
2. Discuta restrições, alternativas e critérios de verificação.
3. Após aprovação, atualize o status para `accepted` (ou `rejected`).
4. Caso uma decisão seja substituída no futuro, crie um novo ADR e marque o anterior como `superseded` com link bidirecional.

## ADRs

- [0001 — Adotar Architecture Decision Records](0001-adopt-architecture-decision-records.md) (`accepted`, 2026-12-23)
- [0002 — Adotar stack desktop Tauri v2, Rust Cargo Workspace e Vite/React/TypeScript](0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md) (`accepted`, 2026-12-23)
- [0003 — Adotar arquitetura de crates e workflow híbrido de mod](0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md) (`accepted`, 2026-12-23)
- [0004 — Adotar UX de workbench em 4 zonas e estúdios especializados](0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md) (`accepted`, 2026-12-23)
- [0005 — Adotar shadcn/ui (Base UI) e Explorer Dual-Pane com Drag & Drop](0005-adotar-shadcn-ui-base-ui-e-explorer-dual-pane-com-drag-and-drop.md) (`accepted`, 2026-12-24)
- [0006 — Adotar fallback web isolado para operação em navegador dev](0006-adotar-fallback-web-isolado-para-operacao-em-navegador-dev.md) (`accepted`, 2026-12-24)
- [0007 — Adotar CI e release automatizado com Release Please e Tauri Action](0007-adotar-ci-e-release-automatizado-com-release-please-e-tauri-action.md) (`accepted`, 2026-12-25)
- [0008 — Adotar pipeline de projeto de mod, build incremental e sync reversível](0008-adotar-pipeline-de-projeto-de-mod-build-incremental-e-sync-reversivel.md) (`accepted`, 2026-12-25)
- [0009 — Adotar configurações globais e camada de i18n tipada com Zustand](0009-adotar-configuracoes-globais-e-i18n-tipado-com-zustand.md) (`accepted`, 2026-12-26)
