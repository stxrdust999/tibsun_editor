//! Ponto de entrada da biblioteca Tauri v2 do TibSun Editor.

pub mod commands;
pub mod state;
pub mod watcher;

use std::sync::Mutex;

use crate::commands::{fs_browse, game, ini, mix, mod_project, pal, shp, tmp, vxl};
use crate::state::AppState;

/// Inicializa e executa a aplicação desktop Tauri v2 com plugins, estado global e comandos IPC.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Mutex::new(AppState::new()))
        .invoke_handler(tauri::generate_handler![
            mix::mix_open,
            mix::mix_open_nested,
            mix::mix_close,
            mix::mix_extract_entry,
            mix::mix_extract_entries,
            mix::mix_extract_all,
            mix::mix_pack,
            mix::mix_read_entry_bytes,
            mix::mix_insert_files,
            mix::mix_copy_entries,
            mix::mix_delete_entries,
            mix::mix_rename_entry,
            mix::mix_duplicate_entries,
            mix::mix_replace_entry_content,
            fs_browse::fs_list_directory,
            fs_browse::fs_delete_files,
            fs_browse::fs_copy_files,
            fs_browse::fs_rename_entry,
            fs_browse::fs_duplicate_files,
            fs_browse::fs_replace_file_content,
            pal::pal_list,
            pal::pal_get,
            pal::pal_load_file,
            pal::pal_load_from_mix,
            pal::pal_export_all,
            shp::shp_open_file,
            shp::shp_open_from_mix,
            shp::shp_create_new,
            shp::shp_close,
            shp::shp_render_frame,
            shp::shp_get_frame_indices,
            shp::shp_update_frame_indices,
            shp::shp_frame_op,
            shp::shp_save,
            shp::shp_save_to_mix,
            shp::shp_import_png,
            shp::shp_export_png,
            shp::shp_mix_thumbnail,
            game::game_detect_installs,
            game::game_set_directory,
            game::game_get_status,
            game::pal_auto_select,
            game::vfs_open_asset_as_shp,
            game::vfs_open_asset_as_ini,
            game::vfs_open_asset_as_vxl,
            ini::ini_open_file,
            ini::ini_open_from_mix,
            ini::ini_update_content,
            ini::ini_save,
            ini::ini_save_to_mix,
            ini::ini_close,
            ini::ini_validate,
            vxl::vxl_open_file,
            vxl::vxl_open_from_mix,
            vxl::vxl_create_new,
            vxl::vxl_close,
            vxl::vxl_get_section_voxels,
            vxl::vxl_get_hva_frame,
            vxl::vxl_edit_voxels,
            vxl::vxl_recalculate_normals,
            vxl::vxl_save,
            vxl::vxl_save_to_mix,
            vxl::vxl_import_external,
            vxl::vxl_load_hva_file,
            tmp::tmp_open_file,
            tmp::tmp_open_from_mix,
            tmp::tmp_close,
            tmp::tmp_render,
            mod_project::mod_project_init,
            mod_project::mod_project_open,
            mod_project::mod_project_close,
            mod_project::mod_project_get_status,
            mod_project::mod_project_save_manifest,
            mod_project::mod_project_build,
            mod_project::mod_project_sync,
            mod_project::mod_project_deactivate,
            mod_project::mod_project_set_watch,
            mod_project::mod_project_list_files,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao executar aplicação Tauri");
}
