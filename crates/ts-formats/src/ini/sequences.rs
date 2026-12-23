use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::ini::ast::IniDocument;

/// Entrada de sequência de animação de infantaria em `art.ini` (ex.: `Walk=8,6,6`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SequenceEntry {
    /// Nome da ação de infantaria (ex.: `Ready`, `Walk`, `FireUp`, `Die1`).
    pub name: String,
    /// Índice inicial de frame no SHP.
    pub start: u32,
    /// Quantidade de frames por direção (facing).
    pub count: u32,
    /// Deslocamento entre direções consecutivas (0 indica sequência sem rotação por facing).
    pub facing_stride: u32,
    /// Número da linha (1-based) no documento INI.
    pub line_number: usize,
}

impl SequenceEntry {
    /// Calcula o total mínimo de frames exigidos no SHP para esta sequência.
    ///
    /// Quando `facing_stride > 0`, considera os 8 facings do Tiberian Sun (`start + count + 7 * facing_stride`);
    /// quando `facing_stride == 0`, considera apenas `start + count`.
    pub fn max_frame(&self) -> u32 {
        if self.facing_stride > 0 {
            self.start
                .saturating_add(self.count)
                .saturating_add(7u32.saturating_mul(self.facing_stride))
        } else {
            self.start.saturating_add(self.count)
        }
    }
}

/// Classificação semântica de uma referência extraída de uma seção de `art.ini`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ArtReferenceKind {
    /// Faixa de frames principal (`Start` / `Length`).
    FrameRange,
    /// Faixa de repetição (`LoopStart` / `LoopEnd`).
    LoopRange,
    /// Faixa de animação ativa (`ActiveAnim*Start` / `ActiveAnim*Length`).
    ActiveAnimRange,
    /// Referência ao SHP de construção (`Buildup=`).
    Buildup,
    /// Referência ao asset gráfico principal (`Image=`).
    Image,
    /// Referência ao ícone de barra lateral (`Cameo=`).
    Cameo,
    /// Referência à seção de sequência de infantaria (`Sequence=`).
    Sequence,
    /// Flag de renderização via Voxel (`Voxel=`).
    Voxel,
    /// Flag de sombras pareadas (`Shadow=`).
    Shadow,
}

/// Referência de faixa de frames ou asset extraída de uma seção de `art.ini`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArtFrameRange {
    /// Nome da chave INI de origem (ex.: `Start`, `LoopStart`, `ActiveAnimTwoStart`, `Image`).
    pub key: String,
    /// Tipo semântico da referência.
    pub kind: ArtReferenceKind,
    /// Valor textual bruto da chave (preenchido em referências de asset/flag).
    pub value: Option<String>,
    /// Índice inicial de frame, quando aplicável.
    pub start_frame: Option<u32>,
    /// Quantidade de frames da faixa, quando aplicável.
    pub frame_count: Option<u32>,
    /// Maior limite de frames exigido no SHP (`start + count` ou `loop_end`), quando aplicável.
    pub max_frame: Option<u32>,
    /// Número da linha (1-based) no documento INI.
    pub line_number: usize,
}

/// Faz o parse de uma linha de sequência de infantaria (`Action=start,count,stride[,facing]`).
pub fn parse_infantry_sequence_line(
    key: &str,
    value: &str,
    line_number: usize,
) -> Option<SequenceEntry> {
    let trimmed_key = key.trim();
    if trimmed_key.is_empty() {
        return None;
    }

    let mut parts = value.split(',').map(|part| part.trim());
    let start: u32 = parts.next()?.parse().ok()?;
    let count: u32 = parts.next()?.parse().ok()?;
    let facing_stride: u32 = parts.next()?.parse().ok()?;

    Some(SequenceEntry {
        name: trimmed_key.to_string(),
        start,
        count,
        facing_stride,
        line_number,
    })
}

/// Extrai todas as entradas válidas de sequência de infantaria de uma seção do documento INI.
pub fn extract_infantry_sequences(doc: &IniDocument, section: &str) -> Vec<SequenceEntry> {
    doc.section_entries(section)
        .into_iter()
        .filter_map(|(key, value, line_number)| {
            parse_infantry_sequence_line(key, value, line_number)
        })
        .collect()
}

/// Acumulador interno para parear chaves `*Start` e `*Length` / `*End` em uma seção de `art.ini`.
#[derive(Default)]
struct RangeAccumulator {
    key_label: String,
    start: Option<u32>,
    length: Option<u32>,
    line_number: usize,
}

