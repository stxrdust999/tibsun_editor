use std::collections::HashMap;
use std::io::{Cursor, Read, Seek, SeekFrom};

use byteorder::{LittleEndian, ReadBytesExt};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};

use crate::error::{FormatError, Result};

use super::blowfish::Blowfish;
use super::crc::compute_ts_mix_id;
use super::known_names::lookup_known_name;
use super::lmd::{LMD_FILENAME, parse_lmd};
use super::pubkey::{MIX_KEY_SOURCE_SIZE, derive_blowfish_key};

/// Flag de cabeçalho MIX indicando presença de checksum SHA-1 de 20 bytes ao final do arquivo.
pub const MIX_FLAG_CHECKSUM: u32 = 0x0001_0000;

/// Flag de cabeçalho MIX indicando cabeçalho/índice criptografados com RSA + Blowfish.
pub const MIX_FLAG_ENCRYPTED: u32 = 0x0002_0000;

/// Tamanho do checksum SHA-1 no rodapé de um MIX com `MIX_FLAG_CHECKSUM`.
pub const MIX_CHECKSUM_SIZE: usize = 20;

/// Metadados de uma entrada presente no índice de um arquivo MIX.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MixEntry {
    /// Identificador CRC32 de 32 bits da entrada.
    pub id: u32,
    /// Nome resolvido via `local mix database.dat` ou dicionário de nomes conhecidos TS/FS.
    pub name: Option<String>,
    /// Offset em bytes relativo ao início do corpo de dados do MIX.
    pub offset: u32,
    /// Tamanho em bytes dos dados da entrada.
    pub size: u32,
}

/// Chave de busca para localizar entradas em um `MixArchive` por nome ou por ID CRC32.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MixEntryKey<'a> {
    /// Busca por nome de arquivo (convertido via `compute_ts_mix_id`).
    Name(&'a str),
    /// Busca direta pelo ID CRC32 de 32 bits.
    Id(u32),
}

impl<'a> From<&'a str> for MixEntryKey<'a> {
    fn from(name: &'a str) -> Self {
        Self::Name(name)
    }
}

impl<'a> From<&'a String> for MixEntryKey<'a> {
    fn from(name: &'a String) -> Self {
        Self::Name(name.as_str())
    }
}

impl From<u32> for MixEntryKey<'_> {
    fn from(id: u32) -> Self {
        Self::Id(id)
    }
}

/// Leitor de arquivos MIX de Tiberian Sun / Firestorm (suporta headers simples, SHA-1, Blowfish e MIX aninhados).
pub struct MixArchive<R: Read + Seek> {
    reader: R,
    is_encrypted: bool,
    has_checksum: bool,
    body_offset: u64,
    body_size: u64,
    entries: Vec<MixEntry>,
    id_to_index: HashMap<u32, usize>,
}

