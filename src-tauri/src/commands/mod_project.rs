//! Comandos IPC Tauri v2 para ciclo de vida de projetos de mod (`tibsun.mod.toml`), build incremental, sync e file watcher.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use ts_mod_engine::vfs::GameVfs;
use ts_mod_engine::{
    DiagnosticSeverity, IniMergeMode, IniMergeSummary, ModBuildConfig, ModBuildReport, ModManifest,
    ModMetadata, ModPaths, ModSyncHistoryEntry, ModSyncStatus, SpriteCompileRule,
    SpriteCompressionMode, SpriteDitherMode, build_mod_project, deactivate_mod, get_sync_status,
    sync_mod_to_game,
};

use crate::commands::ini::IniDiagnosticDto;
use crate::commands::lock_state;
use crate::state::{AppState, LoadedModProject, LoadedPalette};
use crate::watcher::ModWatcherHandle;

/// Regra `[[sprites]]` exposta ao frontend via IPC.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpriteCompileRuleDto {
    pub source: String,
    pub output: String,
    pub palette: Option<String>,
    pub compression: SpriteCompressionMode,
    pub dither: SpriteDitherMode,
    pub columns: u32,
    pub rows: u32,
}

/// Representação achatada e editável de `tibsun.mod.toml` exposta via IPC.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModManifestDto {
    pub name: String,
    pub version: String,
    pub author: String,
    pub description: String,
    pub game_dir: Option<String>,
    pub assets_dir: String,
    pub ini_dir: String,
    pub build_dir: String,
    pub backup_dir: String,
    pub target_mix: Option<String>,
    pub ini_mode: IniMergeMode,
    pub deploy_loose_ini: bool,
    pub include_lmd: bool,
    pub checksum: bool,
    pub default_palette: String,
    pub validate_before_pack: bool,
    pub sprites: Vec<SpriteCompileRuleDto>,
}

/// Estatísticas de merge INI por arquivo retornadas no relatório de build.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModIniMergeSummaryDto {
    pub file_name: String,
    pub mode: IniMergeMode,
    pub sections_added: usize,
    pub sections_updated: usize,
    pub keys_set: usize,
    pub keys_removed: usize,
    pub list_items_appended: usize,
}

/// Relatório completo de execução do build incremental de um projeto de mod.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModBuildReportDto {
    pub success: bool,
    pub duration_ms: u64,
    pub compiled_sprites: Vec<String>,
    pub skipped_sprites: Vec<String>,
    pub packed_files: Vec<String>,
    pub loose_files: Vec<String>,
    pub ini_merges: Vec<ModIniMergeSummaryDto>,
    pub diagnostics: Vec<IniDiagnosticDto>,
    pub output_mix_path: Option<String>,
    pub stage_dir: String,
    pub built_at: String,
}

/// Entrada individual do histórico de sincronizações e rollbacks do mod.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModSyncHistoryEntryDto {
    pub timestamp: String,
    pub action: String,
    pub game_dir: String,
    pub files_count: usize,
    pub message: String,
}

/// Estado atual de sincronização e backups protegidos do projeto de mod.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModSyncStatusDto {
    pub active: bool,
    pub game_dir: Option<String>,
    pub last_synced_at: Option<String>,
    pub deployed_files: Vec<String>,
    pub backed_up_files: Vec<String>,
    pub history: Vec<ModSyncHistoryEntryDto>,
}

/// Snapshot completo do projeto de mod atualmente aberto na sessão.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModProjectStatusDto {
    pub project_dir: String,
    pub manifest_path: String,
    pub manifest: ModManifestDto,
    pub sync_status: ModSyncStatusDto,
    pub last_build: Option<ModBuildReportDto>,
    pub watch_enabled: bool,
    pub hot_sync_enabled: bool,
}

/// Metadados de um arquivo INI ou asset pertencente ao projeto de mod.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModProjectFileDto {
    pub relative_path: String,
    pub full_path: String,
    pub name: String,
    pub category: String,
    pub kind: String,
    pub size: u64,
}

