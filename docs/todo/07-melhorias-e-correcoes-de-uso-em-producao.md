# 07 — Melhorias e Correções Encontradas em Uso em Produção

- **Status:** Concluído (todos os 9 itens implementados e validados)
- **Escopo de jogo:** *Command & Conquer: Tiberian Sun* e *Firestorm*
- **Crates / áreas impactadas:** frontend Workbench (`src/features/mix-explorer/`, `DualExplorerView`, menus de contexto e atalhos), `src-tauri` (`commands/mix.rs`)

## Objetivo

Reunir correções, proteções contra erro humano e atalhos de ergonomia identificados durante o uso real do `tibsun_editor` em produção editando mods de *Tiberian Sun* / *Firestorm*.

---

## Itens Registrados

### 1. ~~Substituir Conteúdo de Asset Preservando o Nome Original (*Replace In-Place*)~~ ✅ Concluído
- **Cenário real:** o modder possui um cameo antigo chamado `cyborg.shp` dentro de um `.mix` e gera uma versão nova chamada `cyborg_new.shp` (em `Downloads` ou em outro `.mix`). Copiar normalmente exigiria renomear o arquivo antes ou depois para não quebrar as referências em `rules.ini`/`art.ini`.
- **Comportamento esperado:**
  - Ao copiar um arquivo (do sistema operacional/Windows ou de outro `.mix` aberto no `MIX Explorer` / `Dual Explorer`) e selecionar uma entrada existente dentro de um `.mix` alvo (ex.: `cyborg.shp`), disponibilizar a ação **"Substituir conteúdo com arquivo copiado"**;
  - Expor a ação tanto no **menu de contexto** (clique direito na entrada alvo) quanto via **atalho de teclado com `<kbd>` mapeado** exibido no menu/tooltip (ex.: `Ctrl+Shift+V`);
  - Ao disparar, substituir apenas os **bytes de conteúdo** da entrada alvo mantendo o **nome original** (`cyborg.shp`) e o **ID/hash Westwood** correspondente no `.mix` e no `local mix database.dat` (`0x366E051F`);
  - Exibir aviso de confirmação caso a extensão do arquivo copiado difira da entrada alvo (ex.: substituir `.shp` por `.pal` ou `.ini`);
  - Exibir toast de confirmação (ex.: *"Conteúdo de `cyborg.shp` substituído por `cyborg_new.shp`"*) e recarregar automaticamente o conteúdo caso o asset esteja aberto em alguma aba (ex.: `SHP Studio`).

### 2. ~~Navegação por Teclado (`↑` / `↓`) no MIX Explorer e Dual Explorer~~ ✅ Concluído
- **Cenário real:** ao inspecionar dezenas de sprites/arquivos em sequência dentro de um `.mix`, ter que clicar item por item com o mouse torna a navegação lenta.
- **Comportamento esperado:**
  - Permitir usar as teclas **Seta para Cima (`ArrowUp`)** e **Seta para Baixo (`ArrowDown`)** para mover a seleção entre os arquivos tanto no **MIX Explorer** (sidebar esquerda) quanto em ambos os painéis do **Dual Explorer** (aba central);
  - Suportar `Home` / `End` / `PageUp` / `PageDown` para saltos rápidos, `Enter` para abrir o item selecionado no estúdio correspondente e `Shift + ↑/↓` para seleção múltipla contígua no `Dual Explorer`;
  - Manter o item selecionado sempre visível via scroll automático (`scrollIntoView` / controle de lista virtualizada) e atualizar imediatamente o Inspetor Contextual ao mudar o foco.

### 3. ~~Alerta de Colisão ao Renomear Arquivo com Nome Já Existente~~ ✅ Concluído
- **Cenário real:** ao renomear um arquivo dentro de um `.mix` (ou diretório), não há alerta quando já existe outro arquivo com o mesmo nome no destino, podendo causar sobrescrita acidental ou colisão silenciosa de ID/hash.
- **Comportamento esperado:**
  - Antes de efetivar o rename, validar se o novo nome já existe no mesmo `.mix` / diretório — utilizando comparação **case-insensitive** e também verificando colisão de **ID/hash Westwood** (`mix_id`), já que o engine de Tiberian Sun trata nomes de `.mix` de forma insensível a maiúsculas/minúsculas;
  - Exibir alerta claro ao usuário (inline no input de rename e/ou diálogo de confirmação) informando que já existe uma entrada com aquele nome, impedindo a operação por padrão ou exigindo confirmação explícita antes de substituir.

