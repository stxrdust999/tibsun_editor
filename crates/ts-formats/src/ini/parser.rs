use crate::ini::ast::{IniDocument, IniLine, IniSectionSpan};

impl IniDocument {
    /// Faz o parse resiliente de um documento INI de Tiberian Sun preservando 100% dos bytes originais.
    pub fn parse(input: &str) -> Self {
        let mut lines = Vec::new();
        let mut line_number = 1usize;

        for raw_slice in split_lines_preserving_eol(input) {
            let parsed = parse_single_line(raw_slice, line_number);
            lines.push(parsed);
            line_number += 1;
        }

        let sections = rebuild_sections(&lines);
        Self { lines, sections }
    }

    /// Serializa o documento de volta para texto; é byte-a-byte fiel quando não modificado.
    pub fn to_text(&self) -> String {
        let total_len: usize = self.lines.iter().map(|line| line.raw_text().len()).sum();
        let mut output = String::with_capacity(total_len);
        for line in &self.lines {
            output.push_str(line.raw_text());
        }
        output
    }

    /// Retorna os nomes de todas as seções na ordem em que aparecem no documento.
    pub fn section_names(&self) -> Vec<&str> {
        self.sections.iter().map(|span| span.name.as_str()).collect()
    }

    /// Verifica se uma seção existe no documento (comparação case-insensitive).
    pub fn has_section(&self, section: &str) -> bool {
        self.sections
            .iter()
            .any(|span| span.name.eq_ignore_ascii_case(section))
    }

    /// Retorna o span da primeira seção com o nome informado (case-insensitive).
    pub fn get_section_span(&self, section: &str) -> Option<&IniSectionSpan> {
        self.sections
            .iter()
            .find(|span| span.name.eq_ignore_ascii_case(section))
    }

    /// Busca o valor de uma chave em uma seção (case-insensitive; última ocorrência prevalece).
    pub fn get(&self, section: &str, key: &str) -> Option<&str> {
        self.get_entry(section, key).map(|(value, _)| value)
    }

    /// Busca o valor e o número da linha (1-based) de uma chave em uma seção (case-insensitive).
    pub fn get_entry(&self, section: &str, key: &str) -> Option<(&str, usize)> {
        let mut found = None;
        for span in self
            .sections
            .iter()
            .filter(|span| span.name.eq_ignore_ascii_case(section))
        {
            let slice = self.section_lines_slice(span);
            for line in slice {
                if let IniLine::KeyValue {
                    key: entry_key,
                    value,
                    line_number,
                    ..
                } = line
                {
                    if entry_key.eq_ignore_ascii_case(key) {
                        found = Some((value.as_str(), *line_number));
                    }
                }
            }
        }
        found
    }

    /// Retorna todas as entradas `(key, value, line_number)` de uma seção (case-insensitive).
    pub fn section_entries(&self, section: &str) -> Vec<(&str, &str, usize)> {
        let mut entries = Vec::new();
        for span in self
            .sections
            .iter()
            .filter(|span| span.name.eq_ignore_ascii_case(section))
        {
            let slice = self.section_lines_slice(span);
            for line in slice {
                if let IniLine::KeyValue {
                    key,
                    value,
                    line_number,
                    ..
                } = line
                {
                    entries.push((key.as_str(), value.as_str(), *line_number));
                }
            }
        }
        entries
    }

