/** Settings modal strings in Portuguese (Brazil). */
export const settingsPtBr = {
  title: "Configurações",
  subtitle: "Preferências globais do TibSun Editor",
  closeAria: "Fechar configurações",
  sections: {
    general: "Geral & Idioma",
    appearance: "Aparência",
    game: "Caminhos & Jogo",
    editors: "Editores",
    integrations: "Integrações",
  },
  general: {
    heading: "Idioma da Interface",
    description:
      "Escolha o idioma exibido no Workbench. A alteração é aplicada imediatamente e salva entre sessões.",
    languageLabel: "Idioma ativo",
    ptBrLabel: "Português (Brasil)",
    ptBrDescription: "Interface em português mantendo termos canônicos de modding TS.",
    enUsLabel: "English (US)",
    enUsDescription: "Full English interface for the international Tiberian Sun community.",
    canonicalHint:
      "Termos técnicos canônicos (MIX, SHP, PAL, VXL, HVA, TMP, Cameo, Remap, Buildup, LMD) são preservados em ambos os idiomas.",
  },
  appearance: {
    heading: "Aparência",
    description:
      "Ajuste o contraste, tamanho da fonte e as cores do tema escuro aplicadas em todo o Workbench.",
    themeLabel: "Tema",
    themeHint: "A alternância para tema claro e do sistema estará disponível em breve.",
    themeSystem: "Sistema",
    themeLight: "Claro",
    themeDark: "Escuro",
    contrastLabel: "Contraste",
    contrastDefault: "Padrão",
    contrastStrong: "Forte",
    fontSizeLabel: "Tamanho da fonte",
    darkThemeHeading: "Tema Escuro",
    resetDefaults: "Restaurar padrões",
    backgroundLabel: "Fundo",
    foregroundLabel: "Primeiro plano",
    accentLabel: "Destaque",
    colorPickerAria: "Selecionar cor de {label}",
    hexInputAria: "Código hexadecimal de {label}",
  },
  game: {
    heading: "Instalação de Tiberian Sun / Firestorm",
    description:
      "Diretório base usado pelo VFS em camadas para resolver paletas, arquivos .mix e validação cruzada de INI.",
    currentDirLabel: "Pasta do jogo atual",
    notConfigured: "Nenhuma pasta do jogo configurada",
    selectFolder: "Selecionar pasta...",
    detectInstalls: "Detectar instalações",
    indexing: "Indexando...",
    indexedSummary: "{files} arquivos indexados • {mixes} arquivos .mix",
    detectedHeading: "Instalações detectadas localmente",
    useInstall: "Usar esta pasta",
    dialogTitle: "Selecionar pasta do Tiberian Sun / Firestorm",
  },
  editors: {
    heading: "Preferências dos Estúdios",
    description: "Comportamento padrão ao abrir sprites, paletas e modelos no Workbench.",
    autoPalTitle: "Auto-PAL (Cpalet_filter)",
    autoPalDescription:
      "Seleciona automaticamente a paleta ideal (unittem.pal, cameo.pal, isotem.pal, etc.) ao abrir assets.",
    shpGridTitle: "Grade de pixels padrão no SHP Studio",
    shpGridDescription: "Exibe a grade de pixels automaticamente ao abrir sprites em zoom alto.",
    shpZoomTitle: "Zoom inicial padrão do SHP Studio",
    shpZoomDescription: "Fator de ampliação inicial ao abrir novos sprites no editor.",
  },
  integrations: {
    heading: "Integrações Locais",
    description: "Extensões opcionais para conectar ferramentas externas e agentes de IA.",
    mcpTitle: "Servidor MCP & Live-Bridge Local",
    mcpDescription:
      "Ponte local opt-in em loopback para operar MIX, SHP, VXL e INI diretamente via agentes de IA compatíveis com Model Context Protocol.",
    mcpPlannedNote:
      "Especificação planejada em docs/todo/03-mcp-server-integrado.md — nenhum serviço de rede está ativo.",
  },
} as const;
