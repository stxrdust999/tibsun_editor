//! Leitura e renderização de tiles isométricos `.tmp` (48×24) de Command & Conquer: Tiberian Sun.

use std::io::Cursor;

use byteorder::{LittleEndian, ReadBytesExt};

use crate::error::{FormatError, Result};
use crate::pal::Palette;

use super::{
    TmpFile, TmpTile, TS_TMP_DIAMOND_SIZE, TS_TMP_HEADER_SIZE, TS_TMP_IMAGE_HEADER_SIZE,
    TS_TMP_TILE_HEIGHT, TS_TMP_TILE_WIDTH,
};

/// Decodifica um buffer binário `.tmp` de Tiberian Sun em [`TmpFile`].
pub fn read_tmp(bytes: &[u8]) -> Result<TmpFile> {
    if bytes.len() < TS_TMP_HEADER_SIZE {
        return Err(FormatError::InvalidHeader(format!(
            "arquivo TMP truncado: esperado ao menos {TS_TMP_HEADER_SIZE} bytes, encontrado {}",
            bytes.len()
        )));
    }

    let mut cursor = Cursor::new(bytes);
    let blocks_x = cursor.read_u32::<LittleEndian>()?;
    let blocks_y = cursor.read_u32::<LittleEndian>()?;
    let tile_width = cursor.read_u32::<LittleEndian>()?;
    let tile_height = cursor.read_u32::<LittleEndian>()?;

    if blocks_x == 0 || blocks_y == 0 {
        return Err(FormatError::InvalidHeader(format!(
            "dimensões de blocos TMP inválidas: {blocks_x}×{blocks_y}"
        )));
    }

    if tile_width != TS_TMP_TILE_WIDTH || tile_height != TS_TMP_TILE_HEIGHT {
        return Err(FormatError::InvalidHeader(format!(
            "dimensão de tile TMP não suportada (esperado {TS_TMP_TILE_WIDTH}×{TS_TMP_TILE_HEIGHT} para Tiberian Sun, encontrado {tile_width}×{tile_height})"
        )));
    }

    let tile_count = (blocks_x as usize)
        .checked_mul(blocks_y as usize)
        .ok_or_else(|| FormatError::InvalidHeader("overflow na contagem de tiles TMP".to_string()))?;

    let index_table_end = TS_TMP_HEADER_SIZE
        .checked_add(tile_count * 4)
        .ok_or_else(|| FormatError::InvalidHeader("overflow na tabela de índices TMP".to_string()))?;

    if bytes.len() < index_table_end {
        return Err(FormatError::InvalidData(format!(
            "tabela de índices TMP truncada: esperado {index_table_end} bytes, encontrado {}",
            bytes.len()
        )));
    }

    let mut offsets = Vec::with_capacity(tile_count);
    for _ in 0..tile_count {
        offsets.push(cursor.read_u32::<LittleEndian>()?);
    }

    let mut tiles = Vec::with_capacity(tile_count);
    for (index, raw_offset) in offsets.into_iter().enumerate() {
        if raw_offset == 0 {
            tiles.push(None);
            continue;
        }

        let tile_ofs = raw_offset as usize;
        let iso_start = tile_ofs
            .checked_add(TS_TMP_IMAGE_HEADER_SIZE)
            .ok_or_else(|| FormatError::InvalidData(format!("overflow no offset do tile {index}")))?;
        let iso_end = iso_start
            .checked_add(TS_TMP_DIAMOND_SIZE)
            .ok_or_else(|| FormatError::InvalidData(format!("overflow nos pixels do tile {index}")))?;

        if iso_end > bytes.len() {
            return Err(FormatError::InvalidData(format!(
                "tile TMP {index} truncado no offset {tile_ofs}"
            )));
        }

        let mut header_cursor = Cursor::new(&bytes[tile_ofs..iso_start]);
        let x = header_cursor.read_i32::<LittleEndian>()?;
        let y = header_cursor.read_i32::<LittleEndian>()?;
        let extra_ofs = header_cursor.read_i32::<LittleEndian>()?;
        let z_ofs = header_cursor.read_i32::<LittleEndian>()?;
        let _extra_z_ofs = header_cursor.read_i32::<LittleEndian>()?;
        let x_extra = header_cursor.read_i32::<LittleEndian>()?;
        let y_extra = header_cursor.read_i32::<LittleEndian>()?;
        let cx_extra = header_cursor.read_i32::<LittleEndian>()?;
        let cy_extra = header_cursor.read_i32::<LittleEndian>()?;
        let flags = header_cursor.read_u32::<LittleEndian>()?;
        let height = header_cursor.read_i8()?;
        let terrain_type = header_cursor.read_i8()?;
        let ramp_type = header_cursor.read_i8()?;
        let radar_left = [
            header_cursor.read_u8()?,
            header_cursor.read_u8()?,
            header_cursor.read_u8()?,
        ];
        let radar_right = [
            header_cursor.read_u8()?,
            header_cursor.read_u8()?,
            header_cursor.read_u8()?,
        ];

        let has_extra = (flags & 0x01) != 0;
        let has_z = (flags & 0x02) != 0;
        let has_damaged = (flags & 0x04) != 0;

        let iso_pixels = bytes[iso_start..iso_end].to_vec();

        let z_data = if has_z {
            let z_start = if z_ofs > 0 {
                tile_ofs.saturating_add(z_ofs as usize)
            } else {
                iso_end
            };
            let z_end = z_start.saturating_add(TS_TMP_DIAMOND_SIZE);
            if z_end <= bytes.len() {
                bytes[z_start..z_end].to_vec()
            } else {
                Vec::new()
            }
        } else {
            Vec::new()
        };

        let (extra_rect, extra_pixels) = if has_extra && cx_extra > 0 && cy_extra > 0 {
            let extra_w = cx_extra as u32;
            let extra_h = cy_extra as u32;
            let extra_len = (extra_w as usize).saturating_mul(extra_h as usize);
            let extra_start = if extra_ofs > 0 {
                tile_ofs.saturating_add(extra_ofs as usize)
            } else if has_z {
                iso_end.saturating_add(TS_TMP_DIAMOND_SIZE)
            } else {
                iso_end
            };
            let extra_end = extra_start.saturating_add(extra_len);

            if extra_len > 0 && extra_end <= bytes.len() {
                (
                    Some((x_extra, y_extra, extra_w, extra_h)),
                    bytes[extra_start..extra_end].to_vec(),
                )
            } else {
                (None, Vec::new())
            }
        } else {
            (None, Vec::new())
        };

        tiles.push(Some(TmpTile {
            index,
            x,
            y,
            height,
            terrain_type,
            ramp_type,
            radar_left,
            radar_right,
            has_extra,
            has_z,
            has_damaged,
            iso_pixels,
            extra_rect,
            extra_pixels,
            z_data,
        }));
    }

    Ok(TmpFile {
        blocks_x,
        blocks_y,
        tile_width,
        tile_height,
        tiles,
    })
}

