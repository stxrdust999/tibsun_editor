# 08 — Melhorias de Câmera 3D e Cor de Fundo no VXL Studio

- **Status:** Planejado (achados em uso real em produção no editor de voxel)
- **Escopo de jogo:** *Command & Conquer: Tiberian Sun* e *Firestorm*
- **Crates / áreas impactadas:** frontend Workbench (`src/features/vxl-studio/`)

## Motivação

Durante o uso real do `VXL Studio` para inspecionar e ajustar modelos `.vxl`/`.hva`, duas limitações práticas prejudicam diretamente a leitura visual e a ergonomia:

1. **Fundo fixo no viewport 3D:** modelos com pixels muito escuros, sombras ou contornos claros perdem contraste quando o fundo é fixo, dificultando enxergar silhuetas e detalhes finos do voxel;
2. **Navegação de câmera restrita:** travar a câmera para orbitar apenas em torno do eixo Z e obrigar o usuário a compensar enquadramento apenas com zoom torna a inspeção de detalhes superiores, inferiores e laterais do modelo travada e pouco intuitiva.

## Funcionalidades Planejadas

### 1. Seletor de Cor de Fundo do Viewport 3D
- Adicionar controle no toolbar/inspetor do `VXL Studio` para escolher a cor de fundo do canvas 3D:
  - **Presets rápidos:** Preto, Cinza Escuro (padrão), Cinza Claro, Branco, Verde/Magenta de alto contraste (útil para checar bordas e pixels vazados) e tons aproximados de terreno *Temperate* / *Snow* de Tiberian Sun;
  - **Color picker livre:** permitir escolher qualquer cor hexadecimal personalizada;
  - **Persistência da preferência:** manter a cor de fundo escolhida entre trocas de `.vxl` e sessões do Workbench.

### 2. Navegação de Câmera 3D Livre e Ergonômica
- **Órbita 3D completa (Yaw + Pitch):** liberar a rotação da câmera em múltiplos eixos (órbita esférica / arcball com proteção contra *gimbal lock*) em vez de restringir apenas à rotação no eixo Z;
- **Pan (translação livre):** permitir arrastar o alvo/pivô da câmera no plano da tela (ex.: botão do meio do mouse ou `Shift + Arrastar` / botão direito) para inspecionar partes específicas (torre, cano, esteiras) sem precisar compensar artificialmente com zoom;
- **Zoom suave e proporcional:** zoom via scroll do mouse focado no alvo atual com limites confortáveis (permitindo aproximar bastante para inspecionar voxels individuais sem cortar o modelo no *near plane*);
- **Atalhos e Presets de Vista:**
  - Botões/atalhos rápidos para alternar entre **Vista Isométrica TS** (ângulo real de projeção do jogo), **Topo**, **Frente**, **Lateral**, **Traseira** e **Resetar Câmera** (enquadramento automático baseado na bounding box do `.vxl`/`.hva`);
  - Opção opcional de trava de eixo sob demanda (ex.: segurar modificador ou toggle) apenas quando o usuário quiser girar estritamente na horizontal.

## Critérios de Aceitação (Futuro)

- [ ] Permitir alterar a cor de fundo do `VXL Studio` via presets rápidos ou color picker livre, com atualização instantânea do viewport e persistência da escolha.
- [ ] Orbitar livremente em 3D (horizontal e vertical), fazer pan no plano da tela e aplicar zoom suave sem precisar compensar enquadramento manualmente no zoom.
- [ ] Disponibilizar presets rápidos de câmera (incluindo **Isométrica TS** e **Resetar Câmera**) que reenquadram automaticamente qualquer `.vxl`/`.hva` carregado.