### 4. ~~Gestão de Abas por Teclado (`Ctrl+W`, `Ctrl+Shift+T`) e Abrir Nova Aba Vazia~~ ✅ Concluído
- **Cenário real:** no uso contínuo abrindo vários sprites e `.mix`, fechar abas com o mouse é lento, fechar uma aba por acidente obriga a procurá-la novamente no Explorer, e poder abrir uma nova aba limpa facilita iniciar um novo fluxo sem fechar o que já está aberto.
- **Comportamento esperado:**
  - **Fechar aba ativa (`Ctrl+W`):** fechar a aba atualmente focada no Workbench (respeitando confirmação caso a aba tenha alterações não salvas);
  - **Reabrir aba fechada (`Ctrl+Shift+T`):** manter uma pilha de abas fechadas recentemente no `useWorkbenchStore` (preservando `kind`, caminho/referência do asset e contexto mínimo para reabertura) e restaurar a última aba fechada ao pressionar `Ctrl+Shift+T`;
  - **Abrir aba vazia:** adicionar botão `+` na barra de abas (e atalho opcional `Ctrl+T`) que cria uma nova aba vazia (`kind: 'empty'` / tela inicial) exibindo a mesma visualização de boas-vindas/ações rápidas mostrada quando não há nenhuma aba aberta.

### 5. ~~[Bug] Layout Quebra ao Abrir Painel Inferior (`Problemas` / `Logs`) no Dual Explorer (e Auditar Demais Telas)~~ ✅ Concluído
- **Cenário real:** ao abrir o painel inferior de **Problemas / Logs** (`BottomPanel`) enquanto a aba **Dual Explorer** está ativa, a área principal do `Dual Explorer` colapsa/quebra visualmente (fica praticamente toda preta, exibindo apenas parte do cabeçalho de um painel e o divisor deslocado).
- **Investigação e comportamento esperado:**
  - Auditar o container de layout vertical (`react-resizable-panels`, `min-h-0`, `h-full`, `flex-1` e `id`/persistência dos painéis) quando o `BottomPanel` é montado/expandido;
  - Verificar se a mesma quebra de altura/redimensionamento ocorre também nas demais telas/estúdios (`SHP Studio`, `INI Editor`, `VXL Studio`, `TMP Viewer`, tela inicial `Início`) ao abrir, redimensionar e fechar o painel de `Problemas` / `Logs`;
  - Garantir que todas as abas centrais se redimensionem corretamente sem colapsar conteúdo nem perder scroll ao alternar o `BottomPanel`.

### 6. ~~Persistência de Estado, Scroll e Pin (Fixar) entre Abas, MIX Explorer e Dual Explorer~~ ✅ Concluído
- **Cenário real:** ao rolar até o meio ou final da lista de arquivos de um `.mix` (no `MIX Explorer` ou no `Dual Explorer`), alternar para outra aba (ex.: `SHP Studio`) e retornar, o scroll volta para o topo, obrigando o usuário a procurar novamente onde estava. No `Dual Explorer`, também faz falta fixar um dos lados (pasta/MIX ou preview) enquanto navega no outro.
- **Comportamento esperado:**
  - **Persistência como padrão:** preservar automaticamente a posição de scroll (`scrollTop`), estado de expansão, filtros/busca ativos e seleção corrente tanto nas abas centrais quanto no **MIX Explorer** (sidebar esquerda) e em ambos os painéis do **Dual Explorer** — evitando o unmount destrutivo desnecessário ou persistindo o estado por `tabId`/painel na store;
  - **Botão de Pin (Fixar) no `Dual Explorer`:** adicionar ação de fixar (`Pin`) em cada painel/aba do `Dual Explorer`, permitindo travar um `.mix`, pasta ou preview em um dos lados enquanto o usuário abre e inspeciona outros assets sem perder a referência fixada;
  - Aplicar o mesmo cuidado de persistência às demais abas/estúdios (ex.: posição de scroll/cursor no `INI Editor`, frame atual no `SHP Studio`).

### 7. ~~Persistência de Zoom entre Previews de SHP (e Demais Assets Visuais)~~ ✅ Concluído
- **Cenário real:** ao selecionar um `.shp` (ex.: um cameo ou sprite) e ajustar o zoom para inspecionar detalhes, ao clicar no próximo `.shp` da lista o zoom volta para o valor padrão, exigindo dar zoom repetidamente a cada arquivo selecionado.
- **Comportamento esperado:**
  - Persistir o nível de zoom atual (ex.: em preferência de sessão no `useWorkbenchStore` / `SHP Studio`) ao alternar entre previews de `.shp` consecutivos, em vez de resetar para o default a cada troca de arquivo;
  - Manter um botão/atalho rápido para resetar o zoom (`100%` / *Fit to view*, ex.: `Ctrl+0`) quando o usuário quiser retornar ao enquadramento padrão.