/// Converte `ModManifest` do domínio para `ModManifestDto` camelCase.
pub(crate) fn manifest_to_dto(manifest: &ModManifest) -> ModManifestDto {
    ModManifestDto {
        name: manifest.mod_info.name.clone(),
        version: manifest.mod_info.version.clone(),
        author: manifest.mod_info.author.clone(),
        description: manifest.mod_info.description.clone(),
        game_dir: manifest.mod_info.game_dir.clone(),
        assets_dir: manifest.paths.assets_dir.clone(),
        ini_dir: manifest.paths.ini_dir.clone(),
        build_dir: manifest.paths.build_dir.clone(),
        backup_dir: manifest.paths.backup_dir.clone(),
        target_mix: manifest.build.target_mix.clone(),
        ini_mode: manifest.build.ini_mode,
        deploy_loose_ini: manifest.build.deploy_loose_ini,
        include_lmd: manifest.build.include_lmd,
        checksum: manifest.build.checksum,
        default_palette: manifest.build.default_palette.clone(),
        validate_before_pack: manifest.build.validate_before_pack,
        sprites: manifest
            .sprites
            .iter()
            .map(|rule| SpriteCompileRuleDto {
                source: rule.source.clone(),
                output: rule.output.clone(),
                palette: rule.palette.clone(),
                compression: rule.compression,
                dither: rule.dither,
                columns: rule.columns,
                rows: rule.rows,
            })
            .collect(),
    }
}

/// Converte `ModManifestDto` recebido do frontend de volta para `ModManifest`.
fn dto_to_manifest(dto: ModManifestDto) -> ModManifest {
    ModManifest {
        mod_info: ModMetadata {
            name: dto.name,
            version: dto.version,
            author: dto.author,
            description: dto.description,
            game_dir: dto.game_dir.filter(|value| !value.trim().is_empty()),
        },
        paths: ModPaths {
            assets_dir: dto.assets_dir,
            ini_dir: dto.ini_dir,
            build_dir: dto.build_dir,
            backup_dir: dto.backup_dir,
        },
        build: ModBuildConfig {
            target_mix: dto.target_mix.filter(|value| !value.trim().is_empty()),
            ini_mode: dto.ini_mode,
            deploy_loose_ini: dto.deploy_loose_ini,
            include_lmd: dto.include_lmd,
            checksum: dto.checksum,
            default_palette: dto.default_palette,
            validate_before_pack: dto.validate_before_pack,
        },
        sprites: dto
            .sprites
            .into_iter()
            .map(|rule| SpriteCompileRule {
                source: rule.source,
                output: rule.output,
                palette: rule.palette.filter(|value| !value.trim().is_empty()),
                compression: rule.compression,
                dither: rule.dither,
                columns: rule.columns,
                rows: rule.rows,
            })
            .collect(),
    }
}

/// Converte `IniMergeSummary` do motor para `ModIniMergeSummaryDto`.
fn ini_merge_summary_to_dto(summary: &IniMergeSummary) -> ModIniMergeSummaryDto {
    ModIniMergeSummaryDto {
        file_name: summary.file_name.clone(),
        mode: summary.mode,
        sections_added: summary.sections_added,
        sections_updated: summary.sections_updated,
        keys_set: summary.keys_set,
        keys_removed: summary.keys_removed,
        list_items_appended: summary.list_items_appended,
    }
}

/// Converte `DiagnosticSeverity` para o literal esperado pelo frontend.
fn severity_to_str(severity: DiagnosticSeverity) -> &'static str {
    match severity {
        DiagnosticSeverity::Error => "error",
        DiagnosticSeverity::Warning => "warning",
        DiagnosticSeverity::Info => "info",
    }
}

