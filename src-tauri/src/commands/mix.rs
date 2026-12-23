//! Comandos IPC Tauri para abertura, navegação, extração e empacotamento de arquivos MIX.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use tauri::ipc::Response;
use ts_formats::mix::{MixArchive, MixBuilder, MixEntry};

use crate::commands::{file_name_from_path, lock_state};
use crate::state::{AppState, LoadedMix, MixSource};

/// Metadados de uma entrada contida em um arquivo MIX enviados ao frontend.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MixEntryDto {
    pub id: u32,
    pub id_hex: String,
    pub name: Option<String>,
    pub offset: u32,
    pub size: u32,
    pub kind: String,
}

/// Resumo e índice completo de um arquivo MIX aberto na sessão.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MixInfoDto {
    pub mix_id: u64,
    pub name: String,
    pub path: Option<String>,
    pub is_encrypted: bool,
    pub has_checksum: bool,
    pub entries: Vec<MixEntryDto>,
}

/// Limite máximo de tamanho (4 MiB) para inspecionar conteúdo de entradas sem nome no MIX.
const MAX_SNIFF_ENTRY_SIZE: u32 = 4 * 1024 * 1024;

/// Infere o tipo lógico de uma entrada MIX a partir da extensão do nome resolvido.
fn infer_entry_kind(name: Option<&str>) -> String {
    let extension = name
        .and_then(|value| Path::new(value).extension())
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase);

    match extension.as_deref() {
        Some("shp") => "shp",
        Some("pal") => "pal",
        Some("ini") => "ini",
        Some("mix") => "mix",
        Some("vxl") => "vxl",
        Some("hva") => "hva",
        Some("tmp" | "tem" | "sno" | "urb") => "tmp",
        _ => "other",
    }
    .to_string()
}

/// Detecta o tipo lógico de uma entrada sem nome inspecionando a assinatura binária dos primeiros bytes.
fn sniff_entry_kind(bytes: &[u8], entry_size: u32) -> &'static str {
    if bytes.is_empty() {
        return "other";
    }

    // VXL: cabeçalho ASCII "Voxel Animation".
    if bytes.starts_with(b"Voxel Animation") {
        return "vxl";
    }

    // PAL Westwood 6-bit: exatamente 768 bytes com todos os canais em 0..=63.
    if entry_size == 768 && bytes.len() == 768 && bytes.iter().all(|&byte| byte <= 63) {
        return "pal";
    }

    // SHP Tiberian Sun: zero == 0, width/height em 1..=2048, frame_count > 0 e tabela de headers válida.
    if bytes.len() >= 8 {
        let reserved_zero = u16::from_le_bytes([bytes[0], bytes[1]]);
        let width = u16::from_le_bytes([bytes[2], bytes[3]]);
        let height = u16::from_le_bytes([bytes[4], bytes[5]]);
        let frame_count = u16::from_le_bytes([bytes[6], bytes[7]]);
        let header_table_end = 8usize + (frame_count as usize) * 24;
        if reserved_zero == 0
            && (1..=2048).contains(&width)
            && (1..=2048).contains(&height)
            && frame_count > 0
            && header_table_end <= bytes.len()
        {
            let first_compression = bytes[8 + 8];
            let first_offset =
                u32::from_le_bytes([bytes[8 + 20], bytes[8 + 21], bytes[8 + 22], bytes[8 + 23]])
                    as usize;
            if matches!(first_compression, 0..=3)
                && (first_offset == 0 || first_offset < bytes.len())
            {
                return "shp";
            }
        }
    }

    // TMP Tiberian Sun: header com dimensões de tile isométrico cx == 48 e cy == 24.
    if bytes.len() >= 16 {
        let tiles_x = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        let tiles_y = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
        let block_width = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
        let block_height = u32::from_le_bytes([bytes[12], bytes[13], bytes[14], bytes[15]]);
        if (1..=64).contains(&tiles_x)
            && (1..=64).contains(&tiles_y)
            && block_width == 48
            && block_height == 24
        {
            return "tmp";
        }
    }

    // INI: texto ASCII imprimível contendo seções '[' e atribuições '='.
    let sample_len = bytes.len().min(1024);
    let sample = &bytes[..sample_len];
    let is_printable_ascii = sample
        .iter()
        .all(|&byte| (0x20..=0x7E).contains(&byte) || matches!(byte, b'\r' | b'\n' | b'\t'));
    if is_printable_ascii && sample.contains(&b'[') && sample.contains(&b'=') {
        return "ini";
    }

    "other"
}

