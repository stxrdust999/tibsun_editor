//! Leitura, escrita, renderização RGBA e utilitários de sprites SHP de Tiberian Sun / Firestorm.

mod codec;
pub mod shadows;

use std::fs;
use std::path::Path;

use byteorder::{ByteOrder, LittleEndian};
use serde::{Deserialize, Serialize};

use crate::error::{FormatError, Result};
use crate::pal::{DitherMode, Palette};

pub use shadows::{generate_isometric_shadow, has_paired_shadows, shadow_frame_index};

/// Tamanho do cabeçalho global do arquivo SHP de Tiberian Sun (8 bytes).
const SHP_GLOBAL_HEADER_SIZE: usize = 8;

/// Tamanho do cabeçalho de cada frame no formato SHP de Tiberian Sun (24 bytes).
const SHP_FRAME_HEADER_SIZE: usize = 24;

/// Esquema de compressão utilizado pelos dados de um frame SHP em Tiberian Sun.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum ShpCompression {
    /// Bytes crus de `width * height` sem compressão (códigos `0` e `1`).
    Uncompressed,
    /// Linhas prefixadas por comprimento `u16` sem compactação RLE (código `2`).
    ScanlineLength,
    /// Linhas prefixadas por comprimento `u16` com RLE de zeros transparentes (código `3`).
    #[default]
    RleZero,
}

impl ShpCompression {
    /// Converte o byte bruto do cabeçalho de frame para `ShpCompression`.
    pub fn from_raw(raw: u8) -> Result<Self> {
        match raw {
            0 | 1 => Ok(Self::Uncompressed),
            2 => Ok(Self::ScanlineLength),
            3 => Ok(Self::RleZero),
            other => Err(FormatError::UnsupportedCompression(other)),
        }
    }

    /// Retorna o byte de compressão gravado no cabeçalho binário do frame.
    pub const fn to_raw(self) -> u8 {
        match self {
            Self::Uncompressed => 0,
            Self::ScanlineLength => 2,
            Self::RleZero => 3,
        }
    }
}

/// Representação em memória de um frame individual dentro de um arquivo SHP.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShpFrame {
    pub x: u16,
    pub y: u16,
    pub width: u16,
    pub height: u16,
    pub compression: ShpCompression,
    pub radar_color: [u8; 4],
    pub pixels: Vec<u8>,
}

impl ShpFrame {
    /// Cria um frame vazio (sem pixels e com dimensões zeradas).
    pub fn empty() -> Self {
        Self {
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            compression: ShpCompression::Uncompressed,
            radar_color: [0, 0, 0, 0],
            pixels: Vec::new(),
        }
    }

    /// Indica se o frame está vazio (sem dados de pixel ou dimensões zeradas).
    pub fn is_empty(&self) -> bool {
        self.width == 0 || self.height == 0 || self.pixels.is_empty()
    }
}

/// Arquivo SHP de Tiberian Sun / Firestorm contendo dimensões do canvas e sequência de frames.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShpFile {
    pub width: u16,
    pub height: u16,
    pub frames: Vec<ShpFrame>,
}

impl ShpFile {
    /// Decodifica um arquivo SHP completo a partir de um slice de bytes em memória.
    /// Suporta compressões `0`/`1`, `2` e `3` (RLE-Zero) e frames vazios (`offset == 0`).
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        if bytes.len() < SHP_GLOBAL_HEADER_SIZE {
            return Err(FormatError::InvalidHeader(format!(
                "arquivo SHP menor que o cabeçalho mínimo de {SHP_GLOBAL_HEADER_SIZE} bytes"
            )));
        }

        let reserved_zero = LittleEndian::read_u16(&bytes[0..2]);
        if reserved_zero != 0 {
            return Err(FormatError::InvalidHeader(format!(
                "assinatura SHP TS inválida: primeiros 2 bytes esperados 0, encontrado {reserved_zero}"
            )));
        }

        let width = LittleEndian::read_u16(&bytes[2..4]);
        let height = LittleEndian::read_u16(&bytes[4..6]);
        let frame_count = LittleEndian::read_u16(&bytes[6..8]) as usize;

        let header_table_end = SHP_GLOBAL_HEADER_SIZE + frame_count * SHP_FRAME_HEADER_SIZE;
        if bytes.len() < header_table_end {
            return Err(FormatError::InvalidHeader(format!(
                "tabela de headers SHP truncada: esperado {header_table_end} bytes, disponível {}",
                bytes.len()
            )));
        }