/// Converte `ModBuildReport` do motor para `ModBuildReportDto`.
pub(crate) fn build_report_to_dto(report: &ModBuildReport) -> ModBuildReportDto {
    ModBuildReportDto {
        success: report.success,
        duration_ms: report.duration_ms,
        compiled_sprites: report.compiled_sprites.clone(),
        skipped_sprites: report.skipped_sprites.clone(),
        packed_files: report.packed_files.clone(),
        loose_files: report.loose_files.clone(),
        ini_merges: report
            .ini_merges
            .iter()
            .map(ini_merge_summary_to_dto)
            .collect(),
        diagnostics: report
            .diagnostics
            .iter()
            .map(|item| IniDiagnosticDto {
                file: item.file.clone(),
                line: item.line,
                section: item.section.clone(),
                key: item.key.clone().unwrap_or_default(),
                severity: severity_to_str(item.severity).to_string(),
                code: item.code.clone(),
                message: item.message.clone(),
            })
            .collect(),
        output_mix_path: report.output_mix_path.clone(),
        stage_dir: report.stage_dir.clone(),
        built_at: report.built_at.clone(),
    }
}

/// Converte `ModSyncHistoryEntry` para `ModSyncHistoryEntryDto`.
fn sync_history_entry_to_dto(entry: &ModSyncHistoryEntry) -> ModSyncHistoryEntryDto {
    ModSyncHistoryEntryDto {
        timestamp: entry.timestamp.clone(),
        action: entry.action.clone(),
        game_dir: entry.game_dir.clone(),
        files_count: entry.files_count,
        message: entry.message.clone(),
    }
}

/// Converte `ModSyncStatus` do motor para `ModSyncStatusDto`.
pub(crate) fn sync_status_to_dto(status: &ModSyncStatus) -> ModSyncStatusDto {
    ModSyncStatusDto {
        active: status.active,
        game_dir: status.game_dir.clone(),
        last_synced_at: status.last_synced_at.clone(),
        deployed_files: status.deployed_files.clone(),
        backed_up_files: status.backed_up_files.clone(),
        history: status
            .history
            .iter()
            .map(sync_history_entry_to_dto)
            .collect(),
    }
}

/// Constrói `ModProjectStatusDto` a partir do projeto carregado em `AppState`.
fn build_project_status_dto(project: &LoadedModProject) -> Result<ModProjectStatusDto, String> {
    let sync_status = get_sync_status(&project.project_dir)?;
    let manifest_path = ModManifest::manifest_path(&project.project_dir);

    Ok(ModProjectStatusDto {
        project_dir: project.project_dir.to_string_lossy().into_owned(),
        manifest_path: manifest_path.to_string_lossy().into_owned(),
        manifest: manifest_to_dto(&project.manifest),
        sync_status: sync_status_to_dto(&sync_status),
        last_build: project.last_build.as_ref().map(build_report_to_dto),
        watch_enabled: project.watch_enabled,
        hot_sync_enabled: project.hot_sync_enabled,
    })
}

/// Remonta `AppState.game_vfs` (e atualiza paletas indexadas) usando `game_dir` e `mod_dir` opcional.
fn remount_game_vfs(app_state: &mut AppState, game_dir: &Path, mod_dir: Option<&Path>) {
    if !game_dir.is_dir() {
        return;
    }

    let Ok(vfs) = GameVfs::from_game_dir(game_dir, mod_dir) else {
        return;
    };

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

    app_state.game_dir = Some(game_dir.to_path_buf());
    app_state.game_vfs = Some(vfs);
}

/// Infere o tipo lógico (`MixEntryKind`) a partir da extensão do arquivo do projeto.
fn infer_file_kind(file_name: &str) -> String {
    let extension = Path::new(file_name)
        .extension()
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

/// Coleta recursivamente todos os arquivos regulares de `dir` convertendo-os para `ModProjectFileDto`.
fn collect_project_files_recursive(
    project_dir: &Path,
    dir: &Path,
    category: &str,
    output: &mut Vec<ModProjectFileDto>,
) -> Result<(), String> {
    if !dir.is_dir() {
        return Ok(());
    }

    let entries = fs::read_dir(dir).map_err(|error| {
        format!(
            "falha ao listar diretório do projeto '{}': {error}",
            dir.display()
        )
    })?;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_project_files_recursive(project_dir, &path, category, output)?;
            continue;
        }
        if !path.is_file() {
            continue;
        }

        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }

        let size = fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
        let relative_path = path
            .strip_prefix(project_dir)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");

        output.push(ModProjectFileDto {
            relative_path,
            full_path: path.to_string_lossy().into_owned(),
            kind: infer_file_kind(&name),
            name,
            category: category.to_string(),
            size,
        });
    }

    Ok(())
}

