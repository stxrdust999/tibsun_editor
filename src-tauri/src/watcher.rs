//! File watcher com debounce para projetos de mod (`tibsun.mod.toml`, `assets/` e `ini/`).

use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use ts_mod_engine::{ModManifest, build_mod_project, sync_mod_to_game};

use crate::commands::mod_project::{
    ModBuildReportDto, ModSyncStatusDto, build_report_to_dto, sync_status_to_dto,
};
use crate::state::AppState;

/// Intervalo de debounce aplicado antes de disparar o auto-build após mudanças no disco.
const DEBOUNCE_DURATION: Duration = Duration::from_millis(350);

/// Intervalo de espera no canal do watcher para verificar rapidamente a flag de encerramento.
const POLL_INTERVAL: Duration = Duration::from_millis(100);

/// Payload emitido no evento Tauri `"mod-project:fs-changed"`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModProjectFsChangedPayload {
    pub paths: Vec<String>,
}

/// Payload emitido no evento Tauri `"mod-project:auto-build"`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModProjectAutoBuildPayload {
    pub build_report: Option<ModBuildReportDto>,
    pub sync_status: Option<ModSyncStatusDto>,
    pub error: Option<String>,
}

/// Handle que gerencia a thread dedicada do file watcher e garante encerramento limpo.
pub struct ModWatcherHandle {
    stop_flag: Arc<AtomicBool>,
    hot_sync_flag: Arc<AtomicBool>,
    join_handle: Option<JoinHandle<()>>,
}

impl ModWatcherHandle {
    /// Inicia o monitoramento de `tibsun.mod.toml`, `assets_dir` e `ini_dir` com debounce de ~350ms.
    pub fn start(
        app_handle: AppHandle,
        project_dir: PathBuf,
        manifest: &ModManifest,
        hot_sync: bool,
    ) -> Result<Self, String> {
        let manifest_path = ModManifest::manifest_path(&project_dir);
        let assets_dir = manifest.assets_path(&project_dir);
        let ini_dir = manifest.ini_path(&project_dir);
        let build_dir = manifest.build_path(&project_dir);
        let backup_dir = manifest.backup_path(&project_dir);

        let (sender, receiver) = mpsc::channel::<notify::Result<Event>>();
        let mut watcher = RecommendedWatcher::new(
            move |event_result| {
                let _ = sender.send(event_result);
            },
            Config::default(),
        )
        .map_err(|error| format!("falha ao inicializar file watcher: {error}"))?;

        // Observa a raiz de forma não-recursiva para capturar regravações atômicas de tibsun.mod.toml.
        watcher
            .watch(&project_dir, RecursiveMode::NonRecursive)
            .map_err(|error| {
                format!(
                    "falha ao observar diretório do projeto '{}': {error}",
                    project_dir.display()
                )
            })?;

        if assets_dir.is_dir() {
            watcher
                .watch(&assets_dir, RecursiveMode::Recursive)
                .map_err(|error| {
                    format!(
                        "falha ao observar diretório de assets '{}': {error}",
                        assets_dir.display()
                    )
                })?;
        }

        if ini_dir.is_dir() {
            watcher
                .watch(&ini_dir, RecursiveMode::Recursive)
                .map_err(|error| {
                    format!(
                        "falha ao observar diretório de INIs '{}': {error}",
                        ini_dir.display()
                    )
                })?;
        }

        let stop_flag = Arc::new(AtomicBool::new(false));
        let hot_sync_flag = Arc::new(AtomicBool::new(hot_sync));

        let filter = WatchPathFilter {
            manifest_path: normalize_path(&manifest_path),
            assets_dir: normalize_path(&assets_dir),
            ini_dir: normalize_path(&ini_dir),
            build_dir: normalize_path(&build_dir),
            backup_dir: normalize_path(&backup_dir),
        };

        let thread_stop = Arc::clone(&stop_flag);
        let thread_hot_sync = Arc::clone(&hot_sync_flag);

        let join_handle = thread::Builder::new()
            .name("mod-project-watcher".to_string())
            .spawn(move || {
                // Mantém o watcher vivo enquanto a thread estiver ativa.
                let _active_watcher = watcher;
                run_watcher_loop(
                    app_handle,
                    project_dir,
                    filter,
                    receiver,
                    thread_stop,
                    thread_hot_sync,
                );
            })
            .map_err(|error| format!("falha ao iniciar thread do file watcher: {error}"))?;

        Ok(Self {
            stop_flag,
            hot_sync_flag,
            join_handle: Some(join_handle),
        })
    }

