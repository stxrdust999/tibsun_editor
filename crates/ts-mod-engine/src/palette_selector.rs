//! Heurística de seleção automática de paleta para sprites e assets de Tiberian Sun / Firestorm.

use std::path::Path;

/// Prefixos de sprites de animação e efeitos visuais que usam `anim.pal`.
const ANIM_PREFIXES: &[&str] = &[
    "expl", "fire", "s_", "ring", "anim", "smoke", "twlt", "ion",
];

/// Prefixos de telas e elementos de interface que usam `palette.pal`.
const UI_PREFIXES: &[&str] = &["dropship", "load", "mpy", "menu"];

/// Recomenda o nome de arquivo da paleta ideal para um asset com base em nome, extensão e dimensões.
pub fn recommend_palette_name(filename: &str, width: u16, height: u16) -> &'static str {
    let base_name = Path::new(filename)
        .file_name()
        .map(|name| name.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_else(|| filename.to_ascii_lowercase());

    // Cameos da barra lateral: dimensões padrão 60×48 ou sufixos clássicos de ícone.
    if (width == 60 && height == 48)
        || base_name.ends_with("icon.shp")
        || base_name.ends_with("icnh.shp")
        || base_name.ends_with("cameo.shp")
    {
        return "cameo.pal";
    }

    if base_name == "mouse.shp" {
        return "mousepal.pal";
    }

    if base_name.ends_with(".tem") {
        return "isotem.pal";
    }

    if base_name.ends_with(".sno") {
        return "isosno.pal";
    }

    if ANIM_PREFIXES
        .iter()
        .any(|prefix| base_name.starts_with(prefix))
    {
        return "anim.pal";
    }

    if UI_PREFIXES
        .iter()
        .any(|prefix| base_name.starts_with(prefix))
    {
        return "palette.pal";
    }

    "unittem.pal"
}

#[cfg(test)]
mod tests {
    use super::recommend_palette_name;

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
}
