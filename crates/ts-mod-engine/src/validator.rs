//! Validador cruzado entre `rules.ini`, `art.ini` e o VFS do jogo, incluindo validação de Frame Budget de SHP.

use serde::{Deserialize, Serialize};
use ts_formats::ini::{
    ArtReferenceKind, IniDocument, extract_art_frame_references, extract_infantry_sequences,
};

use crate::vfs::GameVfs;

/// Nível de severidade de um diagnóstico produzido pelo validador de INI.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DiagnosticSeverity {
    Error,
    Warning,
    Info,
}

/// Diagnóstico estruturado com localização exata (arquivo, linha 1-based, seção e chave).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IniDiagnostic {
    pub file: String,
    pub line: usize,
    pub section: String,
    pub key: Option<String>,
    pub severity: DiagnosticSeverity,
    pub code: String,
    pub message: String,
}

/// Executa validação cruzada de um arquivo INI contra o `GameVfs` e um `art.ini` auxiliar opcional.
///
/// Verifica:
/// - Referências de assets (`Image=`, `Cameo=`, `Buildup=`, `ActiveAnim*`, `Voxel=yes` -> `.vxl` + `.hva`)
/// - Referências a seções de sequência (`Sequence=`)
/// - Frame Budget de SHP (`Start`/`Length`, `LoopStart`/`LoopEnd`, `ActiveAnim*Start`/`Length` e `[InfantrySequence]`)
pub fn validate_ini_against_vfs(
    filename: &str,
    content: &str,
    vfs: Option<&GameVfs>,
    companion_art: Option<&str>,
) -> Vec<IniDiagnostic> {
    let doc = IniDocument::parse(content);
    let companion_doc = companion_art.map(IniDocument::parse);
    let mut diagnostics = Vec::new();

    for section_span in &doc.sections {
        let section_name = &section_span.name;
        let entries = doc.section_entries(section_name);
        let art_refs = extract_art_frame_references(&doc, section_name);

        let is_voxel = find_bool_flag(&entries, "voxel") == Some(true);
        let explicit_shadow = find_bool_flag(&entries, "shadow");
        let image_entry = find_key_value(&entries, "image");
        let effective_image = image_entry
            .map(|(value, _)| value)
            .filter(|value| !is_empty_or_none(value))
            .unwrap_or(section_name.as_str());

        // Valida pares .vxl + .hva quando a seção declara Voxel=yes.
        if is_voxel {
            if let Some(active_vfs) = vfs {
                let voxel_line = find_key_value(&entries, "voxel")
                    .map(|(_, line)| line)
                    .unwrap_or(section_span.start_line);
                let vxl_name = ensure_extension(effective_image, "vxl");
                let hva_name = ensure_extension(effective_image, "hva");

                if !active_vfs.contains(&vxl_name) {
                    diagnostics.push(IniDiagnostic {
                        file: filename.to_string(),
                        line: voxel_line,
                        section: section_name.clone(),
                        key: Some("Voxel".to_string()),
                        severity: DiagnosticSeverity::Error,
                        code: "MISSING_VXL".to_string(),
                        message: format!(
                            "Voxel '{vxl_name}' referenciado pela seção [{section_name}] não encontrado no VFS."
                        ),
                    });
                }

                if !active_vfs.contains(&hva_name) {
                    diagnostics.push(IniDiagnostic {
                        file: filename.to_string(),
                        line: voxel_line,
                        section: section_name.clone(),
                        key: Some("Voxel".to_string()),
                        severity: DiagnosticSeverity::Error,
                        code: "MISSING_HVA".to_string(),
                        message: format!(
                            "Arquivo de animação '{hva_name}' obrigatório para o voxel '{vxl_name}' não encontrado no VFS."
                        ),
                    });
                }
            }
        }

        // Valida chaves de referência direta a assets e seções.
        for (key, value, line_number) in &entries {
            if is_empty_or_none(value) {
                continue;
            }
            let lower_key = key.to_ascii_lowercase();

            match lower_key.as_str() {
                "image" if !is_voxel => {
                    if let Some(active_vfs) = vfs {
                        let exists_in_companion = companion_doc
                            .as_ref()
                            .is_some_and(|art| art.has_section(value));
                        if !exists_in_companion && !asset_exists_as_sprite_or_voxel(active_vfs, value)
                        {
                            diagnostics.push(IniDiagnostic {
                                file: filename.to_string(),
                                line: *line_number,
                                section: section_name.clone(),
                                key: Some((*key).to_string()),
                                severity: DiagnosticSeverity::Error,
                                code: "MISSING_IMAGE".to_string(),
                                message: format!(
                                    "Asset de imagem '{value}' (.shp/.vxl) não encontrado no VFS."
                                ),
                            });
                        }
                    }
                }
                "cameo" => {
                    if let Some(active_vfs) = vfs {
                        let cameo_shp = ensure_extension(value, "shp");
                        if !active_vfs.contains(&cameo_shp) {
                            diagnostics.push(IniDiagnostic {
                                file: filename.to_string(),
                                line: *line_number,
                                section: section_name.clone(),
                                key: Some((*key).to_string()),
                                severity: DiagnosticSeverity::Warning,
                                code: "MISSING_CAMEO".to_string(),
                                message: format!(
                                    "Ícone Cameo '{cameo_shp}' não encontrado no VFS."
                                ),
                            });
                        }
                    }
                }
                "buildup" => {
                    if let Some(active_vfs) = vfs {
                        let buildup_shp = ensure_extension(value, "shp");
                        if !active_vfs.contains(&buildup_shp) {
                            diagnostics.push(IniDiagnostic {
                                file: filename.to_string(),
                                line: *line_number,
                                section: section_name.clone(),
                                key: Some((*key).to_string()),
                                severity: DiagnosticSeverity::Error,
                                code: "MISSING_BUILDUP".to_string(),
                                message: format!(
                                    "Sprite de construção Buildup '{buildup_shp}' não encontrado no VFS."
                                ),
                            });
                        }
                    }
                }
                "activeanim" | "activeanimtwo" | "activeanimthree" => {
                    if let Some(active_vfs) = vfs {
                        let exists_in_ini = doc.has_section(value)
                            || companion_doc
                                .as_ref()
                                .is_some_and(|art| art.has_section(value));
                        let anim_shp = ensure_extension(value, "shp");
                        if !exists_in_ini && !active_vfs.contains(&anim_shp) {
                            diagnostics.push(IniDiagnostic {
                                file: filename.to_string(),
                                line: *line_number,
                                section: section_name.clone(),
                                key: Some((*key).to_string()),
                                severity: DiagnosticSeverity::Error,
                                code: "MISSING_ACTIVE_ANIM".to_string(),
                                message: format!(
                                    "Animação ativa '{value}' não encontrada como seção INI nem como '{anim_shp}' no VFS."
                                ),
                            });
                        }
                    }
                }
                "sequence" => {
                    let in_current = doc.has_section(value);
                    let in_companion = companion_doc
                        .as_ref()
                        .is_some_and(|art| art.has_section(value));

                    if !in_current && !in_companion {
                        diagnostics.push(IniDiagnostic {
                            file: filename.to_string(),
                            line: *line_number,
                            section: section_name.clone(),
                            key: Some((*key).to_string()),
                            severity: DiagnosticSeverity::Error,
                            code: "MISSING_SEQUENCE".to_string(),
                            message: format!(
                                "Seção de sequência '[{value}]' não encontrada neste arquivo nem em art.ini."
                            ),
                        });
                    } else if let Some(active_vfs) = vfs {
                        if !is_voxel {
                            validate_sequence_frame_budget(
                                filename,
                                &doc,
                                companion_doc.as_ref(),
                                active_vfs,
                                section_name,
                                effective_image,
                                value,
                                *line_number,
                                explicit_shadow,
                                &mut diagnostics,
                            );
                        }
                    }
                }
                _ => {}
            }
        }

        // Valida intervalos de frames (Start/Length, LoopStart/LoopEnd, ActiveAnim*Start/Length).
        validate_section_frame_ranges(
            filename,
            vfs,
            section_name,
            effective_image,
            is_voxel,
            explicit_shadow,
            &art_refs,
            &mut diagnostics,
        );
    }

    diagnostics.sort_by_key(|diag| diag.line);
    diagnostics
}

