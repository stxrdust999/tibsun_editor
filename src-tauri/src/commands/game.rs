//! Comandos IPC Tauri para contexto da instalação do Tiberian Sun, VFS, auto-paleta e Go-to-Asset.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use ts_formats::mix::compute_ts_mix_id;
use ts_formats::shp::ShpFile;
use ts_formats::vxl::VxlFile;
use ts_mod_engine::game_detect::detect_tibsun_installations;
use ts_mod_engine::palette_selector::recommend_palette_name;
use ts_mod_engine::vfs::GameVfs;

use crate::commands::ini::{IniInfoDto, decode_ini_bytes, loaded_ini_to_dto};
use crate::commands::lock_state;
use crate::commands::pal::{PaletteDto, PaletteSummaryDto, loaded_palette_to_dto};
use crate::commands::shp::{ShpInfoDto, loaded_shp_to_dto};
use crate::commands::vxl::{
    VxlInfoDto, loaded_vxl_to_dto, try_load_companion_hva_from_mix_or_vfs,
};
use crate::state::{AppState, LoadedIni, LoadedPalette, LoadedShp, LoadedVxl};

/// Instalação de Tiberian Sun / Firestorm detectada automaticamente no sistema.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedGameInstallDto {
    pub path: String,
    pub label: String,
    pub has_firestorm: bool,
    pub mix_count: usize,
}

/// Estado atual do diretório do jogo, VFS indexado e paletas disponíveis na sessão.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStatusDto {
    pub game_dir: Option<String>,
    pub indexed_files_count: usize,
    pub palettes: Vec<PaletteSummaryDto>,
    pub mix_files: Vec<String>,
}

/// Constrói o `GameStatusDto` refletindo o estado atual do `AppState`.
fn build_game_status_dto(app_state: &AppState) -> GameStatusDto {
    let mut palettes: Vec<PaletteSummaryDto> = app_state
        .palettes
        .values()
        .map(|loaded| PaletteSummaryDto {
            pal_id: loaded.id,
            name: loaded.name.clone(),
        })
        .collect();
    palettes.sort_by_key(|item| item.pal_id);

    let indexed_files_count = app_state
        .game_vfs
        .as_ref()
        .map(|vfs| vfs.list_files().len())
        .unwrap_or(0);

    let mix_files = app_state
        .game_vfs
        .as_ref()
        .map(|vfs| vfs.mix_files().to_vec())
        .unwrap_or_default();

    GameStatusDto {
        game_dir: app_state
            .game_dir
            .as_ref()
            .map(|dir| dir.to_string_lossy().into_owned()),
        indexed_files_count,
        palettes,
        mix_files,
    }
}

/// Garante que o nome do asset tenha uma extensão (anexando `default_ext` quando ausente).
fn normalize_asset_filename(asset_name: &str, default_ext: &str) -> Result<String, String> {
    let trimmed = asset_name.trim();
    if trimmed.is_empty() {
        return Err("nome de asset vazio".to_string());
    }

    let has_extension = Path::new(trimmed)
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|ext| !ext.is_empty());

    if has_extension {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("{trimmed}.{default_ext}"))
    }
}

/// Lê os bytes de um asset procurando primeiro no `GameVfs` e, como fallback, nos MIXes abertos no Explorer.
pub(crate) fn read_asset_from_vfs_or_open_mixes(
    app_state: &mut AppState,
    resolved_name: &str,
) -> Result<(String, Vec<u8>), String> {
    if let Some(vfs) = app_state.game_vfs.as_ref()
        && let Ok(bytes) = vfs.read_asset(resolved_name) {
            return Ok((resolved_name.to_string(), bytes));
        }

    let target_crc = compute_ts_mix_id(resolved_name);
    let mut open_mix_ids: Vec<u64> = app_state.mix_archives.keys().copied().collect();
    open_mix_ids.sort_unstable();

    for mix_id in open_mix_ids {
        let Some(mix) = app_state.mix_archives.get_mut(&mix_id) else {
            continue;
        };

        let matched_entry = mix
            .archive
            .entries()
            .iter()
            .find(|entry| {
                entry
                    .name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(resolved_name))
            })
            .or_else(|| mix.archive.find_entry_by_id(target_crc))
            .map(|entry| (entry.id, entry.name.clone()));

        if let Some((entry_id, matched_name)) = matched_entry {
            let bytes = mix.archive.read_entry_by_id(entry_id).map_err(|error| {
                format!("falha ao ler asset '{resolved_name}' no MIX aberto: {error}")
            })?;
            let display_name = matched_name.unwrap_or_else(|| resolved_name.to_string());
            return Ok((display_name, bytes));
        }
    }

    Err(format!(
        "asset '{resolved_name}' não encontrado no diretório do jogo nem nos arquivos MIX abertos"
    ))
}

/// Detecta automaticamente instalações de Tiberian Sun / Firestorm no sistema operacional.
#[tauri::command]
pub fn game_detect_installs() -> Result<Vec<DetectedGameInstallDto>, String> {
    let installs = detect_tibsun_installations();
    Ok(installs
        .into_iter()
        .map(|install| DetectedGameInstallDto {
            path: install.path.to_string_lossy().into_owned(),
            label: install.label,
            has_firestorm: install.has_firestorm,
            mix_count: install.mix_count,
        })
        .collect())
}

