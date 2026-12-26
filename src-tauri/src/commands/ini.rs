//! Comandos IPC Tauri para abertura, edição, salvamento e validação cruzada de arquivos INI.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use ts_formats::ini::IniDocument;
use ts_mod_engine::validator::{DiagnosticSeverity, validate_ini_against_vfs};

use crate::commands::mix::{MixInfoDto, replace_entry_bytes_in_loaded_mix};
use crate::commands::{file_name_from_path, lock_state};
use crate::state::{AppState, LoadedIni};

/// Intervalo de linhas de uma seção `[Nome]` em um arquivo INI.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IniSectionDto {
    pub name: String,
    pub start_line: usize,
    pub end_line: usize,
}

/// Metadados, conteúdo textual e outline de seções de um documento INI aberto na sessão.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IniInfoDto {
    pub ini_id: u64,
    pub name: String,
    pub path: Option<String>,
    pub content: String,
    pub sections: Vec<IniSectionDto>,
}

/// Diagnóstico retornado pelo validador cruzado `rules.ini` ↔ `art.ini` ↔ VFS.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IniDiagnosticDto {
    pub file: String,
    pub line: usize,
    pub section: String,
    pub key: String,
    pub severity: String,
    pub code: String,
    pub message: String,
}

/// Decodifica bytes de texto INI preservando arquivos UTF-8 válidos e aplicando fallback lossy em legados ANSI.
pub(crate) fn decode_ini_bytes(bytes: Vec<u8>) -> String {
    match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(error) => String::from_utf8_lossy(error.as_bytes()).into_owned(),
    }
}

/// Extrai a lista de seções (`IniSectionDto`) a partir do conteúdo textual de um INI.
pub(crate) fn parse_ini_sections(content: &str) -> Vec<IniSectionDto> {
    let document = IniDocument::parse(content);
    document
        .sections
        .into_iter()
        .map(|section| IniSectionDto {
            name: section.name,
            start_line: section.start_line,
            end_line: section.end_line,
        })
        .collect()
}

/// Constrói `IniInfoDto` a partir de um `LoadedIni` registrado no estado global.
pub(crate) fn loaded_ini_to_dto(loaded: &LoadedIni) -> IniInfoDto {
    IniInfoDto {
        ini_id: loaded.id,
        name: loaded.name.clone(),
        path: loaded
            .path
            .as_ref()
            .map(|value| value.to_string_lossy().into_owned()),
        content: loaded.content.clone(),
        sections: parse_ini_sections(&loaded.content),
    }
}

/// Converte `DiagnosticSeverity` do motor de validação para o literal esperado pelo frontend.
fn severity_to_str(severity: DiagnosticSeverity) -> &'static str {
    match severity {
        DiagnosticSeverity::Error => "error",
        DiagnosticSeverity::Warning => "warning",
        DiagnosticSeverity::Info => "info",
    }
}

/// Localiza o conteúdo de `art.ini` (ou `artfs.ini`) nos documentos abertos ou no VFS do jogo.
fn resolve_companion_art(app_state: &AppState, current_name: &str) -> Option<String> {
    let lower_name = current_name.to_ascii_lowercase();
    let preferred_names: &[&str] = if lower_name == "firestrm.ini" {
        &["artfs.ini", "art.ini"]
    } else {
        &["art.ini", "artfs.ini"]
    };

    for candidate in preferred_names {
        if let Some(open_doc) = app_state
            .ini_documents
            .values()
            .find(|doc| doc.name.eq_ignore_ascii_case(candidate))
        {
            return Some(open_doc.content.clone());
        }
    }

    if let Some(vfs) = app_state.game_vfs.as_ref() {
        for candidate in preferred_names {
            if let Ok(bytes) = vfs.read_asset(candidate) {
                return Some(decode_ini_bytes(bytes));
            }
        }
    }

    None
}

/// Abre um arquivo `.ini` a partir do disco e registra o documento no estado da sessão.
#[tauri::command]
pub fn ini_open_file(path: String, state: State<'_, Mutex<AppState>>) -> Result<IniInfoDto, String> {
    let file_path = PathBuf::from(&path);
    let bytes = fs::read(&file_path)
        .map_err(|error| format!("falha ao ler arquivo INI '{path}': {error}"))?;
    let content = decode_ini_bytes(bytes);
    let name = file_name_from_path(&file_path);

    let mut app_state = lock_state(&state)?;
    let ini_id = app_state.allocate_id();
    let loaded = LoadedIni {
        id: ini_id,
        name,
        path: Some(file_path),
        content,
        dirty: false,
    };
    let dto = loaded_ini_to_dto(&loaded);
    app_state.ini_documents.insert(ini_id, loaded);
    Ok(dto)
}

