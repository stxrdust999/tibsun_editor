//! Leitura, escrita, remap de facção e quantização de paletas Westwood (`.pal`) e JASC-PAL.

mod quantize;

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::{FormatError, Result};

/// Tamanho fixo em bytes de uma paleta Westwood 6-bit (256 cores × 3 canais RGB).
pub const WESTWOOD_PALETTE_SIZE: usize = 768;

/// Índice inicial da faixa remapeável de cor de facção em Tiberian Sun / Firestorm.
pub const TS_REMAP_START: usize = 16;

/// Índice final (inclusivo) da faixa remapeável de cor de facção em Tiberian Sun / Firestorm.
pub const TS_REMAP_END: usize = 31;

/// Cor RGB de 8 bits por canal (0..=255).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Rgb {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

impl Rgb {
    /// Cria uma nova cor RGB de 8 bits por canal.
    pub const fn new(r: u8, g: u8, b: u8) -> Self {
        Self { r, g, b }
    }
}

/// Modo de dithering aplicado ao quantizar imagens RGBA para os 256 índices da paleta.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum DitherMode {
    /// Seleciona diretamente a cor mais próxima na paleta sem difusão de erro.
    #[default]
    None,
    /// Difunde o erro de quantização aos pixels vizinhos pelo kernel Floyd-Steinberg.
    FloydSteinberg,
}

/// Paleta indexada de 256 cores usada pelos sprites SHP, voxels e interfaces de Tiberian Sun.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Palette {
    pub colors: [Rgb; 256],
}

impl Default for Palette {
    fn default() -> Self {
        Self {
            colors: [Rgb::default(); 256],
        }
    }
}

impl Palette {
    /// Decodifica uma paleta binária Westwood de 768 bytes (VGA 6-bit `0..=63` → 8-bit `0..=255`).
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        if bytes.len() != WESTWOOD_PALETTE_SIZE {
            return Err(FormatError::InvalidPalette(format!(
                "tamanho esperado de {WESTWOOD_PALETTE_SIZE} bytes, encontrado {}",
                bytes.len()
            )));
        }

        let mut colors = [Rgb::default(); 256];
        for (index, chunk) in bytes.as_chunks::<3>().0.iter().enumerate() {
            if chunk[0] > 63 || chunk[1] > 63 || chunk[2] > 63 {
                return Err(FormatError::InvalidPalette(format!(
                    "canal fora do intervalo 6-bit (0..=63) na cor {index}: ({}, {}, {})",
                    chunk[0], chunk[1], chunk[2]
                )));
            }

            // Expande 6 bits (0..=63) para 8 bits (0..=255) replicando os 2 bits mais significativos.
            colors[index] = Rgb {
                r: expand_6bit_to_8bit(chunk[0]),
                g: expand_6bit_to_8bit(chunk[1]),
                b: expand_6bit_to_8bit(chunk[2]),
            };
        }