/// Define a pasta da instalação do jogo, indexa o VFS em camadas e registra todas as paletas `.pal` descobertas.
#[tauri::command]
pub fn game_set_directory(
    path: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<GameStatusDto, String> {
    let dir_path = PathBuf::from(&path);
    let vfs = GameVfs::from_game_dir(&dir_path, None)?;

    let mut app_state = lock_state(&state)?;

    for indexed_palette in vfs.palettes() {
        let existing_id = app_state
            .palettes
            .iter()
            .find(|(_, loaded)| loaded.name.eq_ignore_ascii_case(&indexed_palette.name))
            .map(|(id, _)| *id);

        if let Some(pal_id) = existing_id {
            if let Some(loaded) = app_state.palettes.get_mut(&pal_id) {
                loaded.palette = indexed_palette.palette.clone();
            }
        } else {
            let pal_id = app_state.allocate_id();
            app_state.palettes.insert(
                pal_id,
                LoadedPalette {
                    id: pal_id,
                    name: indexed_palette.name.clone(),
                    palette: indexed_palette.palette.clone(),
                },
            );
        }
    }

    app_state.game_dir = Some(dir_path);
    app_state.game_vfs = Some(vfs);

    Ok(build_game_status_dto(&app_state))
}

/// Retorna o estado atual do diretório do jogo, contagem de arquivos indexados e paletas registradas.
#[tauri::command]
pub fn game_get_status(state: State<'_, Mutex<AppState>>) -> Result<GameStatusDto, String> {
    let app_state = lock_state(&state)?;
    Ok(build_game_status_dto(&app_state))
}

/// Seleciona automaticamente a paleta recomendada já carregada na sessão para o sprite/asset informado.
#[tauri::command]
pub fn pal_auto_select(
    filename: String,
    width: u16,
    height: u16,
    state: State<'_, Mutex<AppState>>,
) -> Result<Option<PaletteDto>, String> {
    let app_state = lock_state(&state)?;
    let recommended_name = app_state
        .game_vfs
        .as_ref()
        .map(|vfs| vfs.recommend_palette_name(&filename, width, height))
        .unwrap_or_else(|| recommend_palette_name(&filename, width, height));

    let found = app_state.palettes.values().find(|loaded| {
        loaded.name.eq_ignore_ascii_case(recommended_name)
            || Path::new(&loaded.name)
                .file_name()
                .and_then(|value| value.to_str())
                .is_some_and(|basename| basename.eq_ignore_ascii_case(recommended_name))
    });

    Ok(found.map(loaded_palette_to_dto))
}

/// Abre um sprite `.shp` pelo nome de asset resolvendo-o via VFS do jogo ou MIXes abertos na sessão.
#[tauri::command]
pub fn vfs_open_asset_as_shp(
    asset_name: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<ShpInfoDto, String> {
    let resolved_name = normalize_asset_filename(&asset_name, "shp")?;
    let mut app_state = lock_state(&state)?;

    let (display_name, raw_bytes) = read_asset_from_vfs_or_open_mixes(&mut app_state, &resolved_name)?;
    let shp = ShpFile::from_bytes(&raw_bytes)
        .map_err(|error| format!("falha ao decodificar SHP '{display_name}': {error}"))?;

    let shp_id = app_state.allocate_id();
    let loaded = LoadedShp {
        id: shp_id,
        name: display_name,
        path: None,
        shp,
        dirty: false,
    };
    let dto = loaded_shp_to_dto(&loaded);
    app_state.shp_documents.insert(shp_id, loaded);
    Ok(dto)
}

/// Abre um arquivo `.ini` pelo nome de asset resolvendo-o via VFS do jogo ou MIXes abertos na sessão.
#[tauri::command]
pub fn vfs_open_asset_as_ini(
    asset_name: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<IniInfoDto, String> {
    let resolved_name = normalize_asset_filename(&asset_name, "ini")?;
    let mut app_state = lock_state(&state)?;

    let (display_name, raw_bytes) = read_asset_from_vfs_or_open_mixes(&mut app_state, &resolved_name)?;
    let content = decode_ini_bytes(raw_bytes);

    let ini_id = app_state.allocate_id();
    let loaded = LoadedIni {
        id: ini_id,
        name: display_name,
        path: None,
        content,
        dirty: false,
    };
    let dto = loaded_ini_to_dto(&loaded);
    app_state.ini_documents.insert(ini_id, loaded);
    Ok(dto)
}

/// Abre um modelo voxel `.vxl` (e seu `.hva` companheiro, se existir) via VFS do jogo ou MIXes abertos.
#[tauri::command]
pub fn vfs_open_asset_as_vxl(
    asset_name: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<VxlInfoDto, String> {
    let resolved_name = normalize_asset_filename(&asset_name, "vxl")?;
    let mut app_state = lock_state(&state)?;

    let (display_name, raw_bytes) =
        read_asset_from_vfs_or_open_mixes(&mut app_state, &resolved_name)?;
    let vxl = VxlFile::from_bytes(&raw_bytes)
        .map_err(|error| format!("falha ao decodificar VXL '{display_name}': {error}"))?;
    let hva = try_load_companion_hva_from_mix_or_vfs(&mut app_state, None, &display_name);

    let vxl_id = app_state.allocate_id();
    let loaded = LoadedVxl {
        id: vxl_id,
        name: display_name,
        path: None,
        vxl,
        hva,
        dirty: false,
    };
    let dto = loaded_vxl_to_dto(&loaded);
    app_state.vxl_documents.insert(vxl_id, loaded);
    Ok(dto)
}
