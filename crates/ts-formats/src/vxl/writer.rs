//! Serialização binária de [`VxlFile`] no formato nativo `.vxl` de Tiberian Sun.

use byteorder::{LittleEndian, WriteBytesExt};

use crate::error::Result;
use crate::pal::{TS_REMAP_END, TS_REMAP_START};

use super::{
    VxlFile, VxlSection, VXL_HEADER_SIZE, VXL_MAGIC, VXL_SECTION_HEADER_SIZE,
    VXL_SECTION_TAILER_SIZE,
};

struct EncodedSectionOffsets {
    span_start_ofs: u32,
    span_end_ofs: u32,
    span_data_ofs: u32,
}

/// Serializa um [`VxlFile`] em bytes binários compatíveis com a engine Tiberian Sun.
pub fn write_vxl(file: &VxlFile) -> Result<Vec<u8>> {
    let section_count = file.sections.len();

    let mut body = Vec::new();
    let mut section_offsets = Vec::with_capacity(section_count);

    for section in &file.sections {
        let offsets = encode_section_body(section, &mut body)?;
        section_offsets.push(offsets);
    }

    let total_size = VXL_HEADER_SIZE
        + section_count * VXL_SECTION_HEADER_SIZE
        + body.len()
        + section_count * VXL_SECTION_TAILER_SIZE;
    let mut output = Vec::with_capacity(total_size);

    // Cabeçalho global (802 bytes)
    output.extend_from_slice(VXL_MAGIC);
    output.write_u32::<LittleEndian>(1)?;
    output.write_u32::<LittleEndian>(section_count as u32)?;
    output.write_u32::<LittleEndian>(section_count as u32)?;
    output.write_u32::<LittleEndian>(body.len() as u32)?;
    output.write_u8(TS_REMAP_START as u8)?;
    output.write_u8(TS_REMAP_END as u8)?;
    output.extend_from_slice(&file.palette.to_bytes());

    // Cabeçalhos de seção (28 bytes cada)
    for (section_index, section) in file.sections.iter().enumerate() {
        write_c_string_16(&mut output, &section.name);
        output.write_u32::<LittleEndian>(section_index as u32)?;
        output.write_u32::<LittleEndian>(1)?;
        output.write_u32::<LittleEndian>(0)?;
    }

    // Corpo com spans de todas as seções
    output.extend_from_slice(&body);

    // Tailers de seção (92 bytes cada)
    for (section, offsets) in file.sections.iter().zip(section_offsets.iter()) {
        output.write_u32::<LittleEndian>(offsets.span_start_ofs)?;
        output.write_u32::<LittleEndian>(offsets.span_end_ofs)?;
        output.write_u32::<LittleEndian>(offsets.span_data_ofs)?;
        output.write_f32::<LittleEndian>(section.scale)?;

        for row in &section.transform {
            for &cell in row {
                output.write_f32::<LittleEndian>(cell)?;
            }
        }

        for &bound in &section.min_bounds {
            output.write_f32::<LittleEndian>(bound)?;
        }
        for &bound in &section.max_bounds {
            output.write_f32::<LittleEndian>(bound)?;
        }

        output.write_u8(section.cx)?;
        output.write_u8(section.cy)?;
        output.write_u8(section.cz)?;
        output.write_u8(section.normal_type)?;
    }

    Ok(output)
}

fn encode_section_body(section: &VxlSection, body: &mut Vec<u8>) -> Result<EncodedSectionOffsets> {
    let cx = section.cx as usize;
    let cy = section.cy as usize;
    let cz = section.cz as usize;
    let span_count = cx * cy;

    let mut columns: Vec<Vec<(u8, u8, u8)>> = vec![Vec::new(); span_count];
    for voxel in &section.voxels {
        let x = voxel.x as usize;
        let y = voxel.y as usize;
        let z = voxel.z as usize;
        if x < cx && y < cy && z < cz {
            columns[x + y * cx].push((voxel.z, voxel.color, voxel.normal));
        }
    }

    let mut span_starts = vec![-1i32; span_count];
    let mut span_ends = vec![-1i32; span_count];
    let mut span_data = Vec::new();

    for (span_index, column) in columns.iter_mut().enumerate() {
        if column.is_empty() {
            continue;
        }

        // Ordena por Z crescente e elimina duplicatas mantendo o último valor gravado.
        column.sort_by_key(|&(z, _, _)| z);
        let mut deduped: Vec<(u8, u8, u8)> = Vec::with_capacity(column.len());
        for &(z, color, normal) in column.iter() {
            if let Some(last) = deduped.last_mut() {
                if last.0 == z {
                    *last = (z, color, normal);
                    continue;
                }
            }
            deduped.push((z, color, normal));
        }

        let start_pos = span_data.len();
        let mut cursor_z = 0usize;
        let mut idx = 0usize;

        while idx < deduped.len() {
            let run_start_z = deduped[idx].0 as usize;
            let skip = (run_start_z - cursor_z) as u8;

            // Agrupa voxels contíguos no eixo Z no mesmo segmento de span.
            let mut run_end = idx + 1;
            while run_end < deduped.len()
                && deduped[run_end].0 as usize == deduped[run_end - 1].0 as usize + 1
                && (run_end - idx) < 255
            {
                run_end += 1;
            }

            let count = (run_end - idx) as u8;
            span_data.push(skip);
            span_data.push(count);
            for &(_, color, normal) in &deduped[idx..run_end] {
                span_data.push(color);
                span_data.push(normal);
            }
            span_data.push(count);

            cursor_z = run_start_z + count as usize;
            idx = run_end;
        }

        if cursor_z < cz {
            let trailing_skip = (cz - cursor_z) as u8;
            span_data.push(trailing_skip);
            span_data.push(0);
            span_data.push(0);
        }

        span_starts[span_index] = start_pos as i32;
        span_ends[span_index] = (span_data.len() - 1) as i32;
    }

    let span_start_ofs = body.len() as u32;
    for value in &span_starts {
        body.write_i32::<LittleEndian>(*value)?;
    }

    let span_end_ofs = body.len() as u32;
    for value in &span_ends {
        body.write_i32::<LittleEndian>(*value)?;
    }

    let span_data_ofs = body.len() as u32;
    body.extend_from_slice(&span_data);

    Ok(EncodedSectionOffsets {
        span_start_ofs,
        span_end_ofs,
        span_data_ofs,
    })
}

pub(crate) fn write_c_string_16(output: &mut Vec<u8>, text: &str) {
    let mut fixed = [0u8; 16];
    let bytes = text.as_bytes();
    let copy_len = bytes.len().min(15);
    fixed[..copy_len].copy_from_slice(&bytes[..copy_len]);
    output.extend_from_slice(&fixed);
}
