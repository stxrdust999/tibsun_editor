# 01 — Suporte de Áudio de Tiberian Sun / Firestorm

- **Status:** Planejado (fora do escopo da Fase 0 / MVP visual)
- **Escopo de jogo:** *Command & Conquer: Tiberian Sun* e *Firestorm*
- **Crates / áreas impactadas:** `crates/ts-formats`, `crates/ts-mod-engine`, `crates/ts-cli`, `src-tauri`, frontend Workbench

## Objetivo

Adicionar suporte completo de leitura, reprodução, extração, empacotamento e conversão em lote para os formatos de áudio utilizados por *Tiberian Sun* e *Firestorm*, integrando um player nativo ao Workbench e comandos de automação na CLI.

## Formatos e Codecs Previstos

### 1. `.aud` (Westwood Audio)
- Suporte ao cabeçalho padrão `.aud` da Westwood (sample rate, tamanho comprimido/descomprimido, flags de stereo/16-bit e tipo de compressão);
- Decodificação e codificação dos codecs utilizados em Tiberian Sun / Firestorm:
  - **Westwood ADPCM (WS-ADPCM)** (compressão legada Westwood);
  - **IMA ADPCM** encapsulado em chunks `.aud` (formato principal para vozes, efeitos sonoros e trilhas em TS/Firestorm).
- Exposição de metadados estruturados (duração estimada, taxa de amostragem, canais, profundidade de bits, codec).

### 2. `.bag` e `.idx` (Audio Bag + Audio Index)
- Leitura e escrita do par `audio.bag` + `audio.idx` (utilizado por Tiberian Sun / Firestorm para agrupar centenas de efeitos sonoros com acesso indexado rápido);
- Mapeamento do índice `.idx` (identificador/nome do som, offset no `.bag`, tamanho, sample rate, flags e tamanho de chunk) integrado ao **VFS em camadas** do `ts-mod-engine`;
- Extração individual ou em lote de entradas do `.bag` e reconstrução/empacotamento determinístico de pares `.bag`/`.idx` modificados pelo mod.

### 3. `.wav` (PCM e IMA ADPCM)
- Leitura e escrita de `.wav` PCM não comprimido (8-bit/16-bit, mono/stereo) como formato intermediário padrão para edição em DAWs externas;
- Suporte à decodificação e geração de `.wav` comprimido com **IMA ADPCM** (usado diretamente em arquivos `.bag` de Tiberian Sun e trilhas/vozes);
- Reamostragem/validação opcional de parâmetros compatíveis com o engine TS (ex.: 22050 Hz, mono/stereo, 16-bit).

## Funcionalidades Planejadas

### Player Integrado no Workbench
- Reprodução imediata ao selecionar um `.aud`, `.wav` ou entrada dentro de um `.bag`/`.idx` no Navegador de VFS (Zona Esquerda);
- Controles de playback (play/pause, stop, loop, seek, volume) e visualização simples de forma de onda (waveform) na Zona Central ou Zona Inferior;
- Exibição de metadados técnicos no Inspetor Contextual (Zona Direita) e referências cruzadas com `sound.ini` / `theme.ini` quando em modo Projeto de Mod;
- Entrega do buffer PCM decodificado do backend Rust ao frontend via `tauri::ipc::Response` (seguindo [ADR-0002](../adr/0002-adotar-stack-desktop-tauri-v2-rust-cargo-workspace-e-vite-react-typescript.md)) para reprodução via Web Audio API sem arquivos temporários em disco.

### Conversor em Lote `WAV ↔ AUD` (e `.bag`/`.idx`)
- Conversão em lote na UI e na `ts-cli`:
  - `WAV (PCM / IMA ADPCM) → AUD` com seleção de codec alvo e validação de sample rate;
  - `AUD → WAV (PCM 16-bit)` para edição externa;
  - Extração em lote de `.bag`/`.idx` para `.wav` e empacotamento de pasta de `.wav` em novo par `.bag`/`.idx`.
- Relatório de progresso e erros por arquivo sem interromper o lote inteiro em caso de falha isolada.

## Referências Técnicas (XCC Utilities)

A implementação em `crates/ts-formats` deverá consultar e validar a compatibilidade binária contra os arquivos originais do projeto XCC Utilities:

- `aud_file.h` — estrutura do cabeçalho `.aud`, chunks, flags e tipos de compressão Westwood/IMA;
- `audio_idx_file.h` — estrutura binária dos registros de índice `.idx` associados aos arquivos `.bag` de Tiberian Sun;
- `ima_adpcm_wav_decode.h` — tabelas de índice/passo e algoritmo de decodificação IMA ADPCM compatível com os arquivos de áudio da Westwood.

## Encaixe na Arquitetura Existente

- **`crates/ts-formats`**: módulos puros `aud`, `bag_idx` e `wav_ima_adpcm` sem dependência de GUI ou áudio do sistema operacional;
- **`crates/ts-mod-engine`**: suporte a `.bag`/`.idx` como provedor de leitura no VFS e futura validação cruzada com `sound.ini` / `theme.ini`;
- **`crates/ts-cli`**: subcomandos `audio info`, `audio convert` (WAV↔AUD) e `audio bag extract|pack`;
- **`src-tauri` + Frontend**: comandos IPC retornando PCM/metadados e componente de player/conversor acoplado ao Workbench em 4 zonas ([ADR-0004](../adr/0004-adotar-ux-de-workbench-em-4-zonas-e-estudios-especializados.md)).

## Critérios de Aceitação (Futuro)

- [ ] Decodificar arquivos `.aud` (WS-ADPCM e IMA ADPCM) e entradas de `audio.bag`/`audio.idx` originais de Tiberian Sun e Firestorm sem ruído/clipping anômalo.
- [ ] Converter `WAV → AUD → WAV` em round-trip com cabeçalhos aceitos pelo jogo original.
- [ ] Reproduzir áudio diretamente no Workbench via Web Audio API recebendo PCM por `tauri::ipc::Response`.
- [ ] Executar conversão em lote `WAV ↔ AUD` tanto pela UI quanto pela `ts-cli`.
- [ ] Cobrir os parsers/decoders com testes unitários em `crates/ts-formats`.
