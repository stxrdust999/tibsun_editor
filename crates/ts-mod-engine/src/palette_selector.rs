//! Heurística e índice orientado a INI para seleção automática de paleta em Tiberian Sun / Firestorm.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use ts_formats::ini::IniDocument;

/// Prefixos de sprites de animação e efeitos visuais que usam `anim.pal`.
const ANIM_PREFIXES: &[&str] = &[
    "expl", "fire", "s_", "ring", "anim", "smoke", "twlt", "ion",
];

/// Prefixos de telas e elementos de interface que usam `palette.pal`.
const UI_PREFIXES: &[&str] = &["dropship", "load", "mpy", "menu"];

/// Metadados de paleta extraídos de uma seção de `art.ini` / `artfs.ini`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct ArtPaletteHint {
    alt_palette: bool,
    terrain_palette: bool,
    new_theater: bool,
    should_use_cell_drawer: Option<bool>,
}

/// Índice leve construído a partir de `rules.ini`/`firestrm.ini` e `art.ini`/`artfs.ini`
/// para recomendar paletas com precisão de engine Westwood, mantendo a heurística por prefixo como fallback.
#[derive(Debug, Clone, Default)]
pub struct PaletteHintIndex {
    animations: HashSet<String>,
    art_entries: HashMap<String, ArtPaletteHint>,
    building_anim_layers: HashSet<String>,
}

impl PaletteHintIndex {
    /// Constrói o índice a partir dos textos de `rules.ini`/`firestrm.ini` e `art.ini`/`artfs.ini`
    /// (fornecidos em ordem crescente de prioridade: base primeiro, expansão/mod depois).
    pub fn from_ini_sources(rules_texts: &[&str], art_texts: &[&str]) -> Self {
        let mut animations: HashSet<String> = HashSet::new();
        let mut art_entries: HashMap<String, ArtPaletteHint> = HashMap::new();
        let mut building_anim_layers: HashSet<String> = HashSet::new();
        let mut image_aliases: HashMap<String, String> = HashMap::new();

        for rules_text in rules_texts {
            let document = IniDocument::parse(rules_text);
            for (_, value, _) in document.section_entries("Animations") {
                if let Some(normalized) = normalize_ini_identifier(value) {
                    animations.insert(normalized);
                }
            }
        }

        for art_text in art_texts {
            let document = IniDocument::parse(art_text);
            for section in &document.sections {
                let section_key = section.name.trim().to_ascii_lowercase();
                if section_key.is_empty() {
                    continue;
                }

                let entries = document.section_entries(&section.name);
                let hint = art_entries.entry(section_key.clone()).or_default();

                for (key, value, _) in entries {
                    let lower_key = key.trim().to_ascii_lowercase();
                    match lower_key.as_str() {
                        "image" => {
                            if let Some(image_key) = normalize_ini_identifier(value) {
                                image_aliases.insert(section_key.clone(), image_key);
                            }
                        }
                        "altpalette" => {
                            if let Some(flag) = parse_ini_bool(value) {
                                hint.alt_palette = flag;
                            }
                        }
                        "terrainpalette" => {
                            if let Some(flag) = parse_ini_bool(value) {
                                hint.terrain_palette = flag;
                            }
                        }
                        "newtheater" => {
                            if let Some(flag) = parse_ini_bool(value) {
                                hint.new_theater = flag;
                            }
                        }
                        "shouldusecelldrawer" => {
                            if let Some(flag) = parse_ini_bool(value) {
                                hint.should_use_cell_drawer = Some(flag);
                            }
                        }
                        _ if is_building_anim_layer_key(&lower_key) => {
                            if let Some(layer_name) = normalize_building_layer_value(value) {
                                building_anim_layers.insert(layer_name);
                            }
                        }
                        _ => {}
                    }
                }
            }
        }

        // Propaga metadados e conjuntos de animação para nomes de arquivo definidos via `Image=`.
        for (section_key, image_key) in image_aliases {
            if section_key == image_key {
                continue;
            }
            if let Some(section_hint) = art_entries.get(&section_key).copied() {
                art_entries
                    .entry(image_key.clone())
                    .and_modify(|existing| merge_art_hint(existing, section_hint))
                    .or_insert(section_hint);
            }
            if animations.contains(&section_key) {
                animations.insert(image_key.clone());
            }
            if building_anim_layers.contains(&section_key) {
                building_anim_layers.insert(image_key);
            }
        }

        Self {
            animations,
            art_entries,
            building_anim_layers,
        }
    }