/// Compõe todos os sub-tiles do [`TmpFile`] em um buffer RGBA8888 isométrico completo.
pub fn render_tmp_rgba(
    file: &TmpFile,
    palette: &Palette,
    include_extra: bool,
    show_z: bool,
) -> (u32, u32, Vec<u8>) {
    let present_tiles: Vec<&TmpTile> = file.tiles.iter().flatten().collect();
    if present_tiles.is_empty() {
        return (1, 1, vec![0, 0, 0, 0]);
    }

    let tile_w = file.tile_width as i32;
    let tile_h = file.tile_height as i32;
    let half_h = tile_h / 2;

    let max_height = present_tiles
        .iter()
        .map(|tile| tile.height as i32)
        .max()
        .unwrap_or(0);

    let mut min_x = i32::MAX;
    let mut min_y = i32::MAX;
    let mut max_x = i32::MIN;
    let mut max_y = i32::MIN;

    for tile in &present_tiles {
        let height_shift = (max_height - tile.height as i32) * half_h;
        let tx0 = tile.x;
        let ty0 = tile.y + height_shift;
        min_x = min_x.min(tx0);
        min_y = min_y.min(ty0);
        max_x = max_x.max(tx0 + tile_w);
        max_y = max_y.max(ty0 + tile_h);

        if include_extra && !show_z {
            if let Some((ex, ey, ew, eh)) = tile.extra_rect {
                let ey0 = ey + height_shift;
                min_x = min_x.min(ex);
                min_y = min_y.min(ey0);
                max_x = max_x.max(ex + ew as i32);
                max_y = max_y.max(ey0 + eh as i32);
            }
        }
    }

    let canvas_w = (max_x - min_x).max(1) as u32;
    let canvas_h = (max_y - min_y).max(1) as u32;
    let mut rgba = vec![0u8; (canvas_w as usize) * (canvas_h as usize) * 4];

    for tile in &present_tiles {
        let height_shift = (max_height - tile.height as i32) * half_h;
        let base_x = tile.x - min_x;
        let base_y = tile.y - min_y + height_shift;

        draw_isometric_diamond(
            tile,
            tile_w,
            tile_h,
            base_x,
            base_y,
            canvas_w,
            canvas_h,
            palette,
            show_z,
            &mut rgba,
        );

        if include_extra && !show_z {
            if let Some((ex, ey, ew, eh)) = tile.extra_rect {
                let extra_base_x = ex - min_x;
                let extra_base_y = ey - min_y + height_shift;
                draw_extra_rect(
                    &tile.extra_pixels,
                    ew,
                    eh,
                    extra_base_x,
                    extra_base_y,
                    canvas_w,
                    canvas_h,
                    palette,
                    &mut rgba,
                );
            }
        }
    }

    (canvas_w, canvas_h, rgba)
}

