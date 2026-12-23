---
status: accepted
date: 2026-12-23
decision-makers: "Equipe tibsun_editor"
consulted: "Design de UX e Análise de XCC Mixer / OS SHP Builder"
informed: "Todos os contribuidores do tibsun_editor"
---

# Adotar UX de workbench em 4 zonas e estúdios especializados

## Contexto e Declaração do Problema

As duas ferramentas mais utilizadas pela comunidade de modding de *Tiberian Sun* e *Firestorm* possuem limitações sérias de usabilidade para fluxos modernos:
- **OS SHP Builder** utiliza janelas **MDI (Multiple Document Interface)** flutuantes dentro de uma janela pai, espalhando barras de ferramentas, paletas, janelas de preview e edição por múltiplas janelas sobrepostas que exigem reposicionamento constante;
- **XCC Mixer** adota um layout rígido de **3 colunas** (árvore de diretórios/MIX, lista de arquivos e painel de preview estático), excelente para navegação rápida, mas inadequado para edição profunda de sprites, cameos, voxels 3D ou diagnóstico de arquivos INI.

Além disso, cada tipo de asset de Tiberian Sun (sprites `.shp`, ícones cameo, modelos 3D `.vxl`/`.hva`, arquivos `.mix` e `.ini`) possui necessidades de edição completamente distintas. Precisamos definir uma arquitetura de interface unificada que elimine o caos do MDI e a rigidez das 3 colunas, oferecendo estúdios especializados dentro de um único Workbench previsível.

## Direcionadores da Decisão

* **Previsibilidade espacial:** o usuário deve saber sempre onde encontrar navegação, área de edição, propriedades contextuais e timeline/diagnósticos, sem janelas flutuantes perdidas.
* **Fidelidade visual ao jogo:** sprites de Tiberian Sun são pixel art indexada com paletas específicas e remap de facção (house color); a edição precisa exibir feedback imediato em escala real (`1:1`) e ampliada (`2:1`).
* **Produtividade na criação de Cameos:** criação de ícones da barra lateral (60×48) é uma tarefa recorrente que hoje exige combinação manual de templates no Photoshop/GIMP e conversão externa de paleta.
* **Acessibilidade na criação de Voxels 3D:** editores legados de `.vxl` (como VXLSE) têm curva de aprendizado íngreme por editarem fatias 2D manualmente; uma abordagem 3D intuitiva acelera a criação e importação de unidades.
* **Integração com validação em tempo real:** diagnósticos do `ts-mod-engine` (erros de `rules.ini`/`art.ini` e Frame Budget) precisam aparecer no mesmo ambiente onde o asset é editado.

## Opções Consideradas

* **Opção 1: Workbench unificado em 4 zonas com Estúdios Especializados por tipo de asset**
* **Opção 2: Replicar o modelo MDI do OS SHP Builder em abas/janelas flutuantes**
* **Opção 3: Estender o layout clássico de 3 colunas do XCC Mixer com modais de edição**

## Resultado da Decisão

Opção escolhida: **"Workbench unificado em 4 zonas com Estúdios Especializados por tipo de asset"**, porque combina a ergonomia comprovada de IDEs/ferramentas criativas modernas (estilo VS Code / Blender / Aseprite) com estúdios sob medida para os formatos de Tiberian Sun / Firestorm.

### Layout do Workbench em 4 Zonas

1. **Zona Esquerda — Navegador de VFS, Projeto e MIX:** árvore unificada mostrando camadas do VFS (vanilla, Firestorm, mod), conteúdo de arquivos `.mix`, filtro rápido por nome/extensão e indicadores visuais de override e erro de validação.
2. **Zona Central — Área de Abas e Estúdio Ativo:** suporta múltiplos assets abertos em abas; ao selecionar um arquivo, carrega automaticamente o estúdio especializado correspondente (SHP Studio, Cameo Studio, Voxel Studio 3D, MIX/VFS Explorer ou Editor INI).
3. **Zona Direita — Inspetor Contextual:** adapta-se ao estúdio ativo, concentrando paleta ativa (`.pal`), seleção de House Remap, propriedades de frame/header, ferramentas de pincel/camada, metadados de seção `.vxl`/`.hva` ou referências cruzadas de `art.ini`/`rules.ini`.
4. **Zona Inferior — Painel de Timeline, Frame Strip e Diagnósticos:** alterna ou divide espaço entre a tira de frames/animação do SHP Studio (com controles de playback e marcação de Frame Budget), console de problemas (validação cruzada do `ts-mod-engine`) e logs de operações.