impl<R: Read + Seek> MixArchive<R> {
    /// Abre e valida um arquivo MIX a partir de qualquer stream `Read + Seek`.
    ///
    /// Detecta automaticamente o formato do cabeçalho (simples sem flags, com flags SHA-1 e/ou
    /// criptografado com Blowfish + PubKey Westwood) e resolve nomes via `local mix database.dat`
    /// com fallback no dicionário de nomes conhecidos TS/FS.
    pub fn open(mut reader: R) -> Result<Self> {
        let total_size = reader.seek(SeekFrom::End(0))?;
        if total_size < 6 {
            return Err(FormatError::InvalidMix(
                "arquivo MIX menor que o cabeçalho mínimo de 6 bytes".to_string(),
            ));
        }

        reader.seek(SeekFrom::Start(0))?;
        let first_two = reader.read_u16::<LittleEndian>()?;

        let (is_encrypted, has_checksum, body_offset, body_size, raw_entries) = if first_two != 0 {
            // Formato simples sem flags (estilo TD / sem cabeçalho de 4 bytes de flags).
            let file_count = usize::from(first_two);
            let declared_body_size = u64::from(reader.read_u32::<LittleEndian>()?);
            let index_bytes = file_count * 12;
            let body_start = 6u64 + index_bytes as u64;
            if body_start + declared_body_size != total_size {
                return Err(FormatError::InvalidMix(format!(
                    "tamanho inconsistente no MIX simples (esperado {}, arquivo tem {total_size})",
                    body_start + declared_body_size
                )));
            }
            let mut index_buffer = vec![0u8; index_bytes];
            reader.read_exact(&mut index_buffer)?;
            let parsed = parse_index_entries(&index_buffer, file_count)?;
            (false, false, body_start, declared_body_size, parsed)
        } else {
            // Cabeçalho estendido de Tiberian Sun / Red Alert com flags de 32 bits.
            reader.seek(SeekFrom::Start(0))?;
            let flags = reader.read_u32::<LittleEndian>()?;
            if flags & !(MIX_FLAG_CHECKSUM | MIX_FLAG_ENCRYPTED) != 0 {
                return Err(FormatError::InvalidMix(format!(
                    "flags MIX desconhecidas: 0x{flags:08X}"
                )));
            }
            let has_checksum = (flags & MIX_FLAG_CHECKSUM) != 0;
            let is_encrypted = (flags & MIX_FLAG_ENCRYPTED) != 0;
            let checksum_trailer = if has_checksum {
                MIX_CHECKSUM_SIZE as u64
            } else {
                0
            };

            if is_encrypted {
                let min_encrypted = 4u64 + MIX_KEY_SOURCE_SIZE as u64 + 8 + checksum_trailer;
                if total_size < min_encrypted {
                    return Err(FormatError::InvalidMix(
                        "arquivo MIX criptografado truncado".to_string(),
                    ));
                }

                let mut key_source = [0u8; MIX_KEY_SOURCE_SIZE];
                reader.read_exact(&mut key_source)?;
                let blowfish_key = derive_blowfish_key(&key_source)?;
                let cipher = Blowfish::new(&blowfish_key)?;

                let mut first_block = [0u8; 8];
                reader.read_exact(&mut first_block)?;
                cipher.decipher_blocks(&mut first_block)?;

                let file_count = usize::from(u16::from_le_bytes([first_block[0], first_block[1]]));
                let declared_body_size = u64::from(u32::from_le_bytes([
                    first_block[2],
                    first_block[3],
                    first_block[4],
                    first_block[5],
                ]));

                let index_bytes = file_count * 12;
                let remaining_encrypted = (index_bytes + 5) & !7;
                let body_start = 4u64
                    + MIX_KEY_SOURCE_SIZE as u64
                    + 8
                    + remaining_encrypted as u64;

                if body_start + declared_body_size + checksum_trailer != total_size {
                    return Err(FormatError::InvalidMix(format!(
                        "tamanho inconsistente no MIX criptografado (esperado {}, arquivo tem {total_size})",
                        body_start + declared_body_size + checksum_trailer
                    )));
                }

                let parsed = if file_count == 0 {
                    Vec::new()
                } else {
                    let mut rest_buffer = vec![0u8; remaining_encrypted];
                    reader.read_exact(&mut rest_buffer)?;
                    cipher.decipher_blocks(&mut rest_buffer)?;

                    let mut index_buffer = vec![0u8; index_bytes];
                    index_buffer[0..2].copy_from_slice(&first_block[6..8]);
                    index_buffer[2..].copy_from_slice(&rest_buffer[..index_bytes - 2]);
                    parse_index_entries(&index_buffer, file_count)?
                };

                (true, has_checksum, body_start, declared_body_size, parsed)
            } else {
                if total_size < 10 + checksum_trailer {
                    return Err(FormatError::InvalidMix(
                        "cabeçalho MIX estendido truncado".to_string(),
                    ));
                }
                let file_count = usize::from(reader.read_u16::<LittleEndian>()?);
                let declared_body_size = u64::from(reader.read_u32::<LittleEndian>()?);
                let index_bytes = file_count * 12;
                let body_start = 10u64 + index_bytes as u64;

                if body_start + declared_body_size + checksum_trailer != total_size {
                    return Err(FormatError::InvalidMix(format!(
                        "tamanho inconsistente no MIX (esperado {}, arquivo tem {total_size})",
                        body_start + declared_body_size + checksum_trailer
                    )));
                }

                let mut index_buffer = vec![0u8; index_bytes];
                reader.read_exact(&mut index_buffer)?;
                let parsed = parse_index_entries(&index_buffer, file_count)?;
                (false, has_checksum, body_start, declared_body_size, parsed)
            }
        };

        for entry in &raw_entries {
            let entry_end = u64::from(entry.offset) + u64::from(entry.size);
            if entry_end > body_size {
                return Err(FormatError::InvalidMix(format!(
                    "entrada 0x{:08X} ultrapassa o corpo do MIX (fim={entry_end}, corpo={body_size})",
                    entry.id
                )));
            }
        }

        let mut id_to_index = HashMap::with_capacity(raw_entries.len());
        for (index, entry) in raw_entries.iter().enumerate() {
            id_to_index.insert(entry.id, index);
        }

        let mut archive = Self {
            reader,
            is_encrypted,
            has_checksum,
            body_offset,
            body_size,
            entries: raw_entries,
            id_to_index,
        };

        archive.resolve_entry_names();
        Ok(archive)
    }

    /// Indica se o cabeçalho/índice do MIX estava criptografado com Blowfish + PubKey.
    pub fn is_encrypted(&self) -> bool {
        self.is_encrypted
    }

    /// Indica se o MIX possui checksum SHA-1 de 20 bytes ao final do corpo.
    pub fn has_checksum(&self) -> bool {
        self.has_checksum
    }

