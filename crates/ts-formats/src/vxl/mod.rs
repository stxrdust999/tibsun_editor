//! Codec completo para voxels 3D `.vxl`, animações hierárquicas `.hva`, normais TS e importadores `.vox`/`.obj`.

pub mod hva;
pub mod importers;
pub mod normals;
mod reader;
mod writer;

use std::fs;
use std::path::Path;

use crate::error::Result;
use crate::pal::Palette;

pub use hva::HvaFile;
pub use importers::{import_magica_vox, import_wavefront_obj};
pub use normals::{find_nearest_normal_index, recalculate_section_normals, TS_NORMALS};

/// Assinatura mágica de 16 bytes presente no cabeçalho dos arquivos `.vxl` Westwood.
pub const VXL_MAGIC: &[u8; 16] = b"Voxel Animation\0";

/// Tamanho fixo do cabeçalho global `.vxl` em bytes (34 bytes + paleta de 768 bytes).
pub const VXL_HEADER_SIZE: usize = 802;

/// Tamanho fixo de cada cabeçalho de seção `.vxl` em bytes.
pub const VXL_SECTION_HEADER_SIZE: usize = 28;

/// Tamanho fixo de cada tailer de seção `.vxl` em bytes.
pub const VXL_SECTION_TAILER_SIZE: usize = 92;

/// Escala padrão Westwood para seções de voxel (`1.0 / 12.0`).
pub const DEFAULT_VXL_SCALE: f32 = 1.0 / 12.0;

/// Matriz de transformação afim `3×4` identidade usada em seções VXL e frames HVA.
pub const IDENTITY_TRANSFORM: [[f32; 4]; 3] = [
    [1.0, 0.0, 0.0, 0.0],
    [0.0, 1.0, 0.0, 0.0],
    [0.0, 0.0, 1.0, 0.0],
];

/// Célula individual de voxel dentro de uma [`VxlSection`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VoxelCell {
    pub x: u8,
    pub y: u8,
    pub z: u8,
    pub color: u8,
    pub normal: u8,
}

/// Seção independente de um modelo `.vxl` (ex.: chassi, torre, canhão).
#[derive(Debug, Clone, PartialEq)]
pub struct VxlSection {
    pub name: String,
    pub cx: u8,
    pub cy: u8,
    pub cz: u8,
    pub scale: f32,
    pub transform: [[f32; 4]; 3],
    pub min_bounds: [f32; 3],
    pub max_bounds: [f32; 3],
    pub normal_type: u8,
    pub voxels: Vec<VoxelCell>,
}

/// Arquivo binário `.vxl` de Command & Conquer: Tiberian Sun / Firestorm.
#[derive(Debug, Clone, PartialEq)]
pub struct VxlFile {
    pub palette: Palette,
    pub sections: Vec<VxlSection>,
}

impl VxlFile {
    /// Decodifica um arquivo `.vxl` a partir de um slice de bytes.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        reader::read_vxl(bytes)
    }

    /// Serializa o modelo `.vxl` para bytes binários compatíveis com a engine Westwood.
    pub fn to_bytes(&self) -> Result<Vec<u8>> {
        writer::write_vxl(self)
    }

    /// Carrega um arquivo `.vxl` diretamente do disco.
    pub fn from_file(path: impl AsRef<Path>) -> Result<Self> {
        let bytes = fs::read(path)?;
        Self::from_bytes(&bytes)
    }

    /// Grava o modelo `.vxl` em disco.
    pub fn to_file(&self, path: impl AsRef<Path>) -> Result<()> {
        fs::write(path, self.to_bytes()?)?;
        Ok(())
    }

    /// Cria um novo modelo `.vxl` vazio com uma única seção pronta para modelagem 3D sobre fundação grid.
    pub fn new_empty(name: &str, cx: u8, cy: u8, cz: u8, palette: Palette) -> Self {
        let safe_cx = cx.max(1);
        let safe_cy = cy.max(1);
        let safe_cz = cz.max(1);
        let section_name: String = if name.trim().is_empty() {
            "MAIN".to_string()
        } else {
            name.trim().chars().take(15).collect()
        };

        let section = VxlSection {
            name: section_name,
            cx: safe_cx,
            cy: safe_cy,
            cz: safe_cz,
            scale: DEFAULT_VXL_SCALE,
            transform: IDENTITY_TRANSFORM,
            min_bounds: [-(safe_cx as f32) * 0.5, -(safe_cy as f32) * 0.5, 0.0],
            max_bounds: [(safe_cx as f32) * 0.5, (safe_cy as f32) * 0.5, safe_cz as f32],
            normal_type: 2,
            voxels: Vec::new(),
        };

        Self {
            palette,
            sections: vec![section],
        }
    }
}

