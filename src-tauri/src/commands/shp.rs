//! Comandos IPC Tauri para edição, renderização binária, import/export PNG e thumbnails de SHP.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use image::RgbaImage;
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::Response;
use ts_formats::pal::{DitherMode, Palette, Rgb};
use ts_formats::shp::{
    ShpCompression, ShpFile, ShpFrame, generate_isometric_shadow, shadow_frame_index,
};

use crate::commands::mix::{MixInfoDto, replace_entry_bytes_in_loaded_mix};
use crate::commands::{file_name_from_path, lock_state};
use crate::state::{AppState, LoadedShp};

/// Metadados de um frame individual de um documento SHP.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShpFrameMetaDto {
    pub index: usize,
    pub x: u16,
    pub y: u16,
    pub width: u16,
    pub height: u16,
    pub is_empty: bool,
    pub compression: String,
}

/// Metadados completos de um documento SHP aberto na sessão.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShpInfoDto {
    pub shp_id: u64,
    pub name: String,
    pub path: Option<String>,
    pub width: u16,
    pub height: u16,
    pub frame_count: usize,
    pub has_paired_shadows: bool,
    pub frames: Vec<ShpFrameMetaDto>,
}

/// Operações estruturais sobre frames de um documento SHP aberto.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ShpFrameOp {
    /// Adiciona um novo frame vazio ao final do SHP.
    AddEmpty,
    /// Duplica o frame `index` inserindo a cópia imediatamente após ele.
    Duplicate { index: usize },
    /// Remove o frame `index` (ou o limpa caso seja o único frame restante).
    Delete { index: usize },
    /// Espelha horizontalmente o frame `index` no canvas completo.
    MirrorHorizontal { index: usize },
    /// Espelha verticalmente o frame `index` no canvas completo.
    MirrorVertical { index: usize },
    /// Gera sombra isométrica projetada a partir de `sourceIndex`.
    #[serde(rename_all = "camelCase")]
    GenerateAutoShadow { source_index: usize },
}

/// Converte `ShpCompression` para o identificador textual usado no IPC.
fn compression_to_str(compression: ShpCompression) -> &'static str {
    match compression {
        ShpCompression::RleZero => "rle",
        ShpCompression::ScanlineLength => "scanline",
        ShpCompression::Uncompressed => "raw",
    }
}

/// Faz o parse do nome textual de compressão vindo do frontend.
fn parse_compression(value: &str) -> Result<ShpCompression, String> {
    match value.to_ascii_lowercase().as_str() {
        "rle" | "rle-zero" | "rlezero" => Ok(ShpCompression::RleZero),
        "scanline" | "scanline-length" | "scanlinelength" => Ok(ShpCompression::ScanlineLength),
        "raw" | "uncompressed" => Ok(ShpCompression::Uncompressed),
        other => Err(format!(
            "modo de compressão SHP inválido '{other}' (esperado: rle, scanline ou raw)"
        )),
    }
}

/// Faz o parse do modo de dithering para importação de PNGs.
fn parse_dither_mode(value: &str) -> Result<DitherMode, String> {
    match value.to_ascii_lowercase().as_str() {
        "" | "none" => Ok(DitherMode::None),
        "floyd-steinberg" | "floydsteinberg" | "floyd_steinberg" | "fs" | "ordered" => {
            Ok(DitherMode::FloydSteinberg)
        }
        other => Err(format!(
            "modo de dithering inválido '{other}' (esperado: none ou floyd-steinberg)"
        )),
    }
}

