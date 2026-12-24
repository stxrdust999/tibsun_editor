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

Fluxo estruturado para orquestrar subagentes `/browser` em uma instância aberta do `tibsun_editor` (ex.: `http://localhost:1420`) e construir um sprite `.shp` de prédio compatível com **Tiberian Sun / Firestorm** a partir de uma imagem de referência.

---

## 1. Pré-requisitos e Verificação de Runtime

1. **Staging da imagem de referência (obrigatório para os subagentes `/browser`):**
   - Copie a imagem de referência para `<ArtifactDir>/browser_sandbox/references/<nome>.png` (ou `.jpg`) antes de invocar o primeiro subagente `/browser`, passando o caminho completo da cópia em cada etapa.
2. **Runtime Tauri vs. Vite Web (`localhost:1420`) — Fallback Web Isolado:**
   - `http://localhost:1420` serve apenas o frontend Vite sem `window.__TAURI_INTERNALS__`.
   - O projeto já possui um **fallback web isolado permanente** em `src/services/tauri/webFallback.ts`, ativado automaticamente apenas quando `import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)` (removido via tree-shaking em builds de produção e completamente inativo no runtime Tauri desktop nativo).
   - **Não é necessário editar ou reverter `src/services/tauri/commands.ts`** nem pedir autorização para fallback temporário: o módulo já fornece a paleta oficial real `unittem.pal` (256 cores), `Auto-Sombra Isométrica` fiel a `shadows.rs` e suporte direto ao botão **Salvar .shp** no navegador (gerando o download do arquivo binário `.shp` compatível com Tiberian Sun).
   - **Persistência entre subagentes:** no modo fallback web, o documento SHP ativo é persistido automaticamente em `localStorage` sob a chave `tibsun_web_agent_shp_v1` a cada `shpUpdateFrameIndices`/`shpFrameOp`, e `shpCreateNew` restaura o documento salvo quando as dimensões e o número de frames coincidirem. Assim, cada novo subagente retoma exatamente de onde o anterior parou com 1 clique (`Novo arquivo .shp → Estrutura 96×96 → 2 frames → Criar SHP`).

---

## 2. Regras Estéticas e Colorimetria do Tiberian Sun

Construções do Tiberian Sun **não são pixel art cartoon** — elas imitam **modelos 3D pré-renderizados** com câmera ortográfica isométrica fixa, luz direcional do topo-esquerdo, desgaste industrial e quantização para a paleta `unittem.pal`:

- **Projeção isométrica 2:1:** base em losango/hexágono alinhada à grade isométrica (proporção 2 pixels horizontais para 1 pixel vertical). **Nunca** use contorno preto chapado estilo cartoon; defina bordas por contraste de iluminação entre planos.
- **Dimensões típicas:** estruturas 2×2 ou 3×2 usam canvas de `96×96` ou `120×110`, sempre com número **par** de frames quando há sombras pareadas (ex.: `2` frames → `#0 · SPR` + `#1 · SHD`).
- **Mapeamento de cores na `unittem.pal`:**
  - `0`: transparência absoluta.
  - `1`: cor de sombra (usada no frame `#1 · SHD`).
  - `16..31`: **faixa obrigatória de Remap de Facção** (frisos, faixas, abas, insígnias e detalhes que mudam de cor conforme GDI/Nod/casa no jogo).
  - `32..63`: rampa principal de aço/grafite/concreto (`33..46` nas faces iluminadas topo-esquerda e brilhos especulares; `52..61` em sombras profundas, fendas, dutos e grades).
  - `64..79` e `112..127`: concreto sujo, lama, poeira, base de fundação e tons oliva/terrosos para integrar a construção ao terreno **Temperate**.
  - `32..37` e `80..89`: neve acumulada, geada e aço azulado frio para integrar a construção ao terreno **Snow**.
  - `144..167` e `208..223`: oxidação, ferrugem sutil, manchas de óleo/fuligem e desgaste industrial.
  - `168..175`, `3`, `4`, `245`: rampa verde/Tiberium (combinar com `32`/`33` branco apenas no núcleo de brilho máximo).
  - `176..191`: luzes quentes (janelas, anéis luminosos, faróis, hazard stripes amarelo/âmbar).

---

## 3. Orquestração de Subagentes por Etapa (Evitando Estouro de Contexto)

> [!IMPORTANT]
> **Use 1 subagente `/browser` dedicado (janela de contexto limpa) por etapa.** Não tente desenhar todo o prédio em uma única sessão de `/browser` nem com centenas de cliques pixel-por-pixel — isso estoura a janela de contexto antes do acabamento final, gerando artefatos, texturas chapadas e sombras mal revisadas.

### Regra de Controle do Agente Orquestrador
- Entre uma etapa e a próxima, o agente principal **deve inspecionar a screenshot de evidência** retornada pelo subagente anterior (`read_file`) comparando com a imagem de referência, e passar **instruções cirúrgicas** (correções pontuais + escopo exato) ao subagente seguinte.
- Ao final da última etapa, **não feche a janela/aba** se o usuário quiser inspecionar, dar zoom e editar diretamente no editor.

### Pipeline em 7 Etapas Granulares