#[cfg(test)]
mod tests {
    use byteorder::{LittleEndian, WriteBytesExt};

    use crate::pal::Rgb;

    use super::*;

    fn sample_palette() -> Palette {
        let mut palette = Palette::default();
        palette.colors[1] = Rgb::new(255, 0, 0);
        palette.colors[2] = Rgb::new(0, 255, 0);
        palette.colors[3] = Rgb::new(0, 0, 255);
        palette.colors[16] = Rgb::new(255, 220, 0);
        palette.colors[40] = Rgb::new(180, 180, 180);
        palette
    }

    #[test]
    fn vxl_roundtrip_preserves_sections_voxels_and_metadata() {
        let mut vxl = VxlFile::new_empty("CHASSIS", 6, 5, 4, sample_palette());
        vxl.sections[0].voxels = vec![
            VoxelCell { x: 0, y: 0, z: 0, color: 1, normal: 0 },
            VoxelCell { x: 0, y: 0, z: 1, color: 2, normal: 10 },
            VoxelCell { x: 0, y: 0, z: 3, color: 16, normal: 20 },
            VoxelCell { x: 5, y: 4, z: 2, color: 40, normal: 35 },
        ];

        let mut turret = VxlSection {
            name: "TURRET".to_string(),
            cx: 3,
            cy: 3,
            cz: 3,
            scale: DEFAULT_VXL_SCALE,
            transform: IDENTITY_TRANSFORM,
            min_bounds: [-1.5, -1.5, 0.0],
            max_bounds: [1.5, 1.5, 3.0],
            normal_type: 2,
            voxels: vec![VoxelCell { x: 1, y: 1, z: 1, color: 3, normal: 5 }],
        };
        recalculate_section_normals(&mut turret);
        vxl.sections.push(turret);

        let encoded = vxl.to_bytes().expect("VXL deve serializar sem erro");
        let decoded = VxlFile::from_bytes(&encoded).expect("VXL serializado deve decodificar");

        assert_eq!(decoded.sections.len(), 2);
        assert_eq!(decoded.sections[0].name, "CHASSIS");
        assert_eq!(decoded.sections[0].voxels, vxl.sections[0].voxels);
        assert_eq!(decoded.sections[1].name, "TURRET");
        assert_eq!(decoded.sections[1].voxels, vxl.sections[1].voxels);
        assert_eq!(decoded.sections[0].normal_type, 2);
    }

    #[test]
    fn recalculate_normals_assigns_outward_ts_normals() {
        let mut vxl = VxlFile::new_empty("CUBE", 3, 3, 3, sample_palette());
        for z in 0..3u8 {
            for y in 0..3u8 {
                for x in 0..3u8 {
                    vxl.sections[0].voxels.push(VoxelCell {
                        x,
                        y,
                        z,
                        color: 40,
                        normal: 99,
                    });
                }
            }
        }

        recalculate_section_normals(&mut vxl.sections[0]);

        for voxel in &vxl.sections[0].voxels {
            assert!(voxel.normal < 36, "índice normal deve estar em 0..35");
        }

        // Centro da face superior (1, 1, 2) deve apontar para +Z (índice 0).
        let top_center = vxl.sections[0]
            .voxels
            .iter()
            .find(|v| v.x == 1 && v.y == 1 && v.z == 2)
            .expect("voxel superior central deve existir");
        assert_eq!(top_center.normal, 0);

        // Centro da face +X (2, 1, 1) deve apontar para +X (índice 2).
        let right_center = vxl.sections[0]
            .voxels
            .iter()
            .find(|v| v.x == 2 && v.y == 1 && v.z == 1)
            .expect("voxel lateral +X deve existir");
        assert_eq!(right_center.normal, 2);
    }