/// Extrai faixas de frames e referências de assets (`Start`, `Length`, `LoopStart`, `LoopEnd`,
/// `ActiveAnim*Start`, `ActiveAnim*Length`, `Buildup`, `Image`, `Cameo`, `Sequence`, `Voxel`, `Shadow`)
/// de uma seção de `art.ini`.
pub fn extract_art_frame_references(doc: &IniDocument, section: &str) -> Vec<ArtFrameRange> {
    let entries = doc.section_entries(section);
    let mut results = Vec::new();

    let mut primary_range = RangeAccumulator::default();
    let mut loop_start: Option<(u32, usize)> = None;
    let mut loop_end: Option<(u32, usize)> = None;
    let mut active_anim_ranges: BTreeMap<String, RangeAccumulator> = BTreeMap::new();

    for (key, value, line_number) in entries {
        let lower = key.to_ascii_lowercase();

        if lower == "start" {
            if let Ok(parsed) = value.parse::<u32>() {
                primary_range.start = Some(parsed);
                if primary_range.key_label.is_empty() {
                    primary_range.key_label = key.to_string();
                }
                if primary_range.line_number == 0 {
                    primary_range.line_number = line_number;
                }
            }
        } else if lower == "length" {
            if let Ok(parsed) = value.parse::<u32>() {
                primary_range.length = Some(parsed);
                primary_range.key_label = key.to_string();
                primary_range.line_number = line_number;
            }
        } else if lower == "loopstart" {
            if let Ok(parsed) = value.parse::<u32>() {
                loop_start = Some((parsed, line_number));
            }
        } else if lower == "loopend" {
            if let Ok(parsed) = value.parse::<u32>() {
                loop_end = Some((parsed, line_number));
            }
        } else if lower.starts_with("activeanim") && lower.ends_with("start") {
            if let Ok(parsed) = value.parse::<u32>() {
                let prefix = lower[..lower.len() - "start".len()].to_string();
                let acc = active_anim_ranges.entry(prefix).or_default();
                acc.start = Some(parsed);
                if acc.key_label.is_empty() {
                    acc.key_label = key.to_string();
                }
                if acc.line_number == 0 {
                    acc.line_number = line_number;
                }
            }
        } else if lower.starts_with("activeanim") && lower.ends_with("length") {
            if let Ok(parsed) = value.parse::<u32>() {
                let prefix = lower[..lower.len() - "length".len()].to_string();
                let acc = active_anim_ranges.entry(prefix).or_default();
                acc.length = Some(parsed);
                acc.key_label = key.to_string();
                acc.line_number = line_number;
            }
        } else if let Some(kind) = classify_direct_art_key(&lower) {
            if !value.is_empty() {
                results.push(ArtFrameRange {
                    key: key.to_string(),
                    kind,
                    value: Some(value.to_string()),
                    start_frame: None,
                    frame_count: None,
                    max_frame: None,
                    line_number,
                });
            }
        }
    }

    if primary_range.start.is_some() || primary_range.length.is_some() {
        let start = primary_range.start.unwrap_or(0);
        let count = primary_range.length;
        let max_frame = start.saturating_add(count.unwrap_or(1));
        results.push(ArtFrameRange {
            key: primary_range.key_label,
            kind: ArtReferenceKind::FrameRange,
            value: None,
            start_frame: Some(start),
            frame_count: count,
            max_frame: Some(max_frame),
            line_number: primary_range.line_number,
        });
    }

    if loop_start.is_some() || loop_end.is_some() {
        let start = loop_start.map(|(val, _)| val);
        let end = loop_end.map(|(val, _)| val);
        let line_number = loop_end
            .map(|(_, line)| line)
            .or_else(|| loop_start.map(|(_, line)| line))
            .unwrap_or(0);
        let frame_count = match (start, end) {
            (Some(s), Some(e)) => Some(e.saturating_sub(s)),
            _ => None,
        };
        let max_frame = end.or_else(|| start.map(|s| s.saturating_add(1)));

        results.push(ArtFrameRange {
            key: if loop_end.is_some() {
                "LoopEnd".to_string()
            } else {
                "LoopStart".to_string()
            },
            kind: ArtReferenceKind::LoopRange,
            value: None,
            start_frame: start,
            frame_count,
            max_frame,
            line_number,
        });
    }

    for acc in active_anim_ranges.into_values() {
        if acc.start.is_some() || acc.length.is_some() {
            let start = acc.start.unwrap_or(0);
            let count = acc.length;
            let max_frame = start.saturating_add(count.unwrap_or(1));
            results.push(ArtFrameRange {
                key: acc.key_label,
                kind: ArtReferenceKind::ActiveAnimRange,
                value: None,
                start_frame: Some(start),
                frame_count: count,
                max_frame: Some(max_frame),
                line_number: acc.line_number,
            });
        }
    }

    results.sort_by_key(|item| item.line_number);
    results
}

/// Classifica chaves textuais/booleanas diretas de `art.ini`.
fn classify_direct_art_key(lower_key: &str) -> Option<ArtReferenceKind> {
    match lower_key {
        "buildup" => Some(ArtReferenceKind::Buildup),
        "image" => Some(ArtReferenceKind::Image),
        "cameo" => Some(ArtReferenceKind::Cameo),
        "sequence" => Some(ArtReferenceKind::Sequence),
        "voxel" => Some(ArtReferenceKind::Voxel),
        "shadow" => Some(ArtReferenceKind::Shadow),
        _ => None,
    }
}