/// Valida `Start`/`Length`, `LoopStart`/`LoopEnd` e `ActiveAnim*Start`/`Length` contra o SHP real no VFS.
#[allow(clippy::too_many_arguments)]
fn validate_section_frame_ranges(
    filename: &str,
    vfs: Option<&GameVfs>,
    section_name: &str,
    effective_image: &str,
    is_voxel: bool,
    explicit_shadow: Option<bool>,
    art_refs: &[ts_formats::ini::ArtFrameRange],
    diagnostics: &mut Vec<IniDiagnostic>,
) {
    let shp_meta = if !is_voxel {
        vfs.and_then(|active_vfs| active_vfs.read_shp_frame_count(effective_image))
    } else {
        None
    };

    for range in art_refs {
        match range.kind {
            ArtReferenceKind::FrameRange
            | ArtReferenceKind::LoopRange
            | ArtReferenceKind::ActiveAnimRange => {
                // Verifica inconsistência interna LoopStart > LoopEnd mesmo sem VFS.
                if range.kind == ArtReferenceKind::LoopRange {
                    if let (Some(start), Some(end)) = (range.start_frame, range.max_frame) {
                        if start > end {
                            diagnostics.push(IniDiagnostic {
                                file: filename.to_string(),
                                line: range.line_number,
                                section: section_name.to_string(),
                                key: Some(range.key.clone()),
                                severity: DiagnosticSeverity::Warning,
                                code: "INVALID_LOOP_RANGE".to_string(),
                                message: format!(
                                    "LoopStart ({start}) é maior que LoopEnd ({end}) na seção [{section_name}]."
                                ),
                            });
                        }
                    }
                }

                let Some(max_frame) = range.max_frame else {
                    continue;
                };
                let Some((_, _, total_frames, has_paired_shadows)) = shp_meta else {
                    continue;
                };

                let usable_frames =
                    compute_usable_frames(total_frames, has_paired_shadows, explicit_shadow);
                if (max_frame as usize) > usable_frames {
                    let shp_label = ensure_extension(effective_image, "shp");
                    let shadow_note = if usable_frames < total_frames {
                        format!(
                            " (total bruto: {total_frames}, metade útil {usable_frames} devido a sombras pareadas)"
                        )
                    } else {
                        String::new()
                    };

                    diagnostics.push(IniDiagnostic {
                        file: filename.to_string(),
                        line: range.line_number,
                        section: section_name.to_string(),
                        key: Some(range.key.clone()),
                        severity: DiagnosticSeverity::Error,
                        code: "FRAME_BUDGET_EXCEEDED".to_string(),
                        message: format!(
                            "Frame Budget excedido para '{shp_label}': chave '{}' referencia até o frame {max_frame}, mas o SHP suporta apenas {usable_frames} frames úteis{shadow_note}.",
                            range.key
                        ),
                    });
                }
            }
            _ => {}
        }
    }
}

