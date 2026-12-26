//! Merge CST/AST lossless de arquivos INI de Tiberian Sun / Firestorm (`delta` sobre `base`).
//!
//! Preserva 100% dos comentários (`;`), quebras de linha (`CRLF`/`LF`) e ordem original do INI base,
//! suportando remoção de chaves (`!Chave`), novas seções e resolução de `+=VALOR` em listas de registro TS.

use serde::{Deserialize, Serialize};
use ts_formats::ini::{IniDocument, IniLine, IniSectionSpan};

use crate::manifest::IniMergeMode;

/// Seções de listas de registro indexadas numericamente na engine de Tiberian Sun / Firestorm.
pub const TS_REGISTRY_LIST_SECTIONS: &[&str] = &[
    "BuildingTypes",
    "VehicleTypes",
    "InfantryTypes",
    "AircraftTypes",
    "Animations",
    "SuperWeaponTypes",
    "Warheads",
    "VoxelAnims",
    "Particles",
    "ParticleSystems",
    "Projectiles",
    "SmudgeTypes",
    "OverlayTypes",
    "TerrainTypes",
];

/// Resumo estruturado das alterações aplicadas a um arquivo `.ini` durante o build.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IniMergeSummary {
    pub file_name: String,
    pub mode: IniMergeMode,
    pub sections_added: usize,
    pub sections_updated: usize,
    pub keys_set: usize,
    pub keys_removed: usize,
    pub list_items_appended: usize,
}

/// Resultado de um merge lossless de INI contendo o texto final e o resumo estatístico.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IniMergeResult {
    pub merged_content: String,
    pub summary: IniMergeSummary,
}

/// Indica se `section_name` corresponde a uma lista de registro indexada do Tiberian Sun.
pub fn is_registry_list_section(section_name: &str) -> bool {
    TS_REGISTRY_LIST_SECTIONS
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(section_name))
}

/// Mescla um arquivo INI `delta_content` sobre `base_content` de forma lossless.
///
/// Regras aplicadas:
/// - Seção inexistente na base: anexada integralmente ao final do documento base.
/// - Seção existente na base:
///   - `Chave=Valor`: atualiza in-place preservando posição, indentação, comentário inline e EOL; ou insere no fim da seção.
///   - `!Chave=...` (ou `!Chave=`): remove todas as ocorrências de `Chave` na seção base.
///   - `+=VALOR` em listas de registro TS: resolve para o próximo índice numérico livre evitando duplicatas.
pub fn merge_ini_delta(base_content: &str, delta_content: &str, file_name: &str) -> IniMergeResult {
    let mut base_doc = IniDocument::parse(base_content);
    let delta_doc = IniDocument::parse(delta_content);
    let eol = detect_preferred_eol(&base_doc, &delta_doc);

    let mut summary = IniMergeSummary {
        file_name: file_name.to_string(),
        mode: IniMergeMode::Merge,
        sections_added: 0,
        sections_updated: 0,
        keys_set: 0,
        keys_removed: 0,
        list_items_appended: 0,
    };

    for delta_span in &delta_doc.sections {
        let section_name = &delta_span.name;
        let delta_slice = slice_for_span(&delta_doc, delta_span);

        if !base_doc.has_section(section_name) {
            append_new_section(&mut base_doc, section_name, delta_slice, eol, &mut summary);
            continue;
        }

        let is_registry = is_registry_list_section(section_name);
        let mut section_modified = false;

        for line in delta_slice {
            let IniLine::KeyValue {
                key,
                value,
                inline_comment,
                is_append,
                ..
            } = line
            else {
                continue;
            };

            // 1. Sintaxe `+=VALOR` (chave vazia + operador +=) em listas de registro TS.
            if *is_append && key.is_empty() {
                if is_registry {
                    if !section_contains_value(&base_doc, section_name, value) {
                        let next_index = next_free_numeric_index(&base_doc, section_name);
                        let new_key = next_index.to_string();
                        insert_key_value_into_section(
                            &mut base_doc,
                            section_name,
                            &new_key,
                            value,
                            inline_comment.as_deref(),
                            false,
                            eol,
                        );
                        summary.list_items_appended += 1;
                        section_modified = true;
                    }
                } else {
                    insert_key_value_into_section(
                        &mut base_doc,
                        section_name,
                        "",
                        value,
                        inline_comment.as_deref(),
                        true,
                        eol,
                    );
                    summary.keys_set += 1;
                    section_modified = true;
                }
                continue;
            }

            // 2. Remoção explícita de chave com prefixo `!Chave`.
            if let Some(target_key) = key.strip_prefix('!') {
                let trimmed_key = target_key.trim();
                if !trimmed_key.is_empty()
                    && remove_key_from_section(&mut base_doc, section_name, trimmed_key) > 0
                {
                    summary.keys_removed += 1;
                    section_modified = true;
                }
                continue;
            }

            // 3. Operador `Chave+=Valor` não vazio.
            if *is_append {
                insert_key_value_into_section(
                    &mut base_doc,
                    section_name,
                    key,
                    value,
                    inline_comment.as_deref(),
                    true,
                    eol,
                );
                summary.keys_set += 1;
                section_modified = true;
                continue;
            }

            // 4. Atualização in-place ou inserção padrão `Chave=Valor`.
            if base_doc.get(section_name, key).is_some() {
                base_doc.set(section_name, key, value);
            } else {
                insert_key_value_into_section(
                    &mut base_doc,
                    section_name,
                    key,
                    value,
                    inline_comment.as_deref(),
                    false,
                    eol,
                );
            }
            summary.keys_set += 1;
            section_modified = true;
        }

        if section_modified {
            summary.sections_updated += 1;
        }
    }

    IniMergeResult {
        merged_content: base_doc.to_text(),
        summary,
    }
}

