//! Comandos IPC Tauri para edição 3D, animação HVA, importação `.vox`/`.obj` e serialização de VXL.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::Response;
use ts_formats::mix::compute_ts_mix_id;
use ts_formats::vxl::{
    HvaFile, VoxelCell, VxlFile, VxlSection, import_magica_vox, import_wavefront_obj,
    recalculate_section_normals,
};

use crate::commands::game::read_asset_from_vfs_or_open_mixes;
use crate::commands::mix::{MixInfoDto, replace_entry_bytes_in_loaded_mix};
use crate::commands::{file_name_from_path, lock_state};
use crate::state::{AppState, LoadedVxl};

/// Metadados de uma seção individual (body/turret/barrel) de um modelo VXL.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VxlSectionMetaDto {
    pub index: usize,
    pub name: String,
    pub cx: u8,
    pub cy: u8,
    pub cz: u8,
    pub scale: f32,
    pub voxel_count: usize,
    pub min_bounds: [f32; 3],
    pub max_bounds: [f32; 3],
    pub transform: [[f32; 4]; 3],
}

/// Metadados completos de um documento VXL (e animação HVA opcional) aberto na sessão.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VxlInfoDto {
    pub vxl_id: u64,
    pub name: String,
    pub path: Option<String>,
    pub has_hva: bool,
    pub hva_frame_count: u32,
    pub sections: Vec<VxlSectionMetaDto>,
}

/// Operação atômica de edição sobre voxels de uma seção VXL.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum VxlEditOp {
    /// Insere ou substitui um voxel na coordenada `(x, y, z)` com o índice de paleta informado.
    Set { x: u8, y: u8, z: u8, color: u8 },
    /// Remove o voxel na coordenada `(x, y, z)` caso exista.
    Remove { x: u8, y: u8, z: u8 },
    /// Altera a cor de um voxel existente na coordenada `(x, y, z)`.
    Paint { x: u8, y: u8, z: u8, color: u8 },
}

/// Constrói `VxlSectionMetaDto` a partir de uma seção VXL e seu índice.
pub(crate) fn section_to_meta_dto(index: usize, section: &VxlSection) -> VxlSectionMetaDto {
    VxlSectionMetaDto {
        index,
        name: section.name.clone(),
        cx: section.cx,
        cy: section.cy,
        cz: section.cz,
        scale: section.scale,
        voxel_count: section.voxels.len(),
        min_bounds: section.min_bounds,
        max_bounds: section.max_bounds,
        transform: section.transform,
    }
}

/// Constrói `VxlInfoDto` a partir de um `LoadedVxl` registrado no estado da sessão.
pub(crate) fn loaded_vxl_to_dto(loaded: &LoadedVxl) -> VxlInfoDto {
    let sections = loaded
        .vxl
        .sections
        .iter()
        .enumerate()
        .map(|(index, section)| section_to_meta_dto(index, section))
        .collect();

    let (has_hva, hva_frame_count) = match loaded.hva.as_ref() {
        Some(hva) => (true, hva.frame_count),
        None => (false, 0),
    };

    VxlInfoDto {
        vxl_id: loaded.id,
        name: loaded.name.clone(),
        path: loaded
            .path
            .as_ref()
            .map(|value| value.to_string_lossy().into_owned()),
        has_hva,
        hva_frame_count,
        sections,
    }
}

/// Tenta carregar automaticamente um arquivo `<stem>.hva` localizado no mesmo diretório do `.vxl`.
fn try_load_companion_hva_from_disk(vxl_path: &Path) -> Option<HvaFile> {
    let hva_path = vxl_path.with_extension("hva");
    let bytes = fs::read(&hva_path).ok()?;
    HvaFile::from_bytes(&bytes).ok()
}

