# 09 — Refinamento Geral de UI em Todos os Módulos

- **Status:** Planejado
- **Escopo de jogo:** *Command & Conquer: Tiberian Sun* e *Firestorm*
- **Crates / áreas impactadas:** frontend Workbench (`src/components/workbench/`, `src/components/ui/`, `src/features/*`)

## Motivação

Com as Fases 0 a 5 concluídas e todos os estúdios funcionais, o `tibsun_editor` acumulou evoluções incrementais em cada módulo. Uma rodada dedicada de refinamento visual e ergonômico em toda a interface garante consistência de espaçamentos, hierarquia tipográfica, estados de foco/hover/disabled, densidade de controles, contraste em tema escuro, feedback visual e paridade de traduções (`pt-BR` / `en-US`) em todos os módulos do Workbench.

## Diretrizes Transversais

- **Consistência de primitivos:** padronizar botões, inputs, selects, tooltips, badges, sliders, separadores e menus de contexto sobre os componentes base em `src/components/ui/`.
- **Hierarquia e densidade:** manter o layout fixo em 4 zonas limpo, reduzindo ruído visual em toolbars lotadas, alinhando alturas de barras (`TabBar`, toolbars de estúdio, cabeçalhos de painel) e espaçamentos internos.
- **Estados interativos e acessibilidade:** revisar estados `hover`, `active`, `focus-visible`, `disabled`, loading e empty states; garantir atalhos (`<Kbd>`) visíveis onde fizer sentido.
- **Paridade i18n (`pt-BR` / `en-US`):** auditar strings hardcoded remanescentes, truncamentos por diferença de comprimento de texto e termos canônicos preservados.

---

## Subtarefas por Módulo

### 9.1 — Workbench Shell & Primitivos Globais (`src/components/workbench/`, `src/components/ui/`)
- Revisar proporções, ícones e estados ativos/hover da `ActivityBar`, `TabBar`, `WorkbenchBreadcrumbBar`, `StatusBar`, `BottomPanel` e tela de aba vazia.
- Padronizar divisores redimensionáveis, scrollbars customizadas, cabeçalhos do Inspetor Contextual e feedback de toasts/diálogos globais.

### 9.2 — MIX Explorer & Dual Explorer (`src/features/mix-explorer/`)
- Refinar densidade da árvore/lista/grid de entradas, chips de filtro, barra de caminho inline, drawer de Favoritos e barra de Atalhos Rápidos.
- Revisar estados visuais de seleção múltipla, foco entre painéis (`ESQ`/`DIR`), feedback de Drag & Drop, badges de tipo/palette e modal do `MIX Packer`.

### 9.3 — SHP & Cameo Studio (`src/features/shp-studio/`)
- Refinar toolbar de desenho/edição, controles de paleta/remap (`16..31`), seletor de frames/animação, Live Preview (`1:1`/`2:1`) e toggles de sombra/grade.
- Melhorar ergonomia e organização do Inspetor Contextual (metadados do SHP, operações em lote, export/import PNG).

### 9.4 — INI Editor (`src/features/ini-editor/`)
- Refinar integração visual do CodeMirror 6 com o tema do Workbench (gutter, linha ativa, seleção, tooltips de lint inline e `Ctrl+Click` Go-to-Asset).
- Melhorar clareza visual do Outline de seções, barra de busca/filtro e indicadores de diagnóstico/Frame Budget no Inspetor Contextual.

### 9.5 — VXL Studio (`src/features/vxl-studio/`)
- Refinar toolbar de ferramentas 3D, controles de seções/HVA player, simetria X/Y, seletor de cores/normais e overlays sobre o viewport Three.js.
- Organizar controles do Inspetor Contextual (estatísticas do voxel, matrizes HVA, iluminação/câmera) reduzindo sobrecarga visual.

### 9.6 — TMP Viewer (`src/features/tmp-viewer/`)
- Refinar controles de inspeção de tiles isométricos 48×24 (zoom, grid, sub-tiles, camadas extras/altura e seleção de paleta).
- Padronizar layout do cabeçalho, estado vazio e propriedades exibidas no Inspetor Contextual.

### 9.7 — Mod Project (`src/features/mod-project/`)
- Refinar tela de gerenciamento do manifesto `tibsun.mod.toml`, editor visual de regras `[[sprites]]`, resumo de merges INI e histórico de sync/backup.
- Melhorar clareza de status de build incremental, Hot-Sync, alertas de validação e ações de deploy/rollback.

### 9.8 — Configurações & i18n (`src/features/settings/`)
- Refinar navegação lateral, espaçamento de seções, controles de formulário e microcopy do modal de Configurações (`Geral/Idioma`, `Caminhos & Jogo`, `Editores`, `Integrações`).
- Auditar consistência visual e cobertura completa de traduções (`pt-BR` / `en-US`) em todo o aplicativo.

---

## Critérios de Aceitação

- [ ] Todos os 8 módulos revisados com consistência visual de tipografia, espaçamento, cores e primitivos `shadcn/ui`.
- [ ] Zero textos vazados fora da camada de i18n (`pt-BR` / `en-US`) ou truncados de forma ilegível em janelas de tamanho padrão.
- [ ] Estados vazios, de erro, carregamento, hover, seleção e foco revisados em todas as 4 zonas do Workbench.
- [ ] Nenhuma regressão funcional nos fluxos existentes de cada estúdio e na navegação por teclado.