        let mut frames = Vec::with_capacity(frame_count);
        for index in 0..frame_count {
            let header_offset = SHP_GLOBAL_HEADER_SIZE + index * SHP_FRAME_HEADER_SIZE;
            let header = &bytes[header_offset..header_offset + SHP_FRAME_HEADER_SIZE];

            let x = LittleEndian::read_u16(&header[0..2]);
            let y = LittleEndian::read_u16(&header[2..4]);
            let frame_width = LittleEndian::read_u16(&header[4..6]);
            let frame_height = LittleEndian::read_u16(&header[6..8]);
            let compression = ShpCompression::from_raw(header[8])?;
            let radar_color = [header[12], header[13], header[14], header[15]];
            let data_offset = LittleEndian::read_u32(&header[20..24]) as usize;

            if data_offset == 0 || frame_width == 0 || frame_height == 0 {
                frames.push(ShpFrame {
                    x,
                    y,
                    width: 0,
                    height: 0,
                    compression,
                    radar_color,
                    pixels: Vec::new(),
                });
                continue;
            }

            if data_offset >= bytes.len() {
                return Err(FormatError::InvalidData(format!(
                    "offset ({data_offset}) do frame {index} excede tamanho do arquivo ({})",
                    bytes.len()
                )));
            }

            let pixels = codec::decode_frame_pixels(
                &bytes[data_offset..],
                frame_width,
                frame_height,
                compression,
            )?;

            frames.push(ShpFrame {
                x,
                y,
                width: frame_width,
                height: frame_height,
                compression,
                radar_color,
                pixels,
            });
        }

