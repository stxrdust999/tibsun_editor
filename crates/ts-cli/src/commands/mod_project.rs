//! Subcomandos CLI para gerenciamento de projetos de mod (`tibsun-cli mod ...`).

use std::path::Path;

use ts_mod_engine::{
    DiagnosticSeverity, IniMergeMode, ModManifest, build_mod_project, deactivate_mod,
    sync_mod_to_game, validate_mod_project,
};

use crate::error::{CliError, CliResult};

/// Inicializa o scaffold completo de um projeto de mod em `project_dir`.
pub fn run_init(
    project_dir: &Path,
    name: &str,
    game_dir: Option<&Path>,
    target_mix: Option<&str>,
    ini_mode: IniMergeMode,
) -> CliResult<()> {
    let manifest = ModManifest::init_scaffold(
        project_dir,
        name,
        game_dir.map(|path| path.to_string_lossy().to_string()),
        target_mix.map(str::to_string),
        ini_mode,
    )
    .map_err(CliError::InvalidArgument)?;

    println!(
        "Initialized mod project '{}' in {} (target_mix={:?}, ini_mode={:?})",
        manifest.mod_info.name,
        project_dir.display(),
        manifest.build.target_mix,
        manifest.build.ini_mode
    );
    Ok(())
}

/// Executa o build incremental (ou forçado) de um projeto de mod e exibe o resumo.
pub fn run_build(
    project_dir: &Path,
    game_dir_override: Option<&Path>,
    force_rebuild: bool,
) -> CliResult<()> {
    let report = build_mod_project(project_dir, game_dir_override, force_rebuild)
        .map_err(CliError::InvalidArgument)?;

    let error_count = report
        .diagnostics
        .iter()
        .filter(|diag| diag.severity == DiagnosticSeverity::Error)
        .count();
    let warning_count = report
        .diagnostics
        .iter()
        .filter(|diag| diag.severity == DiagnosticSeverity::Warning)
        .count();

    println!(
        "Build finished in {} ms (compiled_sprites={}, skipped_sprites={}, packed={}, loose={})",
        report.duration_ms,
        report.compiled_sprites.len(),
        report.skipped_sprites.len(),
        report.packed_files.len(),
        report.loose_files.len()
    );
    if let Some(ref mix_path) = report.output_mix_path {
        println!("Output MIX: {mix_path}");
    }
    println!("Stage dir: {}", report.stage_dir);
    for merge in &report.ini_merges {
        println!(
            "  INI {} ({:?}): +{} sections, ~{} sections, {} keys set, {} removed, {} list items appended",
            merge.file_name,
            merge.mode,
            merge.sections_added,
            merge.sections_updated,
            merge.keys_set,
            merge.keys_removed,
            merge.list_items_appended
        );
    }
    println!(
        "Diagnostics: {} error(s), {} warning(s)",
        error_count, warning_count
    );

    Ok(())
}

/// Executa validação cruzada de todos os INIs do projeto de mod contra o VFS.
pub fn run_validate(project_dir: &Path, game_dir_override: Option<&Path>) -> CliResult<()> {
    let diagnostics = validate_mod_project(project_dir, game_dir_override)
        .map_err(CliError::InvalidArgument)?;

    if diagnostics.is_empty() {
        println!("Validation passed with 0 diagnostics.");
        return Ok(());
    }

    for diag in &diagnostics {
        println!(
            "[{:?}] {}:{} [{}] {}: {}",
            diag.severity, diag.file, diag.line, diag.section, diag.code, diag.message
        );
    }

    let errors = diagnostics
        .iter()
        .filter(|diag| diag.severity == DiagnosticSeverity::Error)
        .count();
    if errors > 0 {
        return Err(CliError::InvalidArgument(format!(
            "validation failed with {errors} error(s)"
        )));
    }

    Ok(())
}

/// Sincroniza os artefatos de build do mod para o diretório do jogo com backup automático.
pub fn run_sync(project_dir: &Path, game_dir_override: Option<&Path>) -> CliResult<()> {
    let status = sync_mod_to_game(project_dir, game_dir_override)
        .map_err(CliError::InvalidArgument)?;

    println!(
        "Synced {} file(s) to {} (backed_up={})",
        status.deployed_files.len(),
        status.game_dir.as_deref().unwrap_or("<unknown>"),
        status.backed_up_files.len()
    );
    Ok(())
}

/// Desativa o mod removendo arquivos implantados e restaurando backups originais.
pub fn run_deactivate(project_dir: &Path) -> CliResult<()> {
    let status = deactivate_mod(project_dir).map_err(CliError::InvalidArgument)?;
    println!(
        "Deactivated mod (active={}, history_entries={})",
        status.active,
        status.history.len()
    );
    Ok(())
}
