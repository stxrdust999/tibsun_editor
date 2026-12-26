//! Sincronização segura de artefatos de build para o diretório do jogo com backup automático e restauração byte-a-byte.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::builder::current_utc_iso8601;
use crate::manifest::ModManifest;

/// Nome do arquivo de estado persistido em `<backup_dir>/sync_state.json`.
const SYNC_STATE_FILENAME: &str = "sync_state.json";

/// Subpasta onde os arquivos originais do jogo são preservados antes da primeira sobrescrita.
const BACKUP_FILES_SUBDIR: &str = "files";

/// Registro individual no histórico de sincronizações e desativações do mod.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModSyncHistoryEntry {
    pub action: String,
    pub timestamp: String,
    pub files_count: usize,
    pub game_dir: String,
    #[serde(default)]
    pub message: String,
}

/// Estado atual de sincronização de um projeto de mod com a instalação do jogo.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct ModSyncStatus {
    pub active: bool,
    pub game_dir: Option<String>,
    pub last_synced_at: Option<String>,
    pub deployed_files: Vec<String>,
    pub backed_up_files: Vec<String>,
    pub history: Vec<ModSyncHistoryEntry>,
}

/// Copia os artefatos de `<build_dir>/stage/` para `game_dir`, fazendo backup prévio de arquivos originais.
pub fn sync_mod_to_game(
    project_dir: &Path,
    game_dir_override: Option<&Path>,
) -> Result<ModSyncStatus, String> {
    let manifest = ModManifest::load(project_dir)?;
    let game_dir = manifest
        .resolve_game_dir(game_dir_override)
        .ok_or_else(|| {
            "diretório do jogo não configurado em [mod].game_dir nem informado via override"
                .to_string()
        })?;

    if !game_dir.is_dir() {
        return Err(format!(
            "diretório do jogo inválido ou inexistente: '{}'",
            game_dir.display()
        ));
    }

    let stage_dir = manifest.stage_path(project_dir);
    if !stage_dir.is_dir() {
        return Err(format!(
            "diretório de stage inexistente ('{}'): execute o build antes de sincronizar",
            stage_dir.display()
        ));
    }

    let staged_files = collect_stage_files(&stage_dir)?;
    if staged_files.is_empty() {
        return Err(format!(
            "nenhum artefato encontrado em '{}': execute o build antes de sincronizar",
            stage_dir.display()
        ));
    }

    let backup_dir = manifest.backup_path(project_dir);
    let backup_files_dir = backup_dir.join(BACKUP_FILES_SUBDIR);
    fs::create_dir_all(&backup_files_dir).map_err(|error| {
        format!(
            "falha ao criar diretório de backups '{}': {error}",
            backup_files_dir.display()
        )
    })?;

    let mut status = load_sync_state(&backup_dir).unwrap_or_default();

    // Remove do game_dir artefatos anteriormente implantados que não existem mais no stage atual.
    let current_stage_names: Vec<String> = staged_files.iter().map(|(name, _)| name.clone()).collect();
    let stale_files: Vec<String> = status
        .deployed_files
        .iter()
        .filter(|deployed| !current_stage_names.iter().any(|name| name.eq_ignore_ascii_case(deployed)))
        .cloned()
        .collect();

    for stale in stale_files {
        let dest_path = game_dir.join(&stale);
        if dest_path.is_file() {
            let _ = fs::remove_file(&dest_path);
        }
        if let Some(backup_pos) = status
            .backed_up_files
            .iter()
            .position(|name| name.eq_ignore_ascii_case(&stale))
        {
            let backup_name = status.backed_up_files.remove(backup_pos);
            let backup_file = backup_files_dir.join(&backup_name);
            if backup_file.is_file() {
                fs::copy(&backup_file, game_dir.join(&backup_name)).map_err(|error| {
                    format!(
                        "falha ao restaurar backup '{}' de arquivo removido do stage: {error}",
                        backup_name
                    )
                })?;
                let _ = fs::remove_file(&backup_file);
            }
        }
        status
            .deployed_files
            .retain(|name| !name.eq_ignore_ascii_case(&stale));
    }

    // Copia cada arquivo do stage preservando backup original antes da primeira sobrescrita.
    for (file_name, stage_path) in &staged_files {
        let dest_path = game_dir.join(file_name);
        let already_backed_up = status
            .backed_up_files
            .iter()
            .any(|name| name.eq_ignore_ascii_case(file_name));
        let already_deployed = status
            .deployed_files
            .iter()
            .any(|name| name.eq_ignore_ascii_case(file_name));

        if dest_path.is_file() && !already_backed_up && !already_deployed {
            let backup_dest = backup_files_dir.join(file_name);
            fs::copy(&dest_path, &backup_dest).map_err(|error| {
                format!(
                    "falha ao criar backup de '{}' em '{}': {error}",
                    dest_path.display(),
                    backup_dest.display()
                )
            })?;
            status.backed_up_files.push(file_name.clone());
        }

        fs::copy(stage_path, &dest_path).map_err(|error| {
            format!(
                "falha ao copiar '{}' para '{}': {error}",
                stage_path.display(),
                dest_path.display()
            )
        })?;

        if !already_deployed {
            status.deployed_files.push(file_name.clone());
        }
    }

    status.deployed_files.sort();
    status.backed_up_files.sort();

    let timestamp = current_utc_iso8601();
    let game_dir_str = game_dir.to_string_lossy().to_string();
    status.active = true;
    status.game_dir = Some(game_dir_str.clone());
    status.last_synced_at = Some(timestamp.clone());
    let deployed_count = staged_files.len();
    let backed_up_count = status.backed_up_files.len();
    status.history.push(ModSyncHistoryEntry {
        action: "sync".to_string(),
        timestamp,
        files_count: deployed_count,
        game_dir: game_dir_str,
        message: format!(
            "Sincronizados {deployed_count} arquivo(s) ({backed_up_count} backup(s) preservado(s))"
        ),
    });

    save_sync_state(&backup_dir, &status)?;
    Ok(status)
}