### Estúdios Especializados

* **SHP Studio:**
  * **Live Preview 1:1 e 2:1** em tempo real (escala inteira pixel-perfect com `image-rendering: pixelated`), permitindo visualizar a animação rodando no tamanho exato do jogo e em 2× lado a lado enquanto o usuário desenha no canvas ampliado;
  * Suporte a onion skinning, separação/visualização de frames de sombra, seletor de paleta (`.pal` do VFS ou customizada) e simulação de House Remap;
  * Integração visual com o **Frame Budget** calculado pelo `ts-mod-engine` diretamente na tira de frames.
* **Cameo Studio (Fluxo de Cameo):**
  * **Templates padrão** de Tiberian Sun / Firestorm integrados (dimensão padrão `60×48`, moldura, faixa de legenda/nome, variantes de veterania/ícone de superarma);
  * **Importação de imagens externas** (PNG/JPG/PCX) com recorte assistido, composição sobre o template e quantização automática para a paleta de cameo do jogo (`cameo.pal`), exportando diretamente como `.shp` pronto para uso.
* **Voxel Studio 3D:**
  * **Fundação baseada em grid** (grade de referência com dimensões em voxels, eixos X/Y/Z e planos de simetria) para garantir proporção correta com o engine de TS;
  * **Construção por face estilo Minecraft** (clique em uma face de voxel existente para adicionar/extrudar novo voxel adjacente, remover ou pintar diretamente no espaço 3D, com suporte a espelhamento simétrico);
  * **Importação externa de `.vox` (MagicaVoxel) e `.obj`** (com pipeline de voxelização e mapeamento de paleta/normais de Tiberian Sun);
  * Visualização de hierarquia de seções e matrizes de transformação `.hva` (ex.: chassi + torre + cano) com preview de rotação isométrica.

### Não-Objetivos

* Não implementar janelas MDI livres ou sistema complexo de janelas destacadas em múltiplos monitores na v1;
* Não replicar uma suíte genérica de modelagem poligonal (tipo Blender completo) no Voxel Studio — o foco é edição voxel-first e importação `.vox`/`.obj` orientada aos limites do formato `.vxl` de TS.

### Consequências

* Bom, porque elimina janelas sobrepostas do MDI e dá espaço dedicado à edição sem perder a visibilidade do VFS e dos diagnósticos;
* Bom, porque o Live Preview 1:1 e 2:1 evita o erro clássico de desenhar detalhes no zoom alto que ficam ilegíveis na resolução real do jogo;
* Bom, porque templates de Cameo + importação reduzem de minutos para segundos a criação de ícones consistentes com a estética de Tiberian Sun;
* Bom, porque a construção por face no Voxel Studio 3D torna a criação de unidades acessível sem depender exclusivamente de ferramentas externas ou edição de fatias 2D;
* Ruim, porque manter múltiplos estúdios ricos (Canvas 2D pixel-perfect + viewport WebGL 3D) exige gestão cuidadosa de estado (Zustand), atalhos de teclado contextuais e limpeza de recursos GPU ao alternar abas;
* Ruim, porque usuários veteranos de XCC Mixer podem precisar de breve adaptação inicial para o conceito de abas + inspetor contextual (mitigado por atalhos familiares e modo arquivo avulso rápido).

## Plano de Implementação

* **Caminhos afetados**:
  * Shell do Workbench e layout 4 zonas: `src/components/workbench/` (navegador, área de abas, inspetor contextual, painel inferior)
  * Estado global da UI e abas/sessões: `src/stores/` (Zustand)
  * Estúdios especializados: `src/studios/shp/`, `src/studios/cameo/`, `src/studios/voxel/`, `src/studios/mix/`, `src/studios/ini/`
  * Estilos e tokens visuais: `src/index.css` (Tailwind CSS v4)
