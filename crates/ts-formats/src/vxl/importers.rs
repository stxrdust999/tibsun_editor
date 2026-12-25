//! Importadores de modelos 3D externos (MagicaVoxel `.vox` e Wavefront `.obj`) para `.vxl`.

use std::collections::BTreeMap;
use std::io::Cursor;

use byteorder::{LittleEndian, ReadBytesExt};

use crate::error::{FormatError, Result};
use crate::pal::{Palette, Rgb};

use super::normals::recalculate_section_normals;
use super::{VoxelCell, VxlFile, VxlSection, DEFAULT_VXL_SCALE, IDENTITY_TRANSFORM};

const VOX_MAGIC: &[u8; 4] = b"VOX ";

type VoxModelSize = (u8, u8, u8);
type VoxRawVoxel = (u8, u8, u8, u8);
type VoxRawModel = (VoxModelSize, Vec<VoxRawVoxel>);

/// Importa um arquivo binário MagicaVoxel (`.vox`) quantizando cores para a paleta TS e recalculando normais.
pub fn import_magica_vox(bytes: &[u8], palette: &Palette) -> Result<VxlFile> {
    if bytes.len() < 8 || &bytes[0..4] != VOX_MAGIC {
        return Err(FormatError::InvalidHeader(
            "assinatura MagicaVoxel inválida (esperado 'VOX ')".to_string(),
        ));
    }

    let mut raw_models: Vec<VoxRawModel> = Vec::new();
    let mut pending_size: Option<VoxModelSize> = None;
    let mut vox_palette: Option<[Rgb; 256]> = None;

    parse_vox_chunks(&bytes[8..], &mut pending_size, &mut raw_models, &mut vox_palette)?;

    if raw_models.is_empty() {
        return Err(FormatError::InvalidData(
            "arquivo MagicaVoxel não contém chunks SIZE/XYZI válidos".to_string(),
        ));
    }

    let source_palette = vox_palette.unwrap_or_else(default_magica_vox_palette);
    let mut sections = Vec::with_capacity(raw_models.len());

    for (index, ((cx, cy, cz), raw_voxels)) in raw_models.into_iter().enumerate() {
        let mut voxels = Vec::with_capacity(raw_voxels.len());
        for (x, y, z, vox_color_idx) in raw_voxels {
            if x >= cx || y >= cy || z >= cz || vox_color_idx == 0 {
                continue;
            }
            let source_rgb = source_palette[(vox_color_idx - 1) as usize];
            let ts_color = nearest_palette_index(palette, source_rgb);
            voxels.push(VoxelCell {
                x,
                y,
                z,
                color: ts_color,
                normal: 0,
            });
        }

        let name = if index == 0 {
            "MAIN".to_string()
        } else {
            format!("SECTION_{index}")
        };

        let mut section = VxlSection {
            name,
            cx,
            cy,
            cz,
            scale: DEFAULT_VXL_SCALE,
            transform: IDENTITY_TRANSFORM,
            min_bounds: [-(cx as f32) * 0.5, -(cy as f32) * 0.5, 0.0],
            max_bounds: [(cx as f32) * 0.5, (cy as f32) * 0.5, cz as f32],
            normal_type: 2,
            voxels,
        };
        recalculate_section_normals(&mut section);
        sections.push(section);
    }

    Ok(VxlFile {
        palette: palette.clone(),
        sections,
    })
}

