use std::collections::HashMap;
use std::sync::OnceLock;

use super::crc::compute_ts_mix_id;

/// Lista base de nomes essenciais de Tiberian Sun / Firestorm para resolução quando não há LMD.
const ESSENTIAL_TS_NAMES: &[&str] = &[
    "local mix database.dat",
    "rules.ini",
    "art.ini",
    "firestrm.ini",
    "artfs.ini",
    "ai.ini",
    "aifs.ini",
    "sound.ini",
    "sound01.ini",
    "theme.ini",
    "key.ini",
    "tibsun.mix",
    "conquer.mix",
    "cache.mix",
    "local.mix",
    "sidec01.mix",
    "sidec02.mix",
    "expand01.mix",
    "e01sc01.mix",
    "e01sc02.mix",
    "e01sc03.mix",
    "ecache01.mix",
    "elocal01.mix",
    "patch.mix",
    "temperat.mix",
    "snow.mix",
    "isotemp.mix",
    "isosnow.mix",
    "cameo.mix",
    "speech01.mix",
    "speech02.mix",
    "scores.mix",
    "scores01.mix",
    "sounds.mix",
    "sounds01.mix",
    "maps01.mix",
    "maps02.mix",
    "movies01.mix",
    "movies02.mix",
    "multi.mix",
    "unittem.pal",
    "unitsno.pal",
    "isotem.pal",
    "isosno.pal",
    "anim.pal",
    "cameo.pal",
    "mouse.pal",
    "palette.pal",
    "tem.pal",
    "sno.pal",
    "mouse.shp",
    "cameo.shp",
    "pipbrd.shp",
    "pips.shp",
    "pips2.shp",
    "beacon.shp",
    "select.shp",
    "waypts.shp",
    "explolrg.shp",
    "missile.shp",
    "chamspy.shp",
    "ebtn-dn.shp",
    "ebtn-up.shp",
    "se2kmix.inf",
];

/// Dicionário completo de nomes conhecidos de Tiberian Sun / Firestorm extraído do XCC.
const EMBEDDED_TS_KNOWN_NAMES: &str = include_str!("../../data/ts_known_names.txt");

static KNOWN_NAMES_INDEX: OnceLock<HashMap<u32, &'static str>> = OnceLock::new();

fn known_names_map() -> &'static HashMap<u32, &'static str> {
    KNOWN_NAMES_INDEX.get_or_init(|| {
        let mut map = HashMap::with_capacity(5300);
        for line in EMBEDDED_TS_KNOWN_NAMES.lines() {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                map.insert(compute_ts_mix_id(trimmed), trimmed);
            }
        }
        for &name in ESSENTIAL_TS_NAMES {
            map.insert(compute_ts_mix_id(name), name);
        }
        map
    })
}

/// Consulta o dicionário embutido de nomes conhecidos de Tiberian Sun / Firestorm pelo ID CRC32.
pub fn lookup_known_name(id: u32) -> Option<&'static str> {
    known_names_map().get(&id).copied()
}

/// Faz o parsing de um arquivo `ts mix description.txt` do XCC em um mapa `id -> nome`.
///
/// Cada linha útil tem o formato `<nome_arquivo>\t<descrição opcional>`.
pub fn parse_mix_description(content: &str) -> HashMap<u32, String> {
    let mut map = HashMap::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let filename = trimmed.split('\t').next().unwrap_or("").trim();
        if !filename.is_empty() {
            map.insert(compute_ts_mix_id(filename), filename.to_string());
        }
    }
    map
}

#[cfg(test)]
mod tests {
    use super::{lookup_known_name, parse_mix_description};
    use crate::mix::crc::compute_ts_mix_id;

    #[test]
    fn resolves_essential_ts_names() {
        let rules_id = compute_ts_mix_id("RULES.INI");
        assert_eq!(lookup_known_name(rules_id), Some("rules.ini"));

        let lmd_id = compute_ts_mix_id("local mix database.dat");
        assert_eq!(lookup_known_name(lmd_id), Some("local mix database.dat"));
    }

    #[test]
    fn resolves_embedded_xcc_ts_names() {
        for expected in ["samicon.shp", "sapcicon.shp", "smchicon.shp", "slav.shp"] {
            let id = compute_ts_mix_id(expected);
            assert_eq!(
                lookup_known_name(id),
                Some(expected),
                "esperado resolver '{expected}' via dicionário embutido"
            );
        }
    }

    #[test]
    fn parses_xcc_description_lines() {
        let sample = "explolrg.shp\tbig explosion\nchamspy.shp\tunit: chameleon spy\n\n";
        let map = parse_mix_description(sample);
        assert_eq!(
            map.get(&compute_ts_mix_id("explolrg.shp")).map(String::as_str),
            Some("explolrg.shp")
        );
        assert_eq!(
            map.get(&compute_ts_mix_id("chamspy.shp")).map(String::as_str),
            Some("chamspy.shp")
        );
    }
}