/// Anexa uma seção inédita do delta ao final do documento base, preservando comentários e EOL.
fn append_new_section(
    base_doc: &mut IniDocument,
    section_name: &str,
    delta_slice: &[IniLine],
    eol: &str,
    summary: &mut IniMergeSummary,
) {
    if let Some(last_line) = base_doc.lines.last_mut() {
        ensure_line_eol(last_line, eol);
        if !matches!(last_line, IniLine::Blank(_)) {
            base_doc.lines.push(IniLine::Blank(eol.to_string()));
        }
    }

    let is_registry = is_registry_list_section(section_name);
    let mut seen_values: Vec<String> = Vec::new();
    let mut next_numeric: u32 = 0;

    // Coleta índices já declarados explicitamente na nova seção de registro.
    if is_registry {
        for line in delta_slice {
            if let IniLine::KeyValue { key, value, is_append, .. } = line {
                if !*is_append
                    && let Ok(parsed) = key.trim().parse::<u32>()
                {
                    next_numeric = next_numeric.max(parsed.saturating_add(1));
                }
                if !value.trim().is_empty() {
                    seen_values.push(value.trim().to_ascii_lowercase());
                }
            }
        }
        seen_values.clear();
    }

    // Cabeçalho da seção (preservando comentário inline se houver no delta).
    let header_raw = match delta_slice.first() {
        Some(IniLine::SectionHeader { raw, .. }) => normalize_line_eol(raw, eol),
        _ => format!("[{section_name}]{eol}"),
    };
    base_doc.lines.push(IniLine::SectionHeader {
        raw: header_raw,
        name: section_name.to_string(),
        line_number: base_doc.lines.len() + 1,
    });

    // Copia corpo da seção do delta, removendo linhas em branco finais redundantes.
    let mut body_end = delta_slice.len();
    while body_end > 1 && matches!(delta_slice[body_end - 1], IniLine::Blank(_)) {
        body_end -= 1;
    }

    for line in &delta_slice[1..body_end] {
        match line {
            IniLine::Blank(_) => base_doc.lines.push(IniLine::Blank(eol.to_string())),
            IniLine::Comment(raw) => {
                base_doc
                    .lines
                    .push(IniLine::Comment(normalize_line_eol(raw, eol)));
            }
            IniLine::Raw(raw) => {
                base_doc
                    .lines
                    .push(IniLine::Raw(normalize_line_eol(raw, eol)));
            }
            IniLine::SectionHeader { .. } => {}
            IniLine::KeyValue {
                key,
                value,
                inline_comment,
                is_append,
                ..
            } => {
                if key.starts_with('!') {
                    continue;
                }

                if *is_append && key.is_empty() && is_registry {
                    let lower_val = value.trim().to_ascii_lowercase();
                    if seen_values.contains(&lower_val) {
                        continue;
                    }
                    seen_values.push(lower_val);
                    let assigned_key = next_numeric.to_string();
                    next_numeric = next_numeric.saturating_add(1);
                    let raw = format_kv_line(&assigned_key, value, inline_comment.as_deref(), false, eol);
                    base_doc.lines.push(IniLine::KeyValue {
                        raw,
                        key: assigned_key,
                        value: value.clone(),
                        inline_comment: inline_comment.clone(),
                        is_append: false,
                        line_number: base_doc.lines.len() + 1,
                    });
                    summary.list_items_appended += 1;
                } else {
                    if is_registry && !value.trim().is_empty() {
                        seen_values.push(value.trim().to_ascii_lowercase());
                    }
                    let raw = format_kv_line(key, value, inline_comment.as_deref(), *is_append, eol);
                    base_doc.lines.push(IniLine::KeyValue {
                        raw,
                        key: key.clone(),
                        value: value.clone(),
                        inline_comment: inline_comment.clone(),
                        is_append: *is_append,
                        line_number: base_doc.lines.len() + 1,
                    });
                    summary.keys_set += 1;
                }
            }
        }
    }

    reindex_document(base_doc);
    summary.sections_added += 1;
}