1. **Etapa 1 — Setup e Silhueta Macro (Massas Principais):**
   - Limpar estado anterior do `localStorage` (chave `tibsun_web_agent_shp_v1`, quando em fallback web), criar o `.shp` (`Novo arquivo .shp → Estrutura 96×96`, `2` frames), ativar no Inspetor Contextual o fundo desejado (**`Terreno Temperate`** ou **`Snow`**) e o remap da facção (**`Nod`** ou **`GDI`**).
   - Usar ferramentas de forma (`Retângulo`, `Linha`, `Balde`) para bloquear rapidamente a fundação isométrica 2:1 e os volumes principais (casco central, cúpula/torre principal, blocos primários) sem contornos pretos.
2. **Etapa 2 — Arquitetura Secundária e Recortes Volumétricos:**
   - Adicionar e integrar os volumes secundários da referência à silhueta macro: contrafortes, escotilhas/portões, rampas/dutos inclinados, antenas, abas blindadas e chanfros estruturais.
   - Garantir que todas as partes se encaixem organicamente (evitando blocos "soltos" ou colados artificialmente).
3. **Etapa 3 — Iluminação Direcional e Modelagem de Planos:**
   - Aplicar iluminação direcional consistente (topo-esquerdo claro `33..46` → transição média `46..51` → faces direita/inferior e fendas em `52..61`).
   - Esculpir brilhos especulares em superfícies metálicas/cúpulas, nervuras de escotilhas, trilhos e juntas estruturais entre placas.
4. **Etapa 4 — Variação Tonal, Entropia e Envelhecimento (*Weathering / Aging*):**
   - **Passo dedicado exclusivamente à quebra de facetas sólidas:** percorrer laterais, chanfros, topos e paredes aplicando micro-variação tonal orgânica/não-uniforme (±1–2 índices dentro de cada rampa) para eliminar qualquer área lisa/chapada.
   - **Sujeira entrópica integrada ao terreno:** aplicar desgaste aleatório e assimétrico que "sobe" da base e se acumula em quinas/juntas, combinando com o bioma ativo:
     - **Temperate:** terra, poeira, musgo/oliva e concreto sujo (`64..79`, `112..127`) na fundação e cantos baixos, mais manchas sutis de fuligem/ferrugem (`148..166`, `210..222`) perto de respiros, dobradiças e juntas.
     - **Snow:** acúmulo irregular de neve/geada (`32..36`, `80..87`) nas bordas superiores horizontais, frestas e contato com o chão, com metal frio/azulado (`88..95`) nas sombras.
   - **Sinais de uso e aging:** pequenas lascas de tinta/metal claro (`38..43`) em quinas expostas e escorrimentos escuros (`56..60`) abaixo de grades, dutos e rebites.
5. **Etapa 5 — Remap de Facção (`16..31`), Pontos Focais e Detalhes:**
   - Aplicar e refinar todos os elementos de facção **exclusivamente na faixa `16..31`**, respeitando volume interno (claro `17..20` no topo-esquerdo, médio `22..25`, escuro `27..30` na sombra) e preservando leve desgaste sobre a pintura.
   - Adicionar luzes quentes (`176..191` + núcleo `32`/`33`), Tiberium (`168..175`), *hazard stripes*, insígnias e marcações de alto contraste.
   - Validar em **Live Preview `1×`** (escala real) e testar rapidamente a troca de facção (**`Nod` ↔ `GDI`**) para confirmar que todo detalhe de casa remapeia sem vazamento.
6. **Etapa 6 — Limpeza de Silhueta + Sombra Pareada (`#1 · SHD`):**
   - Antes de gerar a sombra, auditar o Frame `#0 · SPR` e remover quaisquer pixels órfãos/artefatos fora da silhueta.
   - Gerar a base com **`Auto-Sombra Isométrica`**, ativar o toggle **`Sombra`** no Frame `#0` e **inspecionar criticamente** o Frame `#1 · SHD` (limpando/ajustando manualmente no índice `1` com Lápis/Borracha para garantir ancoragem na base isométrica, projeção coerente para a direita/sudeste e ausência de ilhas flutuantes).
7. **Etapa 7 — Validação Final em Live Preview `1×`/`2×` e Entrega:**
   - Conferir o Frame `#0 · SPR` com **Sombra ativa**, **`Terreno Temperate` (ou `Snow`)** e **Remap da facção** em `1×` e `2×`.
   - Capturar screenshot final mostrando **Canvas + Timeline + Live Preview** e deixar a aba aberta pronta para o usuário dar zoom, editar e exportar diretamente pelo botão **Salvar .shp** (download binário TS via `webFallback.ts`, sem necessidade de editar ou reverter `commands.ts`).

---

## 4. Checklist de Entrega

- [ ] Projeção isométrica 2:1 coerente sobre o fundo `Terreno Temperate` (ou `Snow`) no Live Preview `1×`
- [ ] Sem contornos pretos cartoon; iluminação consistente (topo-esquerdo → sombra direita/inferior)
- [ ] Facetas laterais e topos quebrados com variação tonal orgânica (sem chapados)
- [ ] Sujeira entrópica e sinais de envelhecimento (*aging*) coerentes com o terreno ativo (`Temperate` ou `Snow`)
- [ ] Detalhes de facção exclusivamente na faixa Remap `16..31` (validado alternando `Nod` ↔ `GDI`)
- [ ] Frame `#0` limpo de artefatos e Frame de sombra (`#1 · SHD`) revisado e ancorado à silhueta
- [ ] Aba mantida aberta com estado persistido em `localStorage` (`tibsun_web_agent_shp_v1`) e pronta para exportação direta pelo botão **Salvar .shp** (sem alterações temporárias pendentes em `commands.ts`)
