//! Decodificador e renderizador de tiles de terreno isométrico `.tmp` (48×24) de Tiberian Sun.

mod reader;

use std::fs;
use std::path::Path;

use crate::error::Result;
use crate::pal::Palette;

/// Largura fixa em pixels de cada sub-tile isométrico em Tiberian Sun.
pub const TS_TMP_TILE_WIDTH: u32 = 48;

/// Altura fixa em pixels de cada sub-tile isométrico em Tiberian Sun.
pub const TS_TMP_TILE_HEIGHT: u32 = 24;

/// Quantidade fixa de bytes do losango isométrico de um sub-tile (`48 * 24 / 2 = 576`).
pub const TS_TMP_DIAMOND_SIZE: usize = 576;

/// Tamanho fixo do cabeçalho principal `.tmp` em bytes.
pub const TS_TMP_HEADER_SIZE: usize = 16;

/// Tamanho fixo do cabeçalho individual de cada sub-tile (`t_tmp_image_header`).
pub const TS_TMP_IMAGE_HEADER_SIZE: usize = 52;

/// Sub-tile individual de um template isométrico `.tmp`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TmpTile {
    pub index: usize,
    pub x: i32,
    pub y: i32,
    pub height: i8,
    pub terrain_type: i8,
    pub ramp_type: i8,
    pub radar_left: [u8; 3],
    pub radar_right: [u8; 3],
    pub has_extra: bool,
    pub has_z: bool,
    pub has_damaged: bool,
    pub iso_pixels: Vec<u8>,
    pub extra_rect: Option<(i32, i32, u32, u32)>,
    pub extra_pixels: Vec<u8>,
    pub z_data: Vec<u8>,
}

/// Arquivo de terreno isométrico `.tmp` de Command & Conquer: Tiberian Sun / Firestorm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TmpFile {
    pub blocks_x: u32,
    pub blocks_y: u32,
    pub tile_width: u32,
    pub tile_height: u32,
    pub tiles: Vec<Option<TmpTile>>,
}

impl TmpFile {
    /// Decodifica um arquivo `.tmp` a partir de um slice de bytes.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        reader::read_tmp(bytes)
    }

    /// Carrega um arquivo `.tmp` diretamente do disco.
    pub fn from_file(path: impl AsRef<Path>) -> Result<Self> {
        let bytes = fs::read(path)?;
        Self::from_bytes(&bytes)
    }

    /// Renderiza o composto isométrico completo em RGBA8888 (`(width, height, rgba_bytes)`).
    pub fn render_rgba(
        &self,
        palette: &Palette,
        include_extra: bool,
        show_z: bool,
    ) -> (u32, u32, Vec<u8>) {
        reader::render_tmp_rgba(self, palette, include_extra, show_z)
    }
}

#[cfg(test)]
mod tests {
    use byteorder::{LittleEndian, WriteBytesExt};

    use crate::error::FormatError;
    use crate::pal::Rgb;

    use super::*;

