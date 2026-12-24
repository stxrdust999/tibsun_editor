//! Leitura e escrita de arquivos de animação hierárquica `.hva` (Hierarchical Voxel Animation).

use std::fs;
use std::io::Cursor;
use std::path::Path;

use byteorder::{LittleEndian, ReadBytesExt, WriteBytesExt};

use crate::error::{FormatError, Result};

use super::reader::read_c_string;
use super::writer::write_c_string_16;

const HVA_HEADER_SIZE: usize = 24;
const HVA_MATRIX_SIZE: usize = 48;

/// Animação hierárquica `.hva` com matrizes `3×4` por frame e por seção do VXL.
#[derive(Debug, Clone, PartialEq)]
pub struct HvaFile {
    /// Nome interno gravado no cabeçalho (até 15 caracteres + nulo).
    pub filename: String,
    /// Quantidade total de frames da animação.
    pub frame_count: u32,
    /// Nomes das seções animadas (ordem correspondente ao `.vxl`).
    pub section_names: Vec<String>,
    /// Matrizes de transformação organizadas como `matrices[frame][section]`.
    pub matrices: Vec<Vec<[[f32; 4]; 3]>>,
}

impl HvaFile {
    /// Decodifica um buffer binário `.hva`.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        if bytes.len() < HVA_HEADER_SIZE {
            return Err(FormatError::InvalidHeader(format!(
                "arquivo HVA truncado: esperado ao menos {HVA_HEADER_SIZE} bytes, encontrado {}",
                bytes.len()
            )));
        }

        let filename = read_c_string(&bytes[0..16]);
        let mut cursor = Cursor::new(&bytes[16..]);
        let frame_count = cursor.read_u32::<LittleEndian>()?;
        let section_count = cursor.read_u32::<LittleEndian>()? as usize;

        if frame_count == 0 || section_count == 0 {
            return Err(FormatError::InvalidHeader(format!(
                "cabeçalho HVA inválido: frames={frame_count}, sections={section_count}"
            )));
        }

        let names_size = section_count * 16;
        let matrices_size = (frame_count as usize)
            .checked_mul(section_count)
            .and_then(|count| count.checked_mul(HVA_MATRIX_SIZE))
            .ok_or_else(|| FormatError::InvalidData("overflow no tamanho de matrizes HVA".to_string()))?;

        let expected_size = HVA_HEADER_SIZE + names_size + matrices_size;
        if bytes.len() < expected_size {
            return Err(FormatError::InvalidData(format!(
                "arquivo HVA truncado: esperado {expected_size} bytes, encontrado {}",
                bytes.len()
            )));
        }

        let mut section_names = Vec::with_capacity(section_count);
        for index in 0..section_count {
            let start = HVA_HEADER_SIZE + index * 16;
            section_names.push(read_c_string(&bytes[start..start + 16]));
        }

        let mut matrix_cursor = Cursor::new(&bytes[HVA_HEADER_SIZE + names_size..expected_size]);
        let mut matrices = Vec::with_capacity(frame_count as usize);

        for _frame in 0..frame_count {
            let mut frame_matrices = Vec::with_capacity(section_count);
            for _section in 0..section_count {
                let mut matrix = [[0.0f32; 4]; 3];
                for row in &mut matrix {
                    for cell in row.iter_mut() {
                        *cell = matrix_cursor.read_f32::<LittleEndian>()?;
                    }
                }
                frame_matrices.push(matrix);
            }
            matrices.push(frame_matrices);
        }

        Ok(Self {
            filename,
            frame_count,
            section_names,
            matrices,
        })
    }

    /// Serializa o [`HvaFile`] de volta para bytes binários `.hva`.
    pub fn to_bytes(&self) -> Result<Vec<u8>> {
        let section_count = self.section_names.len();
        let frame_count = self.frame_count as usize;

        if self.matrices.len() != frame_count {
            return Err(FormatError::InvalidData(format!(
                "quantidade de frames inconsistente no HVA: frame_count={frame_count}, matrices={}",
                self.matrices.len()
            )));
        }

        let total_size =
            HVA_HEADER_SIZE + section_count * 16 + frame_count * section_count * HVA_MATRIX_SIZE;
        let mut output = Vec::with_capacity(total_size);

        write_c_string_16(&mut output, &self.filename);
        output.write_u32::<LittleEndian>(self.frame_count)?;
        output.write_u32::<LittleEndian>(section_count as u32)?;

        for name in &self.section_names {
            write_c_string_16(&mut output, name);
        }

        for (frame_index, frame_matrices) in self.matrices.iter().enumerate() {
            if frame_matrices.len() != section_count {
                return Err(FormatError::InvalidData(format!(
                    "frame {frame_index} do HVA possui {} matrizes, esperado {section_count}",
                    frame_matrices.len()
                )));
            }

            for matrix in frame_matrices {
                for row in matrix {
                    for &cell in row {
                        output.write_f32::<LittleEndian>(cell)?;
                    }
                }
            }
        }

        Ok(output)
    }

    /// Carrega um arquivo `.hva` diretamente do disco.
    pub fn from_file(path: impl AsRef<Path>) -> Result<Self> {
        let bytes = fs::read(path)?;
        Self::from_bytes(&bytes)
    }

    /// Grava o arquivo `.hva` em disco.
    pub fn to_file(&self, path: impl AsRef<Path>) -> Result<()> {
        fs::write(path, self.to_bytes()?)?;
        Ok(())
    }
}
