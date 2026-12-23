---
status: accepted
date: 2026-12-23
decision-makers: "Equipe tibsun_editor"
consulted: "Arquitetura Desktop e Parsers Westwood"
informed: "Todos os contribuidores do tibsun_editor"
---

# Adotar stack desktop Tauri v2, Rust Cargo Workspace e Vite/React/TypeScript

## Contexto e Declaração do Problema

O `tibsun_editor` é uma suíte desktop moderna voltada exclusivamente para edição de assets e mods de *Command & Conquer: Tiberian Sun* e sua expansão *Firestorm* (arquivos `.mix`, `.shp` TS, `.pal`, `.vxl`, `.hva`, `.pcx`, `.ini`). As ferramentas históricas da comunidade — como XCC Mixer e OS SHP Builder — são baseadas em tecnologias antigas do Windows (MFC/Delphi), acoplam fortemente lógica binária à interface gráfica e sofrem com limitações de UX, portabilidade e extensibilidade.

Precisamos definir a stack desktop fundacional que combine:
1. Alto desempenho e segurança de memória no processamento binário de formatos Westwood e renderização de grandes coleções de frames/voxels;
2. Produtividade e riqueza visual para construir editores especializados (canvas 2D pixel-perfect, viewport 3D WebGL/Three.js, timelines, tabelas e inspetores);
3. Transferência eficiente de buffers binários (pixels RGBA, dados de voxel, thumbnails) entre backend nativo e interface gráfica sem gargalos de serialização.

## Direcionadores da Decisão