    fn build_synthetic_tmp() -> Vec<u8> {
        let mut bytes = Vec::new();
        // Header: 2x1 blocos, 48x24
        bytes.write_u32::<LittleEndian>(2).unwrap();
        bytes.write_u32::<LittleEndian>(1).unwrap();
        bytes.write_u32::<LittleEndian>(48).unwrap();
        bytes.write_u32::<LittleEndian>(24).unwrap();

        // Tabela de offsets: tile 0 no offset 24, tile 1 vazio (0)
        let tile_0_offset = 16u32 + 8u32;
        bytes.write_u32::<LittleEndian>(tile_0_offset).unwrap();
        bytes.write_u32::<LittleEndian>(0).unwrap();

        // Tile 0 image header (52 bytes)
        let z_ofs = (TS_TMP_IMAGE_HEADER_SIZE + TS_TMP_DIAMOND_SIZE) as i32;
        let extra_ofs = z_ofs + TS_TMP_DIAMOND_SIZE as i32;
        bytes.write_i32::<LittleEndian>(0).unwrap(); // x
        bytes.write_i32::<LittleEndian>(0).unwrap(); // y
        bytes.write_i32::<LittleEndian>(extra_ofs).unwrap();
        bytes.write_i32::<LittleEndian>(z_ofs).unwrap();
        bytes.write_i32::<LittleEndian>(0).unwrap(); // extra_z_ofs
        bytes.write_i32::<LittleEndian>(10).unwrap(); // x_extra
        bytes.write_i32::<LittleEndian>(-4).unwrap(); // y_extra
        bytes.write_i32::<LittleEndian>(4).unwrap(); // cx_extra
        bytes.write_i32::<LittleEndian>(4).unwrap(); // cy_extra
        bytes.write_u32::<LittleEndian>(0x01 | 0x02).unwrap(); // has_extra | has_z
        bytes.write_i8(2).unwrap(); // height
        bytes.write_i8(1).unwrap(); // terrain_type
        bytes.write_i8(0).unwrap(); // ramp_type
        bytes.extend_from_slice(&[30, 120, 40]); // radar_left
        bytes.extend_from_slice(&[50, 140, 60]); // radar_right
        bytes.extend_from_slice(&[0, 0, 0]); // pad

        // Iso diamond (576 bytes, cor 1)
        bytes.extend(std::iter::repeat(1u8).take(TS_TMP_DIAMOND_SIZE));
        // Z-data (576 bytes, profundidade 180)
        bytes.extend(std::iter::repeat(180u8).take(TS_TMP_DIAMOND_SIZE));
        // Extra data (4x4 = 16 bytes, cor 2)
        bytes.extend(std::iter::repeat(2u8).take(16));

        bytes
    }

    #[test]
    fn tmp_decodes_diamond_extra_and_z_data_and_renders_rgba() {
        let raw = build_synthetic_tmp();
        let tmp = TmpFile::from_bytes(&raw).expect("TMP válido deve decodificar");

        assert_eq!(tmp.blocks_x, 2);
        assert_eq!(tmp.blocks_y, 1);
        assert_eq!(tmp.tile_width, 48);
        assert_eq!(tmp.tile_height, 24);
        assert_eq!(tmp.tiles.len(), 2);
        assert!(tmp.tiles[1].is_none());

        let tile = tmp.tiles[0].as_ref().expect("tile 0 deve existir");
        assert_eq!(tile.height, 2);
        assert_eq!(tile.radar_left, [30, 120, 40]);
        assert_eq!(tile.radar_right, [50, 140, 60]);
        assert!(tile.has_extra);
        assert!(tile.has_z);
        assert_eq!(tile.iso_pixels.len(), TS_TMP_DIAMOND_SIZE);
        assert_eq!(tile.z_data.len(), TS_TMP_DIAMOND_SIZE);
        assert_eq!(tile.extra_rect, Some((10, -4, 4, 4)));
        assert_eq!(tile.extra_pixels.len(), 16);

        let mut palette = Palette::default();
        palette.colors[1] = Rgb::new(40, 180, 60);
        palette.colors[2] = Rgb::new(220, 50, 30);

        let (width, height, rgba) = tmp.render_rgba(&palette, true, false);
        assert_eq!(width, 48);
        assert_eq!(height, 28); // y_extra = -4 expande 4px acima do tile 48x24
        assert_eq!(rgba.len(), (width * height * 4) as usize);

        // Pixel do ExtraData em (10, 0) deve ter a cor 2 (vermelho)
        let extra_px = (10 * 4) as usize;
        assert_eq!(&rgba[extra_px..extra_px + 4], &[220, 50, 30, 255]);

        // Modo Z-Buffer deve renderizar profundidade 180 em tons de cinza
        let (zw, zh, z_rgba) = tmp.render_rgba(&palette, false, true);
        assert_eq!((zw, zh), (48, 24));
        let center_px = ((11 * zw + 24) * 4) as usize;
        assert_eq!(&z_rgba[center_px..center_px + 4], &[180, 180, 180, 255]);
    }

    #[test]
    fn tmp_rejects_non_ts_tile_dimensions() {
        let mut ra2_header = Vec::new();
        ra2_header.write_u32::<LittleEndian>(1).unwrap();
        ra2_header.write_u32::<LittleEndian>(1).unwrap();
        ra2_header.write_u32::<LittleEndian>(60).unwrap();
        ra2_header.write_u32::<LittleEndian>(30).unwrap();

        assert!(matches!(
            TmpFile::from_bytes(&ra2_header),
            Err(FormatError::InvalidHeader(_))
        ));
    }
}
