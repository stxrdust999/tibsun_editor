//! Leitura e decodificação binária de arquivos `.vxl` de Command & Conquer: Tiberian Sun.

use std::io::Cursor;

use byteorder::{LittleEndian, ReadBytesExt};

use crate::error::{FormatError, Result};
use crate::pal::{Palette, Rgb, WESTWOOD_PALETTE_SIZE};

use super::{
    VoxelCell, VxlFile, VxlSection, VXL_HEADER_SIZE, VXL_MAGIC, VXL_SECTION_HEADER_SIZE,
    VXL_SECTION_TAILER_SIZE,
};

struct RawSectionHeader {
    name: String,
}

struct RawSectionTailer {
    span_start_ofs: u32,
    span_end_ofs: u32,
    span_data_ofs: u32,
    scale: f32,
    transform: [[f32; 4]; 3],
    min_bounds: [f32; 3],
    max_bounds: [f32; 3],
    cx: u8,
    cy: u8,
    cz: u8,
    normal_type: u8,
}

/// Decodifica um buffer binário `.vxl` completo em [`VxlFile`].
pub fn read_vxl(bytes: &[u8]) -> Result<VxlFile> {
    if bytes.len() < VXL_HEADER_SIZE {
        return Err(FormatError::InvalidHeader(format!(
            "arquivo VXL truncado: esperado ao menos {VXL_HEADER_SIZE} bytes, encontrado {}",
            bytes.len()
        )));
    }

    if &bytes[0..16] != VXL_MAGIC {
        return Err(FormatError::InvalidHeader(
            "assinatura VXL inválida (esperado 'Voxel Animation\\0')".to_string(),
        ));
    }

    let mut cursor = Cursor::new(&bytes[16..34]);
    let _one = cursor.read_u32::<LittleEndian>()?;
    let section_header_count = cursor.read_u32::<LittleEndian>()? as usize;
    let section_tailer_count = cursor.read_u32::<LittleEndian>()? as usize;
    let body_size = cursor.read_u32::<LittleEndian>()? as usize;
    let _remap_start = cursor.read_u8()?;
    let _remap_end = cursor.read_u8()?;

    if section_header_count != section_tailer_count {
        return Err(FormatError::InvalidHeader(format!(
            "contagem divergente de seções VXL: headers={section_header_count}, tailers={section_tailer_count}"
        )));
    }

    let palette = decode_embedded_palette(&bytes[34..34 + WESTWOOD_PALETTE_SIZE])?;

    let section_headers_offset = VXL_HEADER_SIZE;
    let body_offset = section_headers_offset
        .checked_add(section_header_count * VXL_SECTION_HEADER_SIZE)
        .ok_or_else(|| FormatError::InvalidHeader("overflow no offset de headers VXL".to_string()))?;
    let tailers_offset = body_offset
        .checked_add(body_size)
        .ok_or_else(|| FormatError::InvalidHeader("overflow no offset de tailers VXL".to_string()))?;
    let expected_total_size = tailers_offset
        .checked_add(section_tailer_count * VXL_SECTION_TAILER_SIZE)
        .ok_or_else(|| FormatError::InvalidHeader("overflow no tamanho total VXL".to_string()))?;

    if bytes.len() < expected_total_size {
        return Err(FormatError::InvalidData(format!(
            "arquivo VXL truncado: esperado {expected_total_size} bytes, encontrado {}",
            bytes.len()
        )));
    }

    let mut raw_headers = Vec::with_capacity(section_header_count);
    for section_index in 0..section_header_count {
        let start = section_headers_offset + section_index * VXL_SECTION_HEADER_SIZE;
        let name = read_c_string(&bytes[start..start + 16]);
        raw_headers.push(RawSectionHeader { name });
    }

    let mut raw_tailers = Vec::with_capacity(section_tailer_count);
    for section_index in 0..section_tailer_count {
        let start = tailers_offset + section_index * VXL_SECTION_TAILER_SIZE;
        let tailer = read_section_tailer(&bytes[start..start + VXL_SECTION_TAILER_SIZE])?;
        raw_tailers.push(tailer);
    }

    let body_slice = &bytes[body_offset..tailers_offset];
    let mut sections = Vec::with_capacity(section_header_count);

    for (raw_header, raw_tailer) in raw_headers.into_iter().zip(raw_tailers.into_iter()) {
        let voxels = decode_section_spans(body_slice, &raw_tailer)?;
        sections.push(VxlSection {
            name: raw_header.name,
            cx: raw_tailer.cx,
            cy: raw_tailer.cy,
            cz: raw_tailer.cz,
            scale: raw_tailer.scale,
            transform: raw_tailer.transform,
            min_bounds: raw_tailer.min_bounds,
            max_bounds: raw_tailer.max_bounds,
            normal_type: raw_tailer.normal_type,
            voxels,
        });
    }

    Ok(VxlFile { palette, sections })
}