/// Insere um novo par chave-valor logo após a última linha não-vazia de uma seção existente.
fn insert_key_value_into_section(
    doc: &mut IniDocument,
    section: &str,
    key: &str,
    value: &str,
    inline_comment: Option<&str>,
    is_append: bool,
    eol: &str,
) {
    let Some((start_line, end_line)) = doc
        .sections
        .iter()
        .rev()
        .find(|span| span.name.eq_ignore_ascii_case(section))
        .map(|span| (span.start_line, span.end_line))
    else {
        return;
    };

    let start_idx = start_line.saturating_sub(1);
    let end_idx = end_line.min(doc.lines.len());
    let mut insert_idx = end_idx;
    while insert_idx > start_idx + 1 {
        if matches!(doc.lines[insert_idx - 1], IniLine::Blank(_)) {
            insert_idx -= 1;
        } else {
            break;
        }
    }

    if insert_idx > 0 {
        ensure_line_eol(&mut doc.lines[insert_idx - 1], eol);
    }

    let raw = format_kv_line(key, value, inline_comment, is_append, eol);
    doc.lines.insert(
        insert_idx,
        IniLine::KeyValue {
            raw,
            key: key.to_string(),
            value: value.to_string(),
            inline_comment: inline_comment.map(str::to_string),
            is_append,
            line_number: insert_idx + 1,
        },
    );
    reindex_document(doc);
}

/// Remove todas as ocorrências de `target_key` (case-insensitive) dentro de `section`.
fn remove_key_from_section(doc: &mut IniDocument, section: &str, target_key: &str) -> usize {
    let mut indices_to_remove: Vec<usize> = Vec::new();

    for span in doc
        .sections
        .iter()
        .filter(|span| span.name.eq_ignore_ascii_case(section))
    {
        let start_idx = span.start_line.saturating_sub(1);
        let end_idx = span.end_line.min(doc.lines.len());
        for (offset, line) in doc.lines[start_idx..end_idx].iter().enumerate() {
            if let IniLine::KeyValue { key, .. } = line
                && key.eq_ignore_ascii_case(target_key)
            {
                indices_to_remove.push(start_idx + offset);
            }
        }
    }

    if indices_to_remove.is_empty() {
        return 0;
    }

    for index in indices_to_remove.iter().rev() {
        doc.lines.remove(*index);
    }
    reindex_document(doc);
    indices_to_remove.len()
}

/// Verifica se uma seção já contém o valor informado (case-insensitive).
fn section_contains_value(doc: &IniDocument, section: &str, candidate_value: &str) -> bool {
    let target = candidate_value.trim();
    doc.section_entries(section)
        .into_iter()
        .any(|(_, value, _)| value.trim().eq_ignore_ascii_case(target))
}

/// Calcula o próximo índice numérico livre (`max + 1`, ou `0` se vazio) em uma lista de registro TS.
fn next_free_numeric_index(doc: &IniDocument, section: &str) -> u32 {
    let mut max_index: Option<u32> = None;
    for (key, _, _) in doc.section_entries(section) {
        if let Ok(parsed) = key.trim().parse::<u32>() {
            max_index = Some(match max_index {
                Some(current) => current.max(parsed),
                None => parsed,
            });
        }
    }
    max_index.map_or(0, |value| value.saturating_add(1))
}

/// Reconstrói `line_number` e `sections` após inserções ou remoções em `IniDocument`.
fn reindex_document(doc: &mut IniDocument) {
    let mut sections: Vec<IniSectionSpan> = Vec::new();

    for (idx, line) in doc.lines.iter_mut().enumerate() {
        let line_no = idx + 1;
        match line {
            IniLine::SectionHeader {
                name, line_number, ..
            } => {
                *line_number = line_no;
                if let Some(previous) = sections.last_mut() {
                    previous.end_line = line_no.saturating_sub(1);
                }
                sections.push(IniSectionSpan {
                    name: name.clone(),
                    start_line: line_no,
                    end_line: line_no,
                });
            }
            IniLine::KeyValue { line_number, .. } => {
                *line_number = line_no;
            }
            IniLine::Blank(_) | IniLine::Comment(_) | IniLine::Raw(_) => {}
        }
    }

    if let Some(last) = sections.last_mut() {
        last.end_line = doc.lines.len();
    }

    doc.sections = sections;
}

/// Retorna o slice de linhas de uma seção em `IniDocument`.
fn slice_for_span<'a>(doc: &'a IniDocument, span: &IniSectionSpan) -> &'a [IniLine] {
    let start_idx = span.start_line.saturating_sub(1).min(doc.lines.len());
    let end_idx = span.end_line.min(doc.lines.len());
    if start_idx >= end_idx {
        return &[];
    }
    &doc.lines[start_idx..end_idx]
}

