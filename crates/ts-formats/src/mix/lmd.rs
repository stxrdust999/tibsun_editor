use std::io::Cursor;

use byteorder::{LittleEndian, ReadBytesExt, WriteBytesExt};

use crate::error::{FormatError, Result};

/// Assinatura binária de 32 bytes do cabeçalho `t_xcc_header` (`xcc_id` em `cc_structures.h`).
const XCC_HEADER_SIGNATURE: &[u8; 32] = b"XCC by Olaf van der Spek\x1a\x04\x17\x27\x10\x19\x80\x00";

/// Tamanho fixo do cabeçalho base XCC (`t_xcc_header`).
const XCC_HEADER_SIZE: usize = 44;

/// Tamanho fixo do subcabeçalho LMD (`t_xcc_lmd_header`).
const XCC_LMD_HEADER_SIZE: usize = 8;

/// Tipo de arquivo XCC correspondente a Local Mix Database (`xcc_ft_lmd`).
const XCC_FILE_TYPE_LMD: u32 = 0;

/// Versão esperada do cabeçalho XCC.
const XCC_VERSION: u32 = 0;

/// Identificador de jogo para Tiberian Sun (`game_ts` em `enum t_game` do XCC).
pub const XCC_GAME_TS: u32 = 2;

/// Nome canônico da entrada Local Mix Database dentro de um arquivo MIX.
pub const LMD_FILENAME: &str = "local mix database.dat";

/// Conteúdo decodificado de um arquivo `local mix database.dat`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalMixDatabase {
    /// Código do jogo registrado no subcabeçalho LMD (`2` para Tiberian Sun).
    pub game: u32,
    /// Lista de nomes de arquivo armazenados no banco local.
    pub filenames: Vec<String>,
}

/// Faz o parsing de um buffer binário no formato XCC Local Mix Database (`local mix database.dat`).
pub fn parse_lmd(data: &[u8]) -> Result<LocalMixDatabase> {
    let min_size = XCC_HEADER_SIZE + XCC_LMD_HEADER_SIZE;
    if data.len() < min_size {
        return Err(FormatError::InvalidMix(
            "local mix database.dat truncado".to_string(),
        ));
    }

    if &data[..32] != XCC_HEADER_SIGNATURE {
        return Err(FormatError::InvalidHeader(
            "assinatura XCC inválida em local mix database.dat".to_string(),
        ));
    }

    let mut cursor = Cursor::new(&data[32..]);
    let declared_size = cursor.read_u32::<LittleEndian>()? as usize;
    let file_type = cursor.read_u32::<LittleEndian>()?;
    let version = cursor.read_u32::<LittleEndian>()?;

    if file_type != XCC_FILE_TYPE_LMD || version != XCC_VERSION {
        return Err(FormatError::InvalidHeader(format!(
            "cabeçalho LMD inválido (tipo={file_type}, versão={version})"
        )));
    }
    if declared_size > data.len() || declared_size < min_size {
        return Err(FormatError::InvalidData(format!(
            "tamanho declarado no LMD ({declared_size}) incompatível com buffer ({})",
            data.len()
        )));
    }

    let game = cursor.read_u32::<LittleEndian>()?;
    let filename_count = cursor.read_u32::<LittleEndian>()? as usize;

    let names_slice = &data[min_size..declared_size];
    let mut filenames = Vec::with_capacity(filename_count);
    let mut offset = 0usize;

    for _ in 0..filename_count {
        if offset >= names_slice.len() {
            return Err(FormatError::InvalidData(
                "local mix database.dat terminou antes de ler todos os nomes".to_string(),
            ));
        }
        let rel_end = names_slice[offset..]
            .iter()
            .position(|&byte| byte == 0)
            .ok_or_else(|| {
                FormatError::InvalidData(
                    "nome sem terminador nulo em local mix database.dat".to_string(),
                )
            })?;
        let name = String::from_utf8_lossy(&names_slice[offset..offset + rel_end]).into_owned();
        filenames.push(name);
        offset += rel_end + 1;
    }

    Ok(LocalMixDatabase { game, filenames })
}

/// Serializa uma lista de nomes no formato binário XCC Local Mix Database para Tiberian Sun.
///
/// Os nomes são gravados em minúsculas separados por `\0`, exatamente como `Cxcc_lmd_file_write`.
pub fn encode_lmd(filenames: &[String], game: u32) -> Result<Vec<u8>> {
    let lowered: Vec<String> = filenames
        .iter()
        .map(|name| name.to_ascii_lowercase())
        .collect();
    let names_bytes: usize = lowered.iter().map(|name| name.len() + 1).sum();
    let total_size = XCC_HEADER_SIZE + XCC_LMD_HEADER_SIZE + names_bytes;

    let total_size_u32 = u32::try_from(total_size).map_err(|_| {
        FormatError::InvalidMix("tamanho do LMD excede limite de 32 bits".to_string())
    })?;
    let count_u32 = u32::try_from(lowered.len()).map_err(|_| {
        FormatError::InvalidMix("quantidade de nomes no LMD excede limite de 32 bits".to_string())
    })?;

    let mut buffer = Vec::with_capacity(total_size);
    buffer.extend_from_slice(XCC_HEADER_SIGNATURE);
    buffer.write_u32::<LittleEndian>(total_size_u32)?;
    buffer.write_u32::<LittleEndian>(XCC_FILE_TYPE_LMD)?;
    buffer.write_u32::<LittleEndian>(XCC_VERSION)?;
    buffer.write_u32::<LittleEndian>(game)?;
    buffer.write_u32::<LittleEndian>(count_u32)?;

    for name in &lowered {
        buffer.extend_from_slice(name.as_bytes());
        buffer.push(0);
    }

    Ok(buffer)
}

#[cfg(test)]
mod tests {
    use super::{XCC_GAME_TS, encode_lmd, parse_lmd};

    #[test]
    fn round_trips_lmd_binary_format() {
        let names = vec!["RULES.INI".to_string(), "ART.INI".to_string()];
        let encoded = encode_lmd(&names, XCC_GAME_TS).expect("codificação LMD deve funcionar");
        let decoded = parse_lmd(&encoded).expect("decodificação LMD deve funcionar");

        assert_eq!(decoded.game, XCC_GAME_TS);
        assert_eq!(decoded.filenames, vec!["rules.ini", "art.ini"]);
    }
}