    #[test]
    fn hva_roundtrip_preserves_frames_and_matrices() {
        let frame_0_sec_0 = IDENTITY_TRANSFORM;
        let frame_0_sec_1 = [
            [1.0, 0.0, 0.0, 2.5],
            [0.0, 1.0, 0.0, -1.0],
            [0.0, 0.0, 1.0, 4.0],
        ];
        let frame_1_sec_0 = [
            [0.0, -1.0, 0.0, 0.0],
            [1.0, 0.0, 0.0, 0.0],
            [0.0, 0.0, 1.0, 0.5],
        ];
        let frame_1_sec_1 = IDENTITY_TRANSFORM;

        let hva = HvaFile {
            filename: "TITAN.HVA".to_string(),
            frame_count: 2,
            section_names: vec!["BODY".to_string(), "TURRET".to_string()],
            matrices: vec![
                vec![frame_0_sec_0, frame_0_sec_1],
                vec![frame_1_sec_0, frame_1_sec_1],
            ],
        };

        let bytes = hva.to_bytes().expect("HVA deve serializar");
        let parsed = HvaFile::from_bytes(&bytes).expect("HVA deve decodificar");
        assert_eq!(parsed, hva);
    }

    #[test]
    fn import_magica_vox_reads_size_xyzi_and_rgba() {
        let mut children = Vec::new();

        // Chunk SIZE (4x4x4)
        children.extend_from_slice(b"SIZE");
        children.write_u32::<LittleEndian>(12).unwrap();
        children.write_u32::<LittleEndian>(0).unwrap();
        children.write_u32::<LittleEndian>(4).unwrap();
        children.write_u32::<LittleEndian>(4).unwrap();
        children.write_u32::<LittleEndian>(4).unwrap();

        // Chunk XYZI (2 voxels)
        children.extend_from_slice(b"XYZI");
        children.write_u32::<LittleEndian>(12).unwrap();
        children.write_u32::<LittleEndian>(0).unwrap();
        children.write_u32::<LittleEndian>(2).unwrap();
        children.extend_from_slice(&[1, 1, 0, 1]); // cor 1 -> vermelho
        children.extend_from_slice(&[2, 2, 1, 2]); // cor 2 -> verde

        // Chunk RGBA (256 cores)
        let mut rgba = vec![0u8; 1024];
        rgba[0..4].copy_from_slice(&[255, 0, 0, 255]); // índice VOX 1
        rgba[4..8].copy_from_slice(&[0, 255, 0, 255]); // índice VOX 2
        children.extend_from_slice(b"RGBA");
        children.write_u32::<LittleEndian>(1024).unwrap();
        children.write_u32::<LittleEndian>(0).unwrap();
        children.extend_from_slice(&rgba);

        let mut vox_bytes = Vec::new();
        vox_bytes.extend_from_slice(b"VOX ");
        vox_bytes.write_u32::<LittleEndian>(150).unwrap();
        vox_bytes.extend_from_slice(b"MAIN");
        vox_bytes.write_u32::<LittleEndian>(0).unwrap();
        vox_bytes.write_u32::<LittleEndian>(children.len() as u32).unwrap();
        vox_bytes.extend_from_slice(&children);

        let vxl = import_magica_vox(&vox_bytes, &sample_palette())
            .expect("import_magica_vox deve decodificar .vox válido");
        assert_eq!(vxl.sections.len(), 1);
        assert_eq!(vxl.sections[0].voxels.len(), 2);
        assert_eq!(vxl.sections[0].voxels[0].color, 1);
        assert_eq!(vxl.sections[0].voxels[1].color, 2);
    }

    #[test]
    fn import_wavefront_obj_voxelizes_surface_and_recalculates_normals() {
        let obj = "\
            v 0 0 0\n\
            v 1 0 0\n\
            v 1 1 0\n\
            v 0 1 0\n\
            v 0 0 1\n\
            v 1 0 1\n\
            f 1 2 3 4\n\
            f 1 2 6 5\n\
        ";

        let vxl = import_wavefront_obj(obj, "BOX", 12, 40, &sample_palette())
            .expect("import_wavefront_obj deve voxelizar malha válida");
        assert_eq!(vxl.sections.len(), 1);
        assert_eq!(vxl.sections[0].name, "BOX");
        assert!(vxl.sections[0].cx <= 12);
        assert!(vxl.sections[0].cy <= 12);
        assert!(vxl.sections[0].cz <= 12);
        assert!(!vxl.sections[0].voxels.is_empty());
        assert!(vxl.sections[0].voxels.iter().all(|v| v.color == 40 && v.normal < 36));
    }
}
