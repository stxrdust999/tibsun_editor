/// Calcula o identificador de 32 bits (CRC32) de um nome de arquivo no formato MIX de Tiberian Sun.
///
/// Normaliza para ASCII maiúsculo, converte `/` em `\` e aplica o padding de múltiplo de 4 bytes
/// exatamente como `Cmix_file::get_id(game_ts, name)` no XCC Utilities.
pub fn compute_ts_mix_id(filename: &str) -> u32 {
    let normalized = filename.to_ascii_uppercase().replace('/', "\\");
    let mut bytes = normalized.into_bytes();
    let length = bytes.len();
    let remainder = length & 3;

    if remainder != 0 {
        let block_start = length & !3;
        let pad_byte = bytes[block_start];
        bytes.push(remainder as u8);
        for _ in 0..(3 - remainder) {
            bytes.push(pad_byte);
        }
    }

    crc32fast::hash(&bytes)
}

#[cfg(test)]
mod tests {
    use super::compute_ts_mix_id;

    #[test]
    fn computes_known_lmd_id() {
        assert_eq!(compute_ts_mix_id("local mix database.dat"), 0x366E_051F);
        assert_eq!(compute_ts_mix_id("LOCAL MIX DATABASE.DAT"), 0x366E_051F);
    }

    #[test]
    fn normalizes_case_and_path_separators() {
        assert_eq!(
            compute_ts_mix_id("subdir/rules.ini"),
            compute_ts_mix_id("SUBDIR\\RULES.INI")
        );
    }

    #[test]
    fn handles_all_length_remainders() {
        // Comprimento múltiplo de 4 (sem padding): "ABCD" -> CRC32 padrão de "ABCD".
        assert_eq!(compute_ts_mix_id("abcd"), crc32fast::hash(b"ABCD"));
        // Resto 1: "A" -> "A\x01AA"
        assert_eq!(compute_ts_mix_id("a"), crc32fast::hash(b"A\x01AA"));
        // Resto 2: "AB" -> "AB\x02A"
        assert_eq!(compute_ts_mix_id("ab"), crc32fast::hash(b"AB\x02A"));
        // Resto 3: "ABC" -> "ABC\x03"
        assert_eq!(compute_ts_mix_id("abc"), crc32fast::hash(b"ABC\x03"));
    }
}
