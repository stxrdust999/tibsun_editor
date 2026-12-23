//! Leitura e escrita de arquivos MIX de Command & Conquer: Tiberian Sun / Firestorm.

pub mod blowfish;
pub mod crc;
pub mod known_names;
pub mod lmd;
pub mod pubkey;
pub mod reader;
pub mod writer;

pub use blowfish::Blowfish;
pub use crc::compute_ts_mix_id;
pub use known_names::{lookup_known_name, parse_mix_description};
pub use lmd::{LMD_FILENAME, LocalMixDatabase, XCC_GAME_TS, encode_lmd, parse_lmd};
pub use pubkey::{MIX_BLOWFISH_KEY_SIZE, MIX_KEY_SOURCE_SIZE, derive_blowfish_key};
pub use reader::{
    MIX_CHECKSUM_SIZE, MIX_FLAG_CHECKSUM, MIX_FLAG_ENCRYPTED, MixArchive, MixEntry, MixEntryKey,
};
pub use writer::MixBuilder;

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use byteorder::{LittleEndian, WriteBytesExt};
    use sha1::{Digest, Sha1};

    use super::{
        Blowfish, LMD_FILENAME, MIX_FLAG_CHECKSUM, MIX_FLAG_ENCRYPTED, MIX_KEY_SOURCE_SIZE,
        MixArchive, MixBuilder, compute_ts_mix_id, derive_blowfish_key,
    };

    #[test]
    fn round_trip_without_checksum_and_with_lmd() {
        let mut builder = MixBuilder::new().with_lmd(true).with_checksum(false);
        builder
            .add_file("custom_unit.ini", b"[E1]\nCost=120\n".to_vec())
            .add_file("rules.ini", b"[General]\nName=TibSun\n".to_vec());

        let bytes = builder.to_bytes().expect("serialização MIX deve funcionar");
        let mut archive = MixArchive::open(Cursor::new(bytes)).expect("abertura MIX deve funcionar");

        assert!(!archive.is_encrypted());
        assert!(!archive.has_checksum());
        assert!(archive.verify_checksum().expect("verificação sem checksum"));
        // 2 arquivos + local mix database.dat
        assert_eq!(archive.entries().len(), 3);

        // Verifica ordenação por i32 crescente (exigência da busca binária Westwood).
        let ids_i32: Vec<i32> = archive.entries().iter().map(|entry| entry.id as i32).collect();
        let mut sorted_ids = ids_i32.clone();
        sorted_ids.sort();
        assert_eq!(ids_i32, sorted_ids);

        // Verifica resolução de nome customizado via LMD e leitura do conteúdo.
        let custom_entry = archive
            .find_entry_by_name("CUSTOM_UNIT.INI")
            .expect("entrada custom_unit.ini deve existir");
        assert_eq!(custom_entry.name.as_deref(), Some("custom_unit.ini"));
        assert_eq!(
            archive
                .read_entry_by_name("custom_unit.ini")
                .expect("leitura de custom_unit.ini"),
            b"[E1]\nCost=120\n"
        );
        assert_eq!(
            archive
                .read_entry_by_name("rules.ini")
                .expect("leitura de rules.ini"),
            b"[General]\nName=TibSun\n"
        );
        assert!(archive.find_entry_by_name(LMD_FILENAME).is_some());
    }

    #[test]
    fn round_trip_with_sha1_checksum_and_without_lmd() {
        let mut builder = MixBuilder::new().with_lmd(false).with_checksum(true);
        builder.add_file("rules.ini", b"[General]\nVersion=1\n".to_vec());

        let bytes = builder.to_bytes().expect("serialização MIX com SHA-1");
        let mut archive =
            MixArchive::open(Cursor::new(bytes.clone())).expect("abertura MIX com SHA-1");

        assert!(!archive.is_encrypted());
        assert!(archive.has_checksum());
        assert!(archive.verify_checksum().expect("verificação SHA-1 válida"));
        assert_eq!(archive.entries().len(), 1);
        // Sem LMD, ainda resolve rules.ini pelo dicionário de nomes conhecidos TS/FS.
        assert_eq!(archive.entries()[0].name.as_deref(), Some("rules.ini"));

        // Corrompe 1 byte do corpo e confirma que verify_checksum detecta a adulteração.
        let mut corrupted = bytes;
        let body_byte_index = corrupted.len() - 25;
        corrupted[body_byte_index] ^= 0xFF;
        let mut corrupted_archive =
            MixArchive::open(Cursor::new(corrupted)).expect("abertura estrutural ainda válida");
        assert!(
            !corrupted_archive
                .verify_checksum()
                .expect("verificação deve retornar false")
        );
    }

    #[test]
    fn round_trip_nested_mix_archive() {
        let mut inner_builder = MixBuilder::new().with_lmd(true);
        inner_builder.add_file("nested_art.ini", b"[TEST]\nImage=TEST\n".to_vec());
        let inner_bytes = inner_builder.to_bytes().expect("MIX interno");

        let mut outer_builder = MixBuilder::new().with_lmd(true).with_checksum(true);
        outer_builder.add_file("conquer.mix", inner_bytes);
        let outer_bytes = outer_builder.to_bytes().expect("MIX externo");

        let mut outer_archive = MixArchive::open(Cursor::new(outer_bytes)).expect("MIX externo");
        assert!(outer_archive.verify_checksum().expect("SHA-1 externo"));

        let mut inner_by_name = outer_archive
            .open_nested_mix("conquer.mix")
            .expect("abertura de MIX aninhado por nome");
        assert_eq!(
            inner_by_name
                .read_entry_by_name("nested_art.ini")
                .expect("leitura dentro do MIX aninhado"),
            b"[TEST]\nImage=TEST\n"
        );

        let conquer_id = compute_ts_mix_id("conquer.mix");
        let mut inner_by_id = outer_archive
            .open_nested_mix(conquer_id)
            .expect("abertura de MIX aninhado por ID");
        assert_eq!(
            inner_by_id
                .read_entry_by_name("nested_art.ini")
                .expect("leitura por ID aninhado"),
            b"[TEST]\nImage=TEST\n"
        );
    }

    #[test]
    fn opens_simple_unflagged_mix_header() {
        let payload = b"hello tibsun".to_vec();
        let id = compute_ts_mix_id("rules.ini");
        let mut raw = Vec::new();
        raw.write_u16::<LittleEndian>(1).expect("c_files");
        raw.write_u32::<LittleEndian>(payload.len() as u32)
            .expect("body_size");
        raw.write_u32::<LittleEndian>(id).expect("id");
        raw.write_u32::<LittleEndian>(0).expect("offset");
        raw.write_u32::<LittleEndian>(payload.len() as u32)
            .expect("size");
        raw.extend_from_slice(&payload);

        let mut archive = MixArchive::open(Cursor::new(raw)).expect("MIX simples válido");
        assert!(!archive.is_encrypted());
        assert!(!archive.has_checksum());
        assert_eq!(archive.entries().len(), 1);
        assert_eq!(
            archive.read_entry_by_name("rules.ini").expect("leitura"),
            payload
        );
    }

    #[test]
    fn decrypts_synthetic_encrypted_mix_with_checksum() {
        // Monta um key_source sintético determinístico de 80 bytes e deriva a chave Blowfish real via RSA.
        let mut key_source = [0u8; MIX_KEY_SOURCE_SIZE];
        for (index, byte) in key_source.iter_mut().enumerate() {
            *byte = (index as u8).wrapping_mul(7).wrapping_add(3);
        }
        let blowfish_key = derive_blowfish_key(&key_source).expect("derivação RSA");
        let cipher = Blowfish::new(&blowfish_key).expect("Blowfish");

        let payload_a = b"[General]\nEncrypted=yes\n".to_vec();
        let payload_b = b"PALETTE_PAYLOAD".to_vec();
        let id_a = compute_ts_mix_id("rules.ini");
        let id_b = compute_ts_mix_id("unittem.pal");
        let body_size = (payload_a.len() + payload_b.len()) as u32;

        // Cabeçalho (6 bytes) + 2 entradas (24 bytes) = 30 bytes -> padding para múltiplo de 8 = 32 bytes.
        let mut plain_header_and_index = Vec::with_capacity(32);
        plain_header_and_index
            .write_u16::<LittleEndian>(2)
            .expect("c_files");
        plain_header_and_index
            .write_u32::<LittleEndian>(body_size)
            .expect("body_size");
        plain_header_and_index
            .write_u32::<LittleEndian>(id_a)
            .expect("id_a");
        plain_header_and_index
            .write_u32::<LittleEndian>(0)
            .expect("offset_a");
        plain_header_and_index
            .write_u32::<LittleEndian>(payload_a.len() as u32)
            .expect("size_a");
        plain_header_and_index
            .write_u32::<LittleEndian>(id_b)
            .expect("id_b");
        plain_header_and_index
            .write_u32::<LittleEndian>(payload_a.len() as u32)
            .expect("offset_b");
        plain_header_and_index
            .write_u32::<LittleEndian>(payload_b.len() as u32)
            .expect("size_b");
        plain_header_and_index.resize(32, 0);

        let mut encrypted_header_and_index = plain_header_and_index;
        cipher
            .encipher_blocks(&mut encrypted_header_and_index)
            .expect("criptografia do header");

        let mut body = Vec::new();
        body.extend_from_slice(&payload_a);
        body.extend_from_slice(&payload_b);
        let checksum: [u8; 20] = Sha1::digest(&body).into();

        let mut mix_bytes = Vec::new();
        mix_bytes
            .write_u32::<LittleEndian>(MIX_FLAG_ENCRYPTED | MIX_FLAG_CHECKSUM)
            .expect("flags");
        mix_bytes.extend_from_slice(&key_source);
        mix_bytes.extend_from_slice(&encrypted_header_and_index);
        mix_bytes.extend_from_slice(&body);
        mix_bytes.extend_from_slice(&checksum);

        let mut archive =
            MixArchive::open(Cursor::new(mix_bytes)).expect("abertura de MIX criptografado");
        assert!(archive.is_encrypted());
        assert!(archive.has_checksum());
        assert!(archive.verify_checksum().expect("checksum SHA-1 válido"));
        assert_eq!(archive.entries().len(), 2);
        assert_eq!(
            archive.read_entry_by_name("rules.ini").expect("rules.ini"),
            payload_a
        );
        assert_eq!(
            archive
                .read_entry_by_name("unittem.pal")
                .expect("unittem.pal"),
            payload_b
        );
    }
}