/// Constrói o `ShpInfoDto` a partir de um `LoadedShp`.
pub(crate) fn loaded_shp_to_dto(loaded: &LoadedShp) -> ShpInfoDto {
    let frames = loaded
        .shp
        .frames
        .iter()
        .enumerate()
        .map(|(index, frame)| ShpFrameMetaDto {
            index,
            x: frame.x,
            y: frame.y,
            width: frame.width,
            height: frame.height,
            is_empty: frame.is_empty(),
            compression: compression_to_str(frame.compression).to_string(),
        })
        .collect();

    ShpInfoDto {
        shp_id: loaded.id,
        name: loaded.name.clone(),
        path: loaded
            .path
            .as_ref()
            .map(|value| value.to_string_lossy().into_owned()),
        width: loaded.shp.width,
        height: loaded.shp.height,
        frame_count: loaded.shp.frames.len(),
        has_paired_shadows: loaded.shp.has_paired_shadows(),
        frames,
    }
}

/// Expande um frame recortado para o buffer de índices completo (`width * height`) do canvas SHP.
fn expand_frame_to_canvas(shp: &ShpFile, frame_index: usize) -> Result<Vec<u8>, String> {
    let frame = shp.frames.get(frame_index).ok_or_else(|| {
        format!(
            "frame {frame_index} fora do intervalo (total: {})",
            shp.frames.len()
        )
    })?;

    let canvas_width = shp.width as usize;
    let canvas_height = shp.height as usize;
    let mut canvas = vec![0u8; canvas_width * canvas_height];

    if frame.is_empty() {
        return Ok(canvas);
    }

    let frame_width = frame.width as usize;
    let frame_height = frame.height as usize;

    for local_y in 0..frame_height {
        let dest_y = (frame.y as usize) + local_y;
        if dest_y >= canvas_height {
            break;
        }
        for local_x in 0..frame_width {
            let dest_x = (frame.x as usize) + local_x;
            if dest_x >= canvas_width {
                break;
            }
            canvas[dest_y * canvas_width + dest_x] = frame.pixels[local_y * frame_width + local_x];
        }
    }

    Ok(canvas)
}

/// Recorta um buffer de índices do canvas completo para o bounding box mínimo e constrói um `ShpFrame`.
fn frame_from_canvas_indices(
    canvas_pixels: &[u8],
    canvas_width: u16,
    canvas_height: u16,
    compression: ShpCompression,
    radar_color: [u8; 4],
) -> ShpFrame {
    let width = canvas_width as usize;
    let height = canvas_height as usize;

    let mut min_x = width;
    let mut min_y = height;
    let mut max_x = 0usize;
    let mut max_y = 0usize;
    let mut found_opaque = false;

    for y in 0..height {
        let row_offset = y * width;
        for x in 0..width {
            if canvas_pixels[row_offset + x] != 0 {
                found_opaque = true;
                if x < min_x {
                    min_x = x;
                }
                if x > max_x {
                    max_x = x;
                }
                if y < min_y {
                    min_y = y;
                }
                if y > max_y {
                    max_y = y;
                }
            }
        }
    }

    if !found_opaque {
        return ShpFrame::empty();
    }

    let cropped_width = max_x - min_x + 1;
    let cropped_height = max_y - min_y + 1;
    let mut cropped_pixels = Vec::with_capacity(cropped_width * cropped_height);
    for y in min_y..=max_y {
        let row_start = y * width + min_x;
        cropped_pixels.extend_from_slice(&canvas_pixels[row_start..row_start + cropped_width]);
    }

    ShpFrame {
        x: min_x as u16,
        y: min_y as u16,
        width: cropped_width as u16,
        height: cropped_height as u16,
        compression,
        radar_color,
        pixels: cropped_pixels,
    }
}

/// Resolve a paleta efetiva (com ou sem remap de facção) a partir do `pal_id`.
fn resolve_effective_palette(
    app_state: &AppState,
    pal_id: u64,
    remap_rgb: Option<[u8; 3]>,
) -> Result<Palette, String> {
    let loaded = app_state
        .palettes
        .get(&pal_id)
        .ok_or_else(|| format!("paleta {pal_id} não encontrada na sessão"))?;

    match remap_rgb {
        Some([red, green, blue]) => Ok(loaded.palette.with_remap(Rgb::new(red, green, blue))),
        None => Ok(loaded.palette.clone()),
    }
}