/// Converte uma `MixEntry` de `ts-formats` para o DTO camelCase de IPC com tipo já resolvido.
fn entry_to_dto(entry: &MixEntry, kind: String) -> MixEntryDto {
    MixEntryDto {
        id: entry.id,
        id_hex: format!("0x{:08X}", entry.id),
        name: entry.name.clone(),
        offset: entry.offset,
        size: entry.size,
        kind,
    }
}

/// Constrói o `MixInfoDto` a partir de um `LoadedMix`, aplicando sniffing binário para entradas sem nome.
fn loaded_mix_to_dto(loaded: &mut LoadedMix) -> MixInfoDto {
    let raw_entries: Vec<MixEntry> = loaded.archive.entries().to_vec();
    let mut entries = Vec::with_capacity(raw_entries.len());

    for entry in &raw_entries {
        let kind = if entry.name.is_some() {
            infer_entry_kind(entry.name.as_deref())
        } else if entry.size > 0 && entry.size <= MAX_SNIFF_ENTRY_SIZE {
            match loaded.archive.read_entry_by_id(entry.id) {
                Ok(bytes) => sniff_entry_kind(&bytes, entry.size).to_string(),
                Err(_) => "other".to_string(),
            }
        } else {
            "other".to_string()
        };

        entries.push(entry_to_dto(entry, kind));
    }

    MixInfoDto {
        mix_id: loaded.id,
        name: loaded.name.clone(),
        path: loaded
            .path
            .as_ref()
            .map(|value| value.to_string_lossy().into_owned()),
        is_encrypted: loaded.archive.is_encrypted(),
        has_checksum: loaded.archive.has_checksum(),
        entries,
    }
}

/// Abre um arquivo `.mix` do disco e registra sua instância no estado global.
#[tauri::command]
pub fn mix_open(path: String, state: State<'_, Mutex<AppState>>) -> Result<MixInfoDto, String> {
    let file_path = PathBuf::from(&path);
    let file = File::open(&file_path)
        .map_err(|error| format!("falha ao abrir arquivo MIX '{path}': {error}"))?;
    let archive = MixArchive::open(file)
        .map_err(|error| format!("falha ao decodificar arquivo MIX '{path}': {error}"))?;

    let name = file_name_from_path(&file_path);
    let mut app_state = lock_state(&state)?;
    let mix_id = app_state.allocate_id();
    let mut loaded = LoadedMix {
        id: mix_id,
        name,
        path: Some(file_path),
        archive: MixSource::File(archive),
    };
    let dto = loaded_mix_to_dto(&mut loaded);
    app_state.mix_archives.insert(mix_id, loaded);
    Ok(dto)
}

/// Abre um arquivo `.mix` aninhado contido em outro MIX já carregado na sessão.
#[tauri::command]
pub fn mix_open_nested(
    mix_id: u64,
    entry_id: u32,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    let (nested_name, nested_archive) = {
        let parent = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;

        let entry_name = parent
            .archive
            .find_entry_by_id(entry_id)
            .and_then(|entry| entry.name.clone())
            .unwrap_or_else(|| format!("0x{entry_id:08X}.mix"));

        let archive = parent
            .archive
            .open_nested_mix_by_id(entry_id)
            .map_err(|error| format!("falha ao abrir MIX aninhado '{entry_name}': {error}"))?;

        (entry_name, archive)
    };

    let nested_id = app_state.allocate_id();
    let mut loaded = LoadedMix {
        id: nested_id,
        name: nested_name,
        path: None,
        archive: MixSource::Memory(nested_archive),
    };
    let dto = loaded_mix_to_dto(&mut loaded);
    app_state.mix_archives.insert(nested_id, loaded);
    Ok(dto)
}

