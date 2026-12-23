# tibsun_editor

Estúdio desktop moderno em **Rust + Tauri v2 + React** para criação, inspeção e empacotamento de mods de **Command & Conquer: Tiberian Sun / Firestorm**.

### O problema que resolve

Fazer mods para Tiberian Sun hoje exige pular entre **quatro ferramentas desconectadas e da década de 90/2000**:

- **XCC Mixer / MIX Editor** para navegar em `.mix` aninhados, extrair e reempacotar arquivos (em uma UI rígida de 3 colunas e preview minúsculo);
- **OS SHP Builder** para editar sprites `.shp` em janelas MDI soltas, onde editar pixel-a-pixel em zoom alto faz perder a referência visual da paleta restrita de 256 cores e erros só aparecem depois de reimportar tudo no `.mix`;
- **Notepad / editores de texto genéricos** para editar `rules.ini`, `art.ini` e `firestrm.ini`, gerando alta taxa de dessincronização entre nomes de arquivos, tags de INI e **número real de frames do `.shp` vs. intervalos/sequências declarados no `art.ini`**;
- **Editores de Voxel baseados em fatias 2D**, que obrigam o modder a "adivinhar" o resultado 3D ao editar `.vxl` / `.hva`.

O `tibsun_editor` unifica esse fluxo em um único **Workbench estilo IDE** com VFS em camadas (arquivos do mod + `.mix` do jogo), codecs binários nativos em Rust, validação cruzada em tempo real (`INI ↔ SHP/VXL/Cameo`) e pipeline híbrido (modo **Projeto de Mod** com build incremental + modo **Avulso** direto em `.mix`/`.shp`).

> *Capturas de tela e GIFs do Workbench serão adicionados ao final das fases de UI.*

---

## Como rodar em 3 comandos

**Pré-requisitos:** Rust (`cargo` / `rustc`) e Node.js (`npm`).

```bash
git clone <url-do-repositorio> && cd tibsun_editor
npm install
npm run tauri dev
```

*(Para testar apenas o motor binário e a CLI `tibsun-cli` sem abrir o desktop: `cargo test --workspace` ou `cargo run -p ts-cli -- --help`.)*

---

## Stack e decisões: por que X e não Y

As decisões completas estão registradas em [docs/adr/](docs/adr/README.md). Resumo dos principais trade-offs:

| Escolha (`X`) | Alternativa descartada (`Y`) | Por que `X` e não `Y` |
| :--- | :--- | :--- |
| **Tauri v2 + Rust** | Electron / C++ MFC | Binário leve e memória baixa sem carregar um Chromium completo, mantendo parsing binário (`MIX`, Blowfish, `SHP` RLE-Zero, `VXL`) em Rust nativo sem `unsafe`. |
| **Vite + React + TypeScript** | Next.js (`output: 'export'`) | No Tauri não existe servidor Node (Server Actions, SSR e rotas dinâmicas perdem sentido). Vite dá HMR instantâneo e fluxo natural de SPA estilo IDE com abas persistentes. |
| **IPC binário (`tauri::ipc::Response`)** | JSON / Base64 no IPC | Frames de `.shp`, thumbnails do Explorer e buffers de voxels trafegam como bytes crus (`ArrayBuffer`), evitando gargalo de serialização em sprites com centenas de frames. |
| **Rust Workspace (`ts-formats`, `ts-mod-engine`, `ts-cli`)** | Código acoplado em `src-tauri` | Mantém os codecs puros 100% independentes de GUI, permitindo testes round-trip rápidos (`cargo test`) e automação via CLI (`tibsun-cli`) substituindo `XCC MIX/INI CLT`. |
| **Foco exclusivo em Tiberian Sun / Firestorm** | Era Westwood completa (TD, RA1, RA2, Generals) | Elimina overhead de formatos antigos (LCW/Format80, MIX sem flags, `.big`) e permite investir profundidade em sombras pareadas, remap `16..31`, Frame Budget de `art.ini` e normais TS de `.vxl`. |