fn parse_vox_chunks(
    slice: &[u8],
    pending_size: &mut Option<VoxModelSize>,
    raw_models: &mut Vec<VoxRawModel>,
    vox_palette: &mut Option<[Rgb; 256]>,
) -> Result<()> {
    let mut offset = 0usize;

    while offset + 12 <= slice.len() {
        let chunk_id = &slice[offset..offset + 4];
        let mut header_cursor = Cursor::new(&slice[offset + 4..offset + 12]);
        let content_size = header_cursor.read_u32::<LittleEndian>()? as usize;
        let children_size = header_cursor.read_u32::<LittleEndian>()? as usize;

        let content_start = offset + 12;
        let content_end = content_start
            .checked_add(content_size)
            .ok_or_else(|| FormatError::InvalidData("overflow no tamanho de chunk VOX".to_string()))?;
        let children_end = content_end
            .checked_add(children_size)
            .ok_or_else(|| FormatError::InvalidData("overflow nos filhos de chunk VOX".to_string()))?;

        if children_end > slice.len() {
            return Err(FormatError::InvalidData(
                "chunk MagicaVoxel truncado".to_string(),
            ));
        }

        let content = &slice[content_start..content_end];
        match chunk_id {
            b"SIZE" if content.len() >= 12 => {
                let mut cur = Cursor::new(content);
                let sx = cur.read_u32::<LittleEndian>()?;
                let sy = cur.read_u32::<LittleEndian>()?;
                let sz = cur.read_u32::<LittleEndian>()?;
                *pending_size = Some((
                    sx.clamp(1, 255) as u8,
                    sy.clamp(1, 255) as u8,
                    sz.clamp(1, 255) as u8,
                ));
            }
            b"XYZI" if content.len() >= 4 => {
                let mut cur = Cursor::new(content);
                let count = cur.read_u32::<LittleEndian>()? as usize;
                let expected = 4 + count * 4;
                if content.len() < expected {
                    return Err(FormatError::InvalidData(
                        "chunk XYZI truncado no arquivo VOX".to_string(),
                    ));
                }

                let mut voxels = Vec::with_capacity(count);
                for voxel_chunk in content[4..expected].as_chunks::<4>().0 {
                    voxels.push((
                        voxel_chunk[0],
                        voxel_chunk[1],
                        voxel_chunk[2],
                        voxel_chunk[3],
                    ));
                }

                let dims = pending_size.take().unwrap_or_else(|| infer_dims_from_voxels(&voxels));
                raw_models.push((dims, voxels));
            }
            b"RGBA" if content.len() >= 1024 => {
                let mut colors = [Rgb::default(); 256];
                for (index, rgba) in content[..1024].as_chunks::<4>().0.iter().enumerate() {
                    colors[index] = Rgb::new(rgba[0], rgba[1], rgba[2]);
                }
                *vox_palette = Some(colors);
            }
            _ => {}
        }

        if children_size > 0 {
            parse_vox_chunks(
                &slice[content_end..children_end],
                pending_size,
                raw_models,
                vox_palette,
            )?;
        }

        offset = children_end;
    }

    Ok(())
}

fn infer_dims_from_voxels(voxels: &[(u8, u8, u8, u8)]) -> (u8, u8, u8) {
    let mut max_x = 0u8;
    let mut max_y = 0u8;
    let mut max_z = 0u8;
    for &(x, y, z, _) in voxels {
        max_x = max_x.max(x);
        max_y = max_y.max(y);
        max_z = max_z.max(z);
    }
    (
        max_x.saturating_add(1),
        max_y.saturating_add(1),
        max_z.saturating_add(1),
    )
}

