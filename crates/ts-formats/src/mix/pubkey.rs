use std::sync::OnceLock;

use num_bigint::BigUint;

use crate::error::{FormatError, Result};

/// Chave pública RSA da Westwood usada para derivar chaves Blowfish de MIX criptografados.
const WESTWOOD_PUBKEY_BASE64: &str = "AihRvNoIbTn85FZRYNZRcT+i6KpU+maCsEqr3Q5q+LDB5tH7Tz2qQ38V";

/// Expoente público RSA usado pela Westwood (`65537`).
const WESTWOOD_PUBKEY_EXPONENT: u32 = 0x0001_0001;

/// Tamanho em bytes do bloco `key_source` no cabeçalho MIX criptografado.
pub const MIX_KEY_SOURCE_SIZE: usize = 80;

/// Tamanho em bytes da chave Blowfish derivada.
pub const MIX_BLOWFISH_KEY_SIZE: usize = 56;

struct WestwoodPublicKey {
    modulus: BigUint,
    exponent: BigUint,
    output_block_size: usize,
}

static PUBKEY_CACHE: OnceLock<WestwoodPublicKey> = OnceLock::new();

/// Decodifica a string Base64 da chave pública Westwood sem dependências externas.
fn decode_base64(encoded: &str) -> Result<Vec<u8>> {
    let mut output = Vec::with_capacity((encoded.len() / 4) * 3);
    let bytes = encoded.as_bytes();
    if !bytes.len().is_multiple_of(4) {
        return Err(FormatError::CryptoError(
            "chave pública Base64 com comprimento inválido".to_string(),
        ));
    }

    for chunk in bytes.as_chunks::<4>().0 {
        let v0 = decode_base64_char(chunk[0])?;
        let v1 = decode_base64_char(chunk[1])?;
        let v2 = decode_base64_char(chunk[2])?;
        let v3 = decode_base64_char(chunk[3])?;
        let combined = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
        output.push(((combined >> 16) & 0xFF) as u8);
        output.push(((combined >> 8) & 0xFF) as u8);
        output.push((combined & 0xFF) as u8);
    }

    Ok(output)
}

fn decode_base64_char(byte: u8) -> Result<u32> {
    match byte {
        b'A'..=b'Z' => Ok((byte - b'A') as u32),
        b'a'..=b'z' => Ok((byte - b'a' + 26) as u32),
        b'0'..=b'9' => Ok((byte - b'0' + 52) as u32),
        b'+' => Ok(62),
        b'/' => Ok(63),
        _ => Err(FormatError::CryptoError(format!(
            "caractere Base64 inválido na chave pública: 0x{byte:02X}"
        ))),
    }
}

/// Extrai o módulo RSA (ASN.1 DER INTEGER) e pré-calcula parâmetros da chave pública Westwood.
fn westwood_public_key() -> &'static WestwoodPublicKey {
    PUBKEY_CACHE.get_or_init(|| {
        let decoded = decode_base64(WESTWOOD_PUBKEY_BASE64)
            .expect("constante WESTWOOD_PUBKEY_BASE64 deve ser Base64 válido");
        assert_eq!(decoded[0], 0x02, "tag ASN.1 INTEGER esperada");

        let (key_length, offset) = if decoded[1] & 0x80 != 0 {
            let count = (decoded[1] & 0x7F) as usize;
            let mut length = 0usize;
            for index in 0..count {
                length = (length << 8) | (decoded[2 + index] as usize);
            }
            (length, 2 + count)
        } else {
            (decoded[1] as usize, 2)
        };

        let modulus = BigUint::from_bytes_be(&decoded[offset..offset + key_length]);
        let pubkey_len = (modulus.bits() as usize) - 1;
        let output_block_size = (pubkey_len - 1) / 8;

        WestwoodPublicKey {
            modulus,
            exponent: BigUint::from(WESTWOOD_PUBKEY_EXPONENT),
            output_block_size,
        }
    })
}