/// Fecha e libera da memória um arquivo MIX previamente aberto.
#[tauri::command]
pub fn mix_close(mix_id: u64, state: State<'_, Mutex<AppState>>) -> Result<(), String> {
    let mut app_state = lock_state(&state)?;
    app_state
        .mix_archives
        .remove(&mix_id)
        .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
    Ok(())
}

/// Extrai os bytes de uma entrada específica de um MIX para um caminho de destino em disco.
#[tauri::command]
pub fn mix_extract_entry(
    mix_id: u64,
    entry_id: u32,
    dest_path: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<(), String> {
    let bytes = {
        let mut app_state = lock_state(&state)?;
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        loaded
            .archive
            .read_entry_by_id(entry_id)
            .map_err(|error| format!("falha ao ler entrada 0x{entry_id:08X}: {error}"))?
    };

    let destination = PathBuf::from(&dest_path);
    if let Some(parent_dir) = destination.parent() {
        if !parent_dir.as_os_str().is_empty() {
            fs::create_dir_all(parent_dir).map_err(|error| {
                format!(
                    "falha ao criar diretório '{}': {error}",
                    parent_dir.display()
                )
            })?;
        }
    }

    fs::write(&destination, bytes)
        .map_err(|error| format!("falha ao gravar arquivo extraído '{dest_path}': {error}"))
}

/// Extrai todas as entradas de um MIX aberto para o diretório informado e retorna a contagem extraída.
#[tauri::command]
pub fn mix_extract_all(
    mix_id: u64,
    dest_dir: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<usize, String> {
    let output_root = PathBuf::from(&dest_dir);
    fs::create_dir_all(&output_root)
        .map_err(|error| format!("falha ao criar diretório de saída '{dest_dir}': {error}"))?;

    let mut app_state = lock_state(&state)?;
    let loaded = app_state
        .mix_archives
        .get_mut(&mix_id)
        .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;

    let entry_targets: Vec<(u32, String)> = loaded
        .archive
        .entries()
        .iter()
        .map(|entry| {
            let safe_name = entry
                .name
                .as_deref()
                .and_then(|name| Path::new(name).file_name())
                .and_then(|value| value.to_str())
                .map(ToString::to_string)
                .unwrap_or_else(|| format!("{:08X}.bin", entry.id));
            (entry.id, safe_name)
        })
        .collect();

    let mut extracted_count = 0usize;
    for (entry_id, filename) in entry_targets {
        let bytes = loaded
            .archive
            .read_entry_by_id(entry_id)
            .map_err(|error| format!("falha ao ler entrada 0x{entry_id:08X}: {error}"))?;
        let target_path = output_root.join(&filename);
        fs::write(&target_path, bytes).map_err(|error| {
            format!(
                "falha ao gravar '{}': {error}",
                target_path.display()
            )
        })?;
        extracted_count += 1;
    }

    Ok(extracted_count)
}

/// Empacota todos os arquivos regulares de `input_dir` em um novo arquivo `.mix` em `output_path`.
#[tauri::command]
pub fn mix_pack(
    input_dir: String,
    output_path: String,
    include_lmd: bool,
    include_checksum: bool,
) -> Result<usize, String> {
    let source_dir = PathBuf::from(&input_dir);
    let read_dir = fs::read_dir(&source_dir)
        .map_err(|error| format!("falha ao ler diretório '{input_dir}': {error}"))?;

    let mut files: Vec<(String, PathBuf)> = Vec::new();
    for entry_result in read_dir {
        let dir_entry = entry_result
            .map_err(|error| format!("falha ao iterar diretório '{input_dir}': {error}"))?;
        let path = dir_entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(filename) = path.file_name().and_then(|value| value.to_str()) else {
            continue;
        };
        files.push((filename.to_string(), path));
    }

    files.sort_by(|left, right| left.0.to_ascii_lowercase().cmp(&right.0.to_ascii_lowercase()));

    let mut builder = MixBuilder::new()
        .with_lmd(include_lmd)
        .with_checksum(include_checksum);

    for (filename, path) in &files {
        let bytes = fs::read(path)
            .map_err(|error| format!("falha ao ler arquivo '{}': {error}", path.display()))?;
        builder.add_file(filename.clone(), bytes);
    }

    let destination = PathBuf::from(&output_path);
    if let Some(parent_dir) = destination.parent() {
        if !parent_dir.as_os_str().is_empty() {
            fs::create_dir_all(parent_dir).map_err(|error| {
                format!(
                    "falha ao criar diretório '{}': {error}",
                    parent_dir.display()
                )
            })?;
        }
    }

    let mut output_file = File::create(&destination)
        .map_err(|error| format!("falha ao criar arquivo MIX '{output_path}': {error}"))?;
    builder
        .write_to(&mut output_file)
        .map_err(|error| format!("falha ao gravar arquivo MIX '{output_path}': {error}"))?;

    Ok(files.len())
}

/// Retorna os bytes crus de uma entrada MIX via IPC binário sem serialização JSON.
#[tauri::command]
pub fn mix_read_entry_bytes(
    mix_id: u64,
    entry_id: u32,
    state: State<'_, Mutex<AppState>>,
) -> Result<Response, String> {
    let mut app_state = lock_state(&state)?;
    let loaded = app_state
        .mix_archives
        .get_mut(&mix_id)
        .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
    let bytes = loaded
        .archive
        .read_entry_by_id(entry_id)
        .map_err(|error| format!("falha ao ler entrada 0x{entry_id:08X}: {error}"))?;
    Ok(Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::sniff_entry_kind;

    #[test]
    fn sniffs_vxl_pal_shp_tmp_ini_and_other() {
        assert_eq!(sniff_entry_kind(b"Voxel Animation\0extra", 21), "vxl");

        let pal_bytes = vec![63u8; 768];
        assert_eq!(sniff_entry_kind(&pal_bytes, 768), "pal");

        // Header SHP TS: zero=0, width=60, height=48, frames=1 + 24 bytes de frame header (comp=3, offset=0).
        let mut shp_bytes = vec![0u8; 32];
        shp_bytes[2..4].copy_from_slice(&60u16.to_le_bytes());
        shp_bytes[4..6].copy_from_slice(&48u16.to_le_bytes());
        shp_bytes[6..8].copy_from_slice(&1u16.to_le_bytes());
        shp_bytes[16] = 3;
        assert_eq!(sniff_entry_kind(&shp_bytes, shp_bytes.len() as u32), "shp");

        // Header TMP TS: tiles_x=1, tiles_y=1, cx=48, cy=24.
        let mut tmp_bytes = Vec::new();
        tmp_bytes.extend_from_slice(&1u32.to_le_bytes());
        tmp_bytes.extend_from_slice(&1u32.to_le_bytes());
        tmp_bytes.extend_from_slice(&48u32.to_le_bytes());
        tmp_bytes.extend_from_slice(&24u32.to_le_bytes());
        assert_eq!(sniff_entry_kind(&tmp_bytes, tmp_bytes.len() as u32), "tmp");

        let ini_bytes = b"[General]\nName=TibSun\n";
        assert_eq!(sniff_entry_kind(ini_bytes, ini_bytes.len() as u32), "ini");

        assert_eq!(sniff_entry_kind(&[0xFF, 0x00, 0xAB, 0xCD], 4), "other");
    }
}