* **Dependências**:
  * Base já prevista na Fase 0: `react`, `zustand`, `tailwindcss`, `@tailwindcss/vite`, `lucide-react`
  * Fases futuras de estúdios: biblioteca WebGL/3D (ex.: `three` + `@types/three`) quando o Voxel Studio 3D entrar em implementação (será detalhada/validada na fase do Voxel Studio)
* **Padrões a seguir**:
  * Renderização pixel-perfect em todos os canvases 2D (`imageSmoothingEnabled = false` e `image-rendering: pixelated`) garantindo escalas inteiras no Live Preview `1:1` e `2:1`;
  * Isolar estado de cada aba/estúdio para permitir múltiplos arquivos abertos simultaneamente sem vazamento de seleção ou paleta;
  * Consumir buffers binários do backend via `ArrayBuffer` (`tauri::ipc::Response`) conforme [ADR-0002](0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md).
* **Padrões a evitar**:
  * Não abrir modais bloqueantes para tarefas de edição principal (edição acontece no Estúdio Central e no Inspetor Contextual);
  * Não usar interpolação bilinear no preview de sprites SHP ou cameos;
  * Não acoplar regras de negócio de formatos (ex.: quantização ou cálculos de Frame Budget) nos componentes React — delegar ao backend Rust.

### Verificação

- [ ] Shell principal do Workbench implementa as 4 zonas distintas (Navegador Esquerdo, Estúdio Central com abas, Inspetor Direito Contextual, Painel Inferior).
- [ ] SHP Studio renderiza Live Preview simultâneo em escala `1:1` e `2:1` sem suavização (pixel-perfect).
- [ ] Cameo Studio disponibiliza templates padrão de Tiberian Sun / Firestorm (`60×48`) e fluxo de importação de imagem externa com quantização para paleta.
- [ ] Voxel Studio 3D implementa fundação em grid, interação de colocação/remoção por face estilo Minecraft e importação de `.vox` e `.obj`.

## Prós e Contras das Opções

### Opção 1: Workbench unificado em 4 zonas com Estúdios Especializados

Layout fixo/redimensionável em 4 regiões com estúdios dedicados carregados na área central conforme o tipo de asset.

* Bom, porque escala naturalmente para novos estúdios (incluindo o futuro player/conversor de áudio) sem quebrar o modelo mental do usuário;
* Bom, porque mantém diagnósticos de validação sempre visíveis junto ao editor;
* Ruim, porque exige design cuidadoso de responsividade em telas menores (resolvido com painéis colapsáveis).

### Opção 2: Replicar o modelo MDI do OS SHP Builder

Janelas internas flutuantes e redimensionáveis livremente para cada arquivo, paleta e preview.

* Bom, porque oferece familiaridade imediata para usuários antigos do OS SHP Builder;
* Ruim, porque gera poluição visual rápida, janelas escondidas atrás de outras e péssima ergonomia em monitores modernos e widescreen;
* Rejeitada por perpetuar exatamente a dor de UX que motiva a criação de um editor moderno.

### Opção 3: Layout rígido de 3 colunas do XCC Mixer com modais de edição

Manter árvore + lista + preview em 3 colunas fixas e abrir janelas modais para editar cada arquivo.

* Bom, porque facilita navegação rápida em arquivos `.mix`;
* Ruim, porque modais impedem comparar múltiplos assets lado a lado, limitam o espaço para timelines/viewports 3D e dificultam fluxos integrados entre INI e assets;
* Rejeitada porque navegação de `.mix` é apenas uma parte do fluxo, podendo ser acomodada com vantagem dentro da Zona Esquerda e do Estúdio MIX do Workbench em 4 zonas.

## Mais Informações

* Relacionado ao [ADR-0002](0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md) (stack frontend Vite/React/TypeScript + Tailwind v4 + Zustand).
* Relacionado ao [ADR-0003](0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md) (VFS em camadas, validação cruzada e Frame Budget exibidos no Workbench).
* Futuro estúdio/player de áudio documentado em [`docs/todo/01-audio-support.md`](../todo/01-audio-support.md) integrará diretamente na Zona Central/Inferior deste mesmo Workbench.