/// Remove todos os arquivos implantados pelo mod e restaura byte-a-byte os originais de `<backup_dir>/files/`.
pub fn deactivate_mod(project_dir: &Path) -> Result<ModSyncStatus, String> {
    let manifest = ModManifest::load(project_dir)?;
    let backup_dir = manifest.backup_path(project_dir);
    let backup_files_dir = backup_dir.join(BACKUP_FILES_SUBDIR);

    let mut status = load_sync_state(&backup_dir).unwrap_or_default();
    if !status.active && status.deployed_files.is_empty() && status.backed_up_files.is_empty() {
        return Ok(status);
    }

    let game_dir_str = status
        .game_dir
        .clone()
        .or_else(|| manifest.mod_info.game_dir.clone())
        .ok_or_else(|| "diretório do jogo desconhecido no estado de sincronização".to_string())?;
    let game_dir = PathBuf::from(&game_dir_str);

    let affected_count = status.deployed_files.len();

    // 1. Remove arquivos implantados pelo mod.
    for file_name in &status.deployed_files {
        let dest_path = game_dir.join(file_name);
        if dest_path.is_file() {
            fs::remove_file(&dest_path).map_err(|error| {
                format!(
                    "falha ao remover arquivo implantado '{}': {error}",
                    dest_path.display()
                )
            })?;
        }
    }

    // 2. Restaura todos os backups originais byte-a-byte.
    for file_name in &status.backed_up_files {
        let backup_file = backup_files_dir.join(file_name);
        let dest_path = game_dir.join(file_name);
        if backup_file.is_file() {
            fs::copy(&backup_file, &dest_path).map_err(|error| {
                format!(
                    "falha ao restaurar backup '{}' para '{}': {error}",
                    backup_file.display(),
                    dest_path.display()
                )
            })?;
            fs::remove_file(&backup_file).map_err(|error| {
                format!(
                    "falha ao limpar backup restaurado '{}': {error}",
                    backup_file.display()
                )
            })?;
        }
    }

    let restored_count = status.backed_up_files.len();
    status.active = false;
    status.deployed_files.clear();
    status.backed_up_files.clear();
    status.history.push(ModSyncHistoryEntry {
        action: "deactivate".to_string(),
        timestamp: current_utc_iso8601(),
        files_count: affected_count,
        game_dir: game_dir_str,
        message: format!(
            "Mod desativado: {affected_count} arquivo(s) removido(s) e {restored_count} backup(s) restaurado(s)"
        ),
    });

    save_sync_state(&backup_dir, &status)?;
    Ok(status)
}

/// Retorna o estado atual de sincronização do projeto de mod.
pub fn get_sync_status(project_dir: &Path) -> Result<ModSyncStatus, String> {
    let manifest = ModManifest::load(project_dir)?;
    let backup_dir = manifest.backup_path(project_dir);
    if let Some(status) = load_sync_state(&backup_dir) {
        return Ok(status);
    }

    Ok(ModSyncStatus {
        active: false,
        game_dir: manifest.mod_info.game_dir,
        last_synced_at: None,
        deployed_files: Vec::new(),
        backed_up_files: Vec::new(),
        history: Vec::new(),
    })
}

