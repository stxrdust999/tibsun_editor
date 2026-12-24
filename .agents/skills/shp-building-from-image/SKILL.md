---
name: shp-building-from-image
description: >-
  Guia o agente para operar uma instância aberta do `tibsun_editor` via `/browser`
  e converter uma imagem de referência (render 3D ou conceito) em um sprite `.shp`
  de construção no estilo autêntico de Command & Conquer: Tiberian Sun (projeção
  isométrica 2:1, paleta `unittem.pal`, remap de facção `16..31`, sombras pareadas
  e validação em Live Preview 1:1). Skill local exclusiva deste repositório.
---

# Conversão de Imagem em Construção SHP via Browser (`tibsun_editor`)

Fluxo estruturado para um agente usar o subagente `/browser` em uma instância aberta do `tibsun_editor` (ex.: `http://localhost:1420`) e construir um sprite `.shp` de prédio compatível com **Tiberian Sun / Firestorm** a partir de uma imagem de referência.

---

## 1. Pré-requisitos e Verificação de Runtime

1. **Staging da imagem de referência (obrigatório para o subagente `/browser`):**
   - Copie a imagem de referência para `<ArtifactDir>/browser_sandbox/references/<nome>.png` antes de invocar o subagente `/browser`, passando o caminho completo da cópia no prompt.
2. **Atenção ao runtime Tauri vs. Vite Web (`localhost:1420`):**
   - `http://localhost:1420` serve apenas o frontend Vite sem `window.__TAURI_INTERNALS__`.
   - Se o `/browser` reportar `TypeError: Cannot read properties of undefined (reading 'invoke')`, **não entre em loop**: solicite autorização do usuário antes de ativar qualquer fallback temporário em memória em `src/services/tauri/commands.ts` (usando a paleta real `unittem.pal` de 256 cores) e **remova o fallback imediatamente ao concluir o teste**.

---

## 2. Regras Estéticas e Colorimetria do Tiberian Sun

Construções do Tiberian Sun **não são pixel art cartoon** — elas imitam **modelos 3D pré-renderizados** com câmera ortográfica isométrica fixa, luz direcional do topo-esquerdo e quantização para a paleta `unittem.pal`:

- **Projeção isométrica 2:1:** base em losango/hexágono alinhada à grade isométrica (proporção 2 pixels horizontais para 1 pixel vertical). **Nunca** use contorno preto chapado estilo cartoon; defina bordas por contraste de iluminação entre planos.
- **Dimensões típicas:** estruturas 2×2 ou 3×2 usam canvas de `96×96` ou `120×110`, sempre com número **par** de frames quando há sombras pareadas (ex.: `2` frames → `#0 · SPR` + `#1 · SHD`).
- **Mapeamento de cores na `unittem.pal`:**
  - `0`: transparência absoluta.
  - `1`: cor de sombra (usada no frame `#1 · SHD`).
  - `16..31`: **faixa obrigatória de Remap de Facção** (frisos, faixas, insígnias e detalhes que mudam de cor conforme GDI/Nod/casa no jogo).
  - `32..63`: rampa principal de aço/grafite/concreto (`36..46` nas faces iluminadas topo-esquerda; `52..61` em sombras profundas, fendas e grades).
  - `64..79` e `112..127`: concreto sujo, base de fundação e tons oliva/terrosos para integrar a construção ao terreno.
  - `168..175`, `3`, `4`, `245`: rampa verde/Tiberium (combinar com `32`/`33` branco apenas no núcleo de brilho máximo).
  - `176..191`: luzes quentes (janelas, faróis, indicadores laranja/amarelo na entrada).

---

## 3. Estratégia de Execução no `/browser` (Evitando Estouro de Contexto)

> [!IMPORTANT]
> **Não desenhe um prédio `96×96` com centenas de cliques individuais pixel-por-pixel** — isso consome a janela de contexto do subagente `/browser` antes do acabamento final, deixando a entrada/detalhes rasos e a sombra mal revisada.

Divida a construção em **5 etapas enxutas e ordenadas**, sempre conferindo o resultado no **Live Preview 1:1 / 2:1** à direita:

1. **Setup do documento:** criar o `.shp` (`Novo arquivo .shp → Estrutura 96×96`, `2` frames), ativar no Inspetor Contextual o fundo **`Terreno Temperate`** e o remap da facção desejada (**`Nod`** ou **`GDI`**).
2. **Bloco de fundação e silhueta volumétrica:** usar ferramentas de forma (`Retângulo`, `Linha`, `Balde`) para estabelecer rapidamente a base isométrica 2:1, o volume principal do casco e as massas secundárias (torres, cilindros, contrafortes).
3. **Iluminação direcional + textura:** aplicar planos claros no topo-esquerdo (`38..46`), sombras nas faces direitas/inferiores (`52..60`) e quebrar áreas chapadas com micro-variações tonais para que o olho reconstrua o material metálico no **Live Preview 1:1**.
4. **Remap (`16..31`) + pontos focais + entrada:** aplicar os frisos de facção, elementos luminosos (Tiberium/luzes de entrada) e detalhar a frente/portões — validando no **Live Preview 1×** se cada parte da referência continua legível de longe.
5. **Sombra pareada (`#1 · SHD`) e revisão crítica:**
   - Gerar a base com **`Auto-Sombra Isométrica`**, ativar o toggle **`Sombra`** no Frame 0 e **inspecionar criticamente o contorno da sombra** (o gerador automático atual faz uma projeção plana simples; limpe/ajuste manualmente o Frame 1 com a ferramenta Lápis/Borracha no índice `1` se a sombra ficar desconectada da base ou desproporcional).
   - Capturar screenshot final mostrando **Canvas + Timeline + Live Preview 1:1/2:1 (Terreno Temperate + Remap)**.

---

## 4. Checklist de Entrega

- [ ] Projeção isométrica 2:1 coerente sobre o fundo `Terreno Temperate` no Live Preview `1×`
- [ ] Sem contornos pretos cartoon; iluminação consistente (topo-esquerdo → sombra direita/traseira)
- [ ] Detalhes de facção exclusivamente na faixa Remap `16..31`
- [ ] Frame de sombra (`#1 · SHD`) revisado e coerente com a silhueta da construção
- [ ] Qualquer fallback temporário de browser removido ao finalizar