/// Abre um arquivo `.shp` a partir do disco e o registra no estado da sessão.
#[tauri::command]
pub fn shp_open_file(path: String, state: State<'_, Mutex<AppState>>) -> Result<ShpInfoDto, String> {
    let file_path = PathBuf::from(&path);
    let shp = ShpFile::from_file(&file_path)
        .map_err(|error| format!("falha ao abrir arquivo SHP '{path}': {error}"))?;
    let name = file_name_from_path(&file_path);

    let mut app_state = lock_state(&state)?;
    let shp_id = app_state.allocate_id();
    let loaded = LoadedShp {
        id: shp_id,
        name,
        path: Some(file_path),
        shp,
        dirty: false,
    };
    let dto = loaded_shp_to_dto(&loaded);
    app_state.shp_documents.insert(shp_id, loaded);
    Ok(dto)
}

/// Abre um sprite `.shp` diretamente de uma entrada contida em um arquivo MIX aberto.
#[tauri::command]
pub fn shp_open_from_mix(
    mix_id: u64,
    entry_id: u32,
    state: State<'_, Mutex<AppState>>,
) -> Result<ShpInfoDto, String> {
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
            .unwrap_or_else(|| format!("0x{entry_id:08X}.shp"));
        let bytes = mix
            .archive
            .read_entry_by_id(entry_id)
            .map_err(|error| format!("falha ao ler SHP '{name}' do MIX: {error}"))?;
        (name, bytes)
    };

    let shp = ShpFile::from_bytes(&raw_bytes)
        .map_err(|error| format!("falha ao decodificar SHP '{entry_name}': {error}"))?;

    let shp_id = app_state.allocate_id();
    let loaded = LoadedShp {
        id: shp_id,
        name: entry_name,
        path: None,
        shp,
        dirty: false,
    };
    let dto = loaded_shp_to_dto(&loaded);
    app_state.shp_documents.insert(shp_id, loaded);
    Ok(dto)
}

/// Cria um novo documento SHP em branco com as dimensões e contagem de frames informadas.
#[tauri::command]
pub fn shp_create_new(
    name: String,
    width: u16,
    height: u16,
    frame_count: u16,
    state: State<'_, Mutex<AppState>>,
) -> Result<ShpInfoDto, String> {
    if width == 0 || height == 0 {
        return Err("dimensões do SHP devem ser maiores que zero".to_string());
    }
    let effective_frames = usize::from(frame_count.max(1));
    let frames = vec![ShpFrame::empty(); effective_frames];
    let shp = ShpFile {
        width,
        height,
        frames,
    };

    let mut app_state = lock_state(&state)?;
    let shp_id = app_state.allocate_id();
    let loaded = LoadedShp {
        id: shp_id,
        name: if name.trim().is_empty() {
            "untitled.shp".to_string()
        } else {
            name
        },
        path: None,
        shp,
        dirty: true,
    };
    let dto = loaded_shp_to_dto(&loaded);
    app_state.shp_documents.insert(shp_id, loaded);
    Ok(dto)
}

/// Fecha e libera da memória um documento SHP previamente aberto.
#[tauri::command]
pub fn shp_close(shp_id: u64, state: State<'_, Mutex<AppState>>) -> Result<(), String> {
    let mut app_state = lock_state(&state)?;
    app_state
        .shp_documents
        .remove(&shp_id)
        .ok_or_else(|| format!("documento SHP {shp_id} não encontrado na sessão"))?;
    Ok(())
}