#[allow(clippy::too_many_arguments)]
fn draw_isometric_diamond(
    tile: &TmpTile,
    tile_w: i32,
    tile_h: i32,
    base_x: i32,
    base_y: i32,
    canvas_w: u32,
    canvas_h: u32,
    palette: &Palette,
    show_z: bool,
    rgba: &mut [u8],
) {
    let half_h = tile_h / 2;
    let mut row_x = tile_w / 2;
    let mut row_len = 0i32;
    let mut src_idx = 0usize;

    for row in 0..tile_h {
        if row < half_h {
            row_len += 4;
            row_x -= 2;
        } else {
            row_len -= 4;
            row_x += 2;
        }

        if row_len <= 0 {
            continue;
        }

        let dst_y = base_y + row;
        for col in 0..row_len {
            let pixel_offset = src_idx + col as usize;
            let dst_x = base_x + row_x + col;

            if dst_x >= 0
                && dst_y >= 0
                && (dst_x as u32) < canvas_w
                && (dst_y as u32) < canvas_h
            {
                let out_idx = ((dst_y as u32 * canvas_w + dst_x as u32) * 4) as usize;
                if show_z {
                    let depth = tile.z_data.get(pixel_offset).copied().unwrap_or(64);
                    rgba[out_idx] = depth;
                    rgba[out_idx + 1] = depth;
                    rgba[out_idx + 2] = depth;
                    rgba[out_idx + 3] = 255;
                } else if let Some(&color_index) = tile.iso_pixels.get(pixel_offset) {
                    if color_index != 0 {
                        let rgb = palette.colors[color_index as usize];
                        rgba[out_idx] = rgb.r;
                        rgba[out_idx + 1] = rgb.g;
                        rgba[out_idx + 2] = rgb.b;
                        rgba[out_idx + 3] = 255;
                    }
                }
            }
        }

        src_idx += row_len as usize;
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_extra_rect(
    extra_pixels: &[u8],
    extra_w: u32,
    extra_h: u32,
    base_x: i32,
    base_y: i32,
    canvas_w: u32,
    canvas_h: u32,
    palette: &Palette,
    rgba: &mut [u8],
) {
    for row in 0..extra_h {
        let dst_y = base_y + row as i32;
        if dst_y < 0 || (dst_y as u32) >= canvas_h {
            continue;
        }

        for col in 0..extra_w {
            let dst_x = base_x + col as i32;
            if dst_x < 0 || (dst_x as u32) >= canvas_w {
                continue;
            }

            let src_idx = (row * extra_w + col) as usize;
            if let Some(&color_index) = extra_pixels.get(src_idx) {
                if color_index != 0 {
                    let rgb = palette.colors[color_index as usize];
                    let out_idx = ((dst_y as u32 * canvas_w + dst_x as u32) * 4) as usize;
                    rgba[out_idx] = rgb.r;
                    rgba[out_idx + 1] = rgb.g;
                    rgba[out_idx + 2] = rgb.b;
                    rgba[out_idx + 3] = 255;
                }
            }
        }
    }
}