/// Inicializa um novo projeto de mod (`tibsun.mod.toml`, `assets/`, `ini/`, `.gitignore`) e abre-o na sessão.
#[tauri::command]
pub fn mod_project_init(
    project_dir: String,
    name: String,
    game_dir: Option<String>,
    target_mix: Option<String>,
    ini_mode: IniMergeMode,
    state: State<'_, Mutex<AppState>>,
) -> Result<ModProjectStatusDto, String> {
    let dir_path = PathBuf::from(&project_dir);
    let manifest = ModManifest::init_scaffold(&dir_path, &name, game_dir, target_mix, ini_mode)?;

    let old_watcher = {
        let mut app_state = lock_state(&state)?;
        app_state.project_watcher.take()
    };
    drop(old_watcher);

    let mut app_state = lock_state(&state)?;
    let resolved_game_dir = manifest
        .resolve_game_dir(None)
        .or_else(|| app_state.game_dir.clone());
    if let Some(ref active_game_dir) = resolved_game_dir {
        remount_game_vfs(&mut app_state, active_game_dir, Some(&dir_path));
    }

    let loaded = LoadedModProject {
        project_dir: dir_path,
        manifest,
        last_build: None,
        watch_enabled: false,
        hot_sync_enabled: false,
    };
    let dto = build_project_status_dto(&loaded)?;
    app_state.active_project = Some(loaded);
    Ok(dto)
}

