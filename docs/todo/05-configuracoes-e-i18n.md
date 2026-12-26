# 05 — Configurações do Aplicativo e Internacionalização (i18n)

- **Status:** Concluído ([ADR-0009](../adr/0009-adotar-configuracoes-globais-e-i18n-tipado-com-zustand.md))
- **Escopo de jogo:** *Command & Conquer: Tiberian Sun* e *Firestorm*
- **Crates / áreas impactadas:** frontend Workbench (`src/components/workbench/ActivityBar.tsx`, novo módulo `src/features/settings/`, camada de i18n e persistência de preferências), `src-tauri` (opcional para persistência em arquivo de config do sistema)

## Motivação

Atualmente, os textos de interface do `tibsun_editor` estão diretamente em português (`pt-BR`) nos componentes React e não há um ponto central de configurações globais do aplicativo. Para atender tanto modders brasileiros quanto a comunidade internacional de *Tiberian Sun* / *Firestorm* (predominantemente em inglês), além de concentrar futuras preferências do Workbench em um só lugar, é necessário disponibilizar um **Modal de Configurações** acessível diretamente pela barra lateral (`ActivityBar`) com suporte a troca dinâmica de idioma.

## UX e Ponto de Entrada

### Botão de Configurações na `ActivityBar`
- Adicionar um botão de **Configurações** (ícone de engrenagem, `Settings` do `lucide-react`) ancorado no **canto inferior da `ActivityBar`** ([`src/components/workbench/ActivityBar.tsx`](../../src/components/workbench/ActivityBar.tsx)), posicionado logo abaixo dos botões de utilidade (como **Pesquisar** e **Logs**);
- Ao clicar (ou via atalho padrão `Ctrl+,`), abrir um **Modal de Configurações** construído com os primitivos `shadcn/ui` (Base UI) já adotados no projeto ([ADR-0005](../adr/0005-adotar-shadcn-ui-base-ui-e-explorer-dual-pane-com-drag-and-drop.md)), preservando o layout fixo em 4 zonas do Workbench ([ADR-0004](../adr/0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md)).

### Estrutura Interna do Modal de Configurações
Organização por abas/seções laterais dentro do modal para suportar crescimento incremental sem poluir a tela:
1. **Geral / Idioma (`Language`):**
   - Seletor de idioma da interface (inicialmente: **Português (Brasil) — `pt-BR`** como padrão e **English — `en-US`**, extensível para novos locales);
   - Aplicação imediata da troca de idioma na interface sem exigir reinicialização do app;
   - Persistência da preferência entre sessões (ex.: `localStorage` no frontend e/ou arquivo de configuração do app no diretório de dados do Tauri).
2. **Seções preparadas para expansão futura:**
   - **Caminhos & Jogo:** diretório padrão da instalação de *Tiberian Sun* / *Firestorm* e MIXes de referência;
   - **Editores:** comportamento padrão de paletas (`Auto-PAL`), grade/zoom inicial do `SHP Studio`, criação de backups antes de salvar `.mix`/`.ini`;
   - **Integrações:** ativação opt-in de recursos futuros (como o bridge local descrito em [`03-mcp-server-integrado.md`](03-mcp-server-integrado.md)).

## Arquitetura de Internacionalização (i18n)

- **Dicionários tipados em TypeScript:** catálogos de tradução organizados por domínio/feature (`common`, `workbench`, `mixExplorer`, `shpStudio`, `iniEditor`, `vxlStudio`, `tmpViewer`, `settings`) com tipagem estrita das chaves (zero `any` e erro em tempo de compilação caso uma chave falte em algum idioma);
- **Biblioteca leve ou store dedicada:** avaliar `i18next` + `react-i18next` (com `TypeScript` typed resources) ou hook leve baseado em Zustand (`useSettingsStore`) — registrar a escolha em ADR quando a feature sair do backlog;
- **Escopo das traduções:**
  - Traduzir labels, botões, tooltips, cabeçalhos, mensagens de validação, status bar e logs de UI;
  - Manter termos técnicos canônicos de modding de Tiberian Sun em inglês quando universalmente reconhecidos pela comunidade (ex.: `MIX`, `SHP`, `PAL`, `VXL`, `HVA`, `TMP`, `Cameo`, `Remap`, `Buildup`, `LMD`).

## Encaixe na Arquitetura Existente

- **`src/components/workbench/ActivityBar.tsx`**: inclusão do botão de engrenagem abaixo das ações de pesquisa/logs, disparando a abertura do modal;
- **`src/features/settings/`**: novo módulo isolado contendo `SettingsModal.tsx`, seções de configuração e estado/persistência (`useSettingsStore.ts`);
- **`src/i18n/`**: dicionários (`pt-BR`, `en-US`), tipos de chaves e hook `useTranslation`;
- **Sem acoplamento em `crates/ts-formats` / `crates/ts-mod-engine`:** erros de domínio vindos do Rust podem evoluir opcionalmente para códigos estruturados para tradução na camada de UI, sem introduzir strings de UI nos crates de domínio.

## Critérios de Aceitação

- [x] Exibir o botão de Configurações no canto inferior da `ActivityBar`, logo abaixo dos botões de pesquisa/logs, abrindo o Modal de Configurações (também acessível por `Ctrl+,`).
- [x] Permitir alternar o idioma da interface entre `pt-BR` e `en-US` com atualização instantânea de todos os textos visíveis do Workbench.
- [x] Persistir o idioma selecionado e restaurá-lo automaticamente ao reabrir o `tibsun_editor`.
- [x] Garantir cobertura tipada das chaves de tradução (sem chaves órfãs ou `any` em TypeScript).