/// Coleta todos os arquivos regulares no diretório de stage em ordem determinística.
fn collect_stage_files(stage_dir: &Path) -> Result<Vec<(String, PathBuf)>, String> {
    let entries = fs::read_dir(stage_dir).map_err(|error| {
        format!(
            "falha ao ler diretório de stage '{}': {error}",
            stage_dir.display()
        )
    })?;

    let mut files: Vec<(String, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            let name = entry.file_name().to_string_lossy().to_string();
            files.push((name, path));
        }
    }
    files.sort_by(|left, right| left.0.cmp(&right.0));
    Ok(files)
}

/// Lê `sync_state.json` a partir de `backup_dir`, se existir.
fn load_sync_state(backup_dir: &Path) -> Option<ModSyncStatus> {
    let path = backup_dir.join(SYNC_STATE_FILENAME);
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

/// Grava `sync_state.json` em `backup_dir`.
fn save_sync_state(backup_dir: &Path, status: &ModSyncStatus) -> Result<(), String> {
    fs::create_dir_all(backup_dir).map_err(|error| {
        format!(
            "falha ao criar diretório de backup '{}': {error}",
            backup_dir.display()
        )
    })?;
    let path = backup_dir.join(SYNC_STATE_FILENAME);
    let serialized = serde_json::to_string_pretty(status)
        .map_err(|error| format!("falha ao serializar estado de sincronização: {error}"))?;
    fs::write(&path, serialized).map_err(|error| {
        format!(
            "falha ao gravar estado de sincronização '{}': {error}",
            path.display()
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    use crate::builder::build_mod_project;
    use crate::manifest::IniMergeMode;

    fn create_temp_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("relógio do sistema")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("ts_mod_sync_{prefix}_{unique}"));
        fs::create_dir_all(&dir).expect("criar tempdir");
        dir
    }

    #[test]
    fn sync_and_deactivate_restores_original_files_byte_for_byte() {
        let root = create_temp_dir("roundtrip");
        let game_dir = root.join("game");
        let project_dir = root.join("mod_proj");
        fs::create_dir_all(&game_dir).expect("criar game_dir");

        let original_rules = b"; Original rules.ini\r\n[General]\r\nName=Original\r\n".to_vec();
        fs::write(game_dir.join("rules.ini"), &original_rules).expect("gravar rules.ini original");

        ModManifest::init_scaffold(
            &project_dir,
            "Sync Test Mod",
            Some(game_dir.to_string_lossy().to_string()),
            Some("expand02.mix".to_string()),
            IniMergeMode::Merge,
        )
        .expect("init scaffold");

        fs::write(project_dir.join("assets/custom.shp"), b"FAKE_SHP_BYTES")
            .expect("gravar asset");
        fs::write(
            project_dir.join("ini/rules.ini"),
            "[General]\r\nName=Modded\r\n",
        )
        .expect("gravar delta rules.ini");

        build_mod_project(&project_dir, None, false).expect("build");

        // 1º sync: faz backup de rules.ini e implanta rules.ini + expand02.mix.
        let status_1 = sync_mod_to_game(&project_dir, None).expect("1º sync");
        assert!(status_1.active);
        assert_eq!(status_1.backed_up_files, vec!["rules.ini".to_string()]);
        assert_eq!(
            status_1.deployed_files,
            vec!["expand02.mix".to_string(), "rules.ini".to_string()]
        );
        assert!(game_dir.join("expand02.mix").is_file());
        assert!(
            fs::read_to_string(game_dir.join("rules.ini"))
                .expect("ler rules.ini modificado")
                .contains("Name=Modded")
        );

        // 2º sync após editar delta: NÃO deve sobrescrever o backup original de rules.ini!
        fs::write(
            project_dir.join("ini/rules.ini"),
            "[General]\r\nName=ModdedV2\r\n",
        )
        .expect("atualizar delta");
        build_mod_project(&project_dir, None, false).expect("2º build");
        let status_2 = sync_mod_to_game(&project_dir, None).expect("2º sync");
        assert!(status_2.active);
        assert_eq!(status_2.backed_up_files, vec!["rules.ini".to_string()]);
        assert_eq!(status_2.history.len(), 2);

        // Desativação: remove expand02.mix e restaura rules.ini original byte-a-byte.
        let deactivated = deactivate_mod(&project_dir).expect("deactivate");
        assert!(!deactivated.active);
        assert!(deactivated.deployed_files.is_empty());
        assert!(deactivated.backed_up_files.is_empty());
        assert!(!game_dir.join("expand02.mix").exists());
        assert_eq!(
            fs::read(game_dir.join("rules.ini")).expect("ler rules.ini restaurado"),
            original_rules
        );

        let persisted = get_sync_status(&project_dir).expect("ler status");
        assert!(!persisted.active);
        assert_eq!(persisted.history.len(), 3);

        let _ = fs::remove_dir_all(&root);
    }
}