/// Importa uma malha textual Wavefront `.obj`, voxeliza sua superfície em até `max_dim` (`8..=64`) e recalcula normais TS.
pub fn import_wavefront_obj(
    obj_text: &str,
    name: &str,
    max_dim: u8,
    default_color: u8,
    palette: &Palette,
) -> Result<VxlFile> {
    let target_dim = max_dim.clamp(8, 64);
    let fill_color = if default_color == 0 { 1 } else { default_color };

    let mut vertices: Vec<[f32; 3]> = Vec::new();
    let mut triangles: Vec<[usize; 3]> = Vec::new();

    for raw_line in obj_text.lines() {
        let line = raw_line.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }

        let mut tokens = line.split_whitespace();
        let Some(keyword) = tokens.next() else {
            continue;
        };

        match keyword {
            "v" => {
                let x = parse_obj_float(tokens.next())?;
                let y = parse_obj_float(tokens.next())?;
                let z = parse_obj_float(tokens.next())?;
                // Converte convenção Y-up do Wavefront OBJ para Z-up do Tiberian Sun VXL.
                vertices.push([x, z, y]);
            }
            "f" => {
                let mut face_indices = Vec::new();
                for token in tokens {
                    let raw_index = token.split('/').next().unwrap_or("");
                    if raw_index.is_empty() {
                        continue;
                    }
                    let parsed: isize = raw_index.parse().map_err(|_| {
                        FormatError::InvalidData(format!("índice de face OBJ inválido: '{token}'"))
                    })?;

                    let resolved = if parsed > 0 {
                        (parsed - 1) as usize
                    } else if parsed < 0 {
                        let vertex_len = vertices.len() as isize;
                        if vertex_len + parsed < 0 {
                            return Err(FormatError::InvalidData(format!(
                                "índice negativo fora dos limites no OBJ: {parsed}"
                            )));
                        }
                        (vertex_len + parsed) as usize
                    } else {
                        return Err(FormatError::InvalidData(
                            "índice de vértice 0 não é válido em OBJ".to_string(),
                        ));
                    };

                    if resolved >= vertices.len() {
                        return Err(FormatError::InvalidData(format!(
                            "índice de vértice OBJ {resolved} fora dos limites ({})",
                            vertices.len()
                        )));
                    }
                    face_indices.push(resolved);
                }

                // Triangulação em leque para triângulos, quads e polígonos convexos.
                if face_indices.len() >= 3 {
                    for corner in 1..(face_indices.len() - 1) {
                        triangles.push([face_indices[0], face_indices[corner], face_indices[corner + 1]]);
                    }
                }
            }
            _ => {}
        }
    }

    if vertices.is_empty() || triangles.is_empty() {
        return Err(FormatError::InvalidData(
            "arquivo OBJ não possui vértices e faces trianguláveis".to_string(),
        ));
    }

    let mut min_v = [f32::INFINITY; 3];
    let mut max_v = [f32::NEG_INFINITY; 3];
    for vertex in &vertices {
        for axis in 0..3 {
            min_v[axis] = min_v[axis].min(vertex[axis]);
            max_v[axis] = max_v[axis].max(vertex[axis]);
        }
    }

    let extent_x = (max_v[0] - min_v[0]).max(0.0);
    let extent_y = (max_v[1] - min_v[1]).max(0.0);
    let extent_z = (max_v[2] - min_v[2]).max(0.0);
    let max_extent = extent_x.max(extent_y).max(extent_z).max(1e-6);
    let scale = (target_dim as f32 - 1.0) / max_extent;

    let cx = ((extent_x * scale).round() as u8 + 1).clamp(1, target_dim);
    let cy = ((extent_y * scale).round() as u8 + 1).clamp(1, target_dim);
    let cz = ((extent_z * scale).round() as u8 + 1).clamp(1, target_dim);

    let scaled_vertices: Vec<[f32; 3]> = vertices
        .iter()
        .map(|vertex| {
            [
                (vertex[0] - min_v[0]) * scale,
                (vertex[1] - min_v[1]) * scale,
                (vertex[2] - min_v[2]) * scale,
            ]
        })
        .collect();

    let mut voxel_map: BTreeMap<(u8, u8, u8), u8> = BTreeMap::new();

    for [i0, i1, i2] in triangles {
        voxelize_triangle(
            scaled_vertices[i0],
            scaled_vertices[i1],
            scaled_vertices[i2],
            (cx, cy, cz),
            fill_color,
            &mut voxel_map,
        );
    }

    let voxels: Vec<VoxelCell> = voxel_map
        .into_iter()
        .map(|((x, y, z), color)| VoxelCell {
            x,
            y,
            z,
            color,
            normal: 0,
        })
        .collect();

    let section_name = if name.trim().is_empty() {
        "MAIN".to_string()
    } else {
        name.trim().chars().take(15).collect()
    };

    let mut section = VxlSection {
        name: section_name,
        cx,
        cy,
        cz,
        scale: DEFAULT_VXL_SCALE,
        transform: IDENTITY_TRANSFORM,
        min_bounds: [-(cx as f32) * 0.5, -(cy as f32) * 0.5, 0.0],
        max_bounds: [(cx as f32) * 0.5, (cy as f32) * 0.5, cz as f32],
        normal_type: 2,
        voxels,
    };
    recalculate_section_normals(&mut section);

    Ok(VxlFile {
        palette: palette.clone(),
        sections: vec![section],
    })
}

