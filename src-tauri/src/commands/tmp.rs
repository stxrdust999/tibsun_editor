//! Comandos IPC Tauri para inspeção e renderização binária de terreno isométrico TMP (48×24).

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use tauri::ipc::Response;
use ts_formats::tmp::TmpFile;

use crate::commands::{file_name_from_path, lock_state};
use crate::state::{AppState, LoadedTmp};

/// Metadados de um sub-tile isométrico individual contido em um arquivo TMP.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TmpTileMetaDto {
    pub index: usize,
    pub x: i32,
    pub y: i32,
    pub height: i8,
    pub terrain_type: i8,
    pub ramp_type: i8,
    pub radar_left: [u8; 3],
    pub radar_right: [u8; 3],
    pub has_extra: bool,
    pub has_z: bool,
    pub has_damaged: bool,
}

/// Metadados completos de um documento TMP isométrico aberto na sessão.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TmpInfoDto {
    pub tmp_id: u64,
    pub name: String,
    pub path: Option<String>,
    pub blocks_x: u32,
    pub blocks_y: u32,
    pub tile_width: u32,
    pub tile_height: u32,
    pub tile_count: usize,
    pub tiles: Vec<TmpTileMetaDto>,
}

/// Constrói `TmpInfoDto` a partir de um `LoadedTmp` registrado no estado global.
pub(crate) fn loaded_tmp_to_dto(loaded: &LoadedTmp) -> TmpInfoDto {
    let tiles: Vec<TmpTileMetaDto> = loaded
        .tmp
        .tiles
        .iter()
        .flatten()
        .map(|tile| TmpTileMetaDto {
            index: tile.index,
            x: tile.x,
            y: tile.y,
            height: tile.height,
            terrain_type: tile.terrain_type,
            ramp_type: tile.ramp_type,
            radar_left: tile.radar_left,
            radar_right: tile.radar_right,
            has_extra: tile.has_extra,
            has_z: tile.has_z,
            has_damaged: tile.has_damaged,
        })
        .collect();

    TmpInfoDto {
        tmp_id: loaded.id,
        name: loaded.name.clone(),
        path: loaded
            .path
            .as_ref()
            .map(|value| value.to_string_lossy().into_owned()),
        blocks_x: loaded.tmp.blocks_x,
        blocks_y: loaded.tmp.blocks_y,
        tile_width: loaded.tmp.tile_width,
        tile_height: loaded.tmp.tile_height,
        tile_count: tiles.len(),
        tiles,
    }
}

/// Abre um arquivo `.tmp` isométrico a partir do disco e registra o documento na sessão.
#[tauri::command]
pub fn tmp_open_file(path: String, state: State<'_, Mutex<AppState>>) -> Result<TmpInfoDto, String> {
    let file_path = PathBuf::from(&path);
    let raw_bytes = fs::read(&file_path)
        .map_err(|error| format!("falha ao ler arquivo TMP '{path}': {error}"))?;
    let tmp = TmpFile::from_bytes(&raw_bytes)
        .map_err(|error| format!("falha ao decodificar arquivo TMP '{path}': {error}"))?;
    let name = file_name_from_path(&file_path);

    let mut app_state = lock_state(&state)?;
    let tmp_id = app_state.allocate_id();
    let loaded = LoadedTmp {
        id: tmp_id,
        name,
        path: Some(file_path),
        tmp,
    };
    let dto = loaded_tmp_to_dto(&loaded);
    app_state.tmp_documents.insert(tmp_id, loaded);
    Ok(dto)
}

/// Abre um arquivo `.tmp` diretamente de uma entrada contida em um arquivo MIX aberto.
#[tauri::command]
pub fn tmp_open_from_mix(
    mix_id: u64,
    entry_id: u32,
    state: State<'_, Mutex<AppState>>,
) -> Result<TmpInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    let (entry_name, raw_bytes) = {
        let mix = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let name = mix
            .archive
            .find_entry_by_id(entry_id)
            .and_then(|entry| entry.name.clone())
            .unwrap_or_else(|| format!("0x{entry_id:08X}.tmp"));
        let bytes = mix
            .archive
            .read_entry_by_id(entry_id)
            .map_err(|error| format!("falha ao ler TMP '{name}' do MIX: {error}"))?;
        (name, bytes)
    };

    let tmp = TmpFile::from_bytes(&raw_bytes)
        .map_err(|error| format!("falha ao decodificar TMP '{entry_name}': {error}"))?;

    let tmp_id = app_state.allocate_id();
    let loaded = LoadedTmp {
        id: tmp_id,
        name: entry_name,
        path: None,
        tmp,
    };
    let dto = loaded_tmp_to_dto(&loaded);
    app_state.tmp_documents.insert(tmp_id, loaded);
    Ok(dto)
}

/// Fecha e libera da memória um documento TMP previamente aberto.
#[tauri::command]
pub fn tmp_close(tmp_id: u64, state: State<'_, Mutex<AppState>>) -> Result<(), String> {
    let mut app_state = lock_state(&state)?;
    app_state
        .tmp_documents
        .remove(&tmp_id)
        .ok_or_else(|| format!("documento TMP {tmp_id} não encontrado na sessão"))?;
    Ok(())
}

/// Renderiza o composto isométrico completo do TMP via IPC binário (`[u16_le width, u16_le height]` + RGBA cru).
#[tauri::command]
pub fn tmp_render(
    tmp_id: u64,
    pal_id: u64,
    include_extra: bool,
    show_z: bool,
    state: State<'_, Mutex<AppState>>,
) -> Result<Response, String> {
    let app_state = lock_state(&state)?;
    let palette = &app_state
        .palettes
        .get(&pal_id)
        .ok_or_else(|| format!("paleta {pal_id} não encontrada na sessão"))?
        .palette;
    let doc = app_state
        .tmp_documents
        .get(&tmp_id)
        .ok_or_else(|| format!("documento TMP {tmp_id} não encontrado na sessão"))?;

    let (width, height, rgba) = doc.tmp.render_rgba(palette, include_extra, show_z);
    let width_u16 = u16::try_from(width)
        .map_err(|_| format!("largura renderizada do TMP ({width}) excede limite de u16"))?;
    let height_u16 = u16::try_from(height)
        .map_err(|_| format!("altura renderizada do TMP ({height}) excede limite de u16"))?;

    let mut payload = Vec::with_capacity(4 + rgba.len());
    payload.extend_from_slice(&width_u16.to_le_bytes());
    payload.extend_from_slice(&height_u16.to_le_bytes());
    payload.extend_from_slice(&rgba);
    Ok(Response::new(payload))
}