        Ok(Self { colors })
    }

    /// Codifica a paleta para o formato binário Westwood de 768 bytes (8-bit → 6-bit `v >> 2`).
    pub fn to_bytes(&self) -> [u8; WESTWOOD_PALETTE_SIZE] {
        let mut output = [0u8; WESTWOOD_PALETTE_SIZE];
        for (index, color) in self.colors.iter().enumerate() {
            let offset = index * 3;
            output[offset] = color.r >> 2;
            output[offset + 1] = color.g >> 2;
            output[offset + 2] = color.b >> 2;
        }
        output
    }

    /// Carrega uma paleta binária Westwood diretamente de um arquivo em disco.
    pub fn from_file(path: impl AsRef<Path>) -> Result<Self> {
        let bytes = fs::read(path)?;
        Self::from_bytes(&bytes)
    }

    /// Grava a paleta no formato binário Westwood (768 bytes) em disco.
    pub fn to_file(&self, path: impl AsRef<Path>) -> Result<()> {
        fs::write(path, self.to_bytes())?;
        Ok(())
    }

    /// Faz o parse de uma paleta textual no formato JASC-PAL (`JASC-PAL`, `0100`, `256`).
    pub fn from_jasc(content: &str) -> Result<Self> {
        let mut lines = content.lines().map(str::trim);

        let signature = lines.next().ok_or_else(|| {
            FormatError::InvalidPalette("arquivo JASC-PAL vazio".to_string())
        })?;
        if signature != "JASC-PAL" {
            return Err(FormatError::InvalidPalette(format!(
                "assinatura JASC-PAL inválida: '{signature}'"
            )));
        }

        let version = lines.next().ok_or_else(|| {
            FormatError::InvalidPalette("versão JASC-PAL ausente".to_string())
        })?;
        if version != "0100" {
            return Err(FormatError::InvalidPalette(format!(
                "versão JASC-PAL não suportada: '{version}'"
            )));
        }

        let count_line = lines.next().ok_or_else(|| {
            FormatError::InvalidPalette("contagem de cores JASC-PAL ausente".to_string())
        })?;
        let color_count: usize = count_line.parse().map_err(|_| {
            FormatError::InvalidPalette(format!("contagem de cores inválida: '{count_line}'"))
        })?;
        if color_count != 256 {
            return Err(FormatError::InvalidPalette(format!(
                "paleta JASC-PAL deve conter 256 cores, encontrado {color_count}"
            )));
        }

        let mut colors = [Rgb::default(); 256];
        for (index, slot) in colors.iter_mut().enumerate() {
            let line = lines.next().ok_or_else(|| {
                FormatError::InvalidPalette(format!(
                    "paleta JASC-PAL truncada na cor {index} de 256"
                ))
            })?;
            let mut components = line.split_whitespace();
            let red = parse_u8_channel(components.next(), index, "R")?;
            let green = parse_u8_channel(components.next(), index, "G")?;
            let blue = parse_u8_channel(components.next(), index, "B")?;

            if components.next().is_some() {
                return Err(FormatError::InvalidPalette(format!(
                    "tokens extras inesperados na cor {index}: '{line}'"
                )));
            }

            *slot = Rgb::new(red, green, blue);
        }

        Ok(Self { colors })
    }

    /// Serializa a paleta para o formato textual JASC-PAL (8 bits por canal).
    pub fn to_jasc(&self) -> String {
        let mut output = String::with_capacity(32 + 256 * 13);
        output.push_str("JASC-PAL\n0100\n256\n");
        for color in &self.colors {
            output.push_str(&format!("{} {} {}\n", color.r, color.g, color.b));
        }
        output
    }

    /// Retorna uma cópia da paleta com a faixa remapeável de Tiberian Sun (`16..=31`)
    /// preenchida por um gradiente decrescente de luminosidade a partir de `base_color`.
    pub fn with_remap(&self, base_color: Rgb) -> Self {
        let mut remapped = self.clone();
        for step in 0..16usize {
            let intensity = (16 - step) as f32 / 16.0;
            remapped.colors[TS_REMAP_START + step] = Rgb {
                r: (base_color.r as f32 * intensity).round().clamp(0.0, 255.0) as u8,
                g: (base_color.g as f32 * intensity).round().clamp(0.0, 255.0) as u8,
                b: (base_color.b as f32 * intensity).round().clamp(0.0, 255.0) as u8,
            };
        }
        remapped
    }

    /// Quantiza um buffer RGBA8888 (`width * height * 4` bytes) para índices desta paleta.
    /// Pixels com `alpha < 128` recebem o índice `0` (transparente); pixels opacos nunca usam `0`.
    /// Quando `lock_remap` é `true`, os índices `16..=31` são excluídos da busca de cor.
    pub fn quantize_rgba(
        &self,
        rgba: &[u8],
        width: u32,
        height: u32,
        dither: DitherMode,
        lock_remap: bool,
    ) -> Vec<u8> {
        quantize::quantize_rgba(self, rgba, width, height, dither, lock_remap)
    }
}

/// Expande um valor VGA de 6 bits (`0..=63`) para 8 bits (`0..=255`) mantendo `0 -> 0` e `63 -> 255`.
#[inline]
fn expand_6bit_to_8bit(value_6bit: u8) -> u8 {
    (value_6bit << 2) | (value_6bit >> 4)
}