    /// Retorna todas as entradas indexadas no arquivo MIX.
    pub fn entries(&self) -> &[MixEntry] {
        &self.entries
    }

    /// Localiza os metadados de uma entrada pelo seu ID CRC32.
    pub fn find_entry_by_id(&self, id: u32) -> Option<&MixEntry> {
        self.id_to_index
            .get(&id)
            .and_then(|&index| self.entries.get(index))
    }

    /// Localiza os metadados de uma entrada pelo nome do arquivo.
    pub fn find_entry_by_name(&self, name: &str) -> Option<&MixEntry> {
        self.find_entry_by_id(compute_ts_mix_id(name))
    }

    /// Lê e retorna todos os bytes de uma entrada localizada pelo seu ID CRC32.
    pub fn read_entry_by_id(&mut self, id: u32) -> Result<Vec<u8>> {
        let entry = self
            .find_entry_by_id(id)
            .ok_or_else(|| FormatError::EntryNotFound(format!("ID 0x{id:08X}")))?
            .clone();

        let absolute_offset = self.body_offset + u64::from(entry.offset);
        self.reader.seek(SeekFrom::Start(absolute_offset))?;
        let mut buffer = vec![0u8; entry.size as usize];
        self.reader.read_exact(&mut buffer)?;
        Ok(buffer)
    }

    /// Lê e retorna todos os bytes de uma entrada localizada pelo nome de arquivo.
    pub fn read_entry_by_name(&mut self, name: &str) -> Result<Vec<u8>> {
        let id = compute_ts_mix_id(name);
        self.read_entry_by_id(id)
            .map_err(|err| match err {
                FormatError::EntryNotFound(_) => FormatError::EntryNotFound(name.to_string()),
                other => other,
            })
    }

    /// Abre um arquivo MIX aninhado contido dentro deste arquivo, por nome ou por ID CRC32.
    pub fn open_nested_mix<'a>(
        &mut self,
        name_or_id: impl Into<MixEntryKey<'a>>,
    ) -> Result<MixArchive<Cursor<Vec<u8>>>> {
        let raw_bytes = match name_or_id.into() {
            MixEntryKey::Name(name) => self.read_entry_by_name(name)?,
            MixEntryKey::Id(id) => self.read_entry_by_id(id)?,
        };
        MixArchive::open(Cursor::new(raw_bytes))
    }

    /// Verifica o checksum SHA-1 do corpo quando `has_checksum()` é verdadeiro.
    ///
    /// Retorna `Ok(true)` se o SHA-1 armazenado confere com o corpo ou se o arquivo não declara checksum.
    pub fn verify_checksum(&mut self) -> Result<bool> {
        if !self.has_checksum {
            return Ok(true);
        }

        self.reader.seek(SeekFrom::Start(self.body_offset))?;
        let mut hasher = Sha1::new();
        let mut remaining = self.body_size;
        let mut chunk = [0u8; 8192];

        while remaining > 0 {
            let to_read = remaining.min(chunk.len() as u64) as usize;
            self.reader.read_exact(&mut chunk[..to_read])?;
            hasher.update(&chunk[..to_read]);
            remaining -= to_read as u64;
        }

        let computed: [u8; MIX_CHECKSUM_SIZE] = hasher.finalize().into();
        let mut stored = [0u8; MIX_CHECKSUM_SIZE];
        self.reader.read_exact(&mut stored)?;

        Ok(computed == stored)
    }

    /// Carrega `local mix database.dat` (se existir e for válido) e preenche `entry.name` com fallback conhecido.
    fn resolve_entry_names(&mut self) {
        let lmd_id = compute_ts_mix_id(LMD_FILENAME);
        let mut lmd_names: HashMap<u32, String> = HashMap::new();

        if let Ok(lmd_bytes) = self.read_entry_by_id(lmd_id) {
            if let Ok(lmd) = parse_lmd(&lmd_bytes) {
                lmd_names.insert(lmd_id, LMD_FILENAME.to_string());
                for filename in lmd.filenames {
                    lmd_names.insert(compute_ts_mix_id(&filename), filename);
                }
            }
        }

        for entry in &mut self.entries {
            if let Some(name) = lmd_names.get(&entry.id) {
                entry.name = Some(name.clone());
            } else if let Some(known) = lookup_known_name(entry.id) {
                entry.name = Some(known.to_string());
            }
        }
    }
}

fn parse_index_entries(buffer: &[u8], file_count: usize) -> Result<Vec<MixEntry>> {
    let mut cursor = Cursor::new(buffer);
    let mut entries = Vec::with_capacity(file_count);
    for _ in 0..file_count {
        let id = cursor.read_u32::<LittleEndian>()?;
        let offset = cursor.read_u32::<LittleEndian>()?;
        let size = cursor.read_u32::<LittleEndian>()?;
        entries.push(MixEntry {
            id,
            name: None,
            offset,
            size,
        });
    }
    Ok(entries)
}