    /// Recomenda o nome da paleta ideal combinando regras inequívocas, metadados de `rules.ini`/`art.ini`,
    /// origem em MIX de neve (`snow.mix` / `isosnow.mix`) e fallback por prefixo.
    pub fn recommend(
        &self,
        filename: &str,
        width: u16,
        height: u16,
        is_snow_location: bool,
    ) -> &'static str {
        let base_name = extract_lower_basename(filename);

        // 1. Regras inequívocas de formato/dimensão (cameos, cursor e tiles isométricos).
        if let Some(unambiguous) = recommend_unambiguous_palette(&base_name, width, height) {
            return unambiguous;
        }

        // 2. Lookup no índice `art.ini` / `[Animations]` (com suporte seguro a variantes `NewTheater`).
        let stem = Path::new(&base_name)
            .file_stem()
            .map(|value| value.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_else(|| base_name.clone());
        let second_char = stem.chars().nth(1);

        let (resolved_key, resolved_entry) = self.lookup_art_entry(&stem, second_char);
        let entry = resolved_entry.unwrap_or_default();
        let is_snow = is_snow_location || (entry.new_theater && second_char == Some('a'));

        if entry.terrain_palette {
            return if is_snow { "isosno.pal" } else { "isotem.pal" };
        }

        let is_registered_animation = self.animations.contains(&stem)
            || resolved_key.is_some_and(|key| self.animations.contains(key));

        if is_registered_animation {
            if entry.alt_palette {
                return if is_snow { "unitsno.pal" } else { "unittem.pal" };
            }

            let is_building_layer = self.building_anim_layers.contains(&stem)
                || resolved_key.is_some_and(|key| self.building_anim_layers.contains(key));
            if is_building_layer && entry.should_use_cell_drawer != Some(false) {
                return if is_snow { "unitsno.pal" } else { "unittem.pal" };
            }

            return "anim.pal";
        }

        if entry.new_theater {
            return if is_snow { "unitsno.pal" } else { "unittem.pal" };
        }

        // 3. Asset `.shp` oriundo de MIX de neve sem regra específica em `art.ini`.
        if is_snow_location
            && base_name.ends_with(".shp")
            && !has_anim_prefix(&base_name)
            && !has_ui_prefix(&base_name)
        {
            return "unitsno.pal";
        }

        // 4. Fallback final para a heurística pura sem VFS.
        recommend_palette_name(filename, width, height)
    }

    /// Resolve a entrada de `art.ini` pelo stem exato ou pela variante `NewTheater` (2ª letra `'a'` ↔ `'t'`),
    /// exigindo `NewTheater=yes` confirmado para evitar falsos positivos.
    fn lookup_art_entry<'a>(
        &'a self,
        stem: &str,
        second_char: Option<char>,
    ) -> (Option<&'a str>, Option<ArtPaletteHint>) {
        if let Some((key, hint)) = self.art_entries.get_key_value(stem) {
            return (Some(key.as_str()), Some(*hint));
        }

        let alternate_char = match second_char {
            Some('a') => 't',
            Some('t') => 'a',
            _ => return (None, None),
        };

        let Some(variant_stem) = replace_second_char(stem, alternate_char) else {
            return (None, None);
        };

        if let Some((key, hint)) = self.art_entries.get_key_value(&variant_stem)
            && hint.new_theater
        {
            return (Some(key.as_str()), Some(*hint));
        }

        (None, None)
    }
}

/// Recomenda o nome de arquivo da paleta ideal para um asset com base em nome, extensão e dimensões.
pub fn recommend_palette_name(filename: &str, width: u16, height: u16) -> &'static str {
    let base_name = extract_lower_basename(filename);

    if let Some(unambiguous) = recommend_unambiguous_palette(&base_name, width, height) {
        return unambiguous;
    }

    if has_anim_prefix(&base_name) {
        return "anim.pal";
    }

    if has_ui_prefix(&base_name) {
        return "palette.pal";
    }

    "unittem.pal"
}

/// Extrai apenas o nome do arquivo em minúsculas a partir de um caminho ou nome de asset.
fn extract_lower_basename(filename: &str) -> String {
    Path::new(filename)
        .file_name()
        .map(|name| name.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_else(|| filename.to_ascii_lowercase())
}

/// Avalia regras inequívocas independentes de `art.ini` (cameos, cursor e tiles `.tem`/`.sno`).
fn recommend_unambiguous_palette(base_name: &str, width: u16, height: u16) -> Option<&'static str> {
    // Cameos da barra lateral: dimensões padrão 60×48 ou sufixos clássicos de ícone.
    if (width == 60 && height == 48)
        || base_name.ends_with("icon.shp")
        || base_name.ends_with("icnh.shp")
        || base_name.ends_with("cameo.shp")
    {
        return Some("cameo.pal");
    }

    if base_name == "mouse.shp" {
        return Some("mousepal.pal");
    }

    if base_name.ends_with(".tem") {
        return Some("isotem.pal");
    }

    if base_name.ends_with(".sno") {
        return Some("isosno.pal");
    }

    None
}