### 8. ~~[Bug] Salvar SHP Editado de Dentro de um MIX Abre "Salvar Como" em Vez de Sobrescrever no MIX~~ ✅ Concluído
- **Cenário real:** ao abrir um `.shp` diretamente de dentro de um `.mix`, editá-lo no `SHP Studio` e acionar **Salvar**, o editor dispara a janela de *"Salvar Como"* do Windows em vez de atualizar o arquivo original dentro do `.mix`, impedindo o fluxo direto de edição in-place.
- **Comportamento esperado:**
  - Quando o asset aberto no `SHP Studio` (e auditar também outros editores como `INI Editor`) tiver origem em uma entrada de `.mix` carregado, **Salvar (`Ctrl+S`)** deve sobrescrever diretamente os bytes daquela entrada no `.mix` original de forma atômica (via `MixBuilder`, preservando nome, ID/hash Westwood, ordenação `id as i32` e `local mix database.dat`), atualizando o estado em memória do `.mix` aberto;
  - Manter **"Salvar Como..." (`Ctrl+Shift+S`)** como opção explícita separada para exportar uma cópia solta no disco do Windows;
  - Quando o `.mix` for aninhado (MIX dentro de MIX), suportar reempacotamento em cadeia até o `.mix` raiz em disco (ou sinalizar claramente caso o alvo seja somente leitura).

### 9. ~~[Bug] Fechar Aba com Alterações Não Salvas Não Pede Confirmação (Arquivo Novo e Pré-existente)~~ ✅ Concluído
- **Cenário real:** ao criar um arquivo novo (ex.: novo `.shp`), editá-lo e fechar a aba sem salvar, o aplicativo fecha diretamente sem pedir confirmação, descartando o trabalho silenciosamente.
- **Investigação e comportamento esperado:**
  - Garantir que toda aba com estado sujo (`isDirty: true` — seja **arquivo novo** recém-criado ou **arquivo pré-existente** editado, vindo do disco ou de dentro de um `.mix`) exiba indicador visual de alteração não salva (ex.: bolinha na aba) e **exija confirmação antes de fechar** (via clique no `×`, `Ctrl+W`, fechar todas as abas ou encerrar a janela do app);
  - Oferecer no diálogo as opções claras: **Salvar**, **Descartar alterações** e **Cancelar**;
  - Auditar todos os estúdios editáveis (`SHP Studio`, `INI Editor`, `VXL Studio`, etc.) para garantir que tanto a criação de arquivo novo quanto edições em arquivos pré-existentes marquem corretamente o estado `isDirty`.

---

## Critérios de Aceitação

- [x] Copiar um arquivo externo ou de outro `.mix` e disparar **"Substituir conteúdo"** (via menu de contexto ou `<kbd>` mapeado) atualiza os bytes da entrada alvo preservando exatamente o nome e ID originais no `.mix` e no `LMD`.
- [x] Navegar com `↑` e `↓` funciona de forma fluida no `MIX Explorer` e no `Dual Explorer`, com auto-scroll e abertura via `Enter`.
- [x] Tentar renomear um arquivo para um nome já existente (inclusive diferindo apenas em maiúsculas/minúsculas) dispara um alerta claro e impede sobrescrita silenciosa.
- [x] `Ctrl+W` fecha a aba ativa, `Ctrl+Shift+T` reabre abas fechadas na ordem LIFO e o botão `+` (ou atalho) abre uma nova aba vazia com a tela inicial padrão do Workbench.
- [x] Abrir, redimensionar e fechar o painel de `Problemas` / `Logs` preserva a visualização íntegra no `Dual Explorer` e em todas as demais telas/estúdios do Workbench.
- [x] Alternar entre abas e navegar no `MIX Explorer` / `Dual Explorer` preserva posição de scroll, filtros e seleção por padrão, e o botão de **Pin** permite fixar um painel (`.mix`/pasta ou preview) no `Dual Explorer`.
- [x] Trocar de um `.shp` para outro mantém o último nível de zoom escolhido pelo usuário até que ele altere ou resete manualmente.
- [x] Editar um `.shp` aberto a partir de um `.mix` e acionar **Salvar (`Ctrl+S`)** sobrescreve diretamente a entrada original dentro do `.mix` sem abrir o diálogo *"Salvar Como"* do Windows (deixando a exportação solta apenas em **"Salvar Como..."**).
- [x] Fechar qualquer aba (ou o app) com alterações não salvas — seja arquivo novo ou pré-existente — exibe confirmação (*Salvar* / *Descartar* / *Cancelar*) antes de encerrar.