/// Abre um projeto de mod existente (`tibsun.mod.toml`) e remonta o `GameVfs` com a camada do mod.
#[tauri::command]
pub fn mod_project_open(
    project_dir: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<ModProjectStatusDto, String> {
    let dir_path = PathBuf::from(&project_dir);
    let manifest = ModManifest::load(&dir_path)?;

    let old_watcher = {
        let mut app_state = lock_state(&state)?;
        app_state.project_watcher.take()
    };
    drop(old_watcher);

    let mut app_state = lock_state(&state)?;
    let resolved_game_dir = manifest
        .resolve_game_dir(None)
        .or_else(|| app_state.game_dir.clone());
    if let Some(ref active_game_dir) = resolved_game_dir {
        remount_game_vfs(&mut app_state, active_game_dir, Some(&dir_path));
    }

    let loaded = LoadedModProject {
        project_dir: dir_path,
        manifest,
        last_build: None,
        watch_enabled: false,
        hot_sync_enabled: false,
    };
    let dto = build_project_status_dto(&loaded)?;
    app_state.active_project = Some(loaded);
    Ok(dto)
}

/// Fecha o projeto de mod ativo, encerra o file watcher e remonta o `GameVfs` sem camada de mod.
#[tauri::command]
pub fn mod_project_close(state: State<'_, Mutex<AppState>>) -> Result<(), String> {
    let old_watcher = {
        let mut app_state = lock_state(&state)?;
        app_state.active_project = None;
        app_state.project_watcher.take()
    };
    // Encerra a thread do watcher fora do lock de AppState para evitar deadlock.
    drop(old_watcher);

    let mut app_state = lock_state(&state)?;
    if let Some(game_dir) = app_state.game_dir.clone() {
        remount_game_vfs(&mut app_state, &game_dir, None);
    }

    Ok(())
}

/// Retorna o status completo do projeto de mod ativo ou `None` se nenhum projeto estiver aberto.
#[tauri::command]
pub fn mod_project_get_status(
    state: State<'_, Mutex<AppState>>,
) -> Result<Option<ModProjectStatusDto>, String> {
    let app_state = lock_state(&state)?;
    match app_state.active_project.as_ref() {
        Some(project) => Ok(Some(build_project_status_dto(project)?)),
        None => Ok(None),
    }
}

/// Persiste alterações no manifesto `tibsun.mod.toml` do projeto ativo e reinicia o watcher se estiver ativo.
#[tauri::command]
pub fn mod_project_save_manifest(
    manifest: ModManifestDto,
    app_handle: AppHandle,
    state: State<'_, Mutex<AppState>>,
) -> Result<ModProjectStatusDto, String> {
    let updated_manifest = dto_to_manifest(manifest);
    updated_manifest.validate()?;

    let (project_dir, was_watching, hot_sync_enabled, old_watcher) = {
        let mut app_state = lock_state(&state)?;
        let active = app_state
            .active_project
            .as_ref()
            .ok_or_else(|| "nenhum projeto de mod aberto na sessão".to_string())?;
        let dir = active.project_dir.clone();
        let watch = active.watch_enabled;
        let hot_sync = active.hot_sync_enabled;
        let watcher = if watch {
            app_state.project_watcher.take()
        } else {
            None
        };
        (dir, watch, hot_sync, watcher)
    };

    drop(old_watcher);
    updated_manifest.save(&project_dir)?;

    let new_watcher = if was_watching {
        Some(ModWatcherHandle::start(
            app_handle,
            project_dir.clone(),
            &updated_manifest,
            hot_sync_enabled,
        )?)
    } else {
        None
    };

    let mut app_state = lock_state(&state)?;
    let resolved_game_dir = updated_manifest
        .resolve_game_dir(None)
        .or_else(|| app_state.game_dir.clone());
    if let Some(ref active_game_dir) = resolved_game_dir {
        remount_game_vfs(&mut app_state, active_game_dir, Some(&project_dir));
    }

    if let Some(watcher) = new_watcher {
        app_state.project_watcher = Some(watcher);
    }

    let active = app_state
        .active_project
        .as_mut()
        .ok_or_else(|| "nenhum projeto de mod aberto na sessão".to_string())?;
    active.manifest = updated_manifest;
    build_project_status_dto(active)
}

/// Executa o build incremental (ou completo quando `force_rebuild = true`) do projeto de mod ativo.
#[tauri::command]
pub fn mod_project_build(
    force_rebuild: bool,
    state: State<'_, Mutex<AppState>>,
) -> Result<ModBuildReportDto, String> {
    let (project_dir, game_dir_override) = {
        let app_state = lock_state(&state)?;
        let active = app_state
            .active_project
            .as_ref()
            .ok_or_else(|| "nenhum projeto de mod aberto na sessão".to_string())?;
        let override_dir = if active.manifest.mod_info.game_dir.is_some() {
            None
        } else {
            app_state.game_dir.clone()
        };
        (active.project_dir.clone(), override_dir)
    };

    let report = build_mod_project(&project_dir, game_dir_override.as_deref(), force_rebuild)?;
    let dto = build_report_to_dto(&report);

    let mut app_state = lock_state(&state)?;
    if let Some(active) = app_state.active_project.as_mut()
        && active.project_dir == project_dir
    {
        active.last_build = Some(report);
    }

    Ok(dto)
}

/// Sincroniza os artefatos de stage do projeto ativo para a pasta do jogo preservando backups originais.
#[tauri::command]
pub fn mod_project_sync(
    game_dir_override: Option<String>,
    state: State<'_, Mutex<AppState>>,
) -> Result<ModSyncStatusDto, String> {
    let (project_dir, resolved_override) = {
        let app_state = lock_state(&state)?;
        let active = app_state
            .active_project
            .as_ref()
            .ok_or_else(|| "nenhum projeto de mod aberto na sessão".to_string())?;
        let explicit_override = game_dir_override
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .map(PathBuf::from);
        let fallback_override = if explicit_override.is_some() {
            explicit_override
        } else if active.manifest.mod_info.game_dir.is_some() {
            None
        } else {
            app_state.game_dir.clone()
        };
        (active.project_dir.clone(), fallback_override)
    };

    let sync_status = sync_mod_to_game(&project_dir, resolved_override.as_deref())?;
    Ok(sync_status_to_dto(&sync_status))
}

/// Desativa o mod no diretório do jogo removendo artefatos implantados e restaurando backups originais.
#[tauri::command]
pub fn mod_project_deactivate(
    state: State<'_, Mutex<AppState>>,
) -> Result<ModSyncStatusDto, String> {
    let project_dir = {
        let app_state = lock_state(&state)?;
        app_state
            .active_project
            .as_ref()
            .ok_or_else(|| "nenhum projeto de mod aberto na sessão".to_string())?
            .project_dir
            .clone()
    };

    let sync_status = deactivate_mod(&project_dir)?;
    Ok(sync_status_to_dto(&sync_status))
}

/// Liga ou desliga o file watcher e o modo Hot-Sync automático do projeto de mod ativo.
#[tauri::command]
pub fn mod_project_set_watch(
    enabled: bool,
    hot_sync: bool,
    app_handle: AppHandle,
    state: State<'_, Mutex<AppState>>,
) -> Result<ModProjectStatusDto, String> {
    let effective_hot_sync = enabled && hot_sync;

    let (project_dir, manifest, old_watcher, reuse_existing) = {
        let mut app_state = lock_state(&state)?;
        let active = app_state
            .active_project
            .as_ref()
            .ok_or_else(|| "nenhum projeto de mod aberto na sessão".to_string())?;
        let dir = active.project_dir.clone();
        let manifest_clone = active.manifest.clone();

        if enabled && let Some(existing) = app_state.project_watcher.as_ref() {
            existing.set_hot_sync(effective_hot_sync);
            (dir, manifest_clone, None, true)
        } else {
            let watcher = app_state.project_watcher.take();
            (dir, manifest_clone, watcher, false)
        }
    };

    drop(old_watcher);

    let started_watcher = if enabled && !reuse_existing {
        Some(ModWatcherHandle::start(
            app_handle,
            project_dir,
            &manifest,
            effective_hot_sync,
        )?)
    } else {
        None
    };

    let mut app_state = lock_state(&state)?;
    if let Some(watcher) = started_watcher {
        app_state.project_watcher = Some(watcher);
    }

    let active = app_state
        .active_project
        .as_mut()
        .ok_or_else(|| "nenhum projeto de mod aberto na sessão".to_string())?;
    active.watch_enabled = enabled;
    active.hot_sync_enabled = effective_hot_sync;

    build_project_status_dto(active)
}

/// Lista recursivamente todos os arquivos de `ini_dir` (`"ini"`) e `assets_dir` (`"asset"`) do projeto ativo.
#[tauri::command]
pub fn mod_project_list_files(
    state: State<'_, Mutex<AppState>>,
) -> Result<Vec<ModProjectFileDto>, String> {
    let (project_dir, ini_dir, assets_dir) = {
        let app_state = lock_state(&state)?;
        let active = app_state
            .active_project
            .as_ref()
            .ok_or_else(|| "nenhum projeto de mod aberto na sessão".to_string())?;
        (
            active.project_dir.clone(),
            active.manifest.ini_path(&active.project_dir),
            active.manifest.assets_path(&active.project_dir),
        )
    };

    let mut files = Vec::new();
    collect_project_files_recursive(&project_dir, &ini_dir, "ini", &mut files)?;
    collect_project_files_recursive(&project_dir, &assets_dir, "asset", &mut files)?;

    files.sort_by(|left, right| {
        let left_rank = if left.category == "ini" { 0u8 } else { 1u8 };
        let right_rank = if right.category == "ini" { 0u8 } else { 1u8 };
        left_rank.cmp(&right_rank).then_with(|| {
            left.relative_path
                .to_ascii_lowercase()
                .cmp(&right.relative_path.to_ascii_lowercase())
        })
    });

    Ok(files)
}
