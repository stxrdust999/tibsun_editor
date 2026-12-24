//! Comandos IPC Tauri para listagem, carregamento e exportação de paletas Westwood (`.pal`) e JASC-PAL.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use ts_formats::pal::Palette;
use ts_mod_engine::game_detect::{
    DetectedGameInstall, detect_tibsun_installations, inspect_game_directory,
};
use ts_mod_engine::vfs::GameVfs;

use crate::commands::{file_name_from_path, lock_state};
use crate::state::{AppState, LoadedPalette};

/// Nome da paleta sintética criada no boot antes de carregar arquivos `.pal` reais do jogo.
const SYNTHETIC_DEFAULT_PALETTE_NAME: &str = "Default TS (Sintética)";

/// Resumo de uma paleta registrada na sessão.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteSummaryDto {
    pub pal_id: u64,
    pub name: String,
}

/// Representação completa de uma paleta de 256 cores RGB888 enviada ao frontend.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteDto {
    pub pal_id: u64,
    pub name: String,
    pub colors: Vec<[u8; 3]>,
}

/// Resultado da exportação em lote de paletas `.pal` para o disco.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PalBatchExportResultDto {
    pub exported_count: usize,
    pub folders_created: Vec<String>,
    pub dest_dir: String,
}

/// Converte uma `LoadedPalette` em `PaletteDto` com 256 tuplas `[r, g, b]`.
pub(crate) fn loaded_palette_to_dto(loaded: &LoadedPalette) -> PaletteDto {
    let colors = loaded
        .palette
        .colors
        .iter()
        .map(|color| [color.r, color.g, color.b])
        .collect();

    PaletteDto {
        pal_id: loaded.id,
        name: loaded.name.clone(),
        colors,
    }
}

/// Decodifica bytes de paleta detectando automaticamente formato textual JASC-PAL ou Westwood 768B.
fn parse_palette_bytes(bytes: &[u8]) -> Result<Palette, String> {
    if bytes.starts_with(b"JASC-PAL") {
        let text = std::str::from_utf8(bytes)
            .map_err(|error| format!("arquivo JASC-PAL com UTF-8 inválido: {error}"))?;
        Palette::from_jasc(text)
            .map_err(|error| format!("falha ao decodificar paleta JASC-PAL: {error}"))
    } else {
        Palette::from_bytes(bytes)
            .map_err(|error| format!("falha ao decodificar paleta Westwood .pal: {error}"))
    }
}

/// Lista todas as paletas carregadas na sessão ordenadas por `pal_id`.
#[tauri::command]
pub fn pal_list(state: State<'_, Mutex<AppState>>) -> Result<Vec<PaletteSummaryDto>, String> {
    let app_state = lock_state(&state)?;
    let mut items: Vec<PaletteSummaryDto> = app_state
        .palettes
        .values()
        .map(|loaded| PaletteSummaryDto {
            pal_id: loaded.id,
            name: loaded.name.clone(),
        })
        .collect();
    items.sort_by_key(|item| item.pal_id);
    Ok(items)
}

/// Retorna as 256 cores RGB de uma paleta carregada pelo seu `pal_id`.
#[tauri::command]
pub fn pal_get(pal_id: u64, state: State<'_, Mutex<AppState>>) -> Result<PaletteDto, String> {
    let app_state = lock_state(&state)?;
    let loaded = app_state
        .palettes
        .get(&pal_id)
        .ok_or_else(|| format!("paleta {pal_id} não encontrada na sessão"))?;
    Ok(loaded_palette_to_dto(loaded))
}

/// Carrega uma paleta `.pal` (Westwood 768B ou JASC-PAL) a partir do disco e a registra na sessão.
#[tauri::command]
pub fn pal_load_file(path: String, state: State<'_, Mutex<AppState>>) -> Result<PaletteDto, String> {
    let file_path = PathBuf::from(&path);
    let bytes = fs::read(&file_path)
        .map_err(|error| format!("falha ao ler arquivo de paleta '{path}': {error}"))?;
    let palette = parse_palette_bytes(&bytes)?;
    let name = file_name_from_path(&file_path);

    let mut app_state = lock_state(&state)?;
    let pal_id = app_state.allocate_id();
    let loaded = LoadedPalette {
        id: pal_id,
        name,
        palette,
    };
    let dto = loaded_palette_to_dto(&loaded);
    app_state.palettes.insert(pal_id, loaded);
    Ok(dto)
}

