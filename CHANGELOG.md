# Changelog

## [0.1.3](https://github.com/stxrdust999/tibsun_editor/compare/v0.1.2...v0.1.3) (2026-12-28)


### Novidades

* **branding:** adiciona logos neon transparentes e atualiza ícones Tauri ([10833ad](https://github.com/stxrdust999/tibsun_editor/commit/10833ad5869a702b81e6c0f8f98f06939c63a924))
* **mix-explorer:** adiciona Replace In-Place, navegação por teclado, validação de rename, Pin e persistência ([57c42e2](https://github.com/stxrdust999/tibsun_editor/commit/57c42e26ff1b60b67c87372e34202432aaa6123a))
* **settings:** adiciona configurações globais, aba aparência e i18n pt-BR/en-US ([af97033](https://github.com/stxrdust999/tibsun_editor/commit/af9703327cfcef4c6c82efd6dd407fd78cb8b5f5))
* **workbench:** adiciona atalhos de abas, persistência sem unmount e zoom no SHP Studio ([e917315](https://github.com/stxrdust999/tibsun_editor/commit/e9173155398b3903d8582a9b38821659c0ada47f))


### Correções

* **vxl-studio:** alinha Grid Foundation, raycasting e câmera à matriz HVA e corrige i18n de remap ([37acd4a](https://github.com/stxrdust999/tibsun_editor/commit/37acd4a58a487a40c01e8a302bc7ef686aaa807d))

## [0.1.2](https://github.com/stxrdust999/tibsun_editor/compare/v0.1.1...v0.1.2) (2026-12-26)


### Novidades

* **mod-project:** adiciona aba Projeto de Mod e inspetor contextual no workbench ([4727fcf](https://github.com/stxrdust999/tibsun_editor/commit/4727fcf706b1b4202751207cf960996d0f607c32))
* **tauri:** expoe comandos IPC de projeto de mod e file watcher com hot-sync ([ab26a62](https://github.com/stxrdust999/tibsun_editor/commit/ab26a628b9140b99f29e966f7967b5f933143eae))
* **ts-cli:** adiciona subcomandos mod para init, build, validate, sync e deactivate ([9197396](https://github.com/stxrdust999/tibsun_editor/commit/91973966b40223180ea9db2e833a0842d1a4e9f6))
* **ts-mod-engine:** adiciona manifesto tibsun.mod.toml, merge INI delta, build incremental e sync reversivel ([79e431e](https://github.com/stxrdust999/tibsun_editor/commit/79e431e2708f704f59379d56179ead77587d337f))
* **workbench:** substitui barra de atividades por sidebar colapsavel estilo shadcn ([6d7ab60](https://github.com/stxrdust999/tibsun_editor/commit/6d7ab607f6d633bee22bda5487a0609e87a3cd65))


### Correções

* **mix:** permite salvar SHP, INI e VXL in-place em arquivos MIX e MIX aninhados ([146930a](https://github.com/stxrdust999/tibsun_editor/commit/146930ae6aeb001c8b392357417eff42682f335b))
* **studios:** salva assets abertos de MIX in-place e adiciona ação Salvar Como ([44aa8f1](https://github.com/stxrdust999/tibsun_editor/commit/44aa8f141df76a48555f21328f650c14ce582134))
* **workbench:** exige confirmação ao fechar abas ou janela com alterações não salvas ([10cd99f](https://github.com/stxrdust999/tibsun_editor/commit/10cd99fb26b537854519d7db88720863c84fcda3))
* **workbench:** isola orientação de ResizableHandle para corrigir layout com painel inferior ([7b30fc8](https://github.com/stxrdust999/tibsun_editor/commit/7b30fc8df37e731b8a2fbae2c879fd3b4e5be4f2))

## [0.1.1](https://github.com/stxrdust999/tibsun_editor/compare/v0.1.0...v0.1.1) (2026-12-26)


### Refatorações

* **rust:** corrige avisos do clippy no workspace inteiro ([77b8780](https://github.com/stxrdust999/tibsun_editor/commit/77b8780e59aa84857b4926988aaa488ec0fbf33e))
* **rust:** substitui range loops de paleta por iteradores com enumerate ([c628fa2](https://github.com/stxrdust999/tibsun_editor/commit/c628fa25b7e3a7b693c12346bceed0d9194adb7e))
