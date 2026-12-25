# 03 — Servidor MCP Integrado ao `tibsun_editor`

- **Status:** Planejado (pesquisa / arquitetura futura)
- **Crates / áreas impactadas:** novo crate `crates/ts-mcp`, `crates/ts-formats`, `crates/ts-mod-engine`, `src-tauri` (ponte opcional Live-Bridge), `.agents/skills/`

## Motivação

Hoje, para um agente de IA operar o `tibsun_editor` (por exemplo, na criação de sprites `.shp` a partir de referências visuais via skill `shp-building-from-image`, inspeção de `.mix`, edição de `.ini` ou validação de mods), existem apenas dois caminhos indiretos:

1. **Automação de navegador (`/browser` + `webFallback.ts`):** exige manter o servidor dev rodando, simula cliques na UI, tem latência alta e depende de um fallback web isolado sem acesso real ao disco/MIX nativo ([ADR-0006](../adr/0006-adotar-fallback-web-isolado-para-operacao-em-navegador-dev.md)).
2. **Chamadas pontuais à `ts-cli` via shell:** não compartilha estado vivo com a janela aberta do Workbench e obriga o agente a serializar/desserializar arquivos intermediários manualmente.

Como o projeto já mantém separação estrita de camadas (`crates/ts-formats` e `crates/ts-mod-engine` têm **zero dependências de Tauri/GUI**, conforme [ADR-0003](../adr/0003-adotar-arquitetura-de-crates-e-workflow-hibrido-de-mod.md)), expor um **Model Context Protocol (MCP) Server** nativo em Rust é arquiteturalmente limpo e desbloqueia operação direta, determinística e em tempo real por agentes de IA.

## Arquitetura Proposta (Dois Modos Complementares)

### Fase A — Modo Headless (`crates/ts-mcp` via `stdio`)
- Novo binário Rust no Cargo Workspace (`crates/ts-mcp`), irmão de `crates/ts-cli`, usando SDK MCP em Rust (ex.: `rmcp`) sobre transporte `stdio`.
- Importa diretamente `ts-formats` e `ts-mod-engine`, funcionando mesmo com o app desktop fechado.
- Ideal para: leitura/busca em `.mix` e VFS, renderização de frames `.shp`/`.tmp` retornando PNG diretamente ao agente, quantização para `unittem.pal` com trava de remap `16..31`, geração de sombras pareadas, edição lossless de `.ini` (CST) e validação de integridade do mod.

### Fase B — Modo Live-Bridge (Conectado à Instância Aberta do App)
- O `src-tauri` expõe um bridge local **opt-in** (ativado via configuração no Workbench) escutando exclusivamente em **loopback (`127.0.0.1` em porta efêmera)** ou **Named Pipe Windows (`\\.\pipe\tibsun-editor-mcp`)**, protegido por um token efêmero de sessão.
- Quando o `crates/ts-mcp` detecta uma instância ativa do `tibsun_editor` (via arquivo de descoberta local com porta/pipe + token), encaminha as operações para o `AppState` vivo do aplicativo desktop.
- **Resultado na UX:** o agente consegue abrir arquivos no Workbench, desenhar/importar frames no `SHP Studio`, trocar paletas, copiar entradas entre `.mix` abertos e disparar atualizações de estado enquanto o usuário acompanha tudo em tempo real na tela.

## Ferramentas (Tools) e Recursos (Resources) Previstos

### MIX & VFS
- `mix_list_entries` — lista entradas (nomeadas via LMD/known_names e anônimas por ID hex) de um `.mix` ou `.mix` aninhado.
- `mix_extract_entries` / `mix_insert_files` / `mix_copy_entries` — operações em lote com escrita atômica (`<mix>.tmp_write`) e ordenação `id as i32`.
- `vfs_resolve_asset` / `vfs_search` — consulta o VFS em camadas do jogo/mod.

### SHP, Paletas & Cameo
- `shp_inspect` — retorna dimensões, contagem de frames, compressão e detecção de sombras pareadas (`N / 2`).
- `shp_render_frame` — renderiza um frame (com paleta + cor de remap opcional) e retorna a imagem PNG diretamente no payload MCP para inspeção visual pelo agente.
- `shp_create` / `shp_import_png` / `shp_generate_shadows` / `shp_save` — pipeline completo de criação e edição de sprites.
- `pal_list` / `pal_auto_select` — consulta paletas carregadas e aplica `Cpalet_filter`.

### INI (CST Lossless) & Validação
- `ini_read_section` / `ini_set_key` — leitura e mutação preservando 100% dos comentários (`;`), quebras de linha (`CRLF`/`LF`), ordem original e operador `+=`.
- `mod_validate` — executa o `validator` do `ts-mod-engine` e retorna diagnósticos estruturados (referências quebradas em `art.ini`/`rules.ini`, estouro de frames SHP, etc.).

### VXL / HVA / TMP
- `vxl_inspect` / `vxl_import_external` / `vxl_recalculate_normals`
- `tmp_render` — renderiza tiles isométricos para inspeção visual.

### Live Workbench (somente no Modo Live-Bridge)
- `workbench_get_context` — retorna a aba ativa, `.mix` abertos, paleta selecionada e pasta do jogo.
- `workbench_open_asset` — abre um asset diretamente no estúdio correspondente no app desktop.

## Segurança e Invariantes

- **Sem exposição de rede:** o Live-Bridge nunca escuta em interfaces externas (`0.0.0.0`), apenas loopback local ou Named Pipe.
- **Opt-in e token por sessão:** o usuário controla explicitamente se o app aceita conexões MCP locais; o token expira ao fechar o app.
- **Invariantes Westwood intactas:** zero `unsafe` em Rust, ordenação `id as i32` em `.mix`, escrita atômica em disco e parser CST não-destrutivo em `.ini`.
- **Evolução de skills:** a skill local `shp-building-from-image` poderá migrar do fluxo via `/browser` + `webFallback.ts` para chamadas MCP diretas, reduzindo drasticamente erros e tempo de geração de sprites.

## Critérios de Aceitação (Futuro)

- [ ] Criar `crates/ts-mcp` no Cargo Workspace compilando com **0 warnings** e **0 `unsafe`**.
- [ ] Expor conjunto mínimo viável via `stdio` (`mix_list_entries`, `shp_inspect`, `shp_render_frame`, `shp_import_png`, `ini_read_section`, `ini_set_key`, `mod_validate`).
- [ ] Registrar ADR dedicado em `docs/adr/` detalhando protocolo do Live-Bridge, descoberta de sessão e modelo de segurança antes da implementação da Fase B.
- [ ] Validar integração ponta a ponta conectando o servidor MCP diretamente no cliente de IA (Antigravity / Claude Code).
