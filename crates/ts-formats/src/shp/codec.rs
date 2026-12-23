use byteorder::{ByteOrder, LittleEndian};

use crate::error::{FormatError, Result};

use super::ShpCompression;

/// Retângulo mínimo contendo todos os pixels não-transparentes de um buffer indexado.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct CroppedFrame {
    pub offset_x: u16,
    pub offset_y: u16,
    pub width: u16,
    pub height: u16,
    pub pixels: Vec<u8>,
}

/// Decodifica os dados de um frame SHP (a partir de `frame_data`) para um buffer linear `width * height`.
pub(super) fn decode_frame_pixels(
    frame_data: &[u8],
    width: u16,
    height: u16,
    compression: ShpCompression,
) -> Result<Vec<u8>> {
    let width_usize = width as usize;
    let height_usize = height as usize;
    let total_pixels = width_usize
        .checked_mul(height_usize)
        .ok_or_else(|| FormatError::InvalidData("dimensões de frame SHP causam overflow".to_string()))?;

    if total_pixels == 0 {
        return Ok(Vec::new());
    }

    match compression {
        ShpCompression::Uncompressed => {
            if frame_data.len() < total_pixels {
                return Err(FormatError::InvalidData(format!(
                    "frame SHP sem compressão truncado: esperado {total_pixels} bytes, disponível {}",
                    frame_data.len()
                )));
            }
            Ok(frame_data[..total_pixels].to_vec())
        }
        ShpCompression::ScanlineLength => decode_scanline_length(frame_data, width_usize, height_usize),
        ShpCompression::RleZero => decode_rle_zero(frame_data, width_usize, height_usize),
    }
}

/// Codifica um buffer linear `width * height` no formato de compressão SHP especificado.
pub(super) fn encode_frame_pixels(
    pixels: &[u8],
    width: u16,
    height: u16,
    compression: ShpCompression,
) -> Result<Vec<u8>> {
    let width_usize = width as usize;
    let height_usize = height as usize;
    let expected_len = width_usize
        .checked_mul(height_usize)
        .ok_or_else(|| FormatError::InvalidData("dimensões de frame SHP causam overflow".to_string()))?;

    if pixels.len() != expected_len {
        return Err(FormatError::InvalidData(format!(
            "tamanho do buffer de pixels ({}) difere de width*height ({expected_len})",
            pixels.len()
        )));
    }

    match compression {
        ShpCompression::Uncompressed => Ok(pixels.to_vec()),
        ShpCompression::ScanlineLength => encode_scanline_length(pixels, width_usize, height_usize),
        ShpCompression::RleZero => encode_rle_zero(pixels, width_usize, height_usize),
    }
}

