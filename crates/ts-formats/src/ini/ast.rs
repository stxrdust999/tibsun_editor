use serde::{Deserialize, Serialize};

/// Linha preservada de um documento INI de Tiberian Sun (CST/AST).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum IniLine {
    /// Linha em branco ou contendo apenas espaços em branco (com terminador original).
    Blank(String),
    /// Linha de comentário iniciada por `;` (com indentação e terminador originais).
    Comment(String),
    /// Cabeçalho de seção `[SectionName]`, preservando o texto bruto completo.
    SectionHeader {
        raw: String,
        name: String,
        line_number: usize,
    },
    /// Par chave-valor (`Key=Value` ou `Key+=Value`), preservando comentário inline e texto bruto.
    KeyValue {
        raw: String,
        key: String,
        value: String,
        inline_comment: Option<String>,
        is_append: bool,
        line_number: usize,
    },
    /// Linha não reconhecida ou malformada preservada literalmente para round-trip fiel.
    Raw(String),
}

impl IniLine {
    /// Retorna o texto bruto original da linha (incluindo terminador de linha, se houver).
    pub fn raw_text(&self) -> &str {
        match self {
            IniLine::Blank(raw) | IniLine::Comment(raw) | IniLine::Raw(raw) => raw.as_str(),
            IniLine::SectionHeader { raw, .. } | IniLine::KeyValue { raw, .. } => raw.as_str(),
        }
    }

    /// Retorna o número da linha (1-based) para variantes estruturadas.
    pub fn line_number(&self) -> Option<usize> {
        match self {
            IniLine::SectionHeader { line_number, .. } | IniLine::KeyValue { line_number, .. } => {
                Some(*line_number)
            }
            IniLine::Blank(_) | IniLine::Comment(_) | IniLine::Raw(_) => None,
        }
    }

    /// Atualiza o número de linha (1-based) interno após mutações estruturais.
    pub(crate) fn set_line_number(&mut self, new_line_number: usize) {
        match self {
            IniLine::SectionHeader { line_number, .. } | IniLine::KeyValue { line_number, .. } => {
                *line_number = new_line_number;
            }
            IniLine::Blank(_) | IniLine::Comment(_) | IniLine::Raw(_) => {}
        }
    }

    /// Garante que a linha termine com o terminador informado caso ainda não possua quebra de linha.
    pub(crate) fn ensure_trailing_eol(&mut self, eol: &str) {
        let raw = match self {
            IniLine::Blank(raw) | IniLine::Comment(raw) | IniLine::Raw(raw) => raw,
            IniLine::SectionHeader { raw, .. } | IniLine::KeyValue { raw, .. } => raw,
        };
        if !raw.ends_with('\n') && !raw.ends_with('\r') {
            raw.push_str(eol);
        }
    }
}

/// Intervalo inclusivo (1-based) de uma seção `[Name]` dentro do documento INI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IniSectionSpan {
    /// Nome da seção sem colchetes.
    pub name: String,
    /// Linha inicial (1-based) do cabeçalho `[Name]`.
    pub start_line: usize,
    /// Última linha (1-based, inclusiva) pertencente à seção.
    pub end_line: usize,
}

/// Documento INI completo de Tiberian Sun com preservação 100% fiel de comentários e formatação.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct IniDocument {
    /// Todas as linhas do documento na ordem original.
    pub lines: Vec<IniLine>,
    /// Índice de seções e seus intervalos (1-based) no documento.
    pub sections: Vec<IniSectionSpan>,
}