fn parse_u8_channel(token: Option<&str>, color_index: usize, channel_name: &str) -> Result<u8> {
    let raw = token.ok_or_else(|| {
        FormatError::InvalidPalette(format!(
            "canal {channel_name} ausente na cor {color_index}"
        ))
    })?;
    raw.parse::<u8>().map_err(|_| {
        FormatError::InvalidPalette(format!(
            "valor inválido '{raw}' para canal {channel_name} na cor {color_index}"
        ))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_palette() -> Palette {
        let mut colors = [Rgb::default(); 256];
        for (index, slot) in colors.iter_mut().enumerate() {
            let value_6bit = (index % 64) as u8;
            let expanded = expand_6bit_to_8bit(value_6bit);
            *slot = Rgb::new(expanded, expand_6bit_to_8bit((index / 4) as u8), expanded);
        }
        Palette { colors }
    }

    #[test]
    fn roundtrip_westwood_6bit_preserves_exact_values() {
        let mut raw_bytes = [0u8; WESTWOOD_PALETTE_SIZE];
        for index in 0..256 {
            raw_bytes[index * 3] = (index % 64) as u8;
            raw_bytes[index * 3 + 1] = ((index * 3) % 64) as u8;
            raw_bytes[index * 3 + 2] = (63 - (index % 64)) as u8;
        }

        let palette = Palette::from_bytes(&raw_bytes).expect("paleta válida deve carregar");
        assert_eq!(palette.colors[0], Rgb::new(0, 0, 255));
        assert_eq!(palette.colors[63], Rgb::new(255, 247, 0));

        let reencoded = palette.to_bytes();
        assert_eq!(reencoded, raw_bytes);
    }

    #[test]
    fn from_bytes_rejects_wrong_length_and_out_of_range_channels() {
        assert!(matches!(
            Palette::from_bytes(&[0u8; 767]),
            Err(FormatError::InvalidPalette(_))
        ));

        let mut invalid = [0u8; WESTWOOD_PALETTE_SIZE];
        invalid[10] = 64;
        assert!(matches!(
            Palette::from_bytes(&invalid),
            Err(FormatError::InvalidPalette(_))
        ));
    }

    #[test]
    fn roundtrip_jasc_palette_is_lossless() {
        let palette = sample_palette();
        let jasc_text = palette.to_jasc();
        let parsed = Palette::from_jasc(&jasc_text).expect("JASC-PAL válido deve carregar");
        assert_eq!(parsed, palette);
    }

    #[test]
    fn from_jasc_rejects_invalid_header() {
        let invalid = "NOT-JASC\n0100\n256\n";
        assert!(matches!(
            Palette::from_jasc(invalid),
            Err(FormatError::InvalidPalette(_))
        ));
    }

    #[test]
    fn with_remap_modifies_only_indices_16_to_31() {
        let original = sample_palette();
        let base_color = Rgb::new(255, 128, 64);
        let remapped = original.with_remap(base_color);

        for index in 0..TS_REMAP_START {
            assert_eq!(remapped.colors[index], original.colors[index]);
        }
        assert_eq!(remapped.colors[TS_REMAP_START], base_color);
        assert!(remapped.colors[TS_REMAP_START].r > remapped.colors[TS_REMAP_END].r);
        for index in (TS_REMAP_END + 1)..256 {
            assert_eq!(remapped.colors[index], original.colors[index]);
        }
    }

    #[test]
    fn quantize_preserves_transparency_and_respects_lock_remap() {
        let mut palette = Palette::default();
        palette.colors[0] = Rgb::new(255, 0, 0);
        palette.colors[16] = Rgb::new(255, 0, 0);
        palette.colors[40] = Rgb::new(200, 0, 0);
        palette.colors[50] = Rgb::new(0, 255, 0);

        // 2x1: pixel 0 transparente (alpha 0), pixel 1 vermelho puro (alpha 255)
        let rgba = [
            255, 0, 0, 0,
            255, 0, 0, 255,
        ];

        let unlocked = palette.quantize_rgba(&rgba, 2, 1, DitherMode::None, false);
        assert_eq!(unlocked, vec![0, 16]);

        let locked = palette.quantize_rgba(&rgba, 2, 1, DitherMode::None, true);
        assert_eq!(locked, vec![0, 40]);
    }

    #[test]
    fn quantize_floyd_steinberg_preserves_transparency_and_output_size() {
        let mut palette = Palette::default();
        palette.colors[1] = Rgb::new(0, 0, 0);
        palette.colors[2] = Rgb::new(255, 255, 255);

        // Gradiente cinza 4x2 com um pixel transparente no canto
        let mut rgba = [128u8, 128, 128, 255].repeat(8);
        rgba[3] = 0;

        let quantized = palette.quantize_rgba(&rgba, 4, 2, DitherMode::FloydSteinberg, false);
        assert_eq!(quantized.len(), 8);
        assert_eq!(quantized[0], 0);
        // Com dithering sobre cinza médio entre preto e branco, devem surgir ambos os índices 1 e 2.
        assert!(quantized[1..].contains(&1));
        assert!(quantized[1..].contains(&2));
    }
}