    /// Atualiza uma chave existente (preservando comentário inline e EOL) ou a insere no fim da seção.
    pub fn set(&mut self, section: &str, key: &str, value: &str) {
        let preferred_eol = self.detect_eol().to_string();

        // Procura a última ocorrência da chave em qualquer bloco da seção informada.
        let mut target_index: Option<usize> = None;
        let mut last_section_span: Option<(usize, usize)> = None;

        for span in self
            .sections
            .iter()
            .filter(|span| span.name.eq_ignore_ascii_case(section))
        {
            last_section_span = Some((span.start_line, span.end_line));
            let start_idx = span.start_line.saturating_sub(1);
            let end_idx = span.end_line.min(self.lines.len());
            for (offset, line) in self.lines[start_idx..end_idx].iter().enumerate() {
                if let IniLine::KeyValue { key: entry_key, .. } = line {
                    if entry_key.eq_ignore_ascii_case(key) {
                        target_index = Some(start_idx + offset);
                    }
                }
            }
        }

        if let Some(index) = target_index {
            if let Some(IniLine::KeyValue {
                raw,
                key: existing_key,
                value: existing_value,
                inline_comment,
                is_append,
                ..
            }) = self.lines.get_mut(index)
            {
                let eol = extract_eol(raw).to_string();
                let leading_ws = extract_leading_whitespace(raw);
                let operator = if *is_append { "+=" } else { "=" };
                let comment_suffix = match inline_comment {
                    Some(comment) => format!(" {comment}"),
                    None => String::new(),
                };
                *existing_value = value.to_string();
                *raw = format!("{leading_ws}{existing_key}{operator}{value}{comment_suffix}{eol}");
            }
            return;
        }

        if let Some((start_line, end_line)) = last_section_span {
            // Insere logo após a última linha não-vazia dentro da seção para não quebrar espaçamento.
            let start_idx = start_line.saturating_sub(1);
            let end_idx = end_line.min(self.lines.len());
            let mut insert_idx = end_idx;
            while insert_idx > start_idx + 1 {
                if matches!(self.lines[insert_idx - 1], IniLine::Blank(_)) {
                    insert_idx -= 1;
                } else {
                    break;
                }
            }

            if insert_idx > 0 {
                self.lines[insert_idx - 1].ensure_trailing_eol(&preferred_eol);
            }

            let new_raw = format!("{key}={value}{preferred_eol}");
            self.lines.insert(
                insert_idx,
                IniLine::KeyValue {
                    raw: new_raw,
                    key: key.to_string(),
                    value: value.to_string(),
                    inline_comment: None,
                    is_append: false,
                    line_number: insert_idx + 1,
                },
            );
            self.reindex();
            return;
        }

        // Seção inexistente: acrescenta nova seção ao final do documento.
        if let Some(last_line) = self.lines.last_mut() {
            last_line.ensure_trailing_eol(&preferred_eol);
            if !matches!(last_line, IniLine::Blank(_)) {
                self.lines.push(IniLine::Blank(preferred_eol.clone()));
            }
        }

        let header_line_number = self.lines.len() + 1;
        self.lines.push(IniLine::SectionHeader {
            raw: format!("[{section}]{preferred_eol}"),
            name: section.to_string(),
            line_number: header_line_number,
        });

        let kv_line_number = self.lines.len() + 1;
        self.lines.push(IniLine::KeyValue {
            raw: format!("{key}={value}{preferred_eol}"),
            key: key.to_string(),
            value: value.to_string(),
            inline_comment: None,
            is_append: false,
            line_number: kv_line_number,
        });

        self.reindex();
    }

    /// Detecta o estilo predominante de quebra de linha do documento (`\r\n` ou `\n`).
    fn detect_eol(&self) -> &'static str {
        for line in &self.lines {
            let raw = line.raw_text();
            if raw.ends_with("\r\n") {
                return "\r\n";
            }
            if raw.ends_with('\n') {
                return "\n";
            }
        }
        "\r\n"
    }

    /// Retorna o slice de linhas pertencente a um `IniSectionSpan`.
    fn section_lines_slice(&self, span: &IniSectionSpan) -> &[IniLine] {
        let start_idx = span.start_line.saturating_sub(1).min(self.lines.len());
        let end_idx = span.end_line.min(self.lines.len());
        if start_idx >= end_idx {
            return &[];
        }
        &self.lines[start_idx..end_idx]
    }

    /// Recalcula todos os `line_number` e reconstrói `sections` após inserções ou remoções.
    fn reindex(&mut self) {
        for (idx, line) in self.lines.iter_mut().enumerate() {
            line.set_line_number(idx + 1);
        }
        self.sections = rebuild_sections(&self.lines);
    }
}