/// Detecta o terminador de linha predominante priorizando o INI base sobre o delta.
fn detect_preferred_eol(base_doc: &IniDocument, delta_doc: &IniDocument) -> &'static str {
    for doc in [base_doc, delta_doc] {
        for line in &doc.lines {
            let raw = line.raw_text();
            if raw.ends_with("\r\n") {
                return "\r\n";
            }
            if raw.ends_with('\n') {
                return "\n";
            }
        }
    }
    "\r\n"
}

/// Garante que uma linha termine com `eol` caso ainda não possua quebra de linha.
fn ensure_line_eol(line: &mut IniLine, eol: &str) {
    let raw = match line {
        IniLine::Blank(raw) | IniLine::Comment(raw) | IniLine::Raw(raw) => raw,
        IniLine::SectionHeader { raw, .. } | IniLine::KeyValue { raw, .. } => raw,
    };
    if !raw.ends_with('\n') && !raw.ends_with('\r') {
        raw.push_str(eol);
    }
}

/// Normaliza o terminador de linha de um texto bruto para `eol`.
fn normalize_line_eol(raw: &str, eol: &str) -> String {
    let stripped = raw
        .strip_suffix("\r\n")
        .or_else(|| raw.strip_suffix('\n'))
        .unwrap_or(raw);
    format!("{stripped}{eol}")
}

/// Formata uma linha `Key=Value` ou `Key+=Value` preservando eventual comentário inline.
fn format_kv_line(
    key: &str,
    value: &str,
    inline_comment: Option<&str>,
    is_append: bool,
    eol: &str,
) -> String {
    let operator = if is_append { "+=" } else { "=" };
    match inline_comment {
        Some(comment) => format!("{key}{operator}{value} {comment}{eol}"),
        None => format!("{key}{operator}{value}{eol}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lossless_merge_preserves_comments_crlf_updates_removes_and_appends_registry_items() {
        let base = concat!(
            "; Rules.ini base header\r\n",
            "\r\n",
            "[BuildingTypes]\r\n",
            "0=GAPOWR ; GDI Power Plant\r\n",
            "1=GAREFN\r\n",
            "\r\n",
            "[GAPOWR]\r\n",
            "Name=GDI Power Plant\r\n",
            "Strength=750 ; base HP\r\n",
            "Power=100\r\n",
            "LegacyFlag=yes\r\n",
        );

        let delta = concat!(
            "[BuildingTypes]\r\n",
            "+=GAPOWR\r\n",
            "+=GAADVPR ; nova usina\r\n",
            "\r\n",
            "[GAPOWR]\r\n",
            "Strength=900\r\n",
            "!LegacyFlag=\r\n",
            "Sight=6\r\n",
            "\r\n",
            "[GAADVPR]\r\n",
            "; Comentário da nova construção\r\n",
            "Name=Advanced Power\r\n",
            "Power=250\r\n",
        );

        let result = merge_ini_delta(base, delta, "rules.ini");
        let merged = &result.merged_content;

        // Comentários e CRLF preservados 100%.
        assert!(merged.starts_with("; Rules.ini base header\r\n"));
        assert!(merged.contains("0=GAPOWR ; GDI Power Plant\r\n"));
        assert!(merged.contains("Strength=900 ; base HP\r\n"));
        assert!(!merged.contains("LegacyFlag"));
        assert!(merged.contains("Sight=6\r\n"));

        // +=GAPOWR ignorado (duplicata); +=GAADVPR resolvido para índice 2.
        assert!(merged.contains("2=GAADVPR ; nova usina\r\n"));
        assert!(!merged.contains("3="));

        // Nova seção anexada ao final preservando comentário.
        assert!(merged.contains("[GAADVPR]\r\n; Comentário da nova construção\r\nName=Advanced Power\r\nPower=250\r\n"));

        assert_eq!(result.summary.sections_added, 1);
        assert_eq!(result.summary.sections_updated, 2);
        assert_eq!(result.summary.keys_set, 4); // Strength, Sight, Name, Power
        assert_eq!(result.summary.keys_removed, 1); // LegacyFlag
        assert_eq!(result.summary.list_items_appended, 1); // GAADVPR
    }

    #[test]
    fn preserves_lf_line_endings_when_base_uses_lf() {
        let base = "[VehicleTypes]\n0=MMCH\n1=HMEC\n";
        let delta = "[VehicleTypes]\n+=MYTNK\n+=MYTNK2\n";

        let result = merge_ini_delta(base, delta, "rules.ini");
        assert!(!result.merged_content.contains("\r\n"));
        assert!(result.merged_content.contains("2=MYTNK\n3=MYTNK2\n"));
        assert_eq!(result.summary.list_items_appended, 2);
    }
}
