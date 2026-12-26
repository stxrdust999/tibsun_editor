//! Comandos IPC Tauri v2 para manipulação de arquivos MIX, PAL, SHP, INI, VXL, TMP e contexto do jogo.

pub mod fs_browse;
pub mod game;
pub mod ini;
pub mod mix;
pub mod mod_project;
pub mod pal;
pub mod shp;
pub mod tmp;
pub mod vxl;

use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use tauri::State;

use crate::state::AppState;

/// Obtém o lock do estado global da aplicação convertendo erro de poison para `String`.
pub fn lock_state<'a>(
    state: &'a State<'_, Mutex<AppState>>,
) -> Result<MutexGuard<'a, AppState>, String> {
    state
        .lock()
        .map_err(|_| "falha ao adquirir lock do estado interno da aplicação".to_string())
}

/// Extrai o nome de exibição (filename) de um caminho em disco.
pub fn file_name_from_path(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .map(ToString::to_string)
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}
