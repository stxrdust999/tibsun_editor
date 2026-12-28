//! Comandos IPC Tauri para abertura, navegação, extração e empacotamento de arquivos MIX.

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::Response;
use ts_formats::mix::{LMD_FILENAME, MixArchive, MixBuilder, MixEntry, compute_ts_mix_id};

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

/// Origem dos bytes usados para substituir o conteúdo de uma entrada existente em um MIX.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ReplaceMixEntrySourceDto {
    File {
        path: String,
    },
    #[serde(rename_all = "camelCase")]
    MixEntry {
        source_mix_id: u64,
        source_entry_id: u32,
    },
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
        parent_source: None,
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
        parent_source: Some((mix_id, entry_id)),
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
    if let Some(parent_dir) = destination.parent()
        && !parent_dir.as_os_str().is_empty() {
            fs::create_dir_all(parent_dir).map_err(|error| {
                format!(
                    "falha ao criar diretório '{}': {error}",
                    parent_dir.display()
                )
            })?;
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

    files.sort_by_key(|left| left.0.to_ascii_lowercase());

    let mut builder = MixBuilder::new()
        .with_lmd(include_lmd)
        .with_checksum(include_checksum);

    for (filename, path) in &files {
        let bytes = fs::read(path)
            .map_err(|error| format!("falha ao ler arquivo '{}': {error}", path.display()))?;
        builder.add_file(filename.clone(), bytes);
    }

    let destination = PathBuf::from(&output_path);
    if let Some(parent_dir) = destination.parent()
        && !parent_dir.as_os_str().is_empty() {
            fs::create_dir_all(parent_dir).map_err(|error| {
                format!(
                    "falha ao criar diretório '{}': {error}",
                    parent_dir.display()
                )
            })?;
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

/// Constrói o caminho temporário sibling (`<mix>.tmp_write`) no mesmo diretório do arquivo MIX.
fn build_temp_mix_path(mix_path: &Path) -> PathBuf {
    let mut os_path = mix_path.as_os_str().to_os_string();
    os_path.push(".tmp_write");
    PathBuf::from(os_path)
}

/// Insere ou substitui arquivos do disco dentro de um MIX aberto em disco de forma atômica.
fn insert_files_into_loaded_mix(
    app_state: &mut AppState,
    mix_id: u64,
    file_paths: &[String],
) -> Result<MixInfoDto, String> {
    let (mix_path, mix_name, has_checksum) = {
        let loaded = app_state
            .mix_archives
            .get(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let path = loaded.path.clone().ok_or_else(|| {
            "não é possível inserir arquivos diretamente em um MIX aninhado em memória; extraia-o para o disco antes de editar"
                .to_string()
        })?;
        (path, loaded.name.clone(), loaded.archive.has_checksum())
    };

    if file_paths.is_empty() {
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        return Ok(loaded_mix_to_dto(loaded));
    }

    // Lê e valida todos os arquivos de entrada antes de modificar o MIX em disco ou no estado.
    let mut incoming_files: Vec<(String, Vec<u8>)> = Vec::with_capacity(file_paths.len());
    for raw_path in file_paths {
        let source_path = PathBuf::from(raw_path);
        if !source_path.is_file() {
            return Err(format!(
                "o caminho '{raw_path}' não é um arquivo regular válido"
            ));
        }
        let filename = source_path
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or_else(|| format!("nome de arquivo inválido em '{raw_path}'"))?
            .to_string();
        let bytes = fs::read(&source_path)
            .map_err(|error| format!("falha ao ler arquivo '{raw_path}': {error}"))?;
        incoming_files.push((filename, bytes));
    }

    let lmd_id = compute_ts_mix_id(LMD_FILENAME);
    let mut builder = MixBuilder::new()
        .with_lmd(true)
        .with_checksum(has_checksum);

    {
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let existing_entries: Vec<(u32, Option<String>)> = loaded
            .archive
            .entries()
            .iter()
            .map(|entry| (entry.id, entry.name.clone()))
            .collect();

        for (entry_id, entry_name) in existing_entries {
            let is_lmd = entry_id == lmd_id
                || entry_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(LMD_FILENAME));
            if is_lmd {
                continue;
            }

            let bytes = loaded
                .archive
                .read_entry_by_id(entry_id)
                .map_err(|error| format!("falha ao ler entrada 0x{entry_id:08X}: {error}"))?;
            if let Some(name) = entry_name {
                builder.add_file(name, bytes);
            } else {
                builder.add_file_by_id(entry_id, bytes);
            }
        }
    }

    for (filename, bytes) in incoming_files {
        builder.add_file(filename, bytes);
    }

    let temp_path = build_temp_mix_path(&mix_path);
    {
        let mut temp_file = File::create(&temp_path).map_err(|error| {
            format!(
                "falha ao criar arquivo temporário '{}': {error}",
                temp_path.display()
            )
        })?;
        if let Err(error) = builder.write_to(&mut temp_file) {
            drop(temp_file);
            let _ = fs::remove_file(&temp_path);
            return Err(format!(
                "falha ao gravar arquivo MIX temporário '{}': {error}",
                temp_path.display()
            ));
        }
        let _ = temp_file.sync_all();
    }

    // No Windows, o handle aberto em MixSource::File impede substituir o arquivo; libera antes do rename.
    let removed_loaded = app_state.mix_archives.remove(&mix_id);
    drop(removed_loaded);

    let replace_result = fs::rename(&temp_path, &mix_path).or_else(|_| {
        if mix_path.exists() {
            fs::remove_file(&mix_path)?;
        }
        fs::rename(&temp_path, &mix_path)
    });

    if let Err(error) = replace_result {
        let _ = fs::remove_file(&temp_path);
        if let Ok(original_file) = File::open(&mix_path)
            && let Ok(original_archive) = MixArchive::open(original_file) {
                app_state.mix_archives.insert(
                    mix_id,
                    LoadedMix {
                        id: mix_id,
                        name: mix_name,
                        path: Some(mix_path.clone()),
                        parent_source: None,
                        archive: MixSource::File(original_archive),
                    },
                );
            }
        return Err(format!(
            "falha ao substituir arquivo MIX '{}': {error}",
            mix_path.display()
        ));
    }

    let reopened_file = File::open(&mix_path).map_err(|error| {
        format!(
            "falha ao reabrir arquivo MIX atualizado '{}': {error}",
            mix_path.display()
        )
    })?;
    let reopened_archive = MixArchive::open(reopened_file).map_err(|error| {
        format!(
            "falha ao decodificar arquivo MIX atualizado '{}': {error}",
            mix_path.display()
        )
    })?;

    let mut updated_loaded = LoadedMix {
        id: mix_id,
        name: mix_name,
        path: Some(mix_path),
        parent_source: None,
        archive: MixSource::File(reopened_archive),
    };
    let dto = loaded_mix_to_dto(&mut updated_loaded);
    app_state.mix_archives.insert(mix_id, updated_loaded);
    Ok(dto)
}

/// Extrai um subconjunto de entradas de um MIX aberto para `dest_dir` e retorna a contagem extraída.
fn extract_entries_from_loaded_mix(
    app_state: &mut AppState,
    mix_id: u64,
    entry_ids: &[u32],
    dest_dir: &str,
) -> Result<usize, String> {
    let output_root = PathBuf::from(dest_dir);
    fs::create_dir_all(&output_root)
        .map_err(|error| format!("falha ao criar diretório de saída '{dest_dir}': {error}"))?;

    let loaded = app_state
        .mix_archives
        .get_mut(&mix_id)
        .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;

    let entry_targets: Vec<(u32, String)> = entry_ids
        .iter()
        .map(|&entry_id| {
            let safe_name = loaded
                .archive
                .find_entry_by_id(entry_id)
                .and_then(|entry| entry.name.as_deref())
                .and_then(|name| Path::new(name).file_name())
                .and_then(|value| value.to_str())
                .map(ToString::to_string)
                .unwrap_or_else(|| format!("{entry_id:08X}.bin"));
            (entry_id, safe_name)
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

/// Extrai um lote de entradas selecionadas de um MIX aberto para `dest_dir` e retorna a contagem extraída.
#[tauri::command]
pub fn mix_extract_entries(
    mix_id: u64,
    entry_ids: Vec<u32>,
    dest_dir: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<usize, String> {
    let mut app_state = lock_state(&state)?;
    extract_entries_from_loaded_mix(&mut app_state, mix_id, &entry_ids, &dest_dir)
}

/// Remove em lote entradas de um MIX aberto em disco, regravando-o de forma atômica.
fn delete_entries_from_loaded_mix(
    app_state: &mut AppState,
    mix_id: u64,
    entry_ids: &[u32],
) -> Result<MixInfoDto, String> {
    let (mix_path, mix_name, has_checksum) = {
        let loaded = app_state
            .mix_archives
            .get(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let path = loaded.path.clone().ok_or_else(|| {
            "não é possível excluir entradas diretamente de um MIX aninhado em memória; extraia-o para o disco antes de editar"
                .to_string()
        })?;
        (path, loaded.name.clone(), loaded.archive.has_checksum())
    };

    if entry_ids.is_empty() {
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        return Ok(loaded_mix_to_dto(loaded));
    }

    let delete_set: HashSet<u32> = entry_ids.iter().copied().collect();
    let lmd_id = compute_ts_mix_id(LMD_FILENAME);
    let mut builder = MixBuilder::new()
        .with_lmd(true)
        .with_checksum(has_checksum);

    {
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let existing_entries: Vec<(u32, Option<String>)> = loaded
            .archive
            .entries()
            .iter()
            .map(|entry| (entry.id, entry.name.clone()))
            .collect();

        for (entry_id, entry_name) in existing_entries {
            let is_lmd = entry_id == lmd_id
                || entry_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(LMD_FILENAME));
            if is_lmd || delete_set.contains(&entry_id) {
                continue;
            }

            let bytes = loaded
                .archive
                .read_entry_by_id(entry_id)
                .map_err(|error| format!("falha ao ler entrada 0x{entry_id:08X}: {error}"))?;
            if let Some(name) = entry_name {
                builder.add_file(name, bytes);
            } else {
                builder.add_file_by_id(entry_id, bytes);
            }
        }
    }

    let temp_path = build_temp_mix_path(&mix_path);
    {
        let mut temp_file = File::create(&temp_path).map_err(|error| {
            format!(
                "falha ao criar arquivo temporário '{}': {error}",
                temp_path.display()
            )
        })?;
        if let Err(error) = builder.write_to(&mut temp_file) {
            drop(temp_file);
            let _ = fs::remove_file(&temp_path);
            return Err(format!(
                "falha ao gravar arquivo MIX temporário '{}': {error}",
                temp_path.display()
            ));
        }
        let _ = temp_file.sync_all();
    }

    // No Windows, o handle aberto em MixSource::File impede substituir o arquivo; libera antes do rename.
    let removed_loaded = app_state.mix_archives.remove(&mix_id);
    drop(removed_loaded);

    let replace_result = fs::rename(&temp_path, &mix_path).or_else(|_| {
        if mix_path.exists() {
            fs::remove_file(&mix_path)?;
        }
        fs::rename(&temp_path, &mix_path)
    });

    if let Err(error) = replace_result {
        let _ = fs::remove_file(&temp_path);
        if let Ok(original_file) = File::open(&mix_path)
            && let Ok(original_archive) = MixArchive::open(original_file) {
                app_state.mix_archives.insert(
                    mix_id,
                    LoadedMix {
                        id: mix_id,
                        name: mix_name,
                        path: Some(mix_path.clone()),
                        parent_source: None,
                        archive: MixSource::File(original_archive),
                    },
                );
            }
        return Err(format!(
            "falha ao substituir arquivo MIX '{}': {error}",
            mix_path.display()
        ));
    }

    let reopened_file = File::open(&mix_path).map_err(|error| {
        format!(
            "falha ao reabrir arquivo MIX atualizado '{}': {error}",
            mix_path.display()
        )
    })?;
    let reopened_archive = MixArchive::open(reopened_file).map_err(|error| {
        format!(
            "falha ao decodificar arquivo MIX atualizado '{}': {error}",
            mix_path.display()
        )
    })?;

    let mut updated_loaded = LoadedMix {
        id: mix_id,
        name: mix_name,
        path: Some(mix_path),
        parent_source: None,
        archive: MixSource::File(reopened_archive),
    };
    let dto = loaded_mix_to_dto(&mut updated_loaded);
    app_state.mix_archives.insert(mix_id, updated_loaded);
    Ok(dto)
}

/// Remove em lote entradas de um `.mix` aberto em disco, regravando-o de forma atômica.
#[tauri::command]
pub fn mix_delete_entries(
    mix_id: u64,
    entry_ids: Vec<u32>,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    delete_entries_from_loaded_mix(&mut app_state, mix_id, &entry_ids)
}

/// Insere ou substitui arquivos do disco dentro de um `.mix` aberto, regravando-o de forma atômica.
#[tauri::command]
pub fn mix_insert_files(
    mix_id: u64,
    file_paths: Vec<String>,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    insert_files_into_loaded_mix(&mut app_state, mix_id, &file_paths)
}

/// Copia um lote de entradas de um MIX aberto para outro MIX aberto em disco, regravando o destino de forma atômica.
fn copy_entries_between_loaded_mixes(
    app_state: &mut AppState,
    source_mix_id: u64,
    entry_ids: &[u32],
    target_mix_id: u64,
) -> Result<MixInfoDto, String> {
    if source_mix_id == target_mix_id {
        return Err(
            "não é possível copiar entradas para o mesmo arquivo MIX de origem".to_string(),
        );
    }

    let (target_path, target_name, has_checksum) = {
        let target_loaded = app_state
            .mix_archives
            .get(&target_mix_id)
            .ok_or_else(|| format!("arquivo MIX {target_mix_id} não encontrado na sessão"))?;
        let path = target_loaded.path.clone().ok_or_else(|| {
            "não é possível copiar entradas diretamente para um MIX aninhado em memória; extraia-o para o disco antes de editar"
                .to_string()
        })?;
        (
            path,
            target_loaded.name.clone(),
            target_loaded.archive.has_checksum(),
        )
    };

    if entry_ids.is_empty() {
        let target_loaded = app_state
            .mix_archives
            .get_mut(&target_mix_id)
            .ok_or_else(|| format!("arquivo MIX {target_mix_id} não encontrado na sessão"))?;
        return Ok(loaded_mix_to_dto(target_loaded));
    }

    let lmd_id = compute_ts_mix_id(LMD_FILENAME);

    // Lê todas as entradas selecionadas do MIX de origem para memória antes de modificar o destino.
    let incoming_entries: Vec<(u32, Option<String>, Vec<u8>)> = {
        let source_loaded = app_state
            .mix_archives
            .get_mut(&source_mix_id)
            .ok_or_else(|| format!("arquivo MIX {source_mix_id} não encontrado na sessão"))?;

        let mut collected = Vec::with_capacity(entry_ids.len());
        let mut seen_ids = HashSet::with_capacity(entry_ids.len());

        for &entry_id in entry_ids {
            if !seen_ids.insert(entry_id) {
                continue;
            }

            let entry_name = source_loaded
                .archive
                .find_entry_by_id(entry_id)
                .and_then(|entry| entry.name.clone());

            let is_lmd = entry_id == lmd_id
                || entry_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(LMD_FILENAME));
            if is_lmd {
                continue;
            }

            let bytes = source_loaded
                .archive
                .read_entry_by_id(entry_id)
                .map_err(|error| format!("falha ao ler entrada 0x{entry_id:08X}: {error}"))?;
            collected.push((entry_id, entry_name, bytes));
        }

        collected
    };

    let mut builder = MixBuilder::new()
        .with_lmd(true)
        .with_checksum(has_checksum);

    {
        let target_loaded = app_state
            .mix_archives
            .get_mut(&target_mix_id)
            .ok_or_else(|| format!("arquivo MIX {target_mix_id} não encontrado na sessão"))?;
        let existing_entries: Vec<(u32, Option<String>)> = target_loaded
            .archive
            .entries()
            .iter()
            .map(|entry| (entry.id, entry.name.clone()))
            .collect();

        for (entry_id, entry_name) in existing_entries {
            let is_lmd = entry_id == lmd_id
                || entry_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(LMD_FILENAME));
            if is_lmd {
                continue;
            }

            let bytes = target_loaded
                .archive
                .read_entry_by_id(entry_id)
                .map_err(|error| format!("falha ao ler entrada 0x{entry_id:08X}: {error}"))?;
            if let Some(name) = entry_name {
                builder.add_file(name, bytes);
            } else {
                builder.add_file_by_id(entry_id, bytes);
            }
        }
    }

    for (entry_id, entry_name, bytes) in incoming_entries {
        if let Some(name) = entry_name {
            builder.add_file(name, bytes);
        } else {
            builder.add_file_by_id(entry_id, bytes);
        }
    }

    let temp_path = build_temp_mix_path(&target_path);
    {
        let mut temp_file = File::create(&temp_path).map_err(|error| {
            format!(
                "falha ao criar arquivo temporário '{}': {error}",
                temp_path.display()
            )
        })?;
        if let Err(error) = builder.write_to(&mut temp_file) {
            drop(temp_file);
            let _ = fs::remove_file(&temp_path);
            return Err(format!(
                "falha ao gravar arquivo MIX temporário '{}': {error}",
                temp_path.display()
            ));
        }
        let _ = temp_file.sync_all();
    }

    // No Windows, o handle aberto em MixSource::File impede substituir o arquivo; libera antes do rename.
    let removed_loaded = app_state.mix_archives.remove(&target_mix_id);
    drop(removed_loaded);

    let replace_result = fs::rename(&temp_path, &target_path).or_else(|_| {
        if target_path.exists() {
            fs::remove_file(&target_path)?;
        }
        fs::rename(&temp_path, &target_path)
    });

    if let Err(error) = replace_result {
        let _ = fs::remove_file(&temp_path);
        if let Ok(original_file) = File::open(&target_path)
            && let Ok(original_archive) = MixArchive::open(original_file) {
                app_state.mix_archives.insert(
                    target_mix_id,
                    LoadedMix {
                        id: target_mix_id,
                        name: target_name,
                        path: Some(target_path.clone()),
                        parent_source: None,
                        archive: MixSource::File(original_archive),
                    },
                );
            }
        return Err(format!(
            "falha ao substituir arquivo MIX '{}': {error}",
            target_path.display()
        ));
    }

    let reopened_file = File::open(&target_path).map_err(|error| {
        format!(
            "falha ao reabrir arquivo MIX atualizado '{}': {error}",
            target_path.display()
        )
    })?;
    let reopened_archive = MixArchive::open(reopened_file).map_err(|error| {
        format!(
            "falha ao decodificar arquivo MIX atualizado '{}': {error}",
            target_path.display()
        )
    })?;

    let mut updated_loaded = LoadedMix {
        id: target_mix_id,
        name: target_name,
        path: Some(target_path),
        parent_source: None,
        archive: MixSource::File(reopened_archive),
    };
    let dto = loaded_mix_to_dto(&mut updated_loaded);
    app_state.mix_archives.insert(target_mix_id, updated_loaded);
    Ok(dto)
}

/// Copia entradas selecionadas de um `.mix` aberto para outro `.mix` aberto em disco, regravando o destino de forma atômica.
#[tauri::command]
pub fn mix_copy_entries(
    source_mix_id: u64,
    entry_ids: Vec<u32>,
    target_mix_id: u64,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    copy_entries_between_loaded_mixes(&mut app_state, source_mix_id, &entry_ids, target_mix_id)
}

/// Grava um `MixBuilder` atomicamente em `mix_path`, libera o handle anterior no Windows e reabre o MIX no `AppState`.
fn commit_mix_builder_to_state(
    app_state: &mut AppState,
    mix_id: u64,
    mix_path: PathBuf,
    mix_name: String,
    builder: MixBuilder,
) -> Result<MixInfoDto, String> {
    let temp_path = build_temp_mix_path(&mix_path);
    {
        let mut temp_file = File::create(&temp_path).map_err(|error| {
            format!(
                "falha ao criar arquivo temporário '{}': {error}",
                temp_path.display()
            )
        })?;
        if let Err(error) = builder.write_to(&mut temp_file) {
            drop(temp_file);
            let _ = fs::remove_file(&temp_path);
            return Err(format!(
                "falha ao gravar arquivo MIX temporário '{}': {error}",
                temp_path.display()
            ));
        }
        let _ = temp_file.sync_all();
    }

    // No Windows, o handle aberto em MixSource::File impede substituir o arquivo; libera antes do rename.
    let removed_loaded = app_state.mix_archives.remove(&mix_id);
    drop(removed_loaded);

    let replace_result = fs::rename(&temp_path, &mix_path).or_else(|_| {
        if mix_path.exists() {
            fs::remove_file(&mix_path)?;
        }
        fs::rename(&temp_path, &mix_path)
    });

    if let Err(error) = replace_result {
        let _ = fs::remove_file(&temp_path);
        if let Ok(original_file) = File::open(&mix_path)
            && let Ok(original_archive) = MixArchive::open(original_file) {
                app_state.mix_archives.insert(
                    mix_id,
                    LoadedMix {
                        id: mix_id,
                        name: mix_name,
                        path: Some(mix_path.clone()),
                        parent_source: None,
                        archive: MixSource::File(original_archive),
                    },
                );
            }
        return Err(format!(
            "falha ao substituir arquivo MIX '{}': {error}",
            mix_path.display()
        ));
    }

    let reopened_file = File::open(&mix_path).map_err(|error| {
        format!(
            "falha ao reabrir arquivo MIX atualizado '{}': {error}",
            mix_path.display()
        )
    })?;
    let reopened_archive = MixArchive::open(reopened_file).map_err(|error| {
        format!(
            "falha ao decodificar arquivo MIX atualizado '{}': {error}",
            mix_path.display()
        )
    })?;

    let mut updated_loaded = LoadedMix {
        id: mix_id,
        name: mix_name,
        path: Some(mix_path),
        parent_source: None,
        archive: MixSource::File(reopened_archive),
    };
    let dto = loaded_mix_to_dto(&mut updated_loaded);
    app_state.mix_archives.insert(mix_id, updated_loaded);
    Ok(dto)
}

/// Gera um nome único para duplicação dentro de um MIX que não colida por hash TS com nenhum ID em `occupied_ids`.
fn generate_unique_mix_duplicate_name(
    entry_id: u32,
    original_name: Option<&str>,
    occupied_ids: &HashSet<u32>,
) -> (String, u32) {
    let mut counter = 1usize;
    loop {
        let candidate_name = match original_name {
            Some(name) => {
                let name_path = Path::new(name);
                let stem = name_path
                    .file_stem()
                    .and_then(|value| value.to_str())
                    .unwrap_or(name);
                let extension = name_path
                    .extension()
                    .and_then(|value| value.to_str())
                    .filter(|value| !value.is_empty());
                match (counter, extension) {
                    (1, Some(ext)) => format!("{stem}_copy.{ext}"),
                    (1, None) => format!("{stem}_copy"),
                    (index, Some(ext)) => format!("{stem}_copy{index}.{ext}"),
                    (index, None) => format!("{stem}_copy{index}"),
                }
            }
            None => match counter {
                1 => format!("{entry_id:08X}_copy.bin"),
                index => format!("{entry_id:08X}_copy{index}.bin"),
            },
        };

        let candidate_id = compute_ts_mix_id(&candidate_name);
        if !occupied_ids.contains(&candidate_id) {
            return (candidate_name, candidate_id);
        }
        counter += 1;
    }
}

/// Renomeia uma entrada dentro de um MIX aberto em disco, recalculando o ID TS e atualizando o LMD atomicamente.
fn rename_entry_in_loaded_mix(
    app_state: &mut AppState,
    mix_id: u64,
    entry_id: u32,
    new_name: &str,
) -> Result<MixInfoDto, String> {
    let (mix_path, mix_name, has_checksum) = {
        let loaded = app_state
            .mix_archives
            .get(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let path = loaded.path.clone().ok_or_else(|| {
            "não é possível renomear entradas diretamente em um MIX aninhado em memória; extraia-o para o disco antes de editar"
                .to_string()
        })?;
        (path, loaded.name.clone(), loaded.archive.has_checksum())
    };

    let trimmed_name = new_name.trim();
    if trimmed_name.is_empty() {
        return Err("novo nome da entrada não informado".to_string());
    }
    if trimmed_name.contains('/') || trimmed_name.contains('\\') {
        return Err(
            "o novo nome da entrada não pode conter separadores de caminho ('/' ou '\\')"
                .to_string(),
        );
    }
    if trimmed_name.eq_ignore_ascii_case(LMD_FILENAME) {
        return Err(format!(
            "não é possível renomear uma entrada para o nome reservado '{LMD_FILENAME}'"
        ));
    }

    let lmd_id = compute_ts_mix_id(LMD_FILENAME);
    if entry_id == lmd_id {
        return Err(format!(
            "não é possível renomear a entrada interna '{LMD_FILENAME}'"
        ));
    }

    let new_id = compute_ts_mix_id(trimmed_name);
    let mut builder = MixBuilder::new()
        .with_lmd(true)
        .with_checksum(has_checksum);

    {
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let existing_entries: Vec<(u32, Option<String>)> = loaded
            .archive
            .entries()
            .iter()
            .map(|entry| (entry.id, entry.name.clone()))
            .collect();

        let entry_exists = existing_entries
            .iter()
            .any(|(current_id, _)| *current_id == entry_id);
        if !entry_exists {
            return Err(format!(
                "entrada 0x{entry_id:08X} não encontrada no arquivo MIX"
            ));
        }

        let has_conflict = existing_entries
            .iter()
            .any(|(current_id, _)| *current_id == new_id && *current_id != entry_id);
        if has_conflict {
            return Err(format!(
                "já existe uma entrada com o nome/ID de '{trimmed_name}' (0x{new_id:08X}) no arquivo MIX"
            ));
        }

        for (current_id, current_name) in existing_entries {
            let is_lmd = current_id == lmd_id
                || current_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(LMD_FILENAME));
            if is_lmd {
                continue;
            }

            let bytes = loaded
                .archive
                .read_entry_by_id(current_id)
                .map_err(|error| format!("falha ao ler entrada 0x{current_id:08X}: {error}"))?;
            if current_id == entry_id {
                builder.add_file(trimmed_name.to_string(), bytes);
            } else if let Some(name) = current_name {
                builder.add_file(name, bytes);
            } else {
                builder.add_file_by_id(current_id, bytes);
            }
        }
    }

    commit_mix_builder_to_state(app_state, mix_id, mix_path, mix_name, builder)
}

/// Renomeia uma entrada dentro de um `.mix` aberto em disco, regravando-o de forma atômica.
#[tauri::command]
pub fn mix_rename_entry(
    mix_id: u64,
    entry_id: u32,
    new_name: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    rename_entry_in_loaded_mix(&mut app_state, mix_id, entry_id, &new_name)
}

/// Duplica em lote entradas selecionadas dentro de um MIX aberto em disco com nomes únicos livres de colisão de hash.
fn duplicate_entries_in_loaded_mix(
    app_state: &mut AppState,
    mix_id: u64,
    entry_ids: &[u32],
) -> Result<MixInfoDto, String> {
    let (mix_path, mix_name, has_checksum) = {
        let loaded = app_state
            .mix_archives
            .get(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let path = loaded.path.clone().ok_or_else(|| {
            "não é possível duplicar entradas diretamente em um MIX aninhado em memória; extraia-o para o disco antes de editar"
                .to_string()
        })?;
        (path, loaded.name.clone(), loaded.archive.has_checksum())
    };

    if entry_ids.is_empty() {
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        return Ok(loaded_mix_to_dto(loaded));
    }

    let lmd_id = compute_ts_mix_id(LMD_FILENAME);
    let mut target_ids_ordered: Vec<u32> = Vec::with_capacity(entry_ids.len());
    let mut seen_target_ids: HashSet<u32> = HashSet::with_capacity(entry_ids.len());
    for &entry_id in entry_ids {
        if entry_id != lmd_id && seen_target_ids.insert(entry_id) {
            target_ids_ordered.push(entry_id);
        }
    }

    if target_ids_ordered.is_empty() {
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        return Ok(loaded_mix_to_dto(loaded));
    }

    let mut builder = MixBuilder::new()
        .with_lmd(true)
        .with_checksum(has_checksum);
    let mut occupied_ids: HashSet<u32> = HashSet::new();
    occupied_ids.insert(lmd_id);

    let duplicates_to_add: Vec<(String, Vec<u8>)> = {
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let existing_entries: Vec<(u32, Option<String>)> = loaded
            .archive
            .entries()
            .iter()
            .map(|entry| (entry.id, entry.name.clone()))
            .collect();

        for (current_id, _) in &existing_entries {
            occupied_ids.insert(*current_id);
        }

        // Valida todas as entradas solicitadas antes de reconstruir o arquivo.
        for &target_id in &target_ids_ordered {
            if !existing_entries.iter().any(|(id, _)| *id == target_id) {
                return Err(format!(
                    "entrada 0x{target_id:08X} não encontrada no arquivo MIX"
                ));
            }
        }

        let mut source_payloads: Vec<(u32, Option<String>, Vec<u8>)> = Vec::new();
        for (current_id, current_name) in existing_entries {
            let is_lmd = current_id == lmd_id
                || current_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(LMD_FILENAME));
            if is_lmd {
                continue;
            }

            let bytes = loaded
                .archive
                .read_entry_by_id(current_id)
                .map_err(|error| format!("falha ao ler entrada 0x{current_id:08X}: {error}"))?;

            if seen_target_ids.contains(&current_id) {
                source_payloads.push((current_id, current_name.clone(), bytes.clone()));
            }

            if let Some(name) = current_name {
                builder.add_file(name, bytes);
            } else {
                builder.add_file_by_id(current_id, bytes);
            }
        }

        let mut planned_duplicates = Vec::with_capacity(target_ids_ordered.len());
        for target_id in target_ids_ordered {
            if let Some((_, original_name, bytes)) = source_payloads
                .iter()
                .find(|(id, _, _)| *id == target_id)
            {
                let (duplicate_name, duplicate_id) = generate_unique_mix_duplicate_name(
                    target_id,
                    original_name.as_deref(),
                    &occupied_ids,
                );
                occupied_ids.insert(duplicate_id);
                planned_duplicates.push((duplicate_name, bytes.clone()));
            }
        }
        planned_duplicates
    };

    for (duplicate_name, bytes) in duplicates_to_add {
        builder.add_file(duplicate_name, bytes);
    }

    commit_mix_builder_to_state(app_state, mix_id, mix_path, mix_name, builder)
}

/// Substitui os bytes de uma entrada específica dentro de um MIX aberto, gravando atomicamente em disco
/// ou propagando recursivamente até o `.mix` raiz em disco quando se trata de um MIX aninhado em memória.
pub(crate) fn replace_entry_bytes_in_loaded_mix(
    app_state: &mut AppState,
    mix_id: u64,
    entry_id: u32,
    new_bytes: Vec<u8>,
) -> Result<MixInfoDto, String> {
    let (mix_path, mix_name, has_checksum, parent_source) = {
        let loaded = app_state
            .mix_archives
            .get(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        (
            loaded.path.clone(),
            loaded.name.clone(),
            loaded.archive.has_checksum(),
            loaded.parent_source,
        )
    };

    let lmd_id = compute_ts_mix_id(LMD_FILENAME);
    if entry_id == lmd_id {
        return Err(format!(
            "não é possível substituir diretamente a entrada interna '{LMD_FILENAME}'"
        ));
    }

    if mix_path.is_none() {
        let Some((parent_mix_id, _)) = parent_source else {
            return Err(
                "não é possível gravar em MIX aninhado sem um arquivo MIX raiz aberto em disco"
                    .to_string(),
            );
        };
        if parent_mix_id == mix_id || !app_state.mix_archives.contains_key(&parent_mix_id) {
            return Err(format!(
                "não é possível gravar em MIX aninhado porque o MIX pai ({parent_mix_id}) não está mais aberto na sessão"
            ));
        }
    }

    let mut builder = MixBuilder::new()
        .with_lmd(true)
        .with_checksum(has_checksum);

    {
        let loaded = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let existing_entries: Vec<(u32, Option<String>)> = loaded
            .archive
            .entries()
            .iter()
            .map(|entry| (entry.id, entry.name.clone()))
            .collect();

        if !existing_entries
            .iter()
            .any(|(current_id, _)| *current_id == entry_id)
        {
            return Err(format!(
                "entrada 0x{entry_id:08X} não encontrada no arquivo MIX '{mix_name}'"
            ));
        }

        let mut replacement_bytes = Some(new_bytes);
        for (current_id, current_name) in existing_entries {
            let is_lmd = current_id == lmd_id
                || current_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(LMD_FILENAME));
            if is_lmd {
                continue;
            }

            let bytes = if current_id == entry_id {
                replacement_bytes.take().unwrap_or_default()
            } else {
                loaded
                    .archive
                    .read_entry_by_id(current_id)
                    .map_err(|error| format!("falha ao ler entrada 0x{current_id:08X}: {error}"))?
            };

            if let Some(name) = current_name {
                builder.add_file(name, bytes);
            } else {
                builder.add_file_by_id(current_id, bytes);
            }
        }
    }

    if let Some(disk_path) = mix_path {
        return commit_mix_builder_to_state(app_state, mix_id, disk_path, mix_name, builder);
    }

    let Some((parent_mix_id, parent_entry_id)) = parent_source else {
        return Err(
            "não é possível gravar em MIX aninhado sem um arquivo MIX raiz aberto em disco"
                .to_string(),
        );
    };

    let mut nested_bytes = Vec::new();
    builder
        .write_to(&mut Cursor::new(&mut nested_bytes))
        .map_err(|error| format!("falha ao serializar MIX aninhado '{mix_name}': {error}"))?;

    let reopened_archive = MixArchive::open(Cursor::new(nested_bytes.clone())).map_err(|error| {
        format!("falha ao decodificar MIX aninhado atualizado '{mix_name}': {error}")
    })?;

    // Propaga primeiro até o MIX raiz em disco para evitar dessincronizar memória em caso de falha.
    replace_entry_bytes_in_loaded_mix(app_state, parent_mix_id, parent_entry_id, nested_bytes)?;

    let mut updated_loaded = LoadedMix {
        id: mix_id,
        name: mix_name,
        path: None,
        parent_source,
        archive: MixSource::Memory(reopened_archive),
    };
    let dto = loaded_mix_to_dto(&mut updated_loaded);
    app_state.mix_archives.insert(mix_id, updated_loaded);
    Ok(dto)
}

/// Duplica em lote entradas selecionadas dentro de um `.mix` aberto em disco, regravando-o de forma atômica.
#[tauri::command]
pub fn mix_duplicate_entries(
    mix_id: u64,
    entry_ids: Vec<u32>,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    duplicate_entries_in_loaded_mix(&mut app_state, mix_id, &entry_ids)
}

/// Substitui in-place apenas os bytes de uma entrada existente em um MIX aberto em disco,
/// lendo o novo payload de um arquivo em disco ou de outra entrada MIX aberta na sessão.
fn replace_entry_content_in_loaded_mix(
    app_state: &mut AppState,
    target_mix_id: u64,
    target_entry_id: u32,
    source: &ReplaceMixEntrySourceDto,
) -> Result<MixInfoDto, String> {
    let lmd_id = compute_ts_mix_id(LMD_FILENAME);
    if target_entry_id == lmd_id {
        return Err(format!(
            "não é possível substituir o conteúdo da entrada interna '{LMD_FILENAME}'"
        ));
    }

    let (target_path, target_name, has_checksum) = {
        let target_loaded = app_state
            .mix_archives
            .get(&target_mix_id)
            .ok_or_else(|| format!("arquivo MIX {target_mix_id} não encontrado na sessão"))?;
        let path = target_loaded.path.clone().ok_or_else(|| {
            "não é possível substituir conteúdo diretamente em um MIX aninhado em memória; extraia-o para o disco antes de editar"
                .to_string()
        })?;
        let target_entry = target_loaded
            .archive
            .find_entry_by_id(target_entry_id)
            .ok_or_else(|| {
                format!(
                    "entrada 0x{target_entry_id:08X} não encontrada no arquivo MIX '{}'",
                    target_loaded.name
                )
            })?;
        if target_entry
            .name
            .as_deref()
            .is_some_and(|name| name.eq_ignore_ascii_case(LMD_FILENAME))
        {
            return Err(format!(
                "não é possível substituir o conteúdo da entrada interna '{LMD_FILENAME}'"
            ));
        }

        (
            path,
            target_loaded.name.clone(),
            target_loaded.archive.has_checksum(),
        )
    };

    // Lê os bytes da fonte antes de reconstruir o MIX de destino para manter a operação atômica.
    let new_bytes = match source {
        ReplaceMixEntrySourceDto::File { path } => {
            let source_path = PathBuf::from(path);
            if !source_path.is_file() {
                return Err(format!(
                    "o caminho '{path}' não é um arquivo regular válido"
                ));
            }
            fs::read(&source_path)
                .map_err(|error| format!("falha ao ler arquivo '{path}': {error}"))?
        }
        ReplaceMixEntrySourceDto::MixEntry {
            source_mix_id,
            source_entry_id,
        } => {
            let source_loaded = app_state
                .mix_archives
                .get_mut(source_mix_id)
                .ok_or_else(|| format!("arquivo MIX {source_mix_id} não encontrado na sessão"))?;
            source_loaded
                .archive
                .read_entry_by_id(*source_entry_id)
                .map_err(|error| {
                    format!("falha ao ler entrada 0x{source_entry_id:08X}: {error}")
                })?
        }
    };

    let mut builder = MixBuilder::new()
        .with_lmd(true)
        .with_checksum(has_checksum);

    {
        let target_loaded = app_state
            .mix_archives
            .get_mut(&target_mix_id)
            .ok_or_else(|| format!("arquivo MIX {target_mix_id} não encontrado na sessão"))?;
        let existing_entries: Vec<(u32, Option<String>)> = target_loaded
            .archive
            .entries()
            .iter()
            .map(|entry| (entry.id, entry.name.clone()))
            .collect();

        let mut replacement_bytes = Some(new_bytes);
        for (current_id, current_name) in existing_entries {
            let is_lmd = current_id == lmd_id
                || current_name
                    .as_deref()
                    .is_some_and(|name| name.eq_ignore_ascii_case(LMD_FILENAME));
            if is_lmd {
                continue;
            }

            let bytes = if current_id == target_entry_id {
                replacement_bytes.take().unwrap_or_default()
            } else {
                target_loaded
                    .archive
                    .read_entry_by_id(current_id)
                    .map_err(|error| {
                        format!("falha ao ler entrada 0x{current_id:08X}: {error}")
                    })?
            };

            if let Some(name) = current_name {
                builder.add_file(name, bytes);
            } else {
                builder.add_file_by_id(current_id, bytes);
            }
        }
    }

    commit_mix_builder_to_state(app_state, target_mix_id, target_path, target_name, builder)
}

/// Substitui in-place o conteúdo de uma entrada existente em um `.mix` aberto em disco,
/// preservando nome original, ID/hash Westwood, LMD e checksum SHA-1.
#[tauri::command]
pub fn mix_replace_entry_content(
    target_mix_id: u64,
    target_entry_id: u32,
    source: ReplaceMixEntrySourceDto,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    replace_entry_content_in_loaded_mix(&mut app_state, target_mix_id, target_entry_id, &source)
}

#[cfg(test)]
mod tests {
    use std::fs::{self, File};
    use std::io::Cursor;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    use ts_formats::mix::{LMD_FILENAME, MixArchive, MixBuilder, compute_ts_mix_id};

    use crate::state::{AppState, LoadedMix, MixSource};

    use super::{
        ReplaceMixEntrySourceDto, build_temp_mix_path, copy_entries_between_loaded_mixes,
        delete_entries_from_loaded_mix, duplicate_entries_in_loaded_mix,
        extract_entries_from_loaded_mix, insert_files_into_loaded_mix, rename_entry_in_loaded_mix,
        replace_entry_bytes_in_loaded_mix, replace_entry_content_in_loaded_mix, sniff_entry_kind,
    };

    /// Cria um diretório temporário isolado para testes de round-trip em disco.
    fn create_temp_test_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("relógio do sistema")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "tibsun_editor_mix_{label}_{}_{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("criação de diretório temporário");
        dir
    }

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

    #[test]
    fn mix_insert_files_round_trip_preserves_entries_overwrites_by_name_and_keeps_sorting() {
        let root = create_temp_test_dir("insert_round_trip");
        let mix_path = root.join("expand99.mix");
        let unnamed_id: u32 = 0x1234_5678;

        // Cria um MIX inicial com entrada nomeada, entrada sobrescrita e entrada sem nome + SHA-1.
        let mut initial_builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        initial_builder
            .add_file("rules.ini", b"[General]\nVersion=old\n".to_vec())
            .add_file("custom_keep.ini", b"[Keep]\nValue=42\n".to_vec())
            .add_file_by_id(unnamed_id, b"UNNAMED_RAW_PAYLOAD".to_vec());
        let mut initial_file = File::create(&mix_path).expect("criação do MIX inicial");
        initial_builder
            .write_to(&mut initial_file)
            .expect("gravação do MIX inicial");
        drop(initial_file);

        // Registra o MIX no AppState mantendo o handle aberto (cenário real do Windows).
        let mut app_state = AppState::new();
        let mix_id = app_state.allocate_id();
        let open_file = File::open(&mix_path).expect("abertura do MIX inicial");
        let archive = MixArchive::open(open_file).expect("decodificação do MIX inicial");
        app_state.mix_archives.insert(
            mix_id,
            LoadedMix {
                id: mix_id,
                name: "expand99.mix".to_string(),
                path: Some(mix_path.clone()),
                parent_source: None,
                archive: MixSource::File(archive),
            },
        );

        // Prepara arquivos no disco: sobrescreve rules.ini e adiciona unit_new.shp.
        let updated_rules_path = root.join("rules.ini");
        let new_shp_path = root.join("unit_new.shp");
        fs::write(&updated_rules_path, b"[General]\nVersion=new\n").expect("gravação rules.ini");
        fs::write(&new_shp_path, b"SYNTHETIC_SHP_DATA").expect("gravação unit_new.shp");

        let dto = insert_files_into_loaded_mix(
            &mut app_state,
            mix_id,
            &[
                updated_rules_path.to_string_lossy().into_owned(),
                new_shp_path.to_string_lossy().into_owned(),
            ],
        )
        .expect("mix_insert_files deve atualizar o MIX com sucesso");

        assert_eq!(dto.mix_id, mix_id);
        assert!(dto.has_checksum);
        assert!(!build_temp_mix_path(&mix_path).exists());
        // 3 entradas nomeadas + 1 sem nome + local mix database.dat = 5 entradas.
        assert_eq!(dto.entries.len(), 5);

        // Reabre do disco e verifica integridade, LMD, SHA-1 e ordenação i32 crescente.
        let mut verified =
            MixArchive::open(File::open(&mix_path).expect("reabertura do MIX em disco"))
                .expect("decodificação do MIX atualizado");
        assert!(verified.has_checksum());
        assert!(
            verified
                .verify_checksum()
                .expect("verificação SHA-1 após regravação")
        );

        let ids_i32: Vec<i32> = verified
            .entries()
            .iter()
            .map(|entry| entry.id as i32)
            .collect();
        let mut sorted_ids = ids_i32.clone();
        sorted_ids.sort();
        assert_eq!(ids_i32, sorted_ids);

        assert!(verified.find_entry_by_name(LMD_FILENAME).is_some());
        assert_eq!(
            verified
                .read_entry_by_name("rules.ini")
                .expect("rules.ini atualizado"),
            b"[General]\nVersion=new\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("custom_keep.ini")
                .expect("custom_keep.ini preservado"),
            b"[Keep]\nValue=42\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("unit_new.shp")
                .expect("unit_new.shp inserido"),
            b"SYNTHETIC_SHP_DATA"
        );
        assert_eq!(
            verified
                .read_entry_by_id(unnamed_id)
                .expect("entrada sem nome preservada"),
            b"UNNAMED_RAW_PAYLOAD"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_insert_files_rejects_nested_in_memory_mix() {
        let mut builder = MixBuilder::new().with_lmd(true);
        builder.add_file("rules.ini", b"[General]\n".to_vec());
        let bytes = builder.to_bytes().expect("serialização MIX em memória");
        let archive = MixArchive::open(Cursor::new(bytes)).expect("abertura MIX em memória");

        let mut app_state = AppState::new();
        let mix_id = app_state.allocate_id();
        app_state.mix_archives.insert(
            mix_id,
            LoadedMix {
                id: mix_id,
                name: "conquer.mix".to_string(),
                path: None,
                parent_source: None,
                archive: MixSource::Memory(archive),
            },
        );

        let result = insert_files_into_loaded_mix(&mut app_state, mix_id, &[]);
        assert!(result.is_err());
    }

    #[test]
    fn mix_delete_entries_round_trip_removes_selected_and_preserves_remaining() {
        let root = create_temp_test_dir("delete_round_trip");
        let mix_path = root.join("expand98.mix");
        let unnamed_keep_id: u32 = 0x1111_2222;
        let unnamed_delete_id: u32 = 0x3333_4444;

        let mut builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        builder
            .add_file("rules.ini", b"[General]\nKeep=1\n".to_vec())
            .add_file("remove_me.ini", b"[Remove]\nFlag=1\n".to_vec())
            .add_file_by_id(unnamed_keep_id, b"KEEP_RAW".to_vec())
            .add_file_by_id(unnamed_delete_id, b"DELETE_RAW".to_vec());
        let mut initial_file = File::create(&mix_path).expect("criação do MIX inicial");
        builder
            .write_to(&mut initial_file)
            .expect("gravação do MIX inicial");
        drop(initial_file);

        let mut app_state = AppState::new();
        let mix_id = app_state.allocate_id();
        let archive = MixArchive::open(File::open(&mix_path).expect("abertura do MIX inicial"))
            .expect("decodificação do MIX inicial");
        app_state.mix_archives.insert(
            mix_id,
            LoadedMix {
                id: mix_id,
                name: "expand98.mix".to_string(),
                path: Some(mix_path.clone()),
                parent_source: None,
                archive: MixSource::File(archive),
            },
        );

        let remove_named_id = compute_ts_mix_id("remove_me.ini");
        let dto = delete_entries_from_loaded_mix(
            &mut app_state,
            mix_id,
            &[remove_named_id, unnamed_delete_id],
        )
        .expect("mix_delete_entries deve remover as entradas com sucesso");

        assert_eq!(dto.mix_id, mix_id);
        assert!(dto.has_checksum);
        assert!(!build_temp_mix_path(&mix_path).exists());
        // 1 nomeada + 1 sem nome + local mix database.dat = 3 entradas.
        assert_eq!(dto.entries.len(), 3);

        let mut verified =
            MixArchive::open(File::open(&mix_path).expect("reabertura do MIX em disco"))
                .expect("decodificação do MIX atualizado");
        assert!(verified.has_checksum());
        assert!(verified.verify_checksum().expect("verificação SHA-1"));

        let ids_i32: Vec<i32> = verified
            .entries()
            .iter()
            .map(|entry| entry.id as i32)
            .collect();
        let mut sorted_ids = ids_i32.clone();
        sorted_ids.sort();
        assert_eq!(ids_i32, sorted_ids);

        assert!(verified.find_entry_by_name(LMD_FILENAME).is_some());
        assert!(verified.find_entry_by_id(remove_named_id).is_none());
        assert!(verified.find_entry_by_id(unnamed_delete_id).is_none());
        assert_eq!(
            verified
                .read_entry_by_name("rules.ini")
                .expect("rules.ini preservado"),
            b"[General]\nKeep=1\n"
        );
        assert_eq!(
            verified
                .read_entry_by_id(unnamed_keep_id)
                .expect("entrada sem nome preservada"),
            b"KEEP_RAW"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_delete_entries_rejects_nested_in_memory_mix() {
        let mut builder = MixBuilder::new().with_lmd(true);
        builder.add_file("rules.ini", b"[General]\n".to_vec());
        let bytes = builder.to_bytes().expect("serialização MIX em memória");
        let archive = MixArchive::open(Cursor::new(bytes)).expect("abertura MIX em memória");

        let mut app_state = AppState::new();
        let mix_id = app_state.allocate_id();
        app_state.mix_archives.insert(
            mix_id,
            LoadedMix {
                id: mix_id,
                name: "conquer.mix".to_string(),
                path: None,
                parent_source: None,
                archive: MixSource::Memory(archive),
            },
        );

        let result = delete_entries_from_loaded_mix(
            &mut app_state,
            mix_id,
            &[compute_ts_mix_id("rules.ini")],
        );
        assert!(result.is_err());
    }

    #[test]
    fn mix_extract_entries_extracts_only_selected_named_and_unnamed_entries() {
        let root = create_temp_test_dir("extract_batch");
        let mix_path = root.join("batch.mix");
        let out_dir = root.join("extracted");
        let unnamed_id: u32 = 0x55AA_1234;

        let mut builder = MixBuilder::new().with_lmd(true);
        builder
            .add_file("rules.ini", b"[General]\nExtracted=yes\n".to_vec())
            .add_file("ignored.ini", b"[Ignored]\n".to_vec())
            .add_file_by_id(unnamed_id, b"BINARY_PAYLOAD".to_vec());
        let mut initial_file = File::create(&mix_path).expect("criação do MIX");
        builder
            .write_to(&mut initial_file)
            .expect("gravação do MIX");
        drop(initial_file);

        let mut app_state = AppState::new();
        let mix_id = app_state.allocate_id();
        let archive = MixArchive::open(File::open(&mix_path).expect("abertura do MIX"))
            .expect("decodificação do MIX");
        app_state.mix_archives.insert(
            mix_id,
            LoadedMix {
                id: mix_id,
                name: "batch.mix".to_string(),
                path: Some(mix_path),
                parent_source: None,
                archive: MixSource::File(archive),
            },
        );

        let rules_id = compute_ts_mix_id("rules.ini");
        let count = extract_entries_from_loaded_mix(
            &mut app_state,
            mix_id,
            &[rules_id, unnamed_id],
            &out_dir.to_string_lossy(),
        )
        .expect("extração em lote deve funcionar");

        assert_eq!(count, 2);
        assert_eq!(
            fs::read(out_dir.join("rules.ini")).expect("leitura rules.ini"),
            b"[General]\nExtracted=yes\n"
        );
        assert_eq!(
            fs::read(out_dir.join(format!("{unnamed_id:08X}.bin"))).expect("leitura entrada sem nome"),
            b"BINARY_PAYLOAD"
        );
        assert!(!out_dir.join("ignored.ini").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_copy_entries_round_trip_copies_named_and_unnamed_overwrites_conflicts_and_preserves_checksum()
    {
        let root = create_temp_test_dir("copy_round_trip");
        let source_path = root.join("source.mix");
        let target_path = root.join("target.mix");
        let unnamed_source_id: u32 = 0x2233_4455;
        let unnamed_target_id: u32 = 0x6677_8899;

        // MIX de origem com entrada que gera conflito, nova entrada nomeada e entrada sem nome.
        let mut source_builder = MixBuilder::new().with_lmd(true).with_checksum(false);
        source_builder
            .add_file("rules.ini", b"[General]\nVersion=from_source\n".to_vec())
            .add_file("copied_unit.shp", b"COPIED_SHP_BYTES".to_vec())
            .add_file("not_selected.ini", b"[Skip]\n".to_vec())
            .add_file_by_id(unnamed_source_id, b"UNNAMED_FROM_SOURCE".to_vec());
        let mut source_file = File::create(&source_path).expect("criação do MIX de origem");
        source_builder
            .write_to(&mut source_file)
            .expect("gravação do MIX de origem");
        drop(source_file);

        // MIX de destino com checksum SHA-1, entrada pré-existente e entrada conflitante.
        let mut target_builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        target_builder
            .add_file("rules.ini", b"[General]\nVersion=old_target\n".to_vec())
            .add_file("target_keep.ini", b"[Target]\nKeep=true\n".to_vec())
            .add_file_by_id(unnamed_target_id, b"UNNAMED_IN_TARGET".to_vec());
        let mut target_file = File::create(&target_path).expect("criação do MIX de destino");
        target_builder
            .write_to(&mut target_file)
            .expect("gravação do MIX de destino");
        drop(target_file);

        let mut app_state = AppState::new();
        let source_mix_id = app_state.allocate_id();
        let source_archive =
            MixArchive::open(File::open(&source_path).expect("abertura MIX origem"))
                .expect("decodificação MIX origem");
        app_state.mix_archives.insert(
            source_mix_id,
            LoadedMix {
                id: source_mix_id,
                name: "source.mix".to_string(),
                path: Some(source_path),
                parent_source: None,
                archive: MixSource::File(source_archive),
            },
        );

        let target_mix_id = app_state.allocate_id();
        let target_archive =
            MixArchive::open(File::open(&target_path).expect("abertura MIX destino"))
                .expect("decodificação MIX destino");
        app_state.mix_archives.insert(
            target_mix_id,
            LoadedMix {
                id: target_mix_id,
                name: "target.mix".to_string(),
                path: Some(target_path.clone()),
                parent_source: None,
                archive: MixSource::File(target_archive),
            },
        );

        let rules_id = compute_ts_mix_id("rules.ini");
        let copied_shp_id = compute_ts_mix_id("copied_unit.shp");
        let dto = copy_entries_between_loaded_mixes(
            &mut app_state,
            source_mix_id,
            &[rules_id, copied_shp_id, unnamed_source_id],
            target_mix_id,
        )
        .expect("cópia direta MIX -> MIX deve funcionar");

        assert_eq!(dto.mix_id, target_mix_id);
        assert!(dto.has_checksum);
        assert!(!build_temp_mix_path(&target_path).exists());
        // rules.ini + target_keep.ini + copied_unit.shp + 2 sem nome + local mix database.dat = 6 entradas.
        assert_eq!(dto.entries.len(), 6);

        let mut verified =
            MixArchive::open(File::open(&target_path).expect("reabertura MIX destino"))
                .expect("decodificação MIX destino atualizado");
        assert!(verified.has_checksum());
        assert!(verified.verify_checksum().expect("verificação SHA-1"));

        let ids_i32: Vec<i32> = verified
            .entries()
            .iter()
            .map(|entry| entry.id as i32)
            .collect();
        let mut sorted_ids = ids_i32.clone();
        sorted_ids.sort();
        assert_eq!(ids_i32, sorted_ids);

        assert!(verified.find_entry_by_name(LMD_FILENAME).is_some());
        assert!(verified.find_entry_by_name("not_selected.ini").is_none());
        assert_eq!(
            verified
                .read_entry_by_name("rules.ini")
                .expect("rules.ini sobrescrito"),
            b"[General]\nVersion=from_source\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("target_keep.ini")
                .expect("target_keep.ini preservado"),
            b"[Target]\nKeep=true\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("copied_unit.shp")
                .expect("copied_unit.shp copiado"),
            b"COPIED_SHP_BYTES"
        );
        assert_eq!(
            verified
                .read_entry_by_id(unnamed_target_id)
                .expect("entrada sem nome pré-existente preservada"),
            b"UNNAMED_IN_TARGET"
        );
        assert_eq!(
            verified
                .read_entry_by_id(unnamed_source_id)
                .expect("entrada sem nome copiada da origem"),
            b"UNNAMED_FROM_SOURCE"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_copy_entries_allows_nested_in_memory_source_to_disk_target() {
        let root = create_temp_test_dir("copy_from_nested");
        let target_path = root.join("expand97.mix");

        let mut source_builder = MixBuilder::new().with_lmd(true);
        source_builder.add_file("nested_art.ini", b"[Art]\nImage=GACTWR\n".to_vec());
        let source_bytes = source_builder
            .to_bytes()
            .expect("serialização MIX aninhado em memória");
        let source_archive =
            MixArchive::open(Cursor::new(source_bytes)).expect("abertura MIX aninhado");

        let mut target_builder = MixBuilder::new().with_lmd(true);
        target_builder.add_file("existing.ini", b"[Keep]\n".to_vec());
        let mut target_file = File::create(&target_path).expect("criação MIX destino");
        target_builder
            .write_to(&mut target_file)
            .expect("gravação MIX destino");
        drop(target_file);

        let mut app_state = AppState::new();
        let source_mix_id = app_state.allocate_id();
        app_state.mix_archives.insert(
            source_mix_id,
            LoadedMix {
                id: source_mix_id,
                name: "conquer.mix".to_string(),
                path: None,
                parent_source: None,
                archive: MixSource::Memory(source_archive),
            },
        );

        let target_mix_id = app_state.allocate_id();
        let target_archive =
            MixArchive::open(File::open(&target_path).expect("abertura MIX destino"))
                .expect("decodificação MIX destino");
        app_state.mix_archives.insert(
            target_mix_id,
            LoadedMix {
                id: target_mix_id,
                name: "expand97.mix".to_string(),
                path: Some(target_path.clone()),
                parent_source: None,
                archive: MixSource::File(target_archive),
            },
        );

        let nested_entry_id = compute_ts_mix_id("nested_art.ini");
        let dto = copy_entries_between_loaded_mixes(
            &mut app_state,
            source_mix_id,
            &[nested_entry_id],
            target_mix_id,
        )
        .expect("cópia a partir de MIX aninhado em memória deve funcionar");

        assert_eq!(dto.mix_id, target_mix_id);
        let mut verified =
            MixArchive::open(File::open(&target_path).expect("reabertura MIX destino"))
                .expect("decodificação MIX destino");
        assert_eq!(
            verified
                .read_entry_by_name("nested_art.ini")
                .expect("entrada copiada do MIX aninhado"),
            b"[Art]\nImage=GACTWR\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("existing.ini")
                .expect("entrada pré-existente preservada"),
            b"[Keep]\n"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_copy_entries_rejects_same_mix_and_nested_in_memory_target() {
        let root = create_temp_test_dir("copy_rejections");
        let disk_path = root.join("disk.mix");

        let mut disk_builder = MixBuilder::new().with_lmd(true);
        disk_builder.add_file("rules.ini", b"[General]\n".to_vec());
        let mut disk_file = File::create(&disk_path).expect("criação MIX disco");
        disk_builder
            .write_to(&mut disk_file)
            .expect("gravação MIX disco");
        drop(disk_file);

        let mut memory_builder = MixBuilder::new().with_lmd(true);
        memory_builder.add_file("art.ini", b"[Art]\n".to_vec());
        let memory_bytes = memory_builder
            .to_bytes()
            .expect("serialização MIX em memória");
        let memory_archive =
            MixArchive::open(Cursor::new(memory_bytes)).expect("abertura MIX em memória");

        let mut app_state = AppState::new();
        let disk_mix_id = app_state.allocate_id();
        let disk_archive = MixArchive::open(File::open(&disk_path).expect("abertura MIX disco"))
            .expect("decodificação MIX disco");
        app_state.mix_archives.insert(
            disk_mix_id,
            LoadedMix {
                id: disk_mix_id,
                name: "disk.mix".to_string(),
                path: Some(disk_path),
                parent_source: None,
                archive: MixSource::File(disk_archive),
            },
        );

        let memory_mix_id = app_state.allocate_id();
        app_state.mix_archives.insert(
            memory_mix_id,
            LoadedMix {
                id: memory_mix_id,
                name: "nested.mix".to_string(),
                path: None,
                parent_source: None,
                archive: MixSource::Memory(memory_archive),
            },
        );

        let rules_id = compute_ts_mix_id("rules.ini");

        let same_mix_result = copy_entries_between_loaded_mixes(
            &mut app_state,
            disk_mix_id,
            &[rules_id],
            disk_mix_id,
        );
        assert!(same_mix_result.is_err());

        let nested_target_result = copy_entries_between_loaded_mixes(
            &mut app_state,
            disk_mix_id,
            &[rules_id],
            memory_mix_id,
        );
        assert!(nested_target_result.is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_rename_entry_round_trip_updates_id_lmd_and_preserves_other_entries_and_checksum() {
        let root = create_temp_test_dir("rename_round_trip");
        let mix_path = root.join("expand96.mix");
        let unnamed_id: u32 = 0x1357_2468;

        let mut initial_builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        initial_builder
            .add_file("rules.ini", b"[General]\nOriginal=true\n".to_vec())
            .add_file("keep.ini", b"[Keep]\nValue=1\n".to_vec())
            .add_file_by_id(unnamed_id, b"RAW_UNNAMED".to_vec());
        let mut initial_file = File::create(&mix_path).expect("criação MIX inicial");
        initial_builder
            .write_to(&mut initial_file)
            .expect("gravação MIX inicial");
        drop(initial_file);

        let mut app_state = AppState::new();
        let mix_id = app_state.allocate_id();
        let archive = MixArchive::open(File::open(&mix_path).expect("abertura MIX inicial"))
            .expect("decodificação MIX inicial");
        app_state.mix_archives.insert(
            mix_id,
            LoadedMix {
                id: mix_id,
                name: "expand96.mix".to_string(),
                path: Some(mix_path.clone()),
                parent_source: None,
                archive: MixSource::File(archive),
            },
        );

        let old_rules_id = compute_ts_mix_id("rules.ini");
        let dto = rename_entry_in_loaded_mix(&mut app_state, mix_id, old_rules_id, "rules_mod.ini")
            .expect("renomeação de entrada nomeada deve funcionar");

        assert_eq!(dto.mix_id, mix_id);
        assert!(dto.has_checksum);
        assert!(!build_temp_mix_path(&mix_path).exists());
        // rules_mod.ini + keep.ini + unnamed + local mix database.dat = 4 entradas.
        assert_eq!(dto.entries.len(), 4);

        // Renomeia entrada apenas mudando capitalização (mesmo ID hash TS).
        let renamed_id = compute_ts_mix_id("rules_mod.ini");
        let recased_dto =
            rename_entry_in_loaded_mix(&mut app_state, mix_id, renamed_id, "RULES_MOD.INI")
                .expect("renomeação mudando apenas capitalização deve funcionar");
        assert_eq!(recased_dto.entries.len(), 4);

        // Renomeia entrada sem nome dando-lhe um nome real.
        let named_dto =
            rename_entry_in_loaded_mix(&mut app_state, mix_id, unnamed_id, "recovered.shp")
                .expect("renomeação de entrada anônima deve funcionar");
        assert_eq!(named_dto.entries.len(), 4);

        let mut verified =
            MixArchive::open(File::open(&mix_path).expect("reabertura MIX renomeado"))
                .expect("decodificação MIX renomeado");
        assert!(verified.has_checksum());
        assert!(verified.verify_checksum().expect("verificação SHA-1"));

        let ids_i32: Vec<i32> = verified
            .entries()
            .iter()
            .map(|entry| entry.id as i32)
            .collect();
        let mut sorted_ids = ids_i32.clone();
        sorted_ids.sort();
        assert_eq!(ids_i32, sorted_ids);

        assert!(verified.find_entry_by_name(LMD_FILENAME).is_some());
        assert!(verified.find_entry_by_id(old_rules_id).is_none());
        assert!(verified.find_entry_by_id(unnamed_id).is_none());
        assert_eq!(
            verified
                .read_entry_by_name("RULES_MOD.INI")
                .expect("entrada renomeada"),
            b"[General]\nOriginal=true\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("keep.ini")
                .expect("entrada preservada"),
            b"[Keep]\nValue=1\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("recovered.shp")
                .expect("entrada anônima renomeada"),
            b"RAW_UNNAMED"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_rename_entry_rejects_conflicts_invalid_names_and_nested_in_memory_mix() {
        let root = create_temp_test_dir("rename_rejections");
        let mix_path = root.join("expand95.mix");

        let mut builder = MixBuilder::new().with_lmd(true);
        builder
            .add_file("rules.ini", b"[General]\n".to_vec())
            .add_file("art.ini", b"[Art]\n".to_vec());
        let mut file = File::create(&mix_path).expect("criação MIX");
        builder.write_to(&mut file).expect("gravação MIX");
        drop(file);

        let memory_bytes = builder.to_bytes().expect("serialização MIX em memória");
        let memory_archive =
            MixArchive::open(Cursor::new(memory_bytes)).expect("abertura MIX em memória");

        let mut app_state = AppState::new();
        let disk_mix_id = app_state.allocate_id();
        let disk_archive = MixArchive::open(File::open(&mix_path).expect("abertura MIX disco"))
            .expect("decodificação MIX disco");
        app_state.mix_archives.insert(
            disk_mix_id,
            LoadedMix {
                id: disk_mix_id,
                name: "expand95.mix".to_string(),
                path: Some(mix_path),
                parent_source: None,
                archive: MixSource::File(disk_archive),
            },
        );

        let memory_mix_id = app_state.allocate_id();
        app_state.mix_archives.insert(
            memory_mix_id,
            LoadedMix {
                id: memory_mix_id,
                name: "nested.mix".to_string(),
                path: None,
                parent_source: None,
                archive: MixSource::Memory(memory_archive),
            },
        );

        let rules_id = compute_ts_mix_id("rules.ini");
        // Conflito com entrada já existente (`art.ini`).
        assert!(rename_entry_in_loaded_mix(&mut app_state, disk_mix_id, rules_id, "ART.INI").is_err());
        // Nomes inválidos ou reservados.
        assert!(rename_entry_in_loaded_mix(&mut app_state, disk_mix_id, rules_id, "   ").is_err());
        assert!(rename_entry_in_loaded_mix(&mut app_state, disk_mix_id, rules_id, "dir/rules.ini").is_err());
        assert!(rename_entry_in_loaded_mix(&mut app_state, disk_mix_id, rules_id, "dir\\rules.ini").is_err());
        assert!(rename_entry_in_loaded_mix(&mut app_state, disk_mix_id, rules_id, LMD_FILENAME).is_err());
        // Entrada inexistente.
        assert!(rename_entry_in_loaded_mix(&mut app_state, disk_mix_id, 0xDEAD_BEEF, "valid.ini").is_err());
        // MIX aninhado em memória.
        assert!(rename_entry_in_loaded_mix(&mut app_state, memory_mix_id, rules_id, "other.ini").is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_duplicate_entries_round_trip_handles_named_unnamed_incremental_suffixes_and_checksum() {
        let root = create_temp_test_dir("duplicate_round_trip");
        let mix_path = root.join("expand94.mix");
        let unnamed_id: u32 = 0x1234_5678;

        let mut initial_builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        initial_builder
            .add_file("rules.ini", b"[General]\nDuplicated=1\n".to_vec())
            .add_file_by_id(unnamed_id, b"UNNAMED_DUP_DATA".to_vec());
        let mut initial_file = File::create(&mix_path).expect("criação MIX inicial");
        initial_builder
            .write_to(&mut initial_file)
            .expect("gravação MIX inicial");
        drop(initial_file);

        let memory_bytes = initial_builder
            .to_bytes()
            .expect("serialização MIX em memória");
        let memory_archive =
            MixArchive::open(Cursor::new(memory_bytes)).expect("abertura MIX em memória");

        let mut app_state = AppState::new();
        let mix_id = app_state.allocate_id();
        let archive = MixArchive::open(File::open(&mix_path).expect("abertura MIX inicial"))
            .expect("decodificação MIX inicial");
        app_state.mix_archives.insert(
            mix_id,
            LoadedMix {
                id: mix_id,
                name: "expand94.mix".to_string(),
                path: Some(mix_path.clone()),
                parent_source: None,
                archive: MixSource::File(archive),
            },
        );

        let memory_mix_id = app_state.allocate_id();
        app_state.mix_archives.insert(
            memory_mix_id,
            LoadedMix {
                id: memory_mix_id,
                name: "nested.mix".to_string(),
                path: None,
                parent_source: None,
                archive: MixSource::Memory(memory_archive),
            },
        );

        let rules_id = compute_ts_mix_id("rules.ini");
        let lmd_id = compute_ts_mix_id(LMD_FILENAME);

        // Rejeita MIX aninhado em memória.
        assert!(duplicate_entries_in_loaded_mix(&mut app_state, memory_mix_id, &[rules_id]).is_err());

        // Primeira duplicação (inclui ID repetido e LMD para validar deduplicação e filtro).
        let first_dto = duplicate_entries_in_loaded_mix(
            &mut app_state,
            mix_id,
            &[rules_id, rules_id, unnamed_id, lmd_id],
        )
        .expect("primeira duplicação no MIX deve funcionar");
        assert!(first_dto.has_checksum);
        assert!(!build_temp_mix_path(&mix_path).exists());
        // 2 originais + 2 cópias + LMD = 5 entradas.
        assert_eq!(first_dto.entries.len(), 5);

        // Segunda duplicação das mesmas entradas deve incrementar sufixos (`_copy2`).
        let second_dto = duplicate_entries_in_loaded_mix(
            &mut app_state,
            mix_id,
            &[rules_id, unnamed_id],
        )
        .expect("segunda duplicação no MIX deve gerar sufixo incremental");
        // 2 originais + 4 cópias + LMD = 7 entradas.
        assert_eq!(second_dto.entries.len(), 7);

        let mut verified =
            MixArchive::open(File::open(&mix_path).expect("reabertura MIX duplicado"))
                .expect("decodificação MIX duplicado");
        assert!(verified.has_checksum());
        assert!(verified.verify_checksum().expect("verificação SHA-1"));

        let ids_i32: Vec<i32> = verified
            .entries()
            .iter()
            .map(|entry| entry.id as i32)
            .collect();
        let mut sorted_ids = ids_i32.clone();
        sorted_ids.sort();
        assert_eq!(ids_i32, sorted_ids);

        assert!(verified.find_entry_by_name(LMD_FILENAME).is_some());
        assert_eq!(
            verified
                .read_entry_by_name("rules_copy.ini")
                .expect("primeira cópia nomeada"),
            b"[General]\nDuplicated=1\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("rules_copy2.ini")
                .expect("segunda cópia nomeada"),
            b"[General]\nDuplicated=1\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("12345678_copy.bin")
                .expect("primeira cópia anônima"),
            b"UNNAMED_DUP_DATA"
        );
        assert_eq!(
            verified
                .read_entry_by_name("12345678_copy2.bin")
                .expect("segunda cópia anônima"),
            b"UNNAMED_DUP_DATA"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_replace_entry_bytes_round_trip_on_disk_preserves_name_id_lmd_and_checksum() {
        let root = create_temp_test_dir("replace_on_disk");
        let mix_path = root.join("expand93.mix");
        let unnamed_id: u32 = 0x2468_1357;

        let mut initial_builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        initial_builder
            .add_file("rules.ini", b"[General]\nVersion=old\n".to_vec())
            .add_file("keep.ini", b"[Keep]\nValue=99\n".to_vec())
            .add_file_by_id(unnamed_id, b"OLD_UNNAMED_BYTES".to_vec());
        let mut initial_file = File::create(&mix_path).expect("criação do MIX inicial");
        initial_builder
            .write_to(&mut initial_file)
            .expect("gravação do MIX inicial");
        drop(initial_file);

        let mut app_state = AppState::new();
        let mix_id = app_state.allocate_id();
        let archive = MixArchive::open(File::open(&mix_path).expect("abertura do MIX inicial"))
            .expect("decodificação do MIX inicial");
        app_state.mix_archives.insert(
            mix_id,
            LoadedMix {
                id: mix_id,
                name: "expand93.mix".to_string(),
                path: Some(mix_path.clone()),
                parent_source: None,
                archive: MixSource::File(archive),
            },
        );

        let rules_id = compute_ts_mix_id("rules.ini");
        let dto_named = replace_entry_bytes_in_loaded_mix(
            &mut app_state,
            mix_id,
            rules_id,
            b"[General]\nVersion=updated\n".to_vec(),
        )
        .expect("substituição de entrada nomeada deve funcionar");
        assert_eq!(dto_named.mix_id, mix_id);
        assert!(dto_named.has_checksum);
        assert_eq!(dto_named.entries.len(), 4);
        assert!(!build_temp_mix_path(&mix_path).exists());

        let dto_unnamed = replace_entry_bytes_in_loaded_mix(
            &mut app_state,
            mix_id,
            unnamed_id,
            b"NEW_UNNAMED_PAYLOAD".to_vec(),
        )
        .expect("substituição de entrada sem nome deve funcionar");
        assert_eq!(dto_unnamed.mix_id, mix_id);
        assert_eq!(dto_unnamed.entries.len(), 4);

        // Entrada inexistente deve retornar erro.
        assert!(
            replace_entry_bytes_in_loaded_mix(
                &mut app_state,
                mix_id,
                0xDEAD_BEEF,
                b"NOPE".to_vec()
            )
            .is_err()
        );

        let mut verified =
            MixArchive::open(File::open(&mix_path).expect("reabertura do MIX em disco"))
                .expect("decodificação do MIX atualizado");
        assert!(verified.has_checksum());
        assert!(verified.verify_checksum().expect("verificação SHA-1"));

        let ids_i32: Vec<i32> = verified
            .entries()
            .iter()
            .map(|entry| entry.id as i32)
            .collect();
        let mut sorted_ids = ids_i32.clone();
        sorted_ids.sort();
        assert_eq!(ids_i32, sorted_ids);

        assert!(verified.find_entry_by_name(LMD_FILENAME).is_some());
        assert_eq!(
            verified
                .find_entry_by_id(rules_id)
                .and_then(|entry| entry.name.as_deref()),
            Some("rules.ini")
        );
        assert_eq!(
            verified
                .read_entry_by_name("rules.ini")
                .expect("rules.ini atualizado"),
            b"[General]\nVersion=updated\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("keep.ini")
                .expect("keep.ini preservado"),
            b"[Keep]\nValue=99\n"
        );
        assert_eq!(
            verified
                .read_entry_by_id(unnamed_id)
                .expect("entrada sem nome atualizada"),
            b"NEW_UNNAMED_PAYLOAD"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_replace_entry_bytes_nested_propagates_to_root_mix_on_disk() {
        let root = create_temp_test_dir("replace_nested");
        let root_mix_path = root.join("tibsun.mix");

        // Monta o MIX interno (`conquer.mix`).
        let mut inner_builder = MixBuilder::new().with_lmd(true).with_checksum(false);
        inner_builder
            .add_file("unit.shp", b"OLD_SHP_BYTES".to_vec())
            .add_file("keep.ini", b"[Keep]\nInner=1\n".to_vec());
        let inner_bytes = inner_builder
            .to_bytes()
            .expect("serialização do MIX interno");

        // Embute `conquer.mix` no MIX raiz em disco com checksum SHA-1.
        let mut root_builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        root_builder
            .add_file("conquer.mix", inner_bytes)
            .add_file("root_keep.ini", b"[Root]\nStay=true\n".to_vec());
        let mut root_file = File::create(&root_mix_path).expect("criação do MIX raiz");
        root_builder
            .write_to(&mut root_file)
            .expect("gravação do MIX raiz");
        drop(root_file);

        let mut app_state = AppState::new();
        let root_mix_id = app_state.allocate_id();
        let mut root_archive =
            MixArchive::open(File::open(&root_mix_path).expect("abertura do MIX raiz"))
                .expect("decodificação do MIX raiz");

        let conquer_entry_id = compute_ts_mix_id("conquer.mix");
        let nested_archive = root_archive
            .open_nested_mix(conquer_entry_id)
            .expect("abertura do MIX aninhado");

        app_state.mix_archives.insert(
            root_mix_id,
            LoadedMix {
                id: root_mix_id,
                name: "tibsun.mix".to_string(),
                path: Some(root_mix_path.clone()),
                parent_source: None,
                archive: MixSource::File(root_archive),
            },
        );

        let nested_mix_id = app_state.allocate_id();
        app_state.mix_archives.insert(
            nested_mix_id,
            LoadedMix {
                id: nested_mix_id,
                name: "conquer.mix".to_string(),
                path: None,
                parent_source: Some((root_mix_id, conquer_entry_id)),
                archive: MixSource::Memory(nested_archive),
            },
        );

        let unit_shp_id = compute_ts_mix_id("unit.shp");
        let updated_payload = b"UPDATED_NESTED_SHP_BYTES".to_vec();
        let dto = replace_entry_bytes_in_loaded_mix(
            &mut app_state,
            nested_mix_id,
            unit_shp_id,
            updated_payload.clone(),
        )
        .expect("substituição em MIX aninhado deve propagar até o MIX raiz em disco");

        // O DTO retornado deve ser o do MIX aninhado originalmente solicitado.
        assert_eq!(dto.mix_id, nested_mix_id);
        assert_eq!(dto.name, "conquer.mix");
        assert!(dto.path.is_none());
        let unit_entry_dto = dto
            .entries
            .iter()
            .find(|entry| entry.id == unit_shp_id)
            .expect("entrada unit.shp deve existir no DTO");
        assert_eq!(unit_entry_dto.size, updated_payload.len() as u32);
        assert!(!build_temp_mix_path(&root_mix_path).exists());

        // Verifica que o estado em memória do MIX aninhado também foi atualizado.
        let in_memory_bytes = app_state
            .mix_archives
            .get_mut(&nested_mix_id)
            .expect("MIX aninhado em memória")
            .archive
            .read_entry_by_id(unit_shp_id)
            .expect("leitura da entrada atualizada em memória");
        assert_eq!(in_memory_bytes, updated_payload);

        // Reabre o MIX raiz do disco e valida que a alteração persistiu no aninhado com SHA-1 válido.
        let mut verified_root =
            MixArchive::open(File::open(&root_mix_path).expect("reabertura do MIX raiz"))
                .expect("decodificação do MIX raiz atualizado");
        assert!(verified_root.has_checksum());
        assert!(
            verified_root
                .verify_checksum()
                .expect("verificação SHA-1 do MIX raiz")
        );
        assert_eq!(
            verified_root
                .read_entry_by_name("root_keep.ini")
                .expect("root_keep.ini preservado"),
            b"[Root]\nStay=true\n"
        );

        let mut verified_nested = verified_root
            .open_nested_mix("conquer.mix")
            .expect("reabertura do MIX aninhado a partir do disco");
        assert!(verified_nested.find_entry_by_name(LMD_FILENAME).is_some());
        assert_eq!(
            verified_nested
                .read_entry_by_name("unit.shp")
                .expect("unit.shp atualizado no MIX aninhado em disco"),
            updated_payload
        );
        assert_eq!(
            verified_nested
                .read_entry_by_name("keep.ini")
                .expect("keep.ini preservado no MIX aninhado"),
            b"[Keep]\nInner=1\n"
        );

        // Fecha o MIX raiz e confirma que tentar gravar no aninhado órfão retorna erro claro.
        app_state.mix_archives.remove(&root_mix_id);
        let orphan_result = replace_entry_bytes_in_loaded_mix(
            &mut app_state,
            nested_mix_id,
            unit_shp_id,
            b"SHOULD_FAIL".to_vec(),
        );
        assert!(orphan_result.is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_replace_entry_content_from_file_preserves_name_id_lmd_and_checksum() {
        let root = create_temp_test_dir("replace_content_file");
        let mix_path = root.join("expand92.mix");
        let unnamed_id: u32 = 0x3141_5926;

        let mut initial_builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        initial_builder
            .add_file("rules.ini", b"[General]\nVersion=old\n".to_vec())
            .add_file("keep.ini", b"[Keep]\nValue=7\n".to_vec())
            .add_file_by_id(unnamed_id, b"OLD_RAW_DATA".to_vec());
        let mut initial_file = File::create(&mix_path).expect("criação do MIX inicial");
        initial_builder
            .write_to(&mut initial_file)
            .expect("gravação do MIX inicial");
        drop(initial_file);

        let replacement_named_path = root.join("completely_different_name.txt");
        let replacement_unnamed_path = root.join("raw_override.bin");
        fs::write(&replacement_named_path, b"[General]\nVersion=from_file\n")
            .expect("gravação do arquivo substituto nomeado");
        fs::write(&replacement_unnamed_path, b"NEW_RAW_FROM_FILE")
            .expect("gravação do arquivo substituto anônimo");

        let mut app_state = AppState::new();
        let mix_id = app_state.allocate_id();
        let archive = MixArchive::open(File::open(&mix_path).expect("abertura do MIX inicial"))
            .expect("decodificação do MIX inicial");
        app_state.mix_archives.insert(
            mix_id,
            LoadedMix {
                id: mix_id,
                name: "expand92.mix".to_string(),
                path: Some(mix_path.clone()),
                parent_source: None,
                archive: MixSource::File(archive),
            },
        );

        let rules_id = compute_ts_mix_id("rules.ini");
        let dto_named = replace_entry_content_in_loaded_mix(
            &mut app_state,
            mix_id,
            rules_id,
            &ReplaceMixEntrySourceDto::File {
                path: replacement_named_path.to_string_lossy().into_owned(),
            },
        )
        .expect("substituição in-place a partir de arquivo deve funcionar");
        assert_eq!(dto_named.mix_id, mix_id);
        assert!(dto_named.has_checksum);
        assert_eq!(dto_named.entries.len(), 4);
        assert!(!build_temp_mix_path(&mix_path).exists());

        let dto_unnamed = replace_entry_content_in_loaded_mix(
            &mut app_state,
            mix_id,
            unnamed_id,
            &ReplaceMixEntrySourceDto::File {
                path: replacement_unnamed_path.to_string_lossy().into_owned(),
            },
        )
        .expect("substituição in-place de entrada anônima deve funcionar");
        assert_eq!(dto_unnamed.entries.len(), 4);

        let mut verified =
            MixArchive::open(File::open(&mix_path).expect("reabertura do MIX atualizado"))
                .expect("decodificação do MIX atualizado");
        assert!(verified.has_checksum());
        assert!(verified.verify_checksum().expect("verificação SHA-1"));

        let ids_i32: Vec<i32> = verified
            .entries()
            .iter()
            .map(|entry| entry.id as i32)
            .collect();
        let mut sorted_ids = ids_i32.clone();
        sorted_ids.sort();
        assert_eq!(ids_i32, sorted_ids);

        assert!(verified.find_entry_by_name(LMD_FILENAME).is_some());
        assert!(verified.find_entry_by_name("completely_different_name.txt").is_none());
        assert_eq!(
            verified
                .find_entry_by_id(rules_id)
                .and_then(|entry| entry.name.as_deref()),
            Some("rules.ini")
        );
        assert_eq!(
            verified
                .read_entry_by_name("rules.ini")
                .expect("rules.ini atualizado"),
            b"[General]\nVersion=from_file\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("keep.ini")
                .expect("keep.ini preservado"),
            b"[Keep]\nValue=7\n"
        );
        assert_eq!(
            verified
                .find_entry_by_id(unnamed_id)
                .and_then(|entry| entry.name.as_deref()),
            None
        );
        assert_eq!(
            verified
                .read_entry_by_id(unnamed_id)
                .expect("entrada anônima atualizada"),
            b"NEW_RAW_FROM_FILE"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn mix_replace_entry_content_from_mix_entry_preserves_target_identity_and_validates_errors() {
        let root = create_temp_test_dir("replace_content_mix");
        let target_path = root.join("target_replace.mix");
        let source_path = root.join("source_replace.mix");

        let mut source_builder = MixBuilder::new().with_lmd(true).with_checksum(false);
        source_builder.add_file("donor_asset.ini", b"[General]\nVersion=from_mix\n".to_vec());
        let mut source_file = File::create(&source_path).expect("criação do MIX de origem");
        source_builder
            .write_to(&mut source_file)
            .expect("gravação do MIX de origem");
        drop(source_file);

        let mut target_builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        target_builder
            .add_file("rules.ini", b"[General]\nVersion=original\n".to_vec())
            .add_file("keep.ini", b"[Keep]\nStay=1\n".to_vec());
        let mut target_file = File::create(&target_path).expect("criação do MIX de destino");
        target_builder
            .write_to(&mut target_file)
            .expect("gravação do MIX de destino");
        drop(target_file);

        let memory_bytes = target_builder
            .to_bytes()
            .expect("serialização do MIX em memória");
        let memory_archive =
            MixArchive::open(Cursor::new(memory_bytes)).expect("abertura do MIX em memória");

        let mut app_state = AppState::new();
        let source_mix_id = app_state.allocate_id();
        let source_archive =
            MixArchive::open(File::open(&source_path).expect("abertura MIX origem"))
                .expect("decodificação MIX origem");
        app_state.mix_archives.insert(
            source_mix_id,
            LoadedMix {
                id: source_mix_id,
                name: "source_replace.mix".to_string(),
                path: Some(source_path),
                parent_source: None,
                archive: MixSource::File(source_archive),
            },
        );

        let target_mix_id = app_state.allocate_id();
        let target_archive =
            MixArchive::open(File::open(&target_path).expect("abertura MIX destino"))
                .expect("decodificação MIX destino");
        app_state.mix_archives.insert(
            target_mix_id,
            LoadedMix {
                id: target_mix_id,
                name: "target_replace.mix".to_string(),
                path: Some(target_path.clone()),
                parent_source: None,
                archive: MixSource::File(target_archive),
            },
        );

        let memory_mix_id = app_state.allocate_id();
        app_state.mix_archives.insert(
            memory_mix_id,
            LoadedMix {
                id: memory_mix_id,
                name: "nested.mix".to_string(),
                path: None,
                parent_source: None,
                archive: MixSource::Memory(memory_archive),
            },
        );

        let donor_id = compute_ts_mix_id("donor_asset.ini");
        let rules_id = compute_ts_mix_id("rules.ini");
        let lmd_id = compute_ts_mix_id(LMD_FILENAME);

        let dto = replace_entry_content_in_loaded_mix(
            &mut app_state,
            target_mix_id,
            rules_id,
            &ReplaceMixEntrySourceDto::MixEntry {
                source_mix_id,
                source_entry_id: donor_id,
            },
        )
        .expect("substituição MIX -> MIX deve preservar nome e ID do alvo");
        assert_eq!(dto.mix_id, target_mix_id);
        assert!(dto.has_checksum);
        // rules.ini + keep.ini + LMD = 3 entradas.
        assert_eq!(dto.entries.len(), 3);

        let mut verified =
            MixArchive::open(File::open(&target_path).expect("reabertura MIX destino"))
                .expect("decodificação MIX destino");
        assert!(verified.has_checksum());
        assert!(verified.verify_checksum().expect("verificação SHA-1"));
        assert!(verified.find_entry_by_name(LMD_FILENAME).is_some());
        assert!(verified.find_entry_by_name("donor_asset.ini").is_none());
        assert_eq!(
            verified
                .find_entry_by_id(rules_id)
                .and_then(|entry| entry.name.as_deref()),
            Some("rules.ini")
        );
        assert_eq!(
            verified
                .read_entry_by_name("rules.ini")
                .expect("rules.ini atualizado a partir do MIX fonte"),
            b"[General]\nVersion=from_mix\n"
        );
        assert_eq!(
            verified
                .read_entry_by_name("keep.ini")
                .expect("keep.ini preservado"),
            b"[Keep]\nStay=1\n"
        );

        // Rejeita MIX aninhado em memória, LMD, entrada inexistente e arquivo inexistente.
        assert!(
            replace_entry_content_in_loaded_mix(
                &mut app_state,
                memory_mix_id,
                rules_id,
                &ReplaceMixEntrySourceDto::MixEntry {
                    source_mix_id,
                    source_entry_id: donor_id,
                },
            )
            .is_err()
        );
        assert!(
            replace_entry_content_in_loaded_mix(
                &mut app_state,
                target_mix_id,
                lmd_id,
                &ReplaceMixEntrySourceDto::MixEntry {
                    source_mix_id,
                    source_entry_id: donor_id,
                },
            )
            .is_err()
        );
        assert!(
            replace_entry_content_in_loaded_mix(
                &mut app_state,
                target_mix_id,
                0xDEAD_BEEF,
                &ReplaceMixEntrySourceDto::MixEntry {
                    source_mix_id,
                    source_entry_id: donor_id,
                },
            )
            .is_err()
        );
        assert!(
            replace_entry_content_in_loaded_mix(
                &mut app_state,
                target_mix_id,
                rules_id,
                &ReplaceMixEntrySourceDto::File {
                    path: root.join("missing.bin").to_string_lossy().into_owned(),
                },
            )
            .is_err()
        );

        let _ = fs::remove_dir_all(&root);
    }
}
