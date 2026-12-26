---
status: accepted
date: 2026-12-26
decision-makers: "Equipe tibsun_editor"
consulted: "Workbench UX e Internacionalização do Frontend"
informed: "Todos os contribuidores do tibsun_editor"
---

# Adotar configurações globais e camada de i18n tipada com Zustand

## Contexto e Declaração do Problema

Até a Fase 5, todos os textos de interface do `tibsun_editor` estavam escritos diretamente em português (`pt-BR`) nos componentes React, e o aplicativo não possuía um ponto central de configurações globais. Para atender tanto modders brasileiros quanto a comunidade internacional de *Command & Conquer: Tiberian Sun / Firestorm* (majoritariamente em inglês) e consolidar preferências do Workbench em um único local, precisamos introduzir um **Modal de Configurações** acessível pela `ActivityBar` (`Ctrl+,`) e suporte a **internacionalização (`pt-BR` / `en-US`)** com troca dinâmica sem reinicialização.

Como estruturar o armazenamento de preferências do usuário e a arquitetura de internacionalização mantendo segurança estrita de tipos (zero `any`), baixo overhead de bundle e compatibilidade total com React 19, Vite 8 e TypeScript 6?

## Direcionadores da Decisão

* **Tipagem estrita em tempo de compilação:** qualquer chave ausente ou renomeada em `en-US` ou `pt-BR` deve falhar no `tsc --noEmit`, sem depender de checagens manuais em runtime.
* **Troca instantânea de idioma:** alternar entre `pt-BR` e `en-US` deve re-renderizar toda a interface imediatamente sem recarregar o aplicativo e persistir a escolha entre sessões.
* **Isolamento arquitetural:** crates Rust (`ts-formats`, `ts-mod-engine`) não devem carregar strings de UI nem dependências de idioma.
* **Zero bloat desnecessário:** evitar dependências extras pesadas quando o stack já possui Zustand (`^5.1.1`) para estado global reativo.
* **Preservação do layout em 4 zonas:** o ponto de entrada deve integrar-se ao rodapé da `ActivityBar` com modal dedicado, sem alterar a ergonomia principal ([ADR-0004](0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md)).

## Opções Consideradas

* **Opção 1: Store Zustand dedicada (`useSettingsStore`) com persistência em `localStorage` + camada `src/i18n/` própria com dicionários modulares tipados (`DeepStringRecord` + `DotPath`)**
* **Opção 2: Adotar `i18next` + `react-i18next` com arquivos JSON externos**
* **Opção 3: Persistência exclusivamente via backend Rust (`src-tauri`) com chamadas IPC assíncronas para ler preferências**

## Resultado da Decisão

Opção escolhida: **"Store Zustand dedicada (`useSettingsStore`) com persistência em `localStorage` + camada `src/i18n/` própria com dicionários modulares tipados (`DeepStringRecord` + `DotPath`)"**, porque entrega segurança de tipos absoluta em compile-time, zero dependências novas, leitura síncrona no boot (sem flash de idioma errado) e suporte direto tanto em componentes React (`useTranslation()`) quanto em stores Zustand (`tStatic()`).

### Estrutura da Solução

* **`src/features/settings/useSettingsStore.ts`**: gerencia `locale` (`"pt-BR" | "en-US"`, padrão `"pt-BR"`), visibilidade e seção ativa do modal de configurações (`"general" | "game" | "editors" | "integrations"`) e preferências persistidas em `localStorage` (`tibsun_editor_settings_v1`), sincronizando `document.documentElement.lang`.
* **`src/i18n/`**:
  * `types.ts`: define `Locale`, `TranslationParams`, `DeepStringRecord<T>` e `DotPath<T>` para gerar união estrita de chaves (`TranslationKey`);
  * `locales/pt-BR/*.ts` e `locales/en-US/*.ts`: catálogos divididos por domínio (`common`, `workbench`, `settings`, `mixExplorer`, `shpStudio`, `iniEditor`, `vxlStudio`, `tmpViewer`, `modProject`), onde cada módulo `en-US` satisfaz `DeepStringRecord<typeof moduloPtBr>`;
  * `index.ts`: expõe `translate(locale, key, params?)`, `tStatic(key, params?)` e o hook `useTranslation()`.
* **`src/features/settings/SettingsModal.tsx`**: modal com navegação lateral em 4 seções (**Geral / Idioma**, **Caminhos & Jogo**, **Editores** e **Integrações**), acionado pelo ícone de engrenagem no rodapé da `ActivityBar` ou pelo atalho global `Ctrl+,`.

### Termos Canônicos Preservados

Termos técnicos universais da comunidade de modding de Tiberian Sun permanecem canônicos em ambos os idiomas (`MIX`, `SHP`, `PAL`, `VXL`, `HVA`, `TMP`, `Cameo`, `Remap`, `Buildup`, `LMD`, `Auto-PAL`, `VFS`).

## Consequências

### Positivas
* Zero dependências npm adicionais e inicialização síncrona sem FOUC de tradução.
* Qualquer divergência de chaves entre `pt-BR` e `en-US` é bloqueada imediatamente pelo TypeScript.
* Base pronta para receber novas preferências (ex.: opções de backup, bridge MCP opt-in) e novos idiomas com baixo atrito.

### Negativas / Trade-offs
* Recursos avançados de ICU (como regras complexas de pluralização de idiomas eslavos/árabes) não existem nativamente — caso sejam necessários no futuro, `src/i18n/index.ts` centraliza o ponto único para migração sem alterar os componentes consumidores.

## Plano de Implementação

1. Criar `src/features/settings/useSettingsStore.ts` e `src/features/settings/SettingsModal.tsx`.
2. Criar a camada `src/i18n/` com dicionários modulares `pt-BR` e `en-US` tipados.
3. Adicionar botão de Configurações na `ActivityBar` e atalho global `Ctrl+,` em `WorkbenchLayout`.
4. Migrar todos os módulos de UI do Workbench (`workbench`, `mix-explorer`, `shp-studio`, `ini-editor`, `vxl-studio`, `tmp-viewer`, `mod-project`) para `useTranslation()`.

### Verificação

* Compilação TypeScript limpa (`npx tsc --noEmit`) garantindo paridade 1:1 entre todas as chaves de `pt-BR` e `en-US` e zero `any`.
* Troca dinâmica entre `pt-BR` e `en-US` no Modal de Configurações (`Ctrl+,`) atualizando todos os painéis e persistindo após recarregar o app.