/// Carrega uma paleta `.pal` diretamente de uma entrada contida em um arquivo MIX aberto.
#[tauri::command]
pub fn pal_load_from_mix(
    mix_id: u64,
    entry_id: u32,
    state: State<'_, Mutex<AppState>>,
) -> Result<PaletteDto, String> {
    let mut app_state = lock_state(&state)?;
    let (name, bytes) = {
        let mix = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let entry_name = mix
            .archive
            .find_entry_by_id(entry_id)
            .and_then(|entry| entry.name.clone())
            .unwrap_or_else(|| format!("0x{entry_id:08X}.pal"));
        let raw = mix
            .archive
            .read_entry_by_id(entry_id)
            .map_err(|error| format!("falha ao ler paleta '{entry_name}' do MIX: {error}"))?;
        (entry_name, raw)
    };

    let palette = parse_palette_bytes(&bytes)?;
    let pal_id = app_state.allocate_id();
    let loaded = LoadedPalette {
        id: pal_id,
        name,
        palette,
    };
    let dto = loaded_palette_to_dto(&loaded);
    app_state.palettes.insert(pal_id, loaded);
    Ok(dto)
}

/// Sanitiza um rótulo de instalação para nome de subpasta seguro no Windows, usando `"Tiberian Sun"` como fallback.
fn sanitize_folder_name(name: &str) -> String {
    let replaced: String = name
        .chars()
        .map(|character| match character {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            other => other,
        })
        .collect();
    let trimmed = replaced
        .trim()
        .trim_end_matches(|character| character == ' ' || character == '.');
    if trimmed.is_empty() {
        "Tiberian Sun".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Extrai o nome base de um arquivo de paleta e garante a extensão `.pal`.
fn ensure_pal_filename(name: &str) -> String {
    let base_name = Path::new(name)
        .file_name()
        .map(|file| file.to_string_lossy().trim().to_string())
        .filter(|file| !file.is_empty())
        .unwrap_or_else(|| "palette".to_string());

    if base_name.to_ascii_lowercase().ends_with(".pal") {
        base_name
    } else {
        format!("{base_name}.pal")
    }
}

/// Normaliza um caminho para comparação case-insensitive sem separador final.
fn normalize_path_key(path: &Path) -> String {
    let resolved = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    resolved
        .to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_ascii_lowercase()
}

/// Garante um nome de subpasta único (case-insensitive) anexando ` (2)`, ` (3)`, etc. em colisões.
fn allocate_unique_folder_name(base_name: &str, used_lower: &mut HashSet<String>) -> String {
    if used_lower.insert(base_name.to_ascii_lowercase()) {
        return base_name.to_string();
    }

    let mut suffix = 2usize;
    loop {
        let candidate = format!("{base_name} ({suffix})");
        if used_lower.insert(candidate.to_ascii_lowercase()) {
            return candidate;
        }
        suffix += 1;
    }
}

/// Exporta um conjunto de paletas Westwood (768B) para `output_dir`, criando o diretório se necessário.
fn export_palettes_to_dir(
    palettes: &[(String, &Palette)],
    output_dir: &Path,
) -> Result<usize, String> {
    fs::create_dir_all(output_dir).map_err(|error| {
        format!(
            "falha ao criar diretório de destino '{}': {error}",
            output_dir.display()
        )
    })?;

    let mut exported_count = 0usize;
    for (name, palette) in palettes {
        let filename = ensure_pal_filename(name);
        let target_path = output_dir.join(&filename);
        palette.to_file(&target_path).map_err(|error| {
            format!(
                "falha ao exportar paleta '{filename}' em '{}': {error}",
                output_dir.display()
            )
        })?;
        exported_count += 1;
    }

    Ok(exported_count)
}

/// Exporta múltiplos grupos `(label, paletas)` criando uma subpasta sanitizada e única por grupo em `dest_path`.
fn export_palette_groups(
    groups: &[(String, Vec<(String, &Palette)>)],
    dest_path: &Path,
) -> Result<(usize, Vec<String>), String> {
    fs::create_dir_all(dest_path).map_err(|error| {
        format!(
            "falha ao criar diretório de destino '{}': {error}",
            dest_path.display()
        )
    })?;

    let mut used_folders: HashSet<String> = HashSet::new();
    let mut folders_created: Vec<String> = Vec::new();
    let mut total_exported = 0usize;

    for (label, palettes) in groups {
        let sanitized = sanitize_folder_name(label);
        let folder_name = allocate_unique_folder_name(&sanitized, &mut used_folders);
        let sub_dir = dest_path.join(&folder_name);
        let count = export_palettes_to_dir(palettes, &sub_dir)?;
        total_exported += count;
        folders_created.push(folder_name);
    }

    Ok((total_exported, folders_created))
}

/// Exporta todas as paletas `.pal` para `dest_dir`, separando por subpasta quando há múltiplas instalações detectadas.
#[tauri::command]
pub fn pal_export_all(
    dest_dir: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<PalBatchExportResultDto, String> {
    if dest_dir.trim().is_empty() {
        return Err("diretório de destino não informado".to_string());
    }

    let dest_path = PathBuf::from(&dest_dir);
    let mut installs = detect_tibsun_installations();
    let app_state = lock_state(&state)?;

    let active_game_key = app_state.game_dir.as_deref().map(normalize_path_key);

    // Inclui a pasta do jogo configurada na sessão caso não esteja entre as instalações autodetectadas.
    if let Some(ref game_dir) = app_state.game_dir {
        let game_key = normalize_path_key(game_dir);
        let already_listed = installs
            .iter()
            .any(|install| normalize_path_key(&install.path) == game_key);

        if !already_listed {
            let extra_install = inspect_game_directory(game_dir, None).unwrap_or_else(|| {
                let fallback_label = game_dir
                    .file_name()
                    .map(|name| name.to_string_lossy().to_string())
                    .filter(|name| !name.is_empty())
                    .unwrap_or_else(|| "Tiberian Sun".to_string());
                DetectedGameInstall {
                    path: game_dir.clone(),
                    label: fallback_label,
                    has_firestorm: false,
                    mix_count: 0,
                }
            });
            installs.push(extra_install);
        }
    }

    if installs.len() > 1 {
        let mut owned_groups: Vec<(String, Vec<(String, Palette)>)> = Vec::with_capacity(installs.len());

        for install in &installs {
            let install_key = normalize_path_key(&install.path);
            let is_active_game = active_game_key.as_deref() == Some(install_key.as_str());

            let group_palettes: Vec<(String, Palette)> = if is_active_game {
                if let Some(ref vfs) = app_state.game_vfs {
                    vfs.palettes()
                        .iter()
                        .map(|indexed| (indexed.name.clone(), indexed.palette.clone()))
                        .collect()
                } else {
                    let vfs = GameVfs::from_game_dir(&install.path, None)?;
                    vfs.palettes()
                        .iter()
                        .map(|indexed| (indexed.name.clone(), indexed.palette.clone()))
                        .collect()
                }
            } else {
                let vfs = GameVfs::from_game_dir(&install.path, None)?;
                vfs.palettes()
                    .iter()
                    .map(|indexed| (indexed.name.clone(), indexed.palette.clone()))
                    .collect()
            };

            owned_groups.push((install.label.clone(), group_palettes));
        }

        let borrowed_groups: Vec<(String, Vec<(String, &Palette)>)> = owned_groups
            .iter()
            .map(|(label, list)| {
                let refs = list
                    .iter()
                    .map(|(name, palette)| (name.clone(), palette))
                    .collect();
                (label.clone(), refs)
            })
            .collect();

        let (exported_count, folders_created) = export_palette_groups(&borrowed_groups, &dest_path)?;

        return Ok(PalBatchExportResultDto {
            exported_count,
            folders_created,
            dest_dir,
        });
    }

    // Com 0 ou 1 instalação: exporta diretamente em `dest_dir`, omitindo a paleta sintética se houver paletas reais.
    let has_real_palette = app_state
        .palettes
        .values()
        .any(|loaded| loaded.name != SYNTHETIC_DEFAULT_PALETTE_NAME);

    let mut loaded_list: Vec<&LoadedPalette> = app_state
        .palettes
        .values()
        .filter(|loaded| !has_real_palette || loaded.name != SYNTHETIC_DEFAULT_PALETTE_NAME)
        .collect();
    loaded_list.sort_by_key(|loaded| loaded.id);

    let palettes_to_export: Vec<(String, &Palette)> = loaded_list
        .into_iter()
        .map(|loaded| (loaded.name.clone(), &loaded.palette))
        .collect();

    let exported_count = export_palettes_to_dir(&palettes_to_export, &dest_path)?;

    Ok(PalBatchExportResultDto {
        exported_count,
        folders_created: Vec::new(),
        dest_dir,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};
    use ts_formats::pal::{Rgb, WESTWOOD_PALETTE_SIZE};

    fn create_temp_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("relógio do sistema")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("tibsun_editor_pal_{prefix}_{unique}"));
        fs::create_dir_all(&dir).expect("criar tempdir");
        dir
    }

    fn build_test_palette(accent: Rgb) -> Palette {
        let mut palette = Palette::default();
        palette.colors[1] = accent;
        palette
    }

    #[test]
    fn sanitize_folder_name_replaces_invalid_chars_trims_and_falls_back() {
        assert_eq!(
            sanitize_folder_name("Steam: Tiberian Sun / Firestorm"),
            "Steam_ Tiberian Sun _ Firestorm"
        );
        assert_eq!(
            sanitize_folder_name(r#"  <Mod*Name?>|\"...  "#),
            "_Mod_Name_____"
        );
        assert_eq!(sanitize_folder_name("   ...  "), "Tiberian Sun");
        assert_eq!(sanitize_folder_name(""), "Tiberian Sun");
    }

    #[test]
    fn ensure_pal_filename_extracts_basename_and_appends_extension() {
        assert_eq!(ensure_pal_filename("unittem.pal"), "unittem.pal");
        assert_eq!(ensure_pal_filename("UNITTEM.PAL"), "UNITTEM.PAL");
        assert_eq!(ensure_pal_filename("cameo"), "cameo.pal");
        assert_eq!(ensure_pal_filename("subdir/isotem"), "isotem.pal");
        assert_eq!(ensure_pal_filename(""), "palette.pal");
    }

    #[test]
    fn export_palettes_to_dir_writes_valid_westwood_files() {
        let output_dir = create_temp_dir("single_dir");
        let palette_a = build_test_palette(Rgb::new(255, 0, 0));
        let palette_b = build_test_palette(Rgb::new(0, 255, 0));

        let entries = vec![
            ("unittem.pal".to_string(), &palette_a),
            ("cameo".to_string(), &palette_b),
        ];

        let count = export_palettes_to_dir(&entries, &output_dir).expect("exportar em diretório único");
        assert_eq!(count, 2);

        let file_a = output_dir.join("unittem.pal");
        let file_b = output_dir.join("cameo.pal");
        assert!(file_a.is_file());
        assert!(file_b.is_file());
        assert_eq!(fs::read(&file_a).expect("ler unittem.pal").len(), WESTWOOD_PALETTE_SIZE);
        assert_eq!(
            Palette::from_file(&file_a).expect("decodificar unittem.pal").colors[1],
            Rgb::new(255, 0, 0)
        );
        assert_eq!(
            Palette::from_file(&file_b).expect("decodificar cameo.pal").colors[1],
            Rgb::new(0, 255, 0)
        );

        let _ = fs::remove_dir_all(&output_dir);
    }

    #[test]
    fn export_palette_groups_creates_sanitized_unique_subfolders() {
        let dest_dir = create_temp_dir("multi_dir");
        let palette_a = build_test_palette(Rgb::new(255, 128, 0));
        let palette_b = build_test_palette(Rgb::new(0, 128, 255));

        let groups = vec![
            (
                "EA Games: Tiberian Sun".to_string(),
                vec![("unittem.pal".to_string(), &palette_a)],
            ),
            (
                "EA Games: Tiberian Sun".to_string(),
                vec![
                    ("isotem".to_string(), &palette_b),
                    ("cameo.pal".to_string(), &palette_a),
                ],
            ),
        ];

        let (total, folders) =
            export_palette_groups(&groups, &dest_dir).expect("exportar múltiplas subpastas");

        assert_eq!(total, 3);
        assert_eq!(
            folders,
            vec![
                "EA Games_ Tiberian Sun".to_string(),
                "EA Games_ Tiberian Sun (2)".to_string(),
            ]
        );
        assert!(dest_dir.join("EA Games_ Tiberian Sun").join("unittem.pal").is_file());
        assert!(dest_dir.join("EA Games_ Tiberian Sun (2)").join("isotem.pal").is_file());
        assert!(dest_dir.join("EA Games_ Tiberian Sun (2)").join("cameo.pal").is_file());

        let _ = fs::remove_dir_all(&dest_dir);
    }
}