/// Renderiza um frame SHP para RGBA8888 (`width * height * 4` bytes) via IPC binário.
#[tauri::command]
pub fn shp_render_frame(
    shp_id: u64,
    frame_index: usize,
    pal_id: u64,
    remap_rgb: Option<[u8; 3]>,
    state: State<'_, Mutex<AppState>>,
) -> Result<Response, String> {
    let app_state = lock_state(&state)?;
    let palette = resolve_effective_palette(&app_state, pal_id, remap_rgb)?;
    let doc = app_state
        .shp_documents
        .get(&shp_id)
        .ok_or_else(|| format!("documento SHP {shp_id} não encontrado na sessão"))?;
    let rgba = doc
        .shp
        .render_frame_rgba(frame_index, &palette)
        .map_err(|error| format!("falha ao renderizar frame {frame_index}: {error}"))?;
    Ok(Response::new(rgba))
}

/// Retorna o buffer de índices (`width * height` bytes em `0..=255`) de um frame no canvas completo.
#[tauri::command]
pub fn shp_get_frame_indices(
    shp_id: u64,
    frame_index: usize,
    state: State<'_, Mutex<AppState>>,
) -> Result<Response, String> {
    let app_state = lock_state(&state)?;
    let doc = app_state
        .shp_documents
        .get(&shp_id)
        .ok_or_else(|| format!("documento SHP {shp_id} não encontrado na sessão"))?;
    let indices = expand_frame_to_canvas(&doc.shp, frame_index)?;
    Ok(Response::new(indices))
}

/// Atualiza os pixels de um frame a partir do buffer de índices do canvas completo (`width * height`).
#[tauri::command]
pub fn shp_update_frame_indices(
    shp_id: u64,
    frame_index: usize,
    pixels: Vec<u8>,
    state: State<'_, Mutex<AppState>>,
) -> Result<(), String> {
    let mut app_state = lock_state(&state)?;
    let doc = app_state
        .shp_documents
        .get_mut(&shp_id)
        .ok_or_else(|| format!("documento SHP {shp_id} não encontrado na sessão"))?;

    let expected_len = (doc.shp.width as usize) * (doc.shp.height as usize);
    if pixels.len() != expected_len {
        return Err(format!(
            "buffer de índices possui {} bytes, esperado {expected_len} ({}x{})",
            pixels.len(),
            doc.shp.width,
            doc.shp.height
        ));
    }

    let existing = doc.shp.frames.get(frame_index).ok_or_else(|| {
        format!(
            "frame {frame_index} fora do intervalo (total: {})",
            doc.shp.frames.len()
        )
    })?;
    let compression = existing.compression;
    let radar_color = existing.radar_color;

    let updated = frame_from_canvas_indices(
        &pixels,
        doc.shp.width,
        doc.shp.height,
        compression,
        radar_color,
    );
    doc.shp.frames[frame_index] = updated;
    doc.dirty = true;
    Ok(())
}