        Ok(Self {
            width,
            height,
            frames,
        })
    }

    /// Carrega um arquivo SHP diretamente de disco.
    pub fn from_file(path: impl AsRef<Path>) -> Result<Self> {
        let bytes = fs::read(path)?;
        Self::from_bytes(&bytes)
    }

    /// Serializa o SHP para o formato binário de Tiberian Sun usando a compressão informada.
    /// Recorta automaticamente cada frame para o bounding box mínimo dos pixels não-transparentes.
    pub fn to_bytes(&self, compression: ShpCompression) -> Result<Vec<u8>> {
        let frame_count = u16::try_from(self.frames.len()).map_err(|_| {
            FormatError::InvalidData(format!(
                "quantidade de frames ({}) excede limite de u16",
                self.frames.len()
            ))
        })?;

        struct PreparedFrame {
            x: u16,
            y: u16,
            width: u16,
            height: u16,
            compression: ShpCompression,
            radar_color: [u8; 4],
            encoded_data: Vec<u8>,
        }

        let mut prepared = Vec::with_capacity(self.frames.len());
        let mut total_payload_size = 0usize;

        for (index, frame) in self.frames.iter().enumerate() {
            if frame.is_empty() {
                prepared.push(PreparedFrame {
                    x: 0,
                    y: 0,
                    width: 0,
                    height: 0,
                    compression: ShpCompression::Uncompressed,
                    radar_color: frame.radar_color,
                    encoded_data: Vec::new(),
                });
                continue;
            }

            let expected_len = (frame.width as usize) * (frame.height as usize);
            if frame.pixels.len() != expected_len {
                return Err(FormatError::InvalidData(format!(
                    "frame {index} possui {} pixels, esperado {expected_len}",
                    frame.pixels.len()
                )));
            }

            match codec::crop_to_bounding_box(&frame.pixels, frame.width, frame.height) {
                Some(cropped) => {
                    let encoded_data = codec::encode_frame_pixels(
                        &cropped.pixels,
                        cropped.width,
                        cropped.height,
                        compression,
                    )?;
                    total_payload_size += encoded_data.len();

                    prepared.push(PreparedFrame {
                        x: frame.x.saturating_add(cropped.offset_x),
                        y: frame.y.saturating_add(cropped.offset_y),
                        width: cropped.width,
                        height: cropped.height,
                        compression,
                        radar_color: frame.radar_color,
                        encoded_data,
                    });
                }
                None => {
                    prepared.push(PreparedFrame {
                        x: 0,
                        y: 0,
                        width: 0,
                        height: 0,
                        compression: ShpCompression::Uncompressed,
                        radar_color: [0, 0, 0, 0],
                        encoded_data: Vec::new(),
                    });
                }
            }
        }

        let data_section_start =
            SHP_GLOBAL_HEADER_SIZE + (frame_count as usize) * SHP_FRAME_HEADER_SIZE;
        let mut output = Vec::with_capacity(data_section_start + total_payload_size);

        // Cabeçalho global (8 bytes).
        output.extend_from_slice(&0u16.to_le_bytes());
        output.extend_from_slice(&self.width.to_le_bytes());
        output.extend_from_slice(&self.height.to_le_bytes());
        output.extend_from_slice(&frame_count.to_le_bytes());

        // Tabela de cabeçalhos de frames (24 bytes por frame).
        let mut current_offset = data_section_start;
        for frame in &prepared {
            let offset_u32 = if frame.encoded_data.is_empty() {
                0u32
            } else {
                let offset = u32::try_from(current_offset).map_err(|_| {
                    FormatError::InvalidData("tamanho do arquivo SHP excede limite u32".to_string())
                })?;
                current_offset += frame.encoded_data.len();
                offset
            };

            output.extend_from_slice(&frame.x.to_le_bytes());
            output.extend_from_slice(&frame.y.to_le_bytes());
            output.extend_from_slice(&frame.width.to_le_bytes());
            output.extend_from_slice(&frame.height.to_le_bytes());
            output.push(frame.compression.to_raw());
            output.extend_from_slice(&[0u8; 3]);
            output.extend_from_slice(&frame.radar_color);
            output.extend_from_slice(&0u32.to_le_bytes());
            output.extend_from_slice(&offset_u32.to_le_bytes());
        }

        // Seção de dados dos frames.
        for frame in prepared {
            if !frame.encoded_data.is_empty() {
                output.extend_from_slice(&frame.encoded_data);
            }
        }

        Ok(output)
    }

    /// Grava o arquivo SHP em disco com a compressão especificada.
    pub fn to_file(&self, path: impl AsRef<Path>, compression: ShpCompression) -> Result<()> {
        let bytes = self.to_bytes(compression)?;
        fs::write(path, bytes)?;
        Ok(())
    }

    /// Renderiza o frame `frame_index` no canvas completo (`self.width * self.height * 4` bytes RGBA8888).
    /// O índice de paleta `0` é sempre renderizado como transparente (`alpha = 0`).
    pub fn render_frame_rgba(&self, frame_index: usize, palette: &Palette) -> Result<Vec<u8>> {
        let frame = self.frames.get(frame_index).ok_or_else(|| {
            FormatError::EntryNotFound(format!(
                "frame {frame_index} fora do intervalo (total: {})",
                self.frames.len()
            ))
        })?;

        let canvas_w = self.width as usize;
        let canvas_h = self.height as usize;
        let mut rgba = vec![0u8; canvas_w * canvas_h * 4];

        if frame.is_empty() {
            return Ok(rgba);
        }

        let frame_w = frame.width as usize;
        let frame_h = frame.height as usize;

        for local_y in 0..frame_h {
            let dest_y = (frame.y as usize) + local_y;
            if dest_y >= canvas_h {
                break;
            }
            for local_x in 0..frame_w {
                let dest_x = (frame.x as usize) + local_x;
                if dest_x >= canvas_w {
                    break;
                }

                let palette_index = frame.pixels[local_y * frame_w + local_x];
                if palette_index == 0 {
                    continue;
                }

                let color = palette.colors[palette_index as usize];
                let dest_offset = (dest_y * canvas_w + dest_x) * 4;
                rgba[dest_offset] = color.r;
                rgba[dest_offset + 1] = color.g;
                rgba[dest_offset + 2] = color.b;
                rgba[dest_offset + 3] = 255;
            }
        }

        Ok(rgba)
    }

    /// Constrói um `ShpFile` a partir de frames RGBA8888 do tamanho `width * height * 4`,
    /// quantizando contra `palette`, recortando bounding boxes mínimos e calculando `radar_color`.
    pub fn from_rgba_frames(
        width: u16,
        height: u16,
        rgba_frames: &[Vec<u8>],
        palette: &Palette,
        dither: DitherMode,
    ) -> Result<Self> {
        let expected_rgba_len = (width as usize) * (height as usize) * 4;
        let mut frames = Vec::with_capacity(rgba_frames.len());

        for (index, rgba) in rgba_frames.iter().enumerate() {
            if rgba.len() != expected_rgba_len {
                return Err(FormatError::InvalidData(format!(
                    "frame RGBA {index} possui {} bytes, esperado {expected_rgba_len} ({width}x{height}x4)",
                    rgba.len()
                )));
            }

            let quantized = palette.quantize_rgba(rgba, width as u32, height as u32, dither, false);
            match codec::crop_to_bounding_box(&quantized, width, height) {
                Some(cropped) => {
                    let radar_color = compute_average_radar_color(&cropped.pixels, palette);
                    frames.push(ShpFrame {
                        x: cropped.offset_x,
                        y: cropped.offset_y,
                        width: cropped.width,
                        height: cropped.height,
                        compression: ShpCompression::RleZero,
                        radar_color,
                        pixels: cropped.pixels,
                    });
                }
                None => frames.push(ShpFrame::empty()),
            }
        }

        Ok(Self {
            width,
            height,
            frames,
        })
    }

    /// Verifica se o arquivo segue a convenção de sombras pareadas de Tiberian Sun.
    pub fn has_paired_shadows(&self) -> bool {
        shadows::has_paired_shadows(self)
    }

    /// Retorna o índice do frame de sombra correspondente a `frame_index`, se aplicável.
    pub fn shadow_frame_index(&self, frame_index: usize) -> Option<usize> {
        shadows::shadow_frame_index(frame_index, self.frames.len())
    }
}