/// Tenta carregar automaticamente um `<stem>.hva` a partir do mesmo MIX ou do VFS/MIXes abertos.
pub(crate) fn try_load_companion_hva_from_mix_or_vfs(
    app_state: &mut AppState,
    preferred_mix_id: Option<u64>,
    vxl_name: &str,
) -> Option<HvaFile> {
    let stem = Path::new(vxl_name)
        .file_stem()
        .and_then(|value| value.to_str())?;
    let hva_name = format!("{stem}.hva");
    let target_crc = compute_ts_mix_id(&hva_name);

    if let Some(mix_id) = preferred_mix_id
        && let Some(mix) = app_state.mix_archives.get_mut(&mix_id) {
            let entry_id = mix
                .archive
                .entries()
                .iter()
                .find(|entry| {
                    entry
                        .name
                        .as_deref()
                        .is_some_and(|name| name.eq_ignore_ascii_case(&hva_name))
                })
                .or_else(|| mix.archive.find_entry_by_id(target_crc))
                .map(|entry| entry.id);

            if let Some(id) = entry_id
                && let Ok(bytes) = mix.archive.read_entry_by_id(id)
                    && let Ok(hva) = HvaFile::from_bytes(&bytes) {
                        return Some(hva);
                    }
        }

    let (_, bytes) = read_asset_from_vfs_or_open_mixes(app_state, &hva_name).ok()?;
    HvaFile::from_bytes(&bytes).ok()
}

/// Abre um arquivo `.vxl` a partir do disco e tenta auto-carregar `<stem>.hva` no mesmo diretório.
#[tauri::command]
pub fn vxl_open_file(path: String, state: State<'_, Mutex<AppState>>) -> Result<VxlInfoDto, String> {
    let file_path = PathBuf::from(&path);
    let raw_bytes = fs::read(&file_path)
        .map_err(|error| format!("falha ao ler arquivo VXL '{path}': {error}"))?;
    let vxl = VxlFile::from_bytes(&raw_bytes)
        .map_err(|error| format!("falha ao decodificar arquivo VXL '{path}': {error}"))?;
    let hva = try_load_companion_hva_from_disk(&file_path);
    let name = file_name_from_path(&file_path);

    let mut app_state = lock_state(&state)?;
    let vxl_id = app_state.allocate_id();
    let loaded = LoadedVxl {
        id: vxl_id,
        name,
        path: Some(file_path),
        vxl,
        hva,
        dirty: false,
    };
    let dto = loaded_vxl_to_dto(&loaded);
    app_state.vxl_documents.insert(vxl_id, loaded);
    Ok(dto)
}

/// Abre um modelo `.vxl` de uma entrada em um MIX aberto e tenta auto-carregar `<stem>.hva`.
#[tauri::command]
pub fn vxl_open_from_mix(
    mix_id: u64,
    entry_id: u32,
    state: State<'_, Mutex<AppState>>,
) -> Result<VxlInfoDto, String> {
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
            .unwrap_or_else(|| format!("0x{entry_id:08X}.vxl"));
        let bytes = mix
            .archive
            .read_entry_by_id(entry_id)
            .map_err(|error| format!("falha ao ler VXL '{name}' do MIX: {error}"))?;
        (name, bytes)
    };

    let vxl = VxlFile::from_bytes(&raw_bytes)
        .map_err(|error| format!("falha ao decodificar VXL '{entry_name}': {error}"))?;
    let hva = try_load_companion_hva_from_mix_or_vfs(&mut app_state, Some(mix_id), &entry_name);

    let vxl_id = app_state.allocate_id();
    let loaded = LoadedVxl {
        id: vxl_id,
        name: entry_name,
        path: None,
        vxl,
        hva,
        dirty: false,
    };
    let dto = loaded_vxl_to_dto(&loaded);
    app_state.vxl_documents.insert(vxl_id, loaded);
    Ok(dto)
}