/// Verifica se o nome do arquivo inicia com algum prefixo clássico de efeito/animação.
fn has_anim_prefix(base_name: &str) -> bool {
    ANIM_PREFIXES
        .iter()
        .any(|prefix| base_name.starts_with(prefix))
}

/// Verifica se o nome do arquivo inicia com algum prefixo clássico de tela/UI.
fn has_ui_prefix(base_name: &str) -> bool {
    UI_PREFIXES
        .iter()
        .any(|prefix| base_name.starts_with(prefix))
}

/// Normaliza um identificador de seção/asset em INI, descartando valores vazios ou `"none"`.
fn normalize_ini_identifier(raw_value: &str) -> Option<String> {
    let trimmed = raw_value.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("none") {
        return None;
    }
    Some(trimmed.to_ascii_lowercase())
}

/// Normaliza o valor de uma chave de camada de animação de prédio, ignorando literais numéricos ou booleanos.
fn normalize_building_layer_value(raw_value: &str) -> Option<String> {
    let normalized = normalize_ini_identifier(raw_value)?;
    if parse_ini_bool(&normalized).is_some() || normalized.parse::<i32>().is_ok() {
        return None;
    }
    Some(normalized)
}

/// Interpreta literais booleanos aceitos pela engine Westwood (`yes`/`no`, `true`/`false`, `1`/`0`).
fn parse_ini_bool(raw_value: &str) -> Option<bool> {
    match raw_value.trim().to_ascii_lowercase().as_str() {
        "yes" | "true" | "1" => Some(true),
        "no" | "false" | "0" => Some(false),
        _ => None,
    }
}

/// Identifica chaves de `art.ini` que referenciam sprites de camadas de animação de prédios.
fn is_building_anim_layer_key(lower_key: &str) -> bool {
    if matches!(
        lower_key,
        "idleanim"
            | "idleanimdamaged"
            | "productionanim"
            | "preproductionanim"
            | "underdooranim"
            | "deployinganim"
            | "buildup"
    ) {
        return true;
    }

    for prefix in ["activeanim", "superanim", "specialanim"] {
        if let Some(suffix) = lower_key.strip_prefix(prefix) {
            return matches!(
                suffix,
                "" | "two"
                    | "three"
                    | "four"
                    | "damaged"
                    | "twodamaged"
                    | "threedamaged"
                    | "fourdamaged"
            );
        }
    }

    false
}

/// Mescla metadados propagados via `Image=` sem sobrescrever flags positivas já presentes.
fn merge_art_hint(target: &mut ArtPaletteHint, source: ArtPaletteHint) {
    target.alt_palette |= source.alt_palette;
    target.terrain_palette |= source.terrain_palette;
    target.new_theater |= source.new_theater;
    if target.should_use_cell_drawer.is_none() {
        target.should_use_cell_drawer = source.should_use_cell_drawer;
    }
}

