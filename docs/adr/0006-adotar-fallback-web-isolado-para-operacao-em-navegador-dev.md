---
status: accepted
date: 2026-12-24
decision-makers: "Equipe tibsun_editor"
consulted: "Arquitetura IPC Tauri v2, SHP Studio e Fluxo de Agentes `/browser`"
informed: "Todos os contribuidores do tibsun_editor"
---

# Adotar fallback web isolado para operação em navegador dev

## Contexto e Declaração do Problema

O `tibsun_editor` é uma aplicação desktop Tauri v2 ([ADR-0002](0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md)) cujo frontend Vite (`http://localhost:1420`) se comunica com o backend Rust exclusivamente via `window.__TAURI_INTERNALS__` (`@tauri-apps/api/core`).

Entretanto, fluxos assistidos por agentes de IA via `/browser` — especialmente a skill local `shp-building-from-image`, que opera o **SHP Studio** em uma aba do navegador apontando para `http://localhost:1420` — executam fora da WebView nativa do Tauri. Nesse ambiente, `window.__TAURI_INTERNALS__` é `undefined`, fazendo chamadas IPC falharem com `TypeError: Cannot read properties of undefined (reading 'invoke')`.

Como contorno inicial, era necessário injetar um fallback temporário manualmente em `src/services/tauri/commands.ts` no início da sessão e revertê-lo ao final. Essa abordagem revelou problemas recorrentes:

- **Risco de poluição do repositório:** alterações manuais repetitivas em `commands.ts` sujeitas a esquecimento ou conflitos de diff;
- **Quebra de ergonomia pós-entrega:** ao reverter `commands.ts`, o Vite HMR recarregava a aba do navegador e destruía o estado em edição, impedindo o usuário de continuar inspecionando, ajustando ou baixando o `.shp` gerado;
- **Perda de paridade de domínio:** fallbacks improvisados podiam divergir da paleta oficial `unittem.pal`, da lógica de `Auto-Sombra Isométrica` (`shadows.rs`) ou do formato binário `.shp` de Tiberian Sun.

Precisamos de uma solução definitiva, isolada do código de produção e do runtime Tauri nativo, que permita operar o SHP Studio no navegador de desenvolvimento com fidelidade de domínio e persistência entre subagentes.

## Direcionadores da Decisão

* **Zero impacto em produção e no app Tauri nativo:** o fallback nunca pode ser ativado quando `window.__TAURI_INTERNALS__` estiver presente e deve ser eliminado por tree-shaking em builds de produção (`import.meta.env.DEV === false`).
* **Isolamento arquitetural:** manter `src/services/tauri/commands.ts` enxuto, concentrando a implementação web dev-only em um módulo dedicado (`src/services/tauri/webFallback.ts`).
* **Fidelidade ao domínio Tiberian Sun:** utilizar as paletas oficiais embutidas (`unittem.pal` e `cameo.pal`, 256 cores, índice `0` transparente, `16..31` remap), carregamento de `.pal` externos (Westwood 6-bit e JASC-PAL), `Auto-PAL`, algoritmo de `Auto-Sombra Isométrica` fiel a `shadows.rs` e leitura/exportação binária `.shp` válida para a engine Westwood.
* **Continuidade entre subagentes `/browser`:** persistir automaticamente o documento SHP em `localStorage` (`tibsun_web_agent_shp_v1`) para que etapas sequenciais retomem o trabalho sem perda de estado.
* **Simplicidade operacional:** evitar processos extras, servidores HTTP auxiliares ou novas dependências de runtime.

## Opções Consideradas

* **Opção 1: Módulo isolado `src/services/tauri/webFallback.ts` carregado sob demanda via `import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)` em `commands.ts`**
* **Opção 2: Editar e reverter `src/services/tauri/commands.ts` manualmente a cada sessão da skill `/browser`**
* **Opção 3: Criar um servidor HTTP proxy em Rust apenas para expor comandos IPC ao navegador**

## Resultado da Decisão

Opção escolhida: **"Módulo isolado `src/services/tauri/webFallback.ts` carregado sob demanda via `import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)` em `commands.ts`"**, porque resolve de forma permanente a operação do SHP Studio em navegador dev sem afetar o binário desktop, sem adicionar servidores paralelos e preservando a fidelidade binária do formato `.shp` de Tiberian Sun.

### Ativação Condicional e Tree-Shaking

* Em `src/services/tauri/commands.ts`, o roteamento para o fallback ocorre exclusivamente sob a guarda estática `import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)` com import dinâmico de `src/services/tauri/webFallback.ts`.
* Em builds de produção (`vite build` / `tauri build`), o Vite avalia `import.meta.env.DEV` como `false` em tempo de compilação e remove `webFallback.ts` do bundle final via tree-shaking.
* Em desenvolvimento dentro da janela Tauri (`npm run tauri dev`), `"__TAURI_INTERNALS__" in window` é `true`, mantendo 100% do tráfego no IPC Rust nativo.