/// Cria um novo documento VXL vazio pronto para modelagem 3D sobre a fundação grid.
#[tauri::command]
pub fn vxl_create_new(
    name: String,
    cx: u8,
    cy: u8,
    cz: u8,
    pal_id: u64,
    state: State<'_, Mutex<AppState>>,
) -> Result<VxlInfoDto, String> {
    if cx == 0 || cy == 0 || cz == 0 {
        return Err("dimensões (cx, cy, cz) do VXL devem ser maiores que zero".to_string());
    }

    let mut app_state = lock_state(&state)?;
    let palette = app_state
        .palettes
        .get(&pal_id)
        .ok_or_else(|| format!("paleta {pal_id} não encontrada na sessão"))?
        .palette
        .clone();

    let display_name = if name.trim().is_empty() {
        "untitled.vxl".to_string()
    } else if name.to_ascii_lowercase().ends_with(".vxl") {
        name.trim().to_string()
    } else {
        format!("{}.vxl", name.trim())
    };
    let section_name = Path::new(&display_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("body")
        .to_string();

    let vxl = VxlFile::new_empty(&section_name, cx, cy, cz, palette);
    let vxl_id = app_state.allocate_id();
    let loaded = LoadedVxl {
        id: vxl_id,
        name: display_name,
        path: None,
        vxl,
        hva: None,
        dirty: true,
    };
    let dto = loaded_vxl_to_dto(&loaded);
    app_state.vxl_documents.insert(vxl_id, loaded);
    Ok(dto)
}

/// Fecha e libera da memória um documento VXL previamente aberto.
#[tauri::command]
pub fn vxl_close(vxl_id: u64, state: State<'_, Mutex<AppState>>) -> Result<(), String> {
    let mut app_state = lock_state(&state)?;
    app_state
        .vxl_documents
        .remove(&vxl_id)
        .ok_or_else(|| format!("documento VXL {vxl_id} não encontrado na sessão"))?;
    Ok(())
}

/// Retorna os voxels de uma seção via IPC binário empacotados como 5 bytes por voxel `[x, y, z, color, normal]`.
#[tauri::command]
pub fn vxl_get_section_voxels(
    vxl_id: u64,
    section_index: usize,
    state: State<'_, Mutex<AppState>>,
) -> Result<Response, String> {
    let app_state = lock_state(&state)?;
    let doc = app_state
        .vxl_documents
        .get(&vxl_id)
        .ok_or_else(|| format!("documento VXL {vxl_id} não encontrado na sessão"))?;
    let section = doc.vxl.sections.get(section_index).ok_or_else(|| {
        format!(
            "seção {section_index} fora do intervalo (total: {})",
            doc.vxl.sections.len()
        )
    })?;

    let mut payload = Vec::with_capacity(section.voxels.len() * 5);
    for voxel in &section.voxels {
        payload.push(voxel.x);
        payload.push(voxel.y);
        payload.push(voxel.z);
        payload.push(voxel.color);
        payload.push(voxel.normal);
    }

    Ok(Response::new(payload))
}

/// Retorna as matrizes de transformação `3×4` de todas as seções para um frame da animação HVA carregada.
#[tauri::command]
pub fn vxl_get_hva_frame(
    vxl_id: u64,
    frame_index: usize,
    state: State<'_, Mutex<AppState>>,
) -> Result<Vec<[[f32; 4]; 3]>, String> {
    let app_state = lock_state(&state)?;
    let doc = app_state
        .vxl_documents
        .get(&vxl_id)
        .ok_or_else(|| format!("documento VXL {vxl_id} não encontrado na sessão"))?;
    let hva = doc
        .hva
        .as_ref()
        .ok_or_else(|| format!("documento VXL {vxl_id} não possui animação HVA carregada"))?;
    let matrices = hva.matrices.get(frame_index).ok_or_else(|| {
        format!(
            "frame HVA {frame_index} fora do intervalo (total: {})",
            hva.matrices.len()
        )
    })?;

    Ok(matrices.clone())
}

/// Aplica um lote de operações de edição (`set`, `remove`, `paint`) sobre os voxels de uma seção VXL.
#[tauri::command]
pub fn vxl_edit_voxels(
    vxl_id: u64,
    section_index: usize,
    ops: Vec<VxlEditOp>,
    auto_normals: bool,
    state: State<'_, Mutex<AppState>>,
) -> Result<VxlSectionMetaDto, String> {
    let mut app_state = lock_state(&state)?;
    let doc = app_state
        .vxl_documents
        .get_mut(&vxl_id)
        .ok_or_else(|| format!("documento VXL {vxl_id} não encontrado na sessão"))?;
    let total_sections = doc.vxl.sections.len();
    let section = doc.vxl.sections.get_mut(section_index).ok_or_else(|| {
        format!("seção {section_index} fora do intervalo (total: {total_sections})")
    })?;

    // Indexa os voxels por coordenada para aplicar lotes grandes em O(N + M) sem duplicatas.
    let mut voxel_map: HashMap<(u8, u8, u8), (u8, u8)> =
        HashMap::with_capacity(section.voxels.len() + ops.len());
    for cell in &section.voxels {
        voxel_map.insert((cell.x, cell.y, cell.z), (cell.color, cell.normal));
    }

    for op in ops {
        match op {
            VxlEditOp::Set { x, y, z, color } => {
                if x < section.cx && y < section.cy && z < section.cz {
                    let existing_normal = voxel_map
                        .get(&(x, y, z))
                        .map(|(_, normal)| *normal)
                        .unwrap_or(0);
                    voxel_map.insert((x, y, z), (color, existing_normal));
                }
            }
            VxlEditOp::Remove { x, y, z } => {
                voxel_map.remove(&(x, y, z));
            }
            VxlEditOp::Paint { x, y, z, color } => {
                if let Some(entry) = voxel_map.get_mut(&(x, y, z)) {
                    entry.0 = color;
                }
            }
        }
    }

    let mut updated_voxels: Vec<VoxelCell> = voxel_map
        .into_iter()
        .map(|((x, y, z), (color, normal))| VoxelCell {
            x,
            y,
            z,
            color,
            normal,
        })
        .collect();
    updated_voxels.sort_unstable_by_key(|cell| (cell.x, cell.y, cell.z));
    section.voxels = updated_voxels;

    if auto_normals {
        recalculate_section_normals(section);
    }

    let meta = section_to_meta_dto(section_index, section);
    doc.dirty = true;
    Ok(meta)
}

/// Recalcula as normais de superfície (tabela oficial 36 normais do TS) de uma seção VXL.
#[tauri::command]
pub fn vxl_recalculate_normals(
    vxl_id: u64,
    section_index: usize,
    state: State<'_, Mutex<AppState>>,
) -> Result<VxlSectionMetaDto, String> {
    let mut app_state = lock_state(&state)?;
    let doc = app_state
        .vxl_documents
        .get_mut(&vxl_id)
        .ok_or_else(|| format!("documento VXL {vxl_id} não encontrado na sessão"))?;
    let total_sections = doc.vxl.sections.len();
    let section = doc.vxl.sections.get_mut(section_index).ok_or_else(|| {
        format!("seção {section_index} fora do intervalo (total: {total_sections})")
    })?;

    recalculate_section_normals(section);
    let meta = section_to_meta_dto(section_index, section);
    doc.dirty = true;
    Ok(meta)
}

/// Salva o documento VXL em disco no formato binário Westwood Tiberian Sun.
#[tauri::command]
pub fn vxl_save(
    vxl_id: u64,
    path: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<(), String> {
    let mut app_state = lock_state(&state)?;
    let doc = app_state
        .vxl_documents
        .get_mut(&vxl_id)
        .ok_or_else(|| format!("documento VXL {vxl_id} não encontrado na sessão"))?;

    let bytes = doc
        .vxl
        .to_bytes()
        .map_err(|error| format!("falha ao serializar VXL '{path}': {error}"))?;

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

    fs::write(&target, &bytes)
        .map_err(|error| format!("falha ao gravar arquivo VXL '{path}': {error}"))?;
    doc.name = file_name_from_path(&target);
    doc.path = Some(target);
    doc.dirty = false;
    Ok(())
}

/// Salva o documento VXL diretamente em uma entrada de um arquivo MIX aberto (com suporte a MIX aninhado).
#[tauri::command]
pub fn vxl_save_to_mix(
    vxl_id: u64,
    mix_id: u64,
    entry_id: u32,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    let bytes = {
        let doc = app_state
            .vxl_documents
            .get(&vxl_id)
            .ok_or_else(|| format!("documento VXL {vxl_id} não encontrado na sessão"))?;
        doc.vxl
            .to_bytes()
            .map_err(|error| format!("falha ao serializar VXL '{}': {error}", doc.name))?
    };

    let dto = replace_entry_bytes_in_loaded_mix(&mut app_state, mix_id, entry_id, bytes)?;
    if let Some(doc) = app_state.vxl_documents.get_mut(&vxl_id) {
        doc.dirty = false;
    }
    Ok(dto)
}

/// Importa um modelo externo MagicaVoxel (`.vox`) ou Wavefront (`.obj`) convertendo-o para VXL.
#[tauri::command]
pub fn vxl_import_external(
    path: String,
    pal_id: u64,
    max_dim: u8,
    state: State<'_, Mutex<AppState>>,
) -> Result<VxlInfoDto, String> {
    let source_path = PathBuf::from(&path);
    let extension = source_path
        .extension()
        .and_then(|value| value.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_default();

    let palette = {
        let app_state = lock_state(&state)?;
        app_state
            .palettes
            .get(&pal_id)
            .ok_or_else(|| format!("paleta {pal_id} não encontrada na sessão"))?
            .palette
            .clone()
    };

    let stem = source_path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("imported");

    let vxl = match extension.as_str() {
        "vox" => {
            let bytes = fs::read(&source_path)
                .map_err(|error| format!("falha ao ler MagicaVoxel '{path}': {error}"))?;
            import_magica_vox(&bytes, &palette)
                .map_err(|error| format!("falha ao importar MagicaVoxel '{path}': {error}"))?
        }
        "obj" => {
            let bytes = fs::read(&source_path)
                .map_err(|error| format!("falha ao ler Wavefront OBJ '{path}': {error}"))?;
            let obj_text = String::from_utf8_lossy(&bytes);
            let clamped_dim = max_dim.clamp(8, 64);
            import_wavefront_obj(&obj_text, stem, clamped_dim, 16, &palette)
                .map_err(|error| format!("falha ao voxelizar Wavefront OBJ '{path}': {error}"))?
        }
        other => {
            return Err(format!(
                "extensão '.{other}' não suportada para importação VXL (esperado: .vox ou .obj)"
            ));
        }
    };

    let mut app_state = lock_state(&state)?;
    let vxl_id = app_state.allocate_id();
    let loaded = LoadedVxl {
        id: vxl_id,
        name: format!("{stem}.vxl"),
        path: None,
        vxl,
        hva: None,
        dirty: true,
    };
    let dto = loaded_vxl_to_dto(&loaded);
    app_state.vxl_documents.insert(vxl_id, loaded);
    Ok(dto)
}

/// Carrega um arquivo de animação `.hva` do disco e o associa ao documento VXL aberto.
#[tauri::command]
pub fn vxl_load_hva_file(
    vxl_id: u64,
    path: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<VxlInfoDto, String> {
    let bytes = fs::read(&path)
        .map_err(|error| format!("falha ao ler arquivo HVA '{path}': {error}"))?;
    let hva = HvaFile::from_bytes(&bytes)
        .map_err(|error| format!("falha ao decodificar arquivo HVA '{path}': {error}"))?;

    let mut app_state = lock_state(&state)?;
    let doc = app_state
        .vxl_documents
        .get_mut(&vxl_id)
        .ok_or_else(|| format!("documento VXL {vxl_id} não encontrado na sessão"))?;
    doc.hva = Some(hva);
    Ok(loaded_vxl_to_dto(doc))
}