/// Abre um arquivo `.ini` diretamente de uma entrada contida em um arquivo MIX aberto.
#[tauri::command]
pub fn ini_open_from_mix(
    mix_id: u64,
    entry_id: u32,
    state: State<'_, Mutex<AppState>>,
) -> Result<IniInfoDto, String> {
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
            .unwrap_or_else(|| format!("0x{entry_id:08X}.ini"));
        let bytes = mix
            .archive
            .read_entry_by_id(entry_id)
            .map_err(|error| format!("falha ao ler INI '{name}' do MIX: {error}"))?;
        (name, bytes)
    };

    let content = decode_ini_bytes(raw_bytes);
    let ini_id = app_state.allocate_id();
    let loaded = LoadedIni {
        id: ini_id,
        name: entry_name,
        path: None,
        content,
        dirty: false,
    };
    let dto = loaded_ini_to_dto(&loaded);
    app_state.ini_documents.insert(ini_id, loaded);
    Ok(dto)
}

/// Atualiza o conteúdo textual de um documento INI em memória e recalcula seu outline de seções.
#[tauri::command]
pub fn ini_update_content(
    ini_id: u64,
    content: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<Vec<IniSectionDto>, String> {
    let mut app_state = lock_state(&state)?;
    let doc = app_state
        .ini_documents
        .get_mut(&ini_id)
        .ok_or_else(|| format!("documento INI {ini_id} não encontrado na sessão"))?;

    doc.content = content;
    doc.dirty = true;
    Ok(parse_ini_sections(&doc.content))
}

/// Salva o conteúdo atual de um documento INI em disco no caminho especificado.
#[tauri::command]
pub fn ini_save(
    ini_id: u64,
    path: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<(), String> {
    let mut app_state = lock_state(&state)?;
    let doc = app_state
        .ini_documents
        .get_mut(&ini_id)
        .ok_or_else(|| format!("documento INI {ini_id} não encontrado na sessão"))?;

    let target = PathBuf::from(&path);
    if let Some(parent_dir) = target.parent()
        && !parent_dir.as_os_str().is_empty() {
            fs::create_dir_all(parent_dir).map_err(|error| {
                format!(
                    "falha ao criar diretório '{}': {error}",
                    parent_dir.display()
                )
            })?;
        }

    fs::write(&target, doc.content.as_bytes())
        .map_err(|error| format!("falha ao salvar INI '{path}': {error}"))?;
    doc.name = file_name_from_path(&target);
    doc.path = Some(target);
    doc.dirty = false;
    Ok(())
}

/// Salva o conteúdo atual de um documento INI diretamente em uma entrada de um arquivo MIX aberto (com suporte a MIX aninhado).
#[tauri::command]
pub fn ini_save_to_mix(
    ini_id: u64,
    mix_id: u64,
    entry_id: u32,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    let bytes = {
        let doc = app_state
            .ini_documents
            .get(&ini_id)
            .ok_or_else(|| format!("documento INI {ini_id} não encontrado na sessão"))?;
        doc.content.as_bytes().to_vec()
    };

    let dto = replace_entry_bytes_in_loaded_mix(&mut app_state, mix_id, entry_id, bytes)?;
    if let Some(doc) = app_state.ini_documents.get_mut(&ini_id) {
        doc.dirty = false;
    }
    Ok(dto)
}

/// Fecha e libera da memória um documento INI previamente aberto.
#[tauri::command]
pub fn ini_close(ini_id: u64, state: State<'_, Mutex<AppState>>) -> Result<(), String> {
    let mut app_state = lock_state(&state)?;
    app_state
        .ini_documents
        .remove(&ini_id)
        .ok_or_else(|| format!("documento INI {ini_id} não encontrado na sessão"))?;
    Ok(())
}

/// Executa o validador cruzado sobre o documento INI aberto usando o VFS do jogo e `art.ini` companheiro.
#[tauri::command]
pub fn ini_validate(
    ini_id: u64,
    state: State<'_, Mutex<AppState>>,
) -> Result<Vec<IniDiagnosticDto>, String> {
    let app_state = lock_state(&state)?;
    let doc = app_state
        .ini_documents
        .get(&ini_id)
        .ok_or_else(|| format!("documento INI {ini_id} não encontrado na sessão"))?;

    let companion_art = resolve_companion_art(&app_state, &doc.name);
    let diagnostics = validate_ini_against_vfs(
        &doc.name,
        &doc.content,
        app_state.game_vfs.as_ref(),
        companion_art.as_deref(),
    );

    Ok(diagnostics
        .into_iter()
        .map(|item| IniDiagnosticDto {
            file: item.file,
            line: item.line,
            section: item.section,
            key: item.key.unwrap_or_default(),
            severity: severity_to_str(item.severity).to_string(),
            code: item.code,
            message: item.message,
        })
        .collect())
}