/// Calcula a cor média RGB dos pixels não-transparentes de um frame para o campo `radar_color`.
fn compute_average_radar_color(pixels: &[u8], palette: &Palette) -> [u8; 4] {
    let mut sum_r: u64 = 0;
    let mut sum_g: u64 = 0;
    let mut sum_b: u64 = 0;
    let mut count: u64 = 0;

    for &index in pixels {
        if index == 0 {
            continue;
        }
        let color = palette.colors[index as usize];
        sum_r += color.r as u64;
        sum_g += color.g as u64;
        sum_b += color.b as u64;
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pal::Rgb;

    fn test_palette() -> Palette {
        let mut palette = Palette::default();
        palette.colors[1] = Rgb::new(10, 10, 10);
        palette.colors[2] = Rgb::new(255, 0, 0);
        palette.colors[3] = Rgb::new(0, 255, 0);
        palette.colors[4] = Rgb::new(0, 0, 255);
        palette
    }

    fn sample_shp_with_empty_and_padded_frames() -> ShpFile {
        // Frame 0: 4x4 com borda transparente ao redor de um miolo 2x2 para testar bounding box.
        let padded_pixels = vec![
            0, 0, 0, 0,
            0, 2, 0, 0,
            0, 0, 3, 0,
            0, 0, 0, 0,
        ];
        let frame0 = ShpFrame {
            x: 1,
            y: 1,
            width: 4,
            height: 4,
            compression: ShpCompression::RleZero,
            radar_color: [128, 128, 0, 0],
            pixels: padded_pixels,
        };

        // Frame 1: vazio.
        let frame1 = ShpFrame::empty();

        // Frame 2: linha longa com muitos zeros consecutivos (testa RLE-Zero).
        let mut long_row = vec![0u8; 8 * 2];
        long_row[0] = 4;
        long_row[7] = 2;
        long_row[10] = 3;
        let frame2 = ShpFrame {
            x: 0,
            y: 2,
            width: 8,
            height: 2,
            compression: ShpCompression::RleZero,
            radar_color: [64, 64, 64, 0],
            pixels: long_row,
        };

        ShpFile {
            width: 8,
            height: 8,
            frames: vec![frame0, frame1, frame2],
        }
    }

    #[test]
    fn roundtrip_all_compression_modes_preserves_rendered_canvas() {
        let palette = test_palette();
        let original = sample_shp_with_empty_and_padded_frames();

        for compression in [
            ShpCompression::Uncompressed,
            ShpCompression::ScanlineLength,
            ShpCompression::RleZero,
        ] {
            let encoded = original
                .to_bytes(compression)
                .expect("codificação SHP deve ter sucesso");
            let decoded =
                ShpFile::from_bytes(&encoded).expect("decodificação SHP deve ter sucesso");

            assert_eq!(decoded.width, original.width);
            assert_eq!(decoded.height, original.height);
            assert_eq!(decoded.frames.len(), original.frames.len());

            // Frame 0 deve ter sido recortado ao bounding box mínimo 2x2 em (2, 2).
            assert_eq!(decoded.frames[0].x, 2);
            assert_eq!(decoded.frames[0].y, 2);
            assert_eq!(decoded.frames[0].width, 2);
            assert_eq!(decoded.frames[0].height, 2);
            assert_eq!(decoded.frames[0].compression, compression);

            // Frame 1 permanece vazio.
            assert!(decoded.frames[1].is_empty());

            // Renderização RGBA final no canvas completo deve ser idêntica ao original.
            for frame_index in 0..original.frames.len() {
                let expected_rgba = original
                    .render_frame_rgba(frame_index, &palette)
                    .expect("render original");
                let actual_rgba = decoded
                    .render_frame_rgba(frame_index, &palette)
                    .expect("render decodificado");
                assert_eq!(actual_rgba, expected_rgba);
            }
        }
    }

    #[test]
    fn from_rgba_frames_quantizes_crops_and_renders_back() {
        let palette = test_palette();
        let mut rgba = vec![0u8; 6 * 6 * 4];
        // Pinta pixel (2, 3) de vermelho e (4, 3) de verde.
        let p1 = (3 * 6 + 2) * 4;
        rgba[p1..p1 + 4].copy_from_slice(&[255, 0, 0, 255]);
        let p2 = (3 * 6 + 4) * 4;
        rgba[p2..p2 + 4].copy_from_slice(&[0, 255, 0, 255]);

        let shp = ShpFile::from_rgba_frames(6, 6, &[rgba.clone()], &palette, DitherMode::None)
            .expect("from_rgba_frames deve funcionar");

        assert_eq!(shp.frames.len(), 1);
        assert_eq!(shp.frames[0].x, 2);
        assert_eq!(shp.frames[0].y, 3);
        assert_eq!(shp.frames[0].width, 3);
        assert_eq!(shp.frames[0].height, 1);
        assert_eq!(shp.frames[0].pixels, vec![2, 0, 3]);
        assert_eq!(shp.frames[0].radar_color, [127, 127, 0, 0]);

        let rendered = shp.render_frame_rgba(0, &palette).expect("render");
        assert_eq!(rendered, rgba);
    }

    #[test]
    fn paired_shadows_detection_and_isometric_generation() {
        let sprite = ShpFrame {
            x: 2,
            y: 2,
            width: 4,
            height: 4,
            compression: ShpCompression::RleZero,
            radar_color: [0; 4],
            pixels: vec![2; 16],
        };

        let shadow = generate_isometric_shadow(&sprite, 16, 16);
        assert!(!shadow.is_empty());
        assert!(shadow.pixels.iter().all(|&p| p == 0 || p == 1));
        assert!(shadow.pixels.contains(&1));

        let shp = ShpFile {
            width: 16,
            height: 16,
            frames: vec![sprite.clone(), shadow],
        };
        assert!(has_paired_shadows(&shp));
        assert_eq!(shadow_frame_index(0, shp.frames.len()), Some(1));
        assert_eq!(shadow_frame_index(1, shp.frames.len()), None);

        let non_shadow_shp = ShpFile {
            width: 16,
            height: 16,
            frames: vec![sprite.clone(), sprite],
        };
        assert!(!has_paired_shadows(&non_shadow_shp));
    }

    #[test]
    fn from_bytes_rejects_invalid_header_and_unsupported_compression() {
        assert!(matches!(
            ShpFile::from_bytes(&[0u8; 4]),
            Err(FormatError::InvalidHeader(_))
        ));

        // Cabeçalho com assinatura != 0
        let bad_sig = [1u8, 0, 4, 0, 4, 0, 0, 0];
        assert!(matches!(
            ShpFile::from_bytes(&bad_sig),
            Err(FormatError::InvalidHeader(_))
        ));

        // Frame com compressão 99 (não suportada)
        let mut bad_comp = vec![0u8; SHP_GLOBAL_HEADER_SIZE + SHP_FRAME_HEADER_SIZE];
        bad_comp[6] = 1; // 1 frame
        bad_comp[SHP_GLOBAL_HEADER_SIZE + 8] = 99;
        assert!(matches!(
            ShpFile::from_bytes(&bad_comp),
            Err(FormatError::UnsupportedCompression(99))
        ));
    }
}