/// Valida todas as ações de uma `[InfantrySequence]` contra o total de frames úteis do SHP da unidade.
#[allow(clippy::too_many_arguments)]
fn validate_sequence_frame_budget(
    filename: &str,
    doc: &IniDocument,
    companion_doc: Option<&IniDocument>,
    vfs: &GameVfs,
    unit_section: &str,
    effective_image: &str,
    sequence_section: &str,
    sequence_ref_line: usize,
    explicit_shadow: Option<bool>,
    diagnostics: &mut Vec<IniDiagnostic>,
) {
    let Some((_, _, total_frames, has_paired_shadows)) = vfs.read_shp_frame_count(effective_image)
    else {
        return;
    };

    let (sequences, defined_in_current_doc) = if doc.has_section(sequence_section) {
        (extract_infantry_sequences(doc, sequence_section), true)
    } else if let Some(art) = companion_doc {
        (extract_infantry_sequences(art, sequence_section), false)
    } else {
        return;
    };

    let usable_frames = compute_usable_frames(total_frames, has_paired_shadows, explicit_shadow);
    let shp_label = ensure_extension(effective_image, "shp");

    for seq in sequences {
        let required_frames = seq.max_frame() as usize;
        if required_frames > usable_frames {
            let (report_line, report_section, report_key) = if defined_in_current_doc {
                (
                    seq.line_number,
                    sequence_section.to_string(),
                    Some(seq.name.clone()),
                )
            } else {
                (
                    sequence_ref_line,
                    unit_section.to_string(),
                    Some("Sequence".to_string()),
                )
            };

            let shadow_note = if usable_frames < total_frames {
                format!(
                    " (total bruto: {total_frames}, metade útil {usable_frames} com sombras pareadas)"
                )
            } else {
                String::new()
            };

            diagnostics.push(IniDiagnostic {
                file: filename.to_string(),
                line: report_line,
                section: report_section,
                key: report_key,
                severity: DiagnosticSeverity::Error,
                code: "SEQUENCE_FRAME_BUDGET_EXCEEDED".to_string(),
                message: format!(
                    "Sequência '{}' de [{sequence_section}] para '{shp_label}' exige {required_frames} frames (start={}, count={}, stride={}), excedendo o limite de {usable_frames} frames úteis{shadow_note}.",
                    seq.name, seq.start, seq.count, seq.facing_stride
                ),
            });
        }
    }
}

