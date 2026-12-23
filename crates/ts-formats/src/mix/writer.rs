use std::collections::BTreeMap;
use std::io::Write;

use byteorder::{LittleEndian, WriteBytesExt};
use sha1::{Digest, Sha1};

use crate::error::{FormatError, Result};

use super::crc::compute_ts_mix_id;
use super::lmd::{LMD_FILENAME, XCC_GAME_TS, encode_lmd};
use super::reader::MIX_FLAG_CHECKSUM;

/// Construtor de arquivos MIX compatíveis com Command & Conquer: Tiberian Sun / Firestorm.
///
/// Ordena as entradas em ordem crescente de ID assinado de 32 bits (`i32`), exatamente como
/// `Cmix_file_write` do XCC e a busca binária `MixFileClass` da engine Westwood exigem.
#[derive(Debug, Clone)]
pub struct MixBuilder {
    entries: BTreeMap<i32, (u32, Vec<u8>)>,
    filenames: Vec<String>,
    include_lmd: bool,
    include_checksum: bool,
}

impl Default for MixBuilder {
    fn default() -> Self {
        Self::new()
    }
}

impl MixBuilder {
    /// Cria um novo `MixBuilder` com LMD habilitado por padrão e checksum desabilitado.
    pub fn new() -> Self {
        Self {
            entries: BTreeMap::new(),
            filenames: Vec::new(),
            include_lmd: true,
            include_checksum: false,
        }
    }

    /// Adiciona ou substitui um arquivo pelo nome (calcula o ID CRC32 de Tiberian Sun).
    pub fn add_file(&mut self, name: impl Into<String>, data: Vec<u8>) -> &mut Self {
        let filename = name.into();
        let id = compute_ts_mix_id(&filename);
        self.entries.insert(id as i32, (id, data));
        if !self
            .filenames
            .iter()
            .any(|existing| existing.eq_ignore_ascii_case(&filename))
        {
            self.filenames.push(filename);
        }
        self
    }

    /// Adiciona ou substitui uma entrada diretamente pelo ID CRC32 de 32 bits (sem nome no LMD).
    pub fn add_file_by_id(&mut self, id: u32, data: Vec<u8>) -> &mut Self {
        self.entries.insert(id as i32, (id, data));
        self
    }

    /// Habilita ou desabilita a geração automática de `local mix database.dat` (formato XCC LMD para TS).
    pub fn with_lmd(mut self, enabled: bool) -> Self {
        self.include_lmd = enabled;
        self
    }

    /// Habilita ou desabilita a flag `0x00010000` e a gravação do checksum SHA-1 de 20 bytes ao final do corpo.
    pub fn with_checksum(mut self, enabled: bool) -> Self {
        self.include_checksum = enabled;
        self
    }

    /// Serializa o arquivo MIX completo diretamente para um `Write`.
    pub fn write_to<W: Write>(&self, writer: &mut W) -> Result<()> {
        let mut final_entries = self.entries.clone();

        if self.include_lmd {
            let lmd_id = compute_ts_mix_id(LMD_FILENAME);
            let mut all_names = self.filenames.clone();
            if !all_names
                .iter()
                .any(|existing| existing.eq_ignore_ascii_case(LMD_FILENAME))
            {
                all_names.push(LMD_FILENAME.to_string());
            }
            let lmd_bytes = encode_lmd(&all_names, XCC_GAME_TS)?;
            final_entries.insert(lmd_id as i32, (lmd_id, lmd_bytes));
        }

        let file_count = u16::try_from(final_entries.len()).map_err(|_| {
            FormatError::InvalidMix(format!(
                "quantidade de entradas ({}) excede o limite de u16 do formato MIX",
                final_entries.len()
            ))
        })?;

        let mut total_body_size: u64 = 0;
        let mut offsets = Vec::with_capacity(final_entries.len());
        for (id, data) in final_entries.values() {
            let offset_u32 = u32::try_from(total_body_size).map_err(|_| {
                FormatError::InvalidMix("offset de entrada excede limite de 32 bits".to_string())
            })?;
            let size_u32 = u32::try_from(data.len()).map_err(|_| {
                FormatError::InvalidMix(format!(
                    "entrada 0x{id:08X} excede limite de tamanho de 32 bits"
                ))
            })?;
            offsets.push((*id, offset_u32, size_u32));
            total_body_size += u64::from(size_u32);
        }

        let body_size_u32 = u32::try_from(total_body_size).map_err(|_| {
            FormatError::InvalidMix("tamanho total do corpo MIX excede limite de 32 bits".to_string())
        })?;

        let flags: u32 = if self.include_checksum {
            MIX_FLAG_CHECKSUM
        } else {
            0
        };

        writer.write_u32::<LittleEndian>(flags)?;
        writer.write_u16::<LittleEndian>(file_count)?;
        writer.write_u32::<LittleEndian>(body_size_u32)?;

        for (id, offset, size) in offsets {
            writer.write_u32::<LittleEndian>(id)?;
            writer.write_u32::<LittleEndian>(offset)?;
            writer.write_u32::<LittleEndian>(size)?;
        }

        let mut sha1_hasher = self.include_checksum.then(Sha1::new);
        for (_, data) in final_entries.values() {
            writer.write_all(data)?;
            if let Some(hasher) = sha1_hasher.as_mut() {
                hasher.update(data);
            }
        }

        if let Some(hasher) = sha1_hasher {
            let digest: [u8; 20] = hasher.finalize().into();
            writer.write_all(&digest)?;
        }

        Ok(())
    }

    /// Serializa o arquivo MIX completo em um `Vec<u8>`.
    pub fn to_bytes(&self) -> Result<Vec<u8>> {
        let mut buffer = Vec::new();
        self.write_to(&mut buffer)?;
        Ok(buffer)
    }
}