/// Deriva a chave Blowfish de 56 bytes a partir dos 80 bytes de `key_source` de um MIX criptografado.
///
/// Reproduz `get_blowfish_key` de `mix_decode.cpp`: divide `key_source` em blocos de `a + 1` (40)
/// bytes em little-endian, aplica exponenciação modular `block^0x10001 mod N` e coleta os `a` (39)
/// bytes menos significativos de cada bloco, truncando o resultado em 56 bytes.
pub fn derive_blowfish_key(key_source: &[u8]) -> Result<[u8; MIX_BLOWFISH_KEY_SIZE]> {
    if key_source.len() < MIX_KEY_SOURCE_SIZE {
        return Err(FormatError::CryptoError(format!(
            "key_source requer {MIX_KEY_SOURCE_SIZE} bytes, recebido {}",
            key_source.len()
        )));
    }

    let pubkey = westwood_public_key();
    let input_block_size = pubkey.output_block_size + 1;
    let mut derived = Vec::with_capacity(pubkey.output_block_size * 2);

    let mut remaining = &key_source[..MIX_KEY_SOURCE_SIZE];
    while remaining.len() >= input_block_size {
        let block = BigUint::from_bytes_le(&remaining[..input_block_size]);
        let decrypted = block.modpow(&pubkey.exponent, &pubkey.modulus);
        let mut decrypted_bytes = decrypted.to_bytes_le();
        if decrypted_bytes.len() < pubkey.output_block_size {
            decrypted_bytes.resize(pubkey.output_block_size, 0);
        }
        derived.extend_from_slice(&decrypted_bytes[..pubkey.output_block_size]);
        remaining = &remaining[input_block_size..];
    }

    if derived.len() < MIX_BLOWFISH_KEY_SIZE {
        return Err(FormatError::CryptoError(
            "derivação RSA produziu menos de 56 bytes".to_string(),
        ));
    }

    let mut key = [0u8; MIX_BLOWFISH_KEY_SIZE];
    key.copy_from_slice(&derived[..MIX_BLOWFISH_KEY_SIZE]);
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::{
        MIX_BLOWFISH_KEY_SIZE, MIX_KEY_SOURCE_SIZE, derive_blowfish_key, westwood_public_key,
    };
    use num_bigint::BigUint;

    #[test]
    fn parses_westwood_modulus_parameters() {
        let pubkey = westwood_public_key();
        // Chave Westwood tem 319 bits -> pubkey_len = 318 -> a = 39 -> input block = 40 (2 blocos = 80 bytes).
        assert_eq!(pubkey.modulus.bits(), 319);
        assert_eq!(pubkey.output_block_size, 39);
    }

    #[test]
    fn derives_deterministic_keys_for_known_rsa_inputs() {
        // 0^e mod N = 0 em ambos os blocos -> chave toda zerada.
        let zeros = [0u8; MIX_KEY_SOURCE_SIZE];
        let zero_key = derive_blowfish_key(&zeros).expect("derivação com zeros deve funcionar");
        assert_eq!(zero_key, [0u8; MIX_BLOWFISH_KEY_SIZE]);

        // Bloco 0 = 1, Bloco 1 = 1 -> 1^e mod N = 1 em cada bloco (byte 0 = 1, byte 39 = 1).
        let mut ones = [0u8; MIX_KEY_SOURCE_SIZE];
        ones[0] = 1;
        ones[40] = 1;
        let ones_key = derive_blowfish_key(&ones).expect("derivação com 1 deve funcionar");
        assert_eq!(ones_key[0], 1);
        assert_eq!(ones_key[39], 1);
        assert_eq!(ones_key[1..39], [0u8; 38]);
        assert_eq!(ones_key[40..56], [0u8; 16]);

        // Bloco 0 = 2 -> verifica 2^65537 mod N diretamente contra BigUint.
        let mut two_source = [0u8; MIX_KEY_SOURCE_SIZE];
        two_source[0] = 2;
        let two_key = derive_blowfish_key(&two_source).expect("derivação com 2 deve funcionar");
        let pubkey = westwood_public_key();
        let expected = BigUint::from(2u32)
            .modpow(&pubkey.exponent, &pubkey.modulus)
            .to_bytes_le();
        assert_eq!(&two_key[..39], &expected[..39]);
    }

    #[test]
    fn rejects_short_key_source() {
        let short = [0u8; 40];
        assert!(derive_blowfish_key(&short).is_err());
    }
}