/// Calcula o número de frames úteis de sprite considerando sombras pareadas (metade inferior do SHP).
fn compute_usable_frames(
    total_frames: usize,
    has_paired_shadows: bool,
    explicit_shadow: Option<bool>,
) -> usize {
    let uses_paired_shadows = match explicit_shadow {
        Some(true) => true,
        Some(false) => false,
        None => has_paired_shadows,
    };

    if uses_paired_shadows && total_frames >= 2 && total_frames.is_multiple_of(2) {
        total_frames / 2
    } else {
        total_frames
    }
}

/// Verifica se um nome de asset existe no VFS como `.shp`, `.vxl`, `.tem`, `.sno` ou nome exato.
fn asset_exists_as_sprite_or_voxel(vfs: &GameVfs, name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    if lower.contains('.') {
        return vfs.contains(&lower);
    }

    vfs.contains(&format!("{lower}.shp"))
        || vfs.contains(&format!("{lower}.vxl"))
        || vfs.contains(&format!("{lower}.tem"))
        || vfs.contains(&format!("{lower}.sno"))
}

/// Garante a extensão especificada caso `name` ainda não possua extensão.
fn ensure_extension(name: &str, ext: &str) -> String {
    let lower = name.trim().to_ascii_lowercase();
    if lower.contains('.') {
        lower
    } else {
        format!("{lower}.{ext}")
    }
}

/// Localiza a última ocorrência de uma chave (case-insensitive) nas entradas de uma seção.
fn find_key_value<'a>(entries: &[(&'a str, &'a str, usize)], target_key: &str) -> Option<(&'a str, usize)> {
    entries
        .iter()
        .rev()
        .find(|(key, _, _)| key.eq_ignore_ascii_case(target_key))
        .map(|(_, value, line)| (*value, *line))
}

/// Interpreta uma chave booleana estilo INI do Tiberian Sun (`yes`/`true`/`1` vs `no`/`false`/`0`).
fn find_bool_flag(entries: &[(&str, &str, usize)], target_key: &str) -> Option<bool> {
    let (raw, _) = find_key_value(entries, target_key)?;
    match raw.trim().to_ascii_lowercase().as_str() {
        "yes" | "true" | "1" => Some(true),
        "no" | "false" | "0" => Some(false),
        _ => None,
    }
}