    /// Atualiza em tempo de execução se o Hot-Sync automático deve rodar após cada auto-build.
    pub fn set_hot_sync(&self, enabled: bool) {
        self.hot_sync_flag.store(enabled, Ordering::SeqCst);
    }

    /// Sinaliza encerramento para a thread do watcher e aguarda sua finalização limpa.
    pub fn stop(&mut self) {
        self.stop_flag.store(true, Ordering::SeqCst);
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for ModWatcherHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Regras de filtragem de caminhos observados pelo file watcher do projeto de mod.
struct WatchPathFilter {
    manifest_path: PathBuf,
    assets_dir: PathBuf,
    ini_dir: PathBuf,
    build_dir: PathBuf,
    backup_dir: PathBuf,
}

impl WatchPathFilter {
    /// Retorna `true` apenas para alterações em `tibsun.mod.toml`, `assets_dir` ou `ini_dir`,
    /// ignorando qualquer caminho dentro de `.tibsun/`, `<build_dir>` ou `<backup_dir>`.
    fn should_accept(&self, candidate: &Path) -> bool {
        let normalized = normalize_path(candidate);

        if contains_tibsun_dir(&normalized) {
            return false;
        }
        if is_same_or_under(&normalized, &self.build_dir)
            || is_same_or_under(&normalized, &self.backup_dir)
        {
            return false;
        }

        paths_equal(&normalized, &self.manifest_path)
            || is_same_or_under(&normalized, &self.assets_dir)
            || is_same_or_under(&normalized, &self.ini_dir)
    }
}

/// Loop principal de debounce, emissão de eventos Tauri e execução de auto-build/hot-sync.
fn run_watcher_loop(
    app_handle: AppHandle,
    project_dir: PathBuf,
    filter: WatchPathFilter,
    receiver: mpsc::Receiver<notify::Result<Event>>,
    stop_flag: Arc<AtomicBool>,
    hot_sync_flag: Arc<AtomicBool>,
) {
    let mut pending_paths: BTreeSet<String> = BTreeSet::new();
    let mut last_event_at: Option<Instant> = None;

    while !stop_flag.load(Ordering::Relaxed) {
        match receiver.recv_timeout(POLL_INTERVAL) {
            Ok(Ok(event)) => {
                if !is_relevant_event_kind(&event.kind) {
                    continue;
                }
                let mut matched_any = false;
                for path in event.paths {
                    if filter.should_accept(&path) {
                        pending_paths.insert(path.to_string_lossy().into_owned());
                        matched_any = true;
                    }
                }
                if matched_any {
                    last_event_at = Some(Instant::now());
                }
            }
            Ok(Err(_)) => {}
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }

        let ready_to_flush = last_event_at
            .is_some_and(|timestamp| timestamp.elapsed() >= DEBOUNCE_DURATION)
            && !pending_paths.is_empty();

        if ready_to_flush && !stop_flag.load(Ordering::Relaxed) {
            let paths: Vec<String> = pending_paths.iter().cloned().collect();
            pending_paths.clear();
            last_event_at = None;

            let _ = app_handle.emit(
                "mod-project:fs-changed",
                ModProjectFsChangedPayload { paths },
            );

            execute_auto_build(&app_handle, &project_dir, hot_sync_flag.load(Ordering::Relaxed));
        }
    }
}

/// Executa o build incremental, atualiza `AppState.active_project.last_build` e aplica Hot-Sync se habilitado.
fn execute_auto_build(app_handle: &AppHandle, project_dir: &Path, hot_sync: bool) {
    let game_dir_override = resolve_game_dir_override_from_state(app_handle, project_dir);

    match build_mod_project(project_dir, game_dir_override.as_deref(), false) {
        Ok(report) => {
            if let Ok(mut app_state) = app_handle.state::<Mutex<AppState>>().lock()
                && let Some(active) = app_state.active_project.as_mut()
                && paths_equal(&normalize_path(&active.project_dir), &normalize_path(project_dir))
            {
                active.last_build = Some(report.clone());
            }

            let report_dto = build_report_to_dto(&report);

            if hot_sync && report.success {
                match sync_mod_to_game(project_dir, game_dir_override.as_deref()) {
                    Ok(sync_status) => {
                        let _ = app_handle.emit(
                            "mod-project:auto-build",
                            ModProjectAutoBuildPayload {
                                build_report: Some(report_dto),
                                sync_status: Some(sync_status_to_dto(&sync_status)),
                                error: None,
                            },
                        );
                    }
                    Err(sync_error) => {
                        let _ = app_handle.emit(
                            "mod-project:auto-build",
                            ModProjectAutoBuildPayload {
                                build_report: Some(report_dto),
                                sync_status: None,
                                error: Some(sync_error),
                            },
                        );
                    }
                }
            } else {
                let _ = app_handle.emit(
                    "mod-project:auto-build",
                    ModProjectAutoBuildPayload {
                        build_report: Some(report_dto),
                        sync_status: None,
                        error: None,
                    },
                );
            }
        }
        Err(build_error) => {
            let _ = app_handle.emit(
                "mod-project:auto-build",
                ModProjectAutoBuildPayload {
                    build_report: None,
                    sync_status: None,
                    error: Some(build_error),
                },
            );
        }
    }
}

/// Obtém o `game_dir` global do `AppState` apenas como fallback quando o manifesto não define `game_dir`.
fn resolve_game_dir_override_from_state(
    app_handle: &AppHandle,
    project_dir: &Path,
) -> Option<PathBuf> {
    let manifest_has_game_dir = ModManifest::load(project_dir)
        .ok()
        .and_then(|manifest| manifest.mod_info.game_dir)
        .is_some_and(|dir| !dir.trim().is_empty());

    if manifest_has_game_dir {
        return None;
    }

    app_handle
        .state::<Mutex<AppState>>()
        .lock()
        .ok()
        .and_then(|state| state.game_dir.clone())
}

/// Ignora eventos puramente de leitura/acesso para evitar loops espúrios durante o build.
fn is_relevant_event_kind(kind: &EventKind) -> bool {
    !matches!(kind, EventKind::Access(_))
}

/// Normaliza um caminho removendo prefixos verbosos `\\?\` no Windows quando possível.
fn normalize_path(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        path.to_path_buf()
    }
}

/// Verifica se qualquer componente do caminho corresponde à pasta interna `.tibsun`.
fn contains_tibsun_dir(path: &Path) -> bool {
    path.components().any(|component| {
        if let Component::Normal(segment) = component {
            segment.to_string_lossy().eq_ignore_ascii_case(".tibsun")
        } else {
            false
        }
    })
}

/// Compara dois caminhos de forma compatível com sistemas case-insensitive (Windows).
fn paths_equal(left: &Path, right: &Path) -> bool {
    if cfg!(windows) {
        left.to_string_lossy()
            .replace('/', "\\")
            .eq_ignore_ascii_case(&right.to_string_lossy().replace('/', "\\"))
    } else {
        left == right
    }
}

/// Retorna `true` quando `candidate` é igual ou está contido dentro de `base_dir`.
fn is_same_or_under(candidate: &Path, base_dir: &Path) -> bool {
    if paths_equal(candidate, base_dir) {
        return true;
    }

    if cfg!(windows) {
        let cand = candidate
            .to_string_lossy()
            .replace('/', "\\")
            .to_ascii_lowercase();
        let mut base = base_dir
            .to_string_lossy()
            .replace('/', "\\")
            .to_ascii_lowercase();
        if !base.ends_with('\\') {
            base.push('\\');
        }
        cand.starts_with(&base)
    } else {
        candidate.starts_with(base_dir)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_accepts_manifest_assets_and_ini_and_ignores_tibsun_build_and_backup() {
        let root = PathBuf::from("C:/mods/my_mod");
        let filter = WatchPathFilter {
            manifest_path: root.join("tibsun.mod.toml"),
            assets_dir: root.join("assets"),
            ini_dir: root.join("ini"),
            build_dir: root.join(".tibsun/build"),
            backup_dir: root.join(".tibsun/backup"),
        };

        assert!(filter.should_accept(&root.join("tibsun.mod.toml")));
        assert!(filter.should_accept(&root.join("assets/units/tank.shp")));
        assert!(filter.should_accept(&root.join("ini/rules.ini")));

        assert!(!filter.should_accept(&root.join(".tibsun/build/cache.json")));
        assert!(!filter.should_accept(&root.join(".tibsun/backup/sync_state.json")));
        assert!(!filter.should_accept(&root.join(".tibsun/other.tmp")));
        assert!(!filter.should_accept(&root.join("README.md")));
    }
}
