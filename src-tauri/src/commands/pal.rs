//! Comandos IPC Tauri para listagem e carregamento de paletas Westwood (`.pal`) e JASC-PAL.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use ts_formats::pal::Palette;

use crate::commands::{file_name_from_path, lock_state};
use crate::state::{AppState, LoadedPalette};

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