/// Indica se um valor de chave INI está vazio ou usa sentinelas de ausência (`none` / `null`).
fn is_empty_or_none(value: &str) -> bool {
    let trimmed = value.trim();
    trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("none")
        || trimmed.eq_ignore_ascii_case("null")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};
    use ts_formats::shp::{ShpCompression, ShpFile, ShpFrame, generate_isometric_shadow};

    fn create_temp_game_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("relógio do sistema")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("ts_mod_engine_val_{prefix}_{unique}"));
        fs::create_dir_all(&dir).expect("criar tempdir");
        dir
    }

    fn write_test_shp(dir: &PathBuf, name: &str, sprite_frames: usize, with_paired_shadows: bool) {
        let sprite = ShpFrame {
            x: 1,
            y: 1,
            width: 4,
            height: 4,
            compression: ShpCompression::RleZero,
            radar_color: [0; 4],
            pixels: vec![2; 16],
        };
        let shadow = generate_isometric_shadow(&sprite, 16, 16);

        let mut frames = Vec::new();
        for _ in 0..sprite_frames {
            frames.push(sprite.clone());
        }
        if with_paired_shadows {
            for _ in 0..sprite_frames {
                frames.push(shadow.clone());
            }
        }

        let shp = ShpFile {
            width: 16,
            height: 16,
            frames,
        };
        let bytes = shp
            .to_bytes(ShpCompression::RleZero)
            .expect("serializar SHP");
        fs::write(dir.join(name), bytes).expect("gravar SHP");
    }

    #[test]
    fn reports_missing_assets_and_voxel_hva_errors() {
        let game_dir = create_temp_game_dir("missing_assets");
        fs::write(game_dir.join("mtnk.vxl"), b"fake-vxl").expect("gravar mtnk.vxl");
        let vfs = GameVfs::from_game_dir(&game_dir, None).expect("VFS");

        let art_ini = concat!(
            "[GHOST]\n",
            "Image=NONEXISTENT\n",
            "Cameo=NOICON\n",
            "Buildup=NOBUILD\n",
            "ActiveAnim=NOANIM\n",
            "\n",
            "[MTNK]\n",
            "Voxel=yes\n",
        );

        let diags = validate_ini_against_vfs("art.ini", art_ini, Some(&vfs), None);

        assert!(diags.iter().any(|d| d.code == "MISSING_IMAGE" && d.line == 2));
        assert!(diags.iter().any(|d| d.code == "MISSING_CAMEO" && d.line == 3));
        assert!(diags.iter().any(|d| d.code == "MISSING_BUILDUP" && d.line == 4));
        assert!(diags.iter().any(|d| d.code == "MISSING_ACTIVE_ANIM" && d.line == 5));
        assert!(diags.iter().any(|d| d.code == "MISSING_HVA" && d.line == 8));
        assert!(!diags.iter().any(|d| d.code == "MISSING_VXL"));

        let _ = fs::remove_dir_all(&game_dir);
    }

    #[test]
    fn detects_shp_frame_budget_overflow_with_paired_shadows_and_sequences() {
        let game_dir = create_temp_game_dir("frame_budget");
        // 10 frames úteis + 10 sombras pareadas = 20 frames brutos no SHP.
        write_test_shp(&game_dir, "e1.shp", 10, true);
        // 12 frames úteis sem sombras.
        write_test_shp(&game_dir, "gapowr.shp", 12, false);
        let vfs = GameVfs::from_game_dir(&game_dir, None).expect("VFS");

        let art_ini = concat!(
            "[E1]\n",
            "Image=E1\n",
            "Shadow=yes\n",
            "Sequence=E1Sequence\n",
            "\n",
            "[E1Sequence]\n",
            "Ready=0,1,1\n",
            "Walk=8,6,6\n",
            "\n",
            "[GAPOWR]\n",
            "Image=GAPOWR\n",
            "Start=0\n",
            "Length=15\n",
        );

        let diags = validate_ini_against_vfs("art.ini", art_ini, Some(&vfs), None);

        // Ready=0,1,1 -> max_frame = 8 <= 10 (válido)
        assert!(!diags.iter().any(|d| d.key.as_deref() == Some("Ready")));
        // Walk=8,6,6 -> max_frame = 56 > 10 (estoura frame budget na linha 8!)
        let walk_err = diags
            .iter()
            .find(|d| d.code == "SEQUENCE_FRAME_BUDGET_EXCEEDED" && d.key.as_deref() == Some("Walk"))
            .expect("deve detectar estouro de Walk na sequência");
        assert_eq!(walk_err.severity, DiagnosticSeverity::Error);
        assert_eq!(walk_err.line, 8);

        // GAPOWR Start=0 Length=15 -> max_frame = 15 > 12 (estoura frame budget na linha 13!)
        let range_err = diags
            .iter()
            .find(|d| d.code == "FRAME_BUDGET_EXCEEDED" && d.section == "GAPOWR")
            .expect("deve detectar estouro de Length em GAPOWR");
        assert_eq!(range_err.severity, DiagnosticSeverity::Error);
        assert_eq!(range_err.line, 13);

        let _ = fs::remove_dir_all(&game_dir);
    }

    #[test]
    fn valid_art_ini_against_vfs_produces_zero_diagnostics() {
        let game_dir = create_temp_game_dir("valid_art");
        write_test_shp(&game_dir, "e1.shp", 64, true);
        write_test_shp(&game_dir, "e1icon.shp", 1, false);
        write_test_shp(&game_dir, "gapowr.shp", 20, false);
        write_test_shp(&game_dir, "gapowrmk.shp", 10, false);
        let vfs = GameVfs::from_game_dir(&game_dir, None).expect("VFS");

        let art_ini = concat!(
            "[E1]\n",
            "Image=E1\n",
            "Cameo=E1ICON\n",
            "Shadow=yes\n",
            "Sequence=E1Sequence\n",
            "\n",
            "[E1Sequence]\n",
            "Ready=0,1,1\n",
            "Walk=8,6,6\n",
            "\n",
            "[GAPOWR]\n",
            "Image=GAPOWR\n",
            "Buildup=GAPOWRMK\n",
            "Start=0\n",
            "Length=12\n",
            "LoopStart=2\n",
            "LoopEnd=10\n",
        );

        let diags = validate_ini_against_vfs("art.ini", art_ini, Some(&vfs), None);
        assert!(diags.is_empty(), "esperava 0 diagnósticos, obteve: {diags:?}");

        let _ = fs::remove_dir_all(&game_dir);
    }
}