/// Divide o texto em fatias de linha preservando exatamente os terminadores `\r\n` ou `\n`.
fn split_lines_preserving_eol(input: &str) -> Vec<&str> {
    if input.is_empty() {
        return Vec::new();
    }

    let mut result = Vec::new();
    let bytes = input.as_bytes();
    let mut start = 0usize;
    let mut idx = 0usize;

    while idx < bytes.len() {
        if bytes[idx] == b'\n' {
            result.push(&input[start..=idx]);
            start = idx + 1;
        }
        idx += 1;
    }

    if start < bytes.len() {
        result.push(&input[start..]);
    }

    result
}

/// Faz o parse de uma única linha preservando o texto bruto original.
fn parse_single_line(raw_slice: &str, line_number: usize) -> IniLine {
    let raw = raw_slice.to_string();
    let without_eol = strip_eol(raw_slice);
    // Ignora eventual UTF-8 BOM apenas na análise semântica, preservando-o em `raw`.
    let clean = without_eol.strip_prefix('\u{FEFF}').unwrap_or(without_eol);
    let trimmed = clean.trim();

    if trimmed.is_empty() {
        return IniLine::Blank(raw);
    }

    if trimmed.starts_with(';') {
        return IniLine::Comment(raw);
    }

    if trimmed.starts_with('[') {
        if let Some(close_idx) = trimmed.find(']') {
            let after_close = trimmed[close_idx + 1..].trim();
            let valid_trailing = after_close.is_empty() || after_close.starts_with(';');
            let section_name = trimmed[1..close_idx].trim();
            if valid_trailing && !section_name.is_empty() {
                return IniLine::SectionHeader {
                    raw,
                    name: section_name.to_string(),
                    line_number,
                };
            }
        }
        return IniLine::Raw(raw);
    }

    // Separa código e comentário inline antes de procurar `=`.
    let (code_part, inline_comment) = match clean.find(';') {
        Some(comment_idx) => (
            &clean[..comment_idx],
            Some(clean[comment_idx..].trim_end().to_string()),
        ),
        None => (clean, None),
    };

    if let Some(eq_idx) = code_part.find('=') {
        let lhs = code_part[..eq_idx].trim();
        let rhs = code_part[eq_idx + 1..].trim();

        let (key, is_append) = if let Some(prefix) = lhs.strip_suffix('+') {
            (prefix.trim(), true)
        } else {
            (lhs, false)
        };

        if !key.is_empty() || is_append {
            return IniLine::KeyValue {
                raw,
                key: key.to_string(),
                value: rhs.to_string(),
                inline_comment,
                is_append,
                line_number,
            };
        }
    }

    IniLine::Raw(raw)
}

/// Reconstrói os spans de seções (1-based) a partir das linhas parseadas.
fn rebuild_sections(lines: &[IniLine]) -> Vec<IniSectionSpan> {
    let mut sections: Vec<IniSectionSpan> = Vec::new();

    for line in lines {
        if let IniLine::SectionHeader {
            name, line_number, ..
        } = line
        {
            if let Some(previous) = sections.last_mut() {
                previous.end_line = line_number.saturating_sub(1);
            }
            sections.push(IniSectionSpan {
                name: name.clone(),
                start_line: *line_number,
                end_line: *line_number,
            });
        }
    }

    if let Some(last) = sections.last_mut() {
        last.end_line = lines.len();
    }

    sections
}

/// Remove `\r\n` ou `\n` do final de uma fatia de linha.
fn strip_eol(line: &str) -> &str {
    line.strip_suffix("\r\n")
        .or_else(|| line.strip_suffix('\n'))
        .unwrap_or(line)
}

/// Extrai o terminador de linha exato (`\r\n`, `\n` ou `""`).
fn extract_eol(line: &str) -> &str {
    if line.ends_with("\r\n") {
        "\r\n"
    } else if line.ends_with('\n') {
        "\n"
    } else {
        ""
    }
}

/// Extrai a indentação inicial (espaços/tabs) de uma linha.
fn extract_leading_whitespace(line: &str) -> &str {
    let trimmed_start = line.trim_start_matches([' ', '\t']);
    let prefix_len = line.len() - trimmed_start.len();
    &line[..prefix_len]
}