/// Executa uma operação estrutural sobre os frames de um documento SHP e retorna o novo `ShpInfoDto`.
#[tauri::command]
pub fn shp_frame_op(
    shp_id: u64,
    op: ShpFrameOp,
    state: State<'_, Mutex<AppState>>,
) -> Result<ShpInfoDto, String> {
    let mut app_state = lock_state(&state)?;
    let doc = app_state
        .shp_documents
        .get_mut(&shp_id)
        .ok_or_else(|| format!("documento SHP {shp_id} não encontrado na sessão"))?;

    match op {
        ShpFrameOp::AddEmpty => {
            doc.shp.frames.push(ShpFrame::empty());
        }
        ShpFrameOp::Duplicate { index } => {
            let cloned = doc
                .shp
                .frames
                .get(index)
                .ok_or_else(|| format!("frame {index} fora do intervalo"))?
                .clone();
            doc.shp.frames.insert(index + 1, cloned);
        }
        ShpFrameOp::Delete { index } => {
            if index >= doc.shp.frames.len() {
                return Err(format!("frame {index} fora do intervalo"));
            }
            if doc.shp.frames.len() == 1 {
                doc.shp.frames[0] = ShpFrame::empty();
            } else {
                doc.shp.frames.remove(index);
            }
        }
        ShpFrameOp::MirrorHorizontal { index } => {
            let canvas = expand_frame_to_canvas(&doc.shp, index)?;
            let width = doc.shp.width as usize;
            let height = doc.shp.height as usize;
            let mut mirrored = vec![0u8; width * height];
            for y in 0..height {
                let row = y * width;
                for x in 0..width {
                    mirrored[row + (width - 1 - x)] = canvas[row + x];
                }
            }
            let compression = doc.shp.frames[index].compression;
            let radar_color = doc.shp.frames[index].radar_color;
            doc.shp.frames[index] = frame_from_canvas_indices(
                &mirrored,
                doc.shp.width,
                doc.shp.height,
                compression,
                radar_color,
            );
        }
        ShpFrameOp::MirrorVertical { index } => {
            let canvas = expand_frame_to_canvas(&doc.shp, index)?;
            let width = doc.shp.width as usize;
            let height = doc.shp.height as usize;
            let mut mirrored = vec![0u8; width * height];
            for y in 0..height {
                let src_row = y * width;
                let dst_row = (height - 1 - y) * width;
                mirrored[dst_row..dst_row + width]
                    .copy_from_slice(&canvas[src_row..src_row + width]);
            }
            let compression = doc.shp.frames[index].compression;
            let radar_color = doc.shp.frames[index].radar_color;
            doc.shp.frames[index] = frame_from_canvas_indices(
                &mirrored,
                doc.shp.width,
                doc.shp.height,
                compression,
                radar_color,
            );
        }
        ShpFrameOp::GenerateAutoShadow { source_index } => {
            let source_frame = doc
                .shp
                .frames
                .get(source_index)
                .ok_or_else(|| format!("frame {source_index} fora do intervalo"))?
                .clone();

            let shadow = generate_isometric_shadow(&source_frame, doc.shp.width, doc.shp.height);
            let total_frames = doc.shp.frames.len();
            let paired_target = shadow_frame_index(source_index, total_frames);

            if doc.shp.has_paired_shadows() {
                if let Some(target_index) = paired_target {
                    doc.shp.frames[target_index] = shadow;
                } else {
                    doc.shp.frames.push(shadow);
                }
            } else if let Some(target_index) = paired_target {
                if doc.shp.frames[target_index].is_empty() {
                    doc.shp.frames[target_index] = shadow;
                } else {
                    doc.shp.frames.push(shadow);
                }
            } else {
                doc.shp.frames.push(shadow);
            }
        }
    }

    doc.dirty = true;
    Ok(loaded_shp_to_dto(doc))
}