/// Substitui o segundo caractere de um stem para resolver variantes `NewTheater` (`'a'` ↔ `'t'`).
fn replace_second_char(stem: &str, replacement: char) -> Option<String> {
    let mut chars = stem.chars();
    let first = chars.next()?;
    let _second = chars.next()?;

    let mut result = String::with_capacity(stem.len());
    result.push(first);
    result.push(replacement);
    result.push_str(chars.as_str());
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::{PaletteHintIndex, recommend_palette_name};

    #[test]
    fn selects_cameo_palette_by_dimensions_or_suffix() {
        assert_eq!(recommend_palette_name("custom.shp", 60, 48), "cameo.pal");
        assert_eq!(recommend_palette_name("E1ICON.SHP", 64, 48), "cameo.pal");
        assert_eq!(recommend_palette_name("mcvicnh.shp", 32, 32), "cameo.pal");
        assert_eq!(recommend_palette_name("unitcameo.shp", 16, 16), "cameo.pal");
    }

    #[test]
    fn selects_cursor_theater_anim_ui_and_default_palettes() {
        assert_eq!(recommend_palette_name("MOUSE.SHP", 55, 43), "mousepal.pal");
        assert_eq!(recommend_palette_name("cliff01.tem", 48, 24), "isotem.pal");
        assert_eq!(recommend_palette_name("cliff01.sno", 48, 24), "isosno.pal");
        assert_eq!(recommend_palette_name("explomed.shp", 64, 64), "anim.pal");
        assert_eq!(recommend_palette_name("fire01.shp", 32, 32), "anim.pal");
        assert_eq!(recommend_palette_name("s_bang16.shp", 32, 32), "anim.pal");
        assert_eq!(recommend_palette_name("ionbeam.shp", 64, 128), "anim.pal");
        assert_eq!(recommend_palette_name("dropship.shp", 640, 480), "palette.pal");
        assert_eq!(recommend_palette_name("loadgdi.shp", 640, 480), "palette.pal");
        assert_eq!(recommend_palette_name("mpyscreen.shp", 640, 480), "palette.pal");
        assert_eq!(recommend_palette_name("menu_bg.shp", 640, 480), "palette.pal");
        assert_eq!(recommend_palette_name("e1.shp", 42, 36), "unittem.pal");
        assert_eq!(recommend_palette_name("gapowr.shp", 120, 120), "unittem.pal");
    }

    #[test]
    fn detects_animations_outside_prefix_list_from_rules_ini() {
        let rules = r#"
[Animations]
1=BURN-M
2=GUNFIRE
3=PIFF
4=ELECTRO
"#;
        let index = PaletteHintIndex::from_ini_sources(&[rules], &[]);

        assert_eq!(index.recommend("BURN-M.SHP", 32, 32, false), "anim.pal");
        assert_eq!(index.recommend("GUNFIRE.SHP", 24, 24, false), "anim.pal");
        assert_eq!(index.recommend("PIFF.SHP", 16, 16, false), "anim.pal");
        assert_eq!(index.recommend("ELECTRO.SHP", 48, 48, false), "anim.pal");
    }

    #[test]
    fn respects_alt_palette_and_building_anim_cell_drawer_rules() {
        let rules = r#"
[Animations]
1=ALTANIM
2=GAPOWR_A
3=GAPOWR_B
"#;
        let art = r#"
[ALTANIM]
AltPalette=yes

[GAPOWR]
ActiveAnim=GAPOWR_A
ActiveAnimTwo=GAPOWR_B
ActiveAnimZAdjust=-20

[GAPOWR_A]
Image=GAPOWR_A

[GAPOWR_B]
ShouldUseCellDrawer=no
"#;
        let index = PaletteHintIndex::from_ini_sources(&[rules], &[art]);

        assert_eq!(index.recommend("ALTANIM.SHP", 32, 32, false), "unittem.pal");
        assert_eq!(index.recommend("ALTANIM.SHP", 32, 32, true), "unitsno.pal");
        assert_eq!(index.recommend("GAPOWR_A.SHP", 64, 64, false), "unittem.pal");
        assert_eq!(index.recommend("GAPOWR_B.SHP", 64, 64, false), "anim.pal");
    }

    #[test]
    fn handles_new_theater_terrain_palette_and_avoids_false_positives() {
        let art = r#"
[GAPOWR]
NewTheater=yes

[GAWALL]
NewTheater=yes
TerrainPalette=yes

[TANK]
Image=TANK
"#;
        let index = PaletteHintIndex::from_ini_sources(&[], &[art]);

        // Prédio com NewTheater=yes: 'a' -> neve, 't' -> temperado.
        assert_eq!(index.recommend("GAPOWR.SHP", 120, 120, false), "unitsno.pal");
        assert_eq!(index.recommend("GTPOWR.SHP", 120, 120, false), "unittem.pal");

        // Prédio com NewTheater=yes + TerrainPalette=yes -> isosno/isotem.
        assert_eq!(index.recommend("GAWALL.SHP", 48, 48, false), "isosno.pal");
        assert_eq!(index.recommend("GTWALL.SHP", 48, 48, false), "isotem.pal");

        // Falso positivo evitado: 2ª letra 'a' sem NewTheater=yes permanece unittem.pal.
        assert_eq!(index.recommend("TANK.SHP", 48, 48, false), "unittem.pal");
        assert_eq!(index.recommend("HARV.SHP", 48, 48, false), "unittem.pal");
    }

    #[test]
    fn selects_snow_unit_palette_for_snow_mix_assets_without_art_override() {
        let index = PaletteHintIndex::default();

        assert_eq!(index.recommend("TREE01.SHP", 64, 64, true), "unitsno.pal");
        assert_eq!(index.recommend("EXPLOLRG.SHP", 64, 64, true), "anim.pal");
        assert_eq!(index.recommend("LOADGDI.SHP", 640, 480, true), "palette.pal");
        assert_eq!(index.recommend("E1ICON.SHP", 60, 48, true), "cameo.pal");
    }
}