* **Desempenho de I/O e parsing binário:** leitura e indexação rápida de arquivos `.mix` grandes (dezenas/centenas de MB) e decodificação imediata de sprites `.shp` e malhas `.vxl`/`.hva`.
* **IPC binário de baixa latência:** evitar o custo de codificar frames e texturas em JSON ou Base64 na ponte entre backend e frontend.
* **Foco exclusivo em Tiberian Sun / Firestorm:** evitar complexidade acidental de suportar múltiplos engines (Tiberian Dawn, Red Alert 1/2, Yuri's Revenge, Generals) na arquitetura inicial.
* **Tamanho do binário e consumo de memória:** entregar um executável desktop leve comparado a aplicações Electron completas.
* **Ecossistema rico para UI complexa:** aproveitar React, TypeScript, Tailwind CSS e bibliotecas consolidadas de estado e canvas/WebGL sem reimplementar widgets desktop do zero.

## Opções Consideradas

* **Opção 1: Tauri v2 + Rust Cargo Workspace + Vite/React/TypeScript**
* **Opção 2: Tauri v2 + Next.js (Static Export)**
* **Opção 3: GUI nativa pura em Rust (`egui`, `iced` ou `slint`)**

## Resultado da Decisão

Opção escolhida: **"Tauri v2 + Rust Cargo Workspace + Vite/React/TypeScript"**, porque combina o melhor dos dois mundos: parsing binário, VFS e validação em Rust nativo (compartilhados em Cargo Workspace) com uma interface web moderna de altíssima velocidade de desenvolvimento via Vite + React + TypeScript, utilizando `tauri::ipc::Response` para transferência binária direta sem overhead de JSON/Base64.

### Escopo e Não-Objetivos

* **No escopo:** suporte nativo e exclusivo aos formatos, paletas, convenções e regras de *Tiberian Sun* e *Firestorm* (desktop Windows como alvo primário, com portabilidade Linux/macOS preservada no core Rust).
* **Fora de escopo (não-objetivos):**
  * Não suportar SSR, rotas de servidor ou hospedagem web SaaS;
  * Não incluir parsers específicos de outros jogos da franquia C&C (RA1, RA2/YR, Generals) que poluam o modelo de domínio de TS/Firestorm;
  * Não serializar buffers de imagem/voxel em arrays JSON ou strings Base64 sobre IPC.

### Consequências

* Bom, porque `tauri::ipc::Response` permite retornar `Vec<u8>` diretamente ao frontend como `ArrayBuffer`, reduzindo drasticamente latência e uso de memória ao renderizar frames SHP e previews em lote;
* Bom, porque Vite oferece HMR sub-segundo, configuração simples para SPA desktop e ausência de camadas de SSR desnecessárias;
* Bom, porque o Cargo Workspace desacopla os crates de domínio (`ts-formats`, `ts-mod-engine`, `ts-cli`) do shell `src-tauri`, facilitando testes automatizados e uso via CLI;
* Bom, porque o foco exclusivo em Tiberian Sun / Firestorm mantém o vocabulário, os validadores e a UX precisos para o engine alvo;
* Ruim, porque exige manter duas toolchains no ambiente de desenvolvimento (Rust/Cargo e Node.js/npm) e contratos tipados claros entre comandos Rust e chamadas `invoke` no TypeScript;
* Ruim, porque a renderização depende do WebView nativo do sistema operacional (WebView2 no Windows), exigindo atenção a recursos de Canvas 2D / WebGL suportados;
* Neutro, porque o estado da interface fica concentrado no frontend (Zustand) enquanto o estado de arquivos, VFS e cache binário permanece gerenciado no backend Rust.

## Plano de Implementação

* **Caminhos afetados**:
  * Raiz do workspace: `Cargo.toml`, `package.json`, `vite.config.ts`, `tsconfig.json`, `.gitignore`
  * Shell desktop Tauri v2: `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/`
  * Frontend SPA: `src/` (React + TypeScript + Tailwind CSS v4 + Zustand + Lucide Icons)
  * Crates de domínio: `crates/ts-formats/`, `crates/ts-mod-engine/`, `crates/ts-cli/` (detalhados no [ADR-0003](0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md))
* **Dependências**:
  * Backend/Workspace Rust: `tauri` v2 em `src-tauri`, `thiserror`, `serde`, `serde_json`, `byteorder` compartilhadas em `[workspace.dependencies]`
  * Frontend: `react`, `react-dom`, `typescript`, `vite`, `@tauri-apps/api`, `tailwindcss`, `@tailwindcss/vite`, `zustand`, `lucide-react`
* **Padrões a seguir**:
  * Usar `tauri::ipc::Response` para comandos Tauri que retornam payloads binários (pixels RGBA decodificados, frames SHP, dados VXL, arquivos extraídos de `.mix`);
  * Usar `serde` apenas para metadados estruturados pequenos (headers, diagnósticos, árvores de VFS, manifestos);
  * Manter TypeScript estrito (proibido `any`) e separar a camada de comunicação Tauri em módulos dedicados no frontend;
  * Referenciar `ADR-0002` nos arquivos de configuração de IPC e entrada do `src-tauri`.
* **Padrões a evitar**:
  * Não retornar vetores de bytes como JSON (`Vec<u8>` serializado em JSON) ou strings Base64 em comandos de renderização;
  * Não importar lógica de parsing binário diretamente no TypeScript — toda leitura/escrita de formatos Westwood deve residir nos crates Rust;
  * Não introduzir abstrações multi-jogo (ex.: `GameVersion::RA2`, `GameVersion::TD`) que comprometam a clareza do domínio Tiberian Sun / Firestorm.
* **Configuração**:
  * `Cargo.toml` raiz com `resolver = "2"` listando todos os membros do workspace;
  * `src-tauri/tauri.conf.json` configurado para consumir o servidor dev e o bundle estático do Vite (`dist/`).

### Verificação

- [ ] `Cargo.toml` na raiz define um Cargo Workspace válido contendo `crates/ts-formats`, `crates/ts-mod-engine`, `crates/ts-cli` e `src-tauri`.
- [ ] `package.json`, `vite.config.ts` e `src-tauri/tauri.conf.json` estão configurados para Tauri v2 + Vite + React + TypeScript sem dependência de Next.js.
- [ ] Comandos Tauri de transferência de buffers de imagem/asset utilizam `tauri::ipc::Response` (verificável por inspeção em `src-tauri/src/`).
- [ ] Nenhum arquivo TypeScript em `src/` utiliza o tipo `any`.

## Prós e Contras das Opções

### Opção 1: Tauri v2 + Rust Cargo Workspace + Vite/React/TypeScript

Arquitetura híbrida com backend nativo em Rust/Tauri v2 e interface SPA leve em Vite/React/TypeScript.

* Bom, porque oferece `tauri::ipc::Response` nativo na v2 para streaming/retorno binário de alta performance;
* Bom, porque Vite + React tem tempo de build e HMR rápidos, sem complexidade de SSR;
* Bom, porque o ecossistema web acelera a criação de UIs ricas (Canvas 2D, Three.js/WebGL para voxels, menus contextuais, painéis redimensionáveis);
* Bom, porque gera binários muito menores que Electron e consome menos RAM em repouso;
* Ruim, porque introduz fronteira de IPC entre Rust e TypeScript que precisa ser tipada e mantida sincronizada.

### Opção 2: Tauri v2 + Next.js (Static Export)

Uso de Next.js em modo `output: "export"` servido dentro do WebView do Tauri v2.

* Bom, porque aproveita convenções familiares de App Router e estrutura de pastas do Next.js;
* Ruim, porque recursos centrais do Next.js (Server Components, Server Actions, Route Handlers, Middleware, Image Optimization) não funcionam em static export desktop;
* Ruim, porque adiciona peso de build, configuração extra de roteamento estático e atrito constante contra um framework pensado para web SSR;
* Rejeitada porque um workbench desktop local é uma SPA pura com estado rico em memória, onde Vite entrega o mesmo React/TypeScript/Tailwind sem a sobrecarga arquitetural do Next.js.

### Opção 3: GUI nativa pura em Rust (`egui`, `iced` ou `slint`)

Aplicação 100% Rust sem WebView, renderizando toda a interface diretamente via GPU/CPU nativa.

* Bom, porque elimina completamente a camada JavaScript/TypeScript e a ponte IPC;
* Bom, porque garante binário único extremamente previsível entre plataformas;
* Ruim, porque exige muito mais esforço para construir componentes complexos de produtividade (árvores virtualizadas, tabelas filtráveis, editores de texto/INI com diagnósticos, layouts docking sofisticados, estilização refinada);
* Ruim, porque desacelera significativamente a iteração de UX dos quatro estúdios especializados;
* Rejeitada porque o custo de engenharia de UI em toolkits Rust atuais comprometeria o prazo e a qualidade da experiência visual desejada para substituir XCC Mixer e OS SHP Builder.

## Mais Informações

* Relacionado ao [ADR-0003](0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md) (organização interna dos crates Rust do workspace).
* Relacionado ao [ADR-0004](0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md) (arquitetura de UX construída sobre Vite/React/TypeScript).
* Condição de revisão: reconsiderar caso limitações específicas do WebView2 impeçam desempenho adequado na viewport 3D do Voxel Studio com modelos de alta densidade.