/// Calcula o bounding box mínimo dos pixels não-zero e recorta o buffer.
/// Retorna `None` se todos os pixels forem `0` (transparentes) ou se o buffer estiver vazio.
pub(super) fn crop_to_bounding_box(
    pixels: &[u8],
    width: u16,
    height: u16,
) -> Option<CroppedFrame> {
    let width_usize = width as usize;
    let height_usize = height as usize;
    if width_usize == 0 || height_usize == 0 || pixels.len() < width_usize * height_usize {
        return None;
    }

    let mut min_x = width_usize;
    let mut min_y = height_usize;
    let mut max_x = 0usize;
    let mut max_y = 0usize;
    let mut has_opaque = false;

    for y in 0..height_usize {
        let row_start = y * width_usize;
        for x in 0..width_usize {
            if pixels[row_start + x] != 0 {
                has_opaque = true;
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

    if !has_opaque {
        return None;
    }

    let cropped_width = max_x - min_x + 1;
    let cropped_height = max_y - min_y + 1;
    let mut cropped_pixels = Vec::with_capacity(cropped_width * cropped_height);

    for y in min_y..=max_y {
        let row_start = y * width_usize + min_x;
        cropped_pixels.extend_from_slice(&pixels[row_start..row_start + cropped_width]);
    }

    Some(CroppedFrame {
        offset_x: min_x as u16,
        offset_y: min_y as u16,
        width: cropped_width as u16,
        height: cropped_height as u16,
        pixels: cropped_pixels,
    })
}

fn decode_scanline_length(frame_data: &[u8], width: usize, height: usize) -> Result<Vec<u8>> {
    let mut output = vec![0u8; width * height];
    let mut cursor = 0usize;

    for y in 0..height {
        if cursor + 2 > frame_data.len() {
            return Err(FormatError::InvalidData(format!(
                "compressão 2 truncada no cabeçalho da linha {y}"
            )));
        }

        let line_length = LittleEndian::read_u16(&frame_data[cursor..cursor + 2]) as usize;
        if line_length < 2 {
            return Err(FormatError::InvalidData(format!(
                "comprimento de scanline inválido ({line_length}) na linha {y}"
            )));
        }

        let payload_length = line_length - 2;
        cursor += 2;
        if cursor + payload_length > frame_data.len() {
            return Err(FormatError::InvalidData(format!(
                "compressão 2 truncada nos dados da linha {y}"
            )));
        }

        let copy_length = payload_length.min(width);
        let row_start = y * width;
        output[row_start..row_start + copy_length]
            .copy_from_slice(&frame_data[cursor..cursor + copy_length]);
        cursor += payload_length;
    }

    Ok(output)
}

fn decode_rle_zero(frame_data: &[u8], width: usize, height: usize) -> Result<Vec<u8>> {
    let mut output = vec![0u8; width * height];
    let mut cursor = 0usize;

    for y in 0..height {
        if cursor + 2 > frame_data.len() {
            return Err(FormatError::InvalidData(format!(
                "compressão 3 (RLE-Zero) truncada no cabeçalho da linha {y}"
            )));
        }

        let line_length = LittleEndian::read_u16(&frame_data[cursor..cursor + 2]) as usize;
        if line_length < 2 {
            return Err(FormatError::InvalidData(format!(
                "comprimento de scanline RLE inválido ({line_length}) na linha {y}"
            )));
        }

        let payload_length = line_length - 2;
        cursor += 2;
        let line_end = cursor + payload_length;
        if line_end > frame_data.len() {
            return Err(FormatError::InvalidData(format!(
                "compressão 3 (RLE-Zero) truncada nos dados da linha {y}"
            )));
        }

        let row_start = y * width;
        let mut x = 0usize;

        while cursor < line_end {
            let value = frame_data[cursor];
            cursor += 1;

            if value != 0 {
                if x < width {
                    output[row_start + x] = value;
                    x += 1;
                }
            } else {
                if cursor >= line_end {
                    return Err(FormatError::InvalidData(format!(
                        "sequência RLE-Zero incompleta na linha {y}"
                    )));
                }
                let run_length = frame_data[cursor] as usize;
                cursor += 1;

                // O buffer já está inicializado com zero; apenas avançamos o cursor horizontal.
                let clamped_run = run_length.min(width.saturating_sub(x));
                x += clamped_run;
            }
        }
    }

    Ok(output)
}

fn encode_scanline_length(pixels: &[u8], width: usize, height: usize) -> Result<Vec<u8>> {
    let line_length = u16::try_from(width + 2).map_err(|_| {
        FormatError::InvalidData(format!(
            "largura de linha ({width}) excede limite de u16 para compressão 2"
        ))
    })?;

    let mut output = Vec::with_capacity((width + 2) * height);
    for y in 0..height {
        let row_start = y * width;
        output.extend_from_slice(&line_length.to_le_bytes());
        output.extend_from_slice(&pixels[row_start..row_start + width]);
    }
    Ok(output)
}

fn encode_rle_zero(pixels: &[u8], width: usize, height: usize) -> Result<Vec<u8>> {
    let mut output = Vec::with_capacity(pixels.len() + height * 2);

    for y in 0..height {
        let row = &pixels[y * width..(y + 1) * width];
        let line_header_pos = output.len();
        output.extend_from_slice(&[0u8, 0u8]);

        let mut x = 0usize;
        while x < width {
            let pixel = row[x];
            if pixel != 0 {
                output.push(pixel);
                x += 1;
            } else {
                let mut run_length = 1usize;
                while x + run_length < width && row[x + run_length] == 0 && run_length < 255 {
                    run_length += 1;
                }
                output.push(0);
                output.push(run_length as u8);
                x += run_length;
            }
        }

        let total_line_bytes = output.len() - line_header_pos;
        let line_length = u16::try_from(total_line_bytes).map_err(|_| {
            FormatError::InvalidData(format!(
                "scanline RLE-Zero na linha {y} excede limite de u16 ({total_line_bytes} bytes)"
            ))
        })?;
        LittleEndian::write_u16(&mut output[line_header_pos..line_header_pos + 2], line_length);
    }

    Ok(output)
}