/// Salva o documento SHP em disco usando o modo de compressão solicitado (`rle`, `scanline` ou `raw`).
#[tauri::command]
pub fn shp_save(
    shp_id: u64,
    path: String,
    compression: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<(), String> {
    let mode = parse_compression(&compression)?;
    let mut app_state = lock_state(&state)?;
    let doc = app_state
        .shp_documents
        .get_mut(&shp_id)
        .ok_or_else(|| format!("documento SHP {shp_id} não encontrado na sessão"))?;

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

    doc.shp
        .to_file(&target, mode)
        .map_err(|error| format!("falha ao salvar SHP '{path}': {error}"))?;
    doc.name = file_name_from_path(&target);
    doc.path = Some(target);
    doc.dirty = false;
    Ok(())
}

/// Salva o documento SHP diretamente em uma entrada de um arquivo MIX aberto (com suporte a MIX aninhado).
#[tauri::command]
pub fn shp_save_to_mix(
    shp_id: u64,
    mix_id: u64,
    entry_id: u32,
    compression: String,
    state: State<'_, Mutex<AppState>>,
) -> Result<MixInfoDto, String> {
    let mode = parse_compression(&compression)?;
    let mut app_state = lock_state(&state)?;
    let bytes = {
        let doc = app_state
            .shp_documents
            .get(&shp_id)
            .ok_or_else(|| format!("documento SHP {shp_id} não encontrado na sessão"))?;
        doc.shp
            .to_bytes(mode)
            .map_err(|error| format!("falha ao serializar SHP '{}': {error}", doc.name))?
    };

    let dto = replace_entry_bytes_in_loaded_mix(&mut app_state, mix_id, entry_id, bytes)?;
    if let Some(doc) = app_state.shp_documents.get_mut(&shp_id) {
        doc.dirty = false;
    }
    Ok(dto)
}

/// Importa uma sequência de arquivos PNG quantizando-os na paleta ativa para criar um novo SHP em memória.
#[tauri::command]
pub fn shp_import_png(
    paths: Vec<String>,
    pal_id: u64,
    dither: String,
    lock_remap: bool,
    state: State<'_, Mutex<AppState>>,
) -> Result<ShpInfoDto, String> {
    if paths.is_empty() {
        return Err("nenhum arquivo PNG informado para importação".to_string());
    }
    let dither_mode = parse_dither_mode(&dither)?;

    let palette = {
        let app_state = lock_state(&state)?;
        resolve_effective_palette(&app_state, pal_id, None)?
    };

    let mut canvas_width: u16 = 0;
    let mut canvas_height: u16 = 0;
    let mut frames = Vec::with_capacity(paths.len());

    for (index, png_path) in paths.iter().enumerate() {
        let image = image::open(png_path)
            .map_err(|error| format!("falha ao abrir PNG '{png_path}': {error}"))?
            .to_rgba8();
        let (width_u32, height_u32) = image.dimensions();
        let width_u16 = u16::try_from(width_u32).map_err(|_| {
            format!("largura ({width_u32}) de '{png_path}' excede limite de u16 do formato SHP")
        })?;
        let height_u16 = u16::try_from(height_u32).map_err(|_| {
            format!("altura ({height_u32}) de '{png_path}' excede limite de u16 do formato SHP")
        })?;

        if index == 0 {
            canvas_width = width_u16;
            canvas_height = height_u16;
        } else if width_u16 != canvas_width || height_u16 != canvas_height {
            return Err(format!(
                "dimensões inconsistentes em '{png_path}' ({width_u16}x{height_u16}, esperado {canvas_width}x{canvas_height})"
            ));
        }

        let quantized = palette.quantize_rgba(
            image.as_raw(),
            width_u32,
            height_u32,
            dither_mode,
            lock_remap,
        );
        let radar_color = compute_average_radar_color(&quantized, &palette);
        frames.push(frame_from_canvas_indices(
            &quantized,
            canvas_width,
            canvas_height,
            ShpCompression::RleZero,
            radar_color,
        ));
    }

    let base_stem = Path::new(&paths[0])
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("imported");
    let shp_name = format!("{base_stem}.shp");

    let shp = ShpFile {
        width: canvas_width,
        height: canvas_height,
        frames,
    };

    let mut app_state = lock_state(&state)?;
    let shp_id = app_state.allocate_id();
    let loaded = LoadedShp {
        id: shp_id,
        name: shp_name,
        path: None,
        shp,
        dirty: true,
    };
    let dto = loaded_shp_to_dto(&loaded);
    app_state.shp_documents.insert(shp_id, loaded);
    Ok(dto)
}

/// Exporta todos os frames de um documento SHP como arquivos PNG individuais em `out_dir`.
#[tauri::command]
pub fn shp_export_png(
    shp_id: u64,
    pal_id: u64,
    out_dir: String,
    remap_rgb: Option<[u8; 3]>,
    state: State<'_, Mutex<AppState>>,
) -> Result<usize, String> {
    let output_root = PathBuf::from(&out_dir);
    fs::create_dir_all(&output_root)
        .map_err(|error| format!("falha ao criar diretório '{out_dir}': {error}"))?;

    let (stem, width, height, rendered_frames) = {
        let app_state = lock_state(&state)?;
        let palette = resolve_effective_palette(&app_state, pal_id, remap_rgb)?;
        let doc = app_state
            .shp_documents
            .get(&shp_id)
            .ok_or_else(|| format!("documento SHP {shp_id} não encontrado na sessão"))?;

        let stem = Path::new(&doc.name)
            .file_stem()
            .and_then(|value| value.to_str())
            .unwrap_or("sprite")
            .to_string();

        let mut frames_rgba = Vec::with_capacity(doc.shp.frames.len());
        for frame_index in 0..doc.shp.frames.len() {
            let rgba = doc
                .shp
                .render_frame_rgba(frame_index, &palette)
                .map_err(|error| format!("falha ao renderizar frame {frame_index}: {error}"))?;
            frames_rgba.push(rgba);
        }
        (stem, u32::from(doc.shp.width), u32::from(doc.shp.height), frames_rgba)
    };

    let total = rendered_frames.len();
    for (frame_index, rgba) in rendered_frames.into_iter().enumerate() {
        let image = RgbaImage::from_raw(width, height, rgba)
            .ok_or_else(|| format!("falha ao montar imagem RGBA do frame {frame_index}"))?;
        let target = output_root.join(format!("{stem}_{frame_index:04}.png"));
        image.save(&target).map_err(|error| {
            format!(
                "falha ao salvar PNG '{}': {error}",
                target.display()
            )
        })?;
    }

    Ok(total)
}

/// Gera thumbnail binária para uma entrada `.shp` dentro de um MIX sem abrir documento no editor.
/// Formato retornado: 4 bytes header (`width_le_u16`, `height_le_u16`) + `width * height * 4` bytes RGBA.
#[tauri::command]
pub fn shp_mix_thumbnail(
    mix_id: u64,
    entry_id: u32,
    pal_id: u64,
    state: State<'_, Mutex<AppState>>,
) -> Result<Response, String> {
    let (raw_bytes, palette) = {
        let mut app_state = lock_state(&state)?;
        let palette = resolve_effective_palette(&app_state, pal_id, None)?;
        let mix = app_state
            .mix_archives
            .get_mut(&mix_id)
            .ok_or_else(|| format!("arquivo MIX {mix_id} não encontrado na sessão"))?;
        let bytes = mix
            .archive
            .read_entry_by_id(entry_id)
            .map_err(|error| format!("falha ao ler entrada SHP 0x{entry_id:08X}: {error}"))?;
        (bytes, palette)
    };

    let shp = ShpFile::from_bytes(&raw_bytes)
        .map_err(|error| format!("falha ao decodificar SHP 0x{entry_id:08X}: {error}"))?;

    let frame_index = shp
        .frames
        .iter()
        .position(|frame| !frame.is_empty())
        .unwrap_or(0);

    let rgba = if shp.frames.is_empty() {
        vec![0u8; (shp.width as usize) * (shp.height as usize) * 4]
    } else {
        shp.render_frame_rgba(frame_index, &palette)
            .map_err(|error| format!("falha ao renderizar thumbnail SHP: {error}"))?
    };

    let mut payload = Vec::with_capacity(4 + rgba.len());
    payload.extend_from_slice(&shp.width.to_le_bytes());
    payload.extend_from_slice(&shp.height.to_le_bytes());
    payload.extend_from_slice(&rgba);
    Ok(Response::new(payload))
}

/// Calcula a cor média RGB para o campo `radar_color` de um frame quantizado.
fn compute_average_radar_color(pixels: &[u8], palette: &Palette) -> [u8; 4] {
    let mut sum_r = 0u64;
    let mut sum_g = 0u64;
    let mut sum_b = 0u64;
    let mut count = 0u64;

    for &index in pixels {
        if index == 0 {
            continue;
        }
        let color = palette.colors[index as usize];
        sum_r += u64::from(color.r);
        sum_g += u64::from(color.g);
        sum_b += u64::from(color.b);
        count += 1;
    }

    if count == 0 {
        return [0, 0, 0, 0];
    }

    [
        (sum_r / count) as u8,
        (sum_g / count) as u8,
        (sum_b / count) as u8,
        0,
    ]
}