### Capacidades de Domínio no Fallback Web

* **Abertura de arquivos via navegador (`openFileDialog`):** utiliza um `<input type="file">` efêmero e armazena os bytes selecionados em memória sob caminhos virtuais (`web-upload://...`), habilitando os fluxos nativos de abertura da UI sem alterar nenhum componente React.
* **Leitura binária `.shp` (`shpOpenFile`):** implementa decodificação completa do formato SHP de Tiberian Sun com compressões `0`/`1` (raw), `2` (scanline-length) e `3` (RLE-Zero) e suporte a frames vazios, mantendo paridade com `crates/ts-formats/src/shp/`.
* **Múltiplas paletas, `cameo.pal` embutida e `palLoadFile`:** mantém registro dinâmico de paletas na sessão web com `unittem.pal` e `cameo.pal` embutidas (256 cores, índice `0` transparente, `16..31` remap de facção), suporta carregamento de arquivos `.pal` externos nos formatos Westwood 6-bit (`768` bytes) e JASC-PAL, e aplica `Auto-PAL` selecionando `cameo.pal` automaticamente para cameos (`60×48` ou nomes `*icon.shp` / `*icnh.shp` / `*cameo*`).
* **Persistência em `localStorage` (`tibsun_web_agent_shp_v1`):** salva o estado do documento SHP a cada mutação de pixels ou operação de frame e restaura automaticamente quando um novo subagente reabre o estúdio com as mesmas dimensões/contagem de frames.
* **`Auto-Sombra Isométrica` fiel a `shadows.rs`:** reproduz no navegador a projeção de sombras pareadas (`N / 2`, índice `1`) consistente com o backend Rust.
* **Exportação binária `.shp` direta:** o botão **Salvar .shp** dispara o download do arquivo `.shp` binário compatível com Tiberian Sun diretamente pelo navegador, permitindo que o usuário edite e salve o sprite após a entrega do agente sem depender de reversão de arquivos.

> **Escopo restrito ao SHP Studio:** operações de filesystem local, navegação de diretórios e leitura/empacotamento de arquivos `.mix` continuam exclusivas do runtime desktop Tauri nativo.

### Consequências

* Bom, porque elimina edições e reversões manuais em `commands.ts` a cada execução da skill `shp-building-from-image`;
* Bom, porque evita recarregamentos destrutivos do Vite HMR após a conclusão do fluxo, deixando a aba pronta para inspeção, edição e download pelo usuário;
* Bom, porque permite abrir, inspecionar e editar sprites `.shp` e paletas `.pal` existentes diretamente no navegador dev (incluindo cameos com `Auto-PAL` para `cameo.pal`) reaproveitando os fluxos nativos da UI sem modificar componentes React;
* Bom, porque mantém `0` bytes de overhead em produção (tree-shaking) e zero interferência no runtime desktop Tauri;
* Bom, porque dispensa processos extras ou exposição de portas HTTP locais para IPC;
* Ruim, porque duplica uma parcela da lógica de manipulação binária em TypeScript (codificação/decodificação `.shp`, parsing `.pal` Westwood 6-bit/JASC-PAL e projeção de sombra), exigindo cuidado para mantê-la alinhada caso `crates/ts-formats/src/shp/`, `crates/ts-formats/src/pal/` ou `shadows.rs` evoluam;
* Ruim, porque o fallback cobre apenas o subconjunto de comandos necessários ao SHP Studio em navegador dev — operações de filesystem e arquivos `.mix` continuam exclusivas do runtime desktop Tauri nativo.

## Plano de Implementação

* **Caminhos afetados**:
  * Fallback isolado e roteamento IPC: `src/services/tauri/webFallback.ts`, `src/services/tauri/commands.ts`
  * Documentação da skill local: `.agents/skills/shp-building-from-image/SKILL.md`
  * Documentação arquitetural: `docs/adr/0006-adotar-fallback-web-isolado-para-operacao-em-navegador-dev.md`, `docs/adr/README.md`
* **Dependências**:
  * Nenhuma nova dependência NPM ou Cargo; utiliza apenas APIs padrão do navegador (`<input type="file">`, `File`, `localStorage`, `Blob`, `ArrayBuffer`, `Uint8Array`) e `import.meta.env.DEV` do Vite.