fn voxelize_triangle(
    v0: [f32; 3],
    v1: [f32; 3],
    v2: [f32; 3],
    dims: (u8, u8, u8),
    color: u8,
    voxel_map: &mut BTreeMap<(u8, u8, u8), u8>,
) {
    let edge_a = distance_3d(v0, v1);
    let edge_b = distance_3d(v0, v2);
    let edge_c = distance_3d(v1, v2);
    let steps = (edge_a.max(edge_b).max(edge_c) * 2.0).ceil().clamp(1.0, 128.0) as usize;

    let inv_steps = 1.0 / steps as f32;
    for iu in 0..=steps {
        let u = iu as f32 * inv_steps;
        let remaining = steps - iu;
        for iv in 0..=remaining {
            let v = iv as f32 * inv_steps;
            let w = (1.0 - u - v).max(0.0);

            let px = v0[0] * w + v1[0] * u + v2[0] * v;
            let py = v0[1] * w + v1[1] * u + v2[1] * v;
            let pz = v0[2] * w + v1[2] * u + v2[2] * v;

            let x = (px.round() as i32).clamp(0, dims.0 as i32 - 1) as u8;
            let y = (py.round() as i32).clamp(0, dims.1 as i32 - 1) as u8;
            let z = (pz.round() as i32).clamp(0, dims.2 as i32 - 1) as u8;

            voxel_map.insert((x, y, z), color);
        }
    }
}

fn distance_3d(a: [f32; 3], b: [f32; 3]) -> f32 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    (dx * dx + dy * dy + dz * dz).sqrt()
}

fn parse_obj_float(token: Option<&str>) -> Result<f32> {
    let raw = token.ok_or_else(|| {
        FormatError::InvalidData("coordenada ausente em vértice OBJ".to_string())
    })?;
    raw.parse::<f32>().map_err(|_| {
        FormatError::InvalidData(format!("coordenada float inválida no OBJ: '{raw}'"))
    })
}

/// Seleciona o índice de cor (`1..=255`) da paleta TS mais próximo de `target` (nunca usa índice `0`).
fn nearest_palette_index(palette: &Palette, target: Rgb) -> u8 {
    let mut best_index = 1u8;
    let mut best_distance = i32::MAX;

    for index in 1..256usize {
        let candidate = palette.colors[index];
        let dr = candidate.r as i32 - target.r as i32;
        let dg = candidate.g as i32 - target.g as i32;
        let db = candidate.b as i32 - target.b as i32;
        let dist = dr * dr + dg * dg + db * db;
        if dist < best_distance {
            best_distance = dist;
            best_index = index as u8;
            if dist == 0 {
                break;
            }
        }
    }

    best_index
}

/// Paleta padrão de fallback para arquivos `.vox` sem chunk `RGBA`.
fn default_magica_vox_palette() -> [Rgb; 256] {
    let mut colors = [Rgb::default(); 256];
    let levels = [0u8, 51, 102, 153, 204, 255];

    // Cubo 6×6×6 (216 cores) + 40 tons de cinza e acentos.
    let mut index = 0usize;
    for &r in &levels {
        for &g in &levels {
            for &b in &levels {
                colors[index] = Rgb::new(r, g, b);
                index += 1;
            }
        }
    }

    while index < 256 {
        let gray = (((index - 216) * 255) / 39) as u8;
        colors[index] = Rgb::new(gray, gray, gray);
        index += 1;
    }

    colors
}