/// Decodifica a paleta embutida de 768 bytes aceitando 6-bit Westwood ou fallback 8-bit.
fn decode_embedded_palette(raw: &[u8]) -> Result<Palette> {
    if raw.iter().all(|&channel| channel <= 63) {
        return Palette::from_bytes(raw);
    }

    // Alguns editores comunitários gravam a paleta embutida do VXL já em 8-bit.
    let mut colors = [Rgb::default(); 256];
    for (index, chunk) in raw.chunks_exact(3).enumerate() {
        colors[index] = Rgb::new(chunk[0], chunk[1], chunk[2]);
    }
    Ok(Palette { colors })
}

fn read_section_tailer(slice: &[u8]) -> Result<RawSectionTailer> {
    let mut cursor = Cursor::new(slice);
    let span_start_ofs = cursor.read_u32::<LittleEndian>()?;
    let span_end_ofs = cursor.read_u32::<LittleEndian>()?;
    let span_data_ofs = cursor.read_u32::<LittleEndian>()?;
    let scale = cursor.read_f32::<LittleEndian>()?;

    let mut transform = [[0.0f32; 4]; 3];
    for row in &mut transform {
        for cell in row.iter_mut() {
            *cell = cursor.read_f32::<LittleEndian>()?;
        }
    }

    let min_bounds = [
        cursor.read_f32::<LittleEndian>()?,
        cursor.read_f32::<LittleEndian>()?,
        cursor.read_f32::<LittleEndian>()?,
    ];
    let max_bounds = [
        cursor.read_f32::<LittleEndian>()?,
        cursor.read_f32::<LittleEndian>()?,
        cursor.read_f32::<LittleEndian>()?,
    ];

    let cx = cursor.read_u8()?;
    let cy = cursor.read_u8()?;
    let cz = cursor.read_u8()?;
    let normal_type = cursor.read_u8()?;

    Ok(RawSectionTailer {
        span_start_ofs,
        span_end_ofs,
        span_data_ofs,
        scale,
        transform,
        min_bounds,
        max_bounds,
        cx,
        cy,
        cz,
        normal_type,
    })
}

fn decode_section_spans(body: &[u8], tailer: &RawSectionTailer) -> Result<Vec<VoxelCell>> {
    let cx = tailer.cx as usize;
    let cy = tailer.cy as usize;
    let cz = tailer.cz as usize;
    let span_count = cx * cy;

    if span_count == 0 || cz == 0 {
        return Ok(Vec::new());
    }

    let table_byte_len = span_count * 4;
    let start_ofs = tailer.span_start_ofs as usize;
    let end_ofs = tailer.span_end_ofs as usize;
    let data_ofs = tailer.span_data_ofs as usize;

    if start_ofs + table_byte_len > body.len()
        || end_ofs + table_byte_len > body.len()
        || data_ofs > body.len()
    {
        return Err(FormatError::InvalidData(
            "offsets de span fora dos limites do corpo VXL".to_string(),
        ));
    }

    let mut start_cursor = Cursor::new(&body[start_ofs..start_ofs + table_byte_len]);
    let mut end_cursor = Cursor::new(&body[end_ofs..end_ofs + table_byte_len]);
    let mut span_starts = Vec::with_capacity(span_count);
    let mut span_ends = Vec::with_capacity(span_count);

    for _ in 0..span_count {
        span_starts.push(start_cursor.read_i32::<LittleEndian>()?);
        span_ends.push(end_cursor.read_i32::<LittleEndian>()?);
    }

    let span_data_base = &body[data_ofs..];
    let mut voxels = Vec::new();

    for y in 0..cy {
        for x in 0..cx {
            let span_index = x + y * cx;
            let raw_start = span_starts[span_index];
            let raw_end = span_ends[span_index];

            if raw_start < 0 || raw_end < 0 {
                continue;
            }

            let start_pos = raw_start as usize;
            let end_pos = (raw_end as usize).saturating_add(1);
            if start_pos >= span_data_base.len() || end_pos > span_data_base.len() || start_pos >= end_pos {
                return Err(FormatError::InvalidData(format!(
                    "span inválido na coluna ({x}, {y}): start={raw_start}, end={raw_end}"
                )));
            }

            let span_bytes = &span_data_base[start_pos..end_pos];
            let mut pos = 0usize;
            let mut z = 0usize;

            while z < cz && pos + 2 <= span_bytes.len() {
                let skip = span_bytes[pos] as usize;
                let count = span_bytes[pos + 1] as usize;
                pos += 2;
                z += skip;

                if pos + count * 2 >= span_bytes.len() {
                    return Err(FormatError::InvalidData(format!(
                        "dados de span truncados na coluna ({x}, {y})"
                    )));
                }

                for _ in 0..count {
                    let color = span_bytes[pos];
                    let normal = span_bytes[pos + 1];
                    pos += 2;
                    if z < cz {
                        voxels.push(VoxelCell {
                            x: x as u8,
                            y: y as u8,
                            z: z as u8,
                            color,
                            normal,
                        });
                    }
                    z += 1;
                }

                // Byte redundante de contagem ao final de cada segmento (usado em leitura reversa na engine).
                pos += 1;
            }
        }
    }

    Ok(voxels)
}

pub(crate) fn read_c_string(bytes: &[u8]) -> String {
    let end = bytes.iter().position(|&byte| byte == 0).unwrap_or(bytes.len());
    String::from_utf8_lossy(&bytes[..end]).to_string()
}