* **Padrões a seguir**:
  * Guardar todas as rotas de fallback atrás de `import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)` com carregamento sob demanda;
  * Manter tipagem estrita em TypeScript (zero `any`) espelhando os DTOs de `src/types/ipc.ts`;
  * Preservar a chave de persistência `tibsun_web_agent_shp_v1`, o esquema de caminhos virtuais `web-upload://...` e a paridade com `crates/ts-formats/src/shp/` (compressões `0`/`1`/`2`/`3` e frames vazios), `unittem.pal`, `cameo.pal`, `Auto-PAL` e `.pal` (Westwood 6-bit e JASC-PAL).
* **Padrões a evitar**:
  * Não importar `webFallback.ts` estaticamente no topo de módulos carregados em produção;
  * Não mascarar erros de IPC quando `window.__TAURI_INTERNALS__` estiver presente;
  * Não acoplar lógica do fallback diretamente aos componentes React do `SHP Studio`.

### Verificação

- [x] Em `http://localhost:1420` (navegador dev sem Tauri), o SHP Studio cria, edita, gera `Auto-Sombra Isométrica`, persiste em `localStorage` (`tibsun_web_agent_shp_v1`) e exporta `.shp` binário pelo botão **Salvar .shp**.
- [x] `openFileDialog` abre arquivos locais via `<input type="file">` efêmero mapeados sob `web-upload://...`, integrando-se aos fluxos nativos de abertura da UI sem alterações em componentes React.
- [x] `shpOpenFile` decodifica `.shp` de Tiberian Sun com compressões `0`/`1` (raw), `2` (scanline-length), `3` (RLE-Zero) e frames vazios em paridade com `crates/ts-formats/src/shp/`.
- [x] Sessão web registra múltiplas paletas com `unittem.pal` e `cameo.pal` embutidas, carrega `.pal` externos via `palLoadFile` (Westwood 6-bit 768B e JASC-PAL) e seleciona `cameo.pal` via `Auto-PAL` para cameos (`60×48` ou `*icon.shp` / `*icnh.shp` / `*cameo*`).
- [x] No runtime Tauri nativo (`npm run tauri dev`), `"__TAURI_INTERNALS__" in window` é verdadeiro e o fallback permanece completamente inativo.
- [x] Em build de produção (`import.meta.env.DEV === false`), `webFallback.ts` é eliminado via tree-shaking.
- [x] Skill `.agents/skills/shp-building-from-image/SKILL.md` e índice `docs/adr/README.md` atualizados refletindo o fallback isolado permanente.

## Prós e Contras das Opções

### Opção 1: Módulo isolado `src/services/tauri/webFallback.ts` com guarda `import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)`

Isola o shim dev-only do SHP Studio em um único módulo carregado dinamicamente quando o frontend roda em navegador puro durante o desenvolvimento.

* Bom, porque é permanente, previsível, tree-shaken em produção e inativo no Tauri desktop;
* Bom, porque preserva a aba editável e exportável (`.shp` binário) para o usuário após o trabalho do agente;
* Ruim, porque requer manter paridade com `shadows.rs`, o codec `.shp` (encoder e decoder) e o parser `.pal` de `crates/ts-formats`.

### Opção 2: Editar e reverter `commands.ts` manualmente a cada sessão da skill

Injeta um fallback ad-hoc em `commands.ts` no início da sessão `/browser` e reverte o arquivo ao finalizar.

* Bom, porque não mantém arquivo extra no repositório;
* Ruim, porque é propenso a erros manuais, suja o histórico de edição durante sessões de arte e dispara HMR destrutivo ao reverter, impedindo o usuário de manipular a aba após a entrega;
* Rejeitada por fragilidade operacional e má experiência de uso.

### Opção 3: Servidor HTTP proxy em Rust expondo IPC ao navegador

Cria um servidor HTTP local no backend Rust para espelhar os comandos Tauri quando acessado por um navegador externo.

* Bom, porque reutilizaria diretamente os crates Rust (`ts-formats`, `shadows.rs`) sem duplicar lógica em TypeScript;
* Ruim, porque introduz complexidade significativa (servidor HTTP, CORS, serialização binária/JSON, gerenciamento de ciclo de vida) e abre uma superfície de rede local desnecessária apenas para um fluxo de desenvolvimento;
* Rejeitada por sobre-engenharia e ampliação indevida da superfície de segurança.

## Mais Informações

* Relacionado ao [ADR-0002](0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md) (arquitetura Tauri v2 + Vite/React/TypeScript e contrato IPC binário).
* Relacionado ao [ADR-0004](0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md) (isolamento do `SHP Studio` no Workbench).
* Consumido diretamente pela skill local [`.agents/skills/shp-building-from-image/SKILL.md`](../../.agents/skills/shp-building-from-image/SKILL.md).
