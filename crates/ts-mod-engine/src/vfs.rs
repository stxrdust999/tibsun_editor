//! Virtual File System em camadas para Tiberian Sun / Firestorm com indexação automática de paletas.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Cursor;
use std::path::{Path, PathBuf};

use ts_formats::mix::MixArchive;
use ts_formats::pal::Palette;
use ts_formats::shp::ShpFile;

use crate::palette_selector::PaletteHintIndex;

/// Sub-MIXes internos conhecidos de Tiberian Sun indexados em ordem de prioridade crescente.
const KNOWN_NESTED_MIXES: &[&str] = &[
    "conquer.mix",
    "cache.mix",
    "local.mix",
    "cameo.mix",
    "isotemp.mix",
    "isosnow.mix",
    "temperat.mix",
    "snow.mix",
    "sidec01.mix",
    "sidec02.mix",
];

/// Profundidade máxima de recursão ao indexar arquivos MIX aninhados.
const MAX_NESTED_MIX_DEPTH: usize = 3;

/// Localização física de um asset no VFS (arquivo solto em disco ou entrada em cadeia de MIX).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AssetLocation {
    /// Arquivo solto presente diretamente no diretório do jogo ou do mod.
    LooseFile(PathBuf),
    /// Entrada contida em um arquivo `.mix` (eventualmente dentro de sub-MIXes aninhados).
    MixFile {
        mix_path: PathBuf,
        nested_path: Vec<String>,
        entry_id: u32,
        size: u32,
    },
}

/// Paleta `.pal` descoberta e decodificada automaticamente durante a indexação do VFS.
#[derive(Debug, Clone)]
pub struct IndexedPalette {
    pub name: String,
    pub location: AssetLocation,
    pub palette: Palette,
}

/// Sistema de arquivos virtual em camadas que reproduz a ordem de precedência da engine do Tiberian Sun.
#[derive(Debug, Clone)]
pub struct GameVfs {
    game_dir: PathBuf,
    mod_dir: Option<PathBuf>,
    assets: HashMap<String, AssetLocation>,
    palettes: Vec<IndexedPalette>,
    mix_files: Vec<String>,
    palette_index: PaletteHintIndex,
}

impl GameVfs {
    /// Constrói o VFS escaneando `game_dir` (e opcionalmente `mod_dir`) na ordem real de prioridade do Tiberian Sun:
    /// 1. `tibsun.mix` (e sub-MIXes internos)
    /// 2. `firestrm.mix`, `expand01..99.mix`, `ecache*.mix`, `elocal*.mix`
    /// 3. Arquivos soltos em `game_dir`
    /// 4. Arquivos (e MIXes) em `mod_dir`
    pub fn from_game_dir(game_dir: &Path, mod_dir: Option<&Path>) -> Result<Self, String> {
        if !game_dir.is_dir() {
            return Err(format!(
                "diretório do jogo inválido ou inexistente: '{}'",
                game_dir.display()
            ));
        }

        if let Some(mod_path) = mod_dir
            && !mod_path.is_dir() {
                return Err(format!(
                    "diretório do mod inválido ou inexistente: '{}'",
                    mod_path.display()
                ));
            }

        let mut assets: HashMap<String, AssetLocation> = HashMap::new();
        let mut mix_files: Vec<String> = Vec::new();

        // Coleta e classifica os arquivos de nível superior do game_dir.
        let (ordered_game_mixes, loose_game_files) = collect_directory_layers(game_dir)?;

        for (mix_name, mix_path) in ordered_game_mixes {
            mix_files.push(mix_name);
            index_top_level_mix(&mix_path, &mut assets);
        }

        // Camada 3: arquivos soltos no game_dir sobrescrevem entradas dos MIXes base/expansão.
        for (lower_name, file_path) in loose_game_files {
            assets.insert(lower_name, AssetLocation::LooseFile(file_path));
        }

        // Camada 4: arquivos do mod_dir (MIXes do mod e depois arquivos soltos do mod).
        if let Some(mod_path) = mod_dir {
            let (ordered_mod_mixes, loose_mod_files) = collect_directory_layers(mod_path)?;
            for (mix_name, mix_file_path) in ordered_mod_mixes {
                mix_files.push(mix_name);
                index_top_level_mix(&mix_file_path, &mut assets);
            }
            for (lower_name, file_path) in loose_mod_files {
                assets.insert(lower_name, AssetLocation::LooseFile(file_path));
            }
        }

        // Indexa automaticamente todas as paletas .pal válidas descobertas no VFS.
        let mut palette_entries: Vec<(String, AssetLocation)> = assets
            .iter()
            .filter(|(name, _)| name.ends_with(".pal"))
            .map(|(name, location)| (name.clone(), location.clone()))
            .collect();
        palette_entries.sort_by(|left, right| left.0.cmp(&right.0));

        let mut palettes = Vec::new();
        for (name, location) in palette_entries {
            if let Ok(bytes) = read_asset_location(&location)
                && let Ok(palette) = Palette::from_bytes(&bytes) {
                    palettes.push(IndexedPalette {
                        name,
                        location,
                        palette,
                    });
                }
        }

        // Constrói índice de dicas de paleta a partir de rules.ini/firestrm.ini e art.ini/artfs.ini.
        let rules_owned: Vec<String> = ["rules.ini", "firestrm.ini"]
            .iter()
            .filter_map(|name| read_optional_ini_text(&assets, name))
            .collect();
        let art_owned: Vec<String> = ["art.ini", "artfs.ini"]
            .iter()
            .filter_map(|name| read_optional_ini_text(&assets, name))
            .collect();
        let rules_refs: Vec<&str> = rules_owned.iter().map(String::as_str).collect();
        let art_refs: Vec<&str> = art_owned.iter().map(String::as_str).collect();
        let palette_index = PaletteHintIndex::from_ini_sources(&rules_refs, &art_refs);

        Ok(Self {
            game_dir: game_dir.to_path_buf(),
            mod_dir: mod_dir.map(Path::to_path_buf),
            assets,
            palettes,
            mix_files,
            palette_index,
        })
    }

    /// Retorna o diretório base do jogo usado na construção do VFS.
    pub fn game_dir(&self) -> &Path {
        &self.game_dir
    }

    /// Retorna o diretório de mod opcional configurado no VFS.
    pub fn mod_dir(&self) -> Option<&Path> {
        self.mod_dir.as_deref()
    }

    /// Retorna a lista de nomes dos arquivos `.mix` de nível superior indexados.
    pub fn mix_files(&self) -> &[String] {
        &self.mix_files
    }

    /// Retorna todas as paletas `.pal` decodificadas automaticamente durante a indexação.
    pub fn palettes(&self) -> &[IndexedPalette] {
        &self.palettes
    }

    /// Busca uma paleta indexada pelo nome (case-insensitive).
    pub fn find_palette(&self, name: &str) -> Option<&IndexedPalette> {
        let lower_name = name.to_ascii_lowercase();
        self.palettes
            .iter()
            .find(|palette| palette.name == lower_name)
    }

    /// Verifica se um asset existe no VFS (busca case-insensitive).
    pub fn contains(&self, filename: &str) -> bool {
        self.assets.contains_key(&filename.to_ascii_lowercase())
    }

    /// Retorna a localização resolvida de um asset no VFS, se existir.
    pub fn get_location(&self, filename: &str) -> Option<&AssetLocation> {
        self.assets.get(&filename.to_ascii_lowercase())
    }

    /// Retorna todos os nomes de arquivos indexados no VFS em ordem alfabética.
    pub fn list_files(&self) -> Vec<String> {
        let mut names: Vec<String> = self.assets.keys().cloned().collect();
        names.sort();
        names
    }

    /// Lê todos os bytes de um asset do disco ou atravessando sua cadeia de MIX aninhados.
    pub fn read_asset(&self, filename: &str) -> Result<Vec<u8>, String> {
        let key = filename.to_ascii_lowercase();
        let location = self
            .assets
            .get(&key)
            .ok_or_else(|| format!("asset '{filename}' não encontrado no VFS"))?;
        read_asset_location(location)
    }

    /// Recomenda a paleta ideal para um asset usando o índice de `rules.ini`/`art.ini` e sua origem no VFS.
    pub fn recommend_palette_name(&self, filename: &str, width: u16, height: u16) -> &'static str {
        let lookup_name = Path::new(filename)
            .file_name()
            .map(|name| name.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_else(|| filename.to_ascii_lowercase());
        let is_snow_location = self
            .assets
            .get(&lookup_name)
            .is_some_and(is_snow_asset_location);

        self.palette_index
            .recommend(filename, width, height, is_snow_location)
    }

    /// Lê metadados essenciais de um SHP (`width`, `height`, `frame_count`, `has_paired_shadows`)
    /// para validação rápida de Frame Budget em `art.ini`.
    pub fn read_shp_frame_count(&self, shp_name: &str) -> Option<(u16, u16, usize, bool)> {
        let normalized = normalize_shp_lookup_name(shp_name);
        let bytes = self.read_asset(&normalized).ok()?;

        if let Ok(shp) = ShpFile::from_bytes(&bytes) {
            let has_shadows = shp.has_paired_shadows();
            return Some((shp.width, shp.height, shp.frames.len(), has_shadows));
        }

        // Fallback leve para cabeçalho global SHP TS (8 bytes: reserved=0, width, height, frame_count).
        if bytes.len() < 8 {
            return None;
        }
        let reserved = u16::from_le_bytes([bytes[0], bytes[1]]);
        if reserved != 0 {
            return None;
        }
        let width = u16::from_le_bytes([bytes[2], bytes[3]]);
        let height = u16::from_le_bytes([bytes[4], bytes[5]]);
        let frame_count = u16::from_le_bytes([bytes[6], bytes[7]]) as usize;
        Some((width, height, frame_count, false))
    }
}

/// Verifica se um asset está localizado em um MIX de teatro de neve (`snow.mix` ou `isosnow.mix`).
pub fn is_snow_asset_location(location: &AssetLocation) -> bool {
    match location {
        AssetLocation::LooseFile(_) => false,
        AssetLocation::MixFile {
            mix_path,
            nested_path,
            ..
        } => {
            let root_is_snow = mix_path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(is_snow_mix_name);
            root_is_snow || nested_path.iter().any(|name| is_snow_mix_name(name))
        }
    }
}

/// Verifica se o nome de arquivo de um `.mix` corresponde a um arquivo de teatro de neve.
fn is_snow_mix_name(name: &str) -> bool {
    name.eq_ignore_ascii_case("snow.mix") || name.eq_ignore_ascii_case("isosnow.mix")
}

/// Lê opcionalmente um arquivo INI indexado no mapa de assets convertendo bytes de forma tolerante a encoding.
fn read_optional_ini_text(
    assets: &HashMap<String, AssetLocation>,
    lower_name: &str,
) -> Option<String> {
    let location = assets.get(lower_name)?;
    let bytes = read_asset_location(location).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

/// Normaliza o nome de referência de um sprite garantindo sufixo `.shp` caso nenhuma extensão esteja presente.
fn normalize_shp_lookup_name(shp_name: &str) -> String {
    let lower = shp_name.trim().to_ascii_lowercase();
    if lower.contains('.') {
        lower
    } else {
        format!("{lower}.shp")
    }
}

type NamedFileEntry = (String, PathBuf);
type DirectoryLayers = (Vec<NamedFileEntry>, Vec<NamedFileEntry>);

/// Separa arquivos `.mix` (ordenados por prioridade real do Tiberian Sun) e arquivos soltos de um diretório.
fn collect_directory_layers(directory: &Path) -> Result<DirectoryLayers, String> {
    let entries = fs::read_dir(directory).map_err(|error| {
        format!(
            "falha ao ler diretório '{}': {error}",
            directory.display()
        )
    })?;

    let mut mixes: Vec<(u8, String, PathBuf)> = Vec::new();
    let mut loose_files: Vec<(String, PathBuf)> = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }

        let lower_name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if lower_name.ends_with(".mix") {
            let priority = mix_priority_tier(&lower_name);
            mixes.push((priority, lower_name, path));
        } else {
            loose_files.push((lower_name, path));
        }
    }

    // Ordenação crescente: tiers maiores e nomes alfabeticamente posteriores sobrescrevem os anteriores.
    mixes.sort_by(|left, right| left.0.cmp(&right.0).then_with(|| left.1.cmp(&right.1)));
    loose_files.sort_by(|left, right| left.0.cmp(&right.0));

    let ordered_mixes = mixes
        .into_iter()
        .map(|(_, name, path)| (name, path))
        .collect();

    Ok((ordered_mixes, loose_files))
}

/// Define o tier de prioridade de um arquivo `.mix` no carregamento do Tiberian Sun (maior valor = maior prioridade).
fn mix_priority_tier(lower_mix_name: &str) -> u8 {
    if lower_mix_name == "tibsun.mix" {
        0
    } else if KNOWN_NESTED_MIXES.contains(&lower_mix_name) {
        1
    } else if lower_mix_name == "firestrm.mix" {
        2
    } else if lower_mix_name.starts_with("expand") {
        3
    } else if lower_mix_name.starts_with("ecache") {
        4
    } else if lower_mix_name.starts_with("elocal") {
        5
    } else {
        1
    }
}

/// Abre um `.mix` de nível superior em disco e indexa suas entradas e sub-MIXes internos.
fn index_top_level_mix(mix_path: &Path, assets: &mut HashMap<String, AssetLocation>) {
    let file = match File::open(mix_path) {
        Ok(opened) => opened,
        Err(_) => return,
    };

    let mut archive = match MixArchive::open(file) {
        Ok(parsed) => parsed,
        Err(_) => return,
    };

    let mut nested_path = Vec::new();
    index_mix_archive(&mut archive, mix_path, &mut nested_path, 0, assets);
}

/// Indexa recursivamente entradas nomeadas de um `MixArchive`, abrindo sub-MIXes conhecidos e quaisquer `.mix` internos.
fn index_mix_archive<R: std::io::Read + std::io::Seek>(
    archive: &mut MixArchive<R>,
    root_mix_path: &Path,
    nested_path: &mut Vec<String>,
    depth: usize,
    assets: &mut HashMap<String, AssetLocation>,
) {
    let entries = archive.entries().to_vec();
    let mut nested_mix_names: Vec<(u8, String)> = Vec::new();

    for entry in &entries {
        let Some(ref raw_name) = entry.name else {
            continue;
        };

        let lower_name = raw_name.to_ascii_lowercase();
        if lower_name.ends_with(".mix") {
            let tier = known_nested_order(&lower_name);
            nested_mix_names.push((tier, lower_name));
            continue;
        }

        assets.insert(
            lower_name,
            AssetLocation::MixFile {
                mix_path: root_mix_path.to_path_buf(),
                nested_path: nested_path.clone(),
                entry_id: entry.id,
                size: entry.size,
            },
        );
    }

    if depth >= MAX_NESTED_MIX_DEPTH {
        return;
    }

    // Garante também a abertura de sub-MIXes conhecidos mesmo que o MIX externo não tenha LMD completo.
    for &known_mix in KNOWN_NESTED_MIXES {
        if archive.find_entry_by_name(known_mix).is_some()
            && !nested_mix_names.iter().any(|(_, name)| name == known_mix)
        {
            nested_mix_names.push((known_nested_order(known_mix), known_mix.to_string()));
        }
    }

    nested_mix_names.sort_by(|left, right| left.0.cmp(&right.0).then_with(|| left.1.cmp(&right.1)));

    for (_, sub_mix_name) in nested_mix_names {
        let mut child_archive = match archive.open_nested_mix(sub_mix_name.as_str()) {
            Ok(child) => child,
            Err(_) => continue,
        };

        nested_path.push(sub_mix_name);
        index_mix_archive(
            &mut child_archive,
            root_mix_path,
            nested_path,
            depth + 1,
            assets,
        );
        nested_path.pop();
    }
}

/// Retorna a ordem relativa de indexação para sub-MIXes internos conhecidos.
fn known_nested_order(lower_name: &str) -> u8 {
    KNOWN_NESTED_MIXES
        .iter()
        .position(|&candidate| candidate == lower_name)
        .map(|index| index as u8)
        .unwrap_or(KNOWN_NESTED_MIXES.len() as u8)
}

/// Lê os bytes de um asset a partir de sua `AssetLocation` resolvida.
fn read_asset_location(location: &AssetLocation) -> Result<Vec<u8>, String> {
    match location {
        AssetLocation::LooseFile(path) => fs::read(path)
            .map_err(|error| format!("falha ao ler arquivo '{}': {error}", path.display())),
        AssetLocation::MixFile {
            mix_path,
            nested_path,
            entry_id,
            ..
        } => {
            let file = File::open(mix_path).map_err(|error| {
                format!("falha ao abrir MIX '{}': {error}", mix_path.display())
            })?;
            let mut root_archive = MixArchive::open(file).map_err(|error| {
                format!("falha ao decodificar MIX '{}': {error}", mix_path.display())
            })?;

            if nested_path.is_empty() {
                return root_archive.read_entry_by_id(*entry_id).map_err(|error| {
                    format!(
                        "falha ao ler entrada 0x{entry_id:08X} em '{}': {error}",
                        mix_path.display()
                    )
                });
            }

            let mut current_archive: MixArchive<Cursor<Vec<u8>>> = root_archive
                .open_nested_mix(nested_path[0].as_str())
                .map_err(|error| {
                    format!(
                        "falha ao abrir sub-MIX '{}' em '{}': {error}",
                        nested_path[0],
                        mix_path.display()
                    )
                })?;

            for sub_name in &nested_path[1..] {
                current_archive = current_archive
                    .open_nested_mix(sub_name.as_str())
                    .map_err(|error| {
                        format!(
                            "falha ao abrir sub-MIX aninhado '{sub_name}' em '{}': {error}",
                            mix_path.display()
                        )
                    })?;
            }

            current_archive.read_entry_by_id(*entry_id).map_err(|error| {
                format!(
                    "falha ao ler entrada 0x{entry_id:08X} em '{}' ({}): {error}",
                    mix_path.display(),
                    nested_path.join(" -> ")
                )
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};
    use ts_formats::mix::MixBuilder;
    use ts_formats::pal::Rgb;
    use ts_formats::shp::{ShpCompression, ShpFrame, generate_isometric_shadow};

    fn create_temp_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("relógio do sistema")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("ts_mod_engine_vfs_{prefix}_{unique}"));
        fs::create_dir_all(&dir).expect("criar tempdir");
        dir
    }

    fn build_sample_palette_bytes() -> Vec<u8> {
        let mut palette = Palette::default();
        palette.colors[1] = Rgb::new(16, 16, 16);
        palette.colors[2] = Rgb::new(255, 0, 0);
        palette.to_bytes().to_vec()
    }

    fn build_sample_shp_bytes(paired_shadow: bool) -> Vec<u8> {
        let sprite = ShpFrame {
            x: 1,
            y: 1,
            width: 4,
            height: 4,
            compression: ShpCompression::RleZero,
            radar_color: [0; 4],
            pixels: vec![2; 16],
        };

        let frames = if paired_shadow {
            let shadow = generate_isometric_shadow(&sprite, 16, 16);
            vec![sprite.clone(), sprite, shadow.clone(), shadow]
        } else {
            vec![sprite.clone(), sprite.clone(), sprite]
        };

        let shp = ShpFile {
            width: 16,
            height: 16,
            frames,
        };
        shp.to_bytes(ShpCompression::RleZero)
            .expect("serializar SHP de teste")
    }

    #[test]
    fn resolves_layered_priority_nested_mix_palettes_and_shp_headers() {
        let game_dir = create_temp_dir("game");
        let mod_dir = create_temp_dir("mod");

        // Sub-MIX interno (conquer.mix) dentro de tibsun.mix com paleta, SHP e rules.ini base.
        let mut conquer_builder = MixBuilder::new().with_lmd(true);
        conquer_builder
            .add_file("unittem.pal", build_sample_palette_bytes())
            .add_file("e1.shp", build_sample_shp_bytes(true))
            .add_file("rules.ini", b"[General]\nSource=tibsun\n".to_vec())
            .add_file("art.ini", b"[E1]\nImage=E1\n".to_vec());
        let conquer_bytes = conquer_builder.to_bytes().expect("conquer.mix");

        let mut tibsun_builder = MixBuilder::new().with_lmd(true);
        tibsun_builder.add_file("conquer.mix", conquer_bytes);
        fs::write(
            game_dir.join("tibsun.mix"),
            tibsun_builder.to_bytes().expect("tibsun.mix"),
        )
        .expect("gravar tibsun.mix");

        // Expansão expand01.mix sobrescreve rules.ini.
        let mut expand_builder = MixBuilder::new().with_lmd(true);
        expand_builder
            .add_file("rules.ini", b"[General]\nSource=expand01\n".to_vec())
            .add_file("cameo.pal", build_sample_palette_bytes());
        fs::write(
            game_dir.join("expand01.mix"),
            expand_builder.to_bytes().expect("expand01.mix"),
        )
        .expect("gravar expand01.mix");

        // Arquivo solto no game_dir sobrescreve art.ini.
        fs::write(game_dir.join("art.ini"), b"[E1]\nImage=E1_LOOSE\n")
            .expect("gravar art.ini solto");

        // Arquivo solto no mod_dir sobrescreve rules.ini (camada de maior prioridade).
        fs::write(mod_dir.join("rules.ini"), b"[General]\nSource=mod\n")
            .expect("gravar rules.ini do mod");

        let vfs = GameVfs::from_game_dir(&game_dir, Some(&mod_dir)).expect("construir VFS");

        assert!(vfs.contains("E1.SHP"));
        assert!(vfs.contains("unittem.pal"));
        assert!(vfs.contains("cameo.pal"));
        assert_eq!(vfs.palettes().len(), 2);
        assert!(vfs.find_palette("UNITTEM.PAL").is_some());

        // Verifica precedência: mod_dir > loose game_dir > expand01.mix > tibsun.mix/conquer.mix.
        assert_eq!(
            vfs.read_asset("rules.ini").expect("ler rules.ini"),
            b"[General]\nSource=mod\n"
        );
        assert_eq!(
            vfs.read_asset("art.ini").expect("ler art.ini"),
            b"[E1]\nImage=E1_LOOSE\n"
        );

        // Verifica leitura de cabeçalho e sombras pareadas do SHP aninhado.
        let (width, height, frame_count, has_shadows) = vfs
            .read_shp_frame_count("E1")
            .expect("header SHP deve ser lido");
        assert_eq!((width, height, frame_count, has_shadows), (16, 16, 4, true));

        let files = vfs.list_files();
        assert!(files.contains(&"e1.shp".to_string()));
        assert!(files.contains(&"rules.ini".to_string()));

        let _ = fs::remove_dir_all(&game_dir);
        let _ = fs::remove_dir_all(&mod_dir);
    }

    #[test]
    fn recommends_palettes_using_indexed_ini_and_snow_mix_origin() {
        let game_dir = create_temp_dir("autopal");

        let mut snow_builder = MixBuilder::new().with_lmd(true);
        snow_builder.add_file("snowtree.shp", build_sample_shp_bytes(false));
        let snow_bytes = snow_builder.to_bytes().expect("snow.mix");

        let mut tibsun_builder = MixBuilder::new().with_lmd(true);
        tibsun_builder.add_file("snow.mix", snow_bytes);
        fs::write(
            game_dir.join("tibsun.mix"),
            tibsun_builder.to_bytes().expect("tibsun.mix"),
        )
        .expect("gravar tibsun.mix");

        fs::write(
            game_dir.join("rules.ini"),
            b"[Animations]\n1=BURN-M\n",
        )
        .expect("gravar rules.ini");
        fs::write(
            game_dir.join("art.ini"),
            b"[GAPOWR]\nNewTheater=yes\n",
        )
        .expect("gravar art.ini");

        let vfs = GameVfs::from_game_dir(&game_dir, None).expect("construir VFS");

        assert_eq!(vfs.recommend_palette_name("BURN-M.SHP", 32, 32), "anim.pal");
        assert_eq!(vfs.recommend_palette_name("GAPOWR.SHP", 120, 120), "unitsno.pal");
        assert_eq!(vfs.recommend_palette_name("GTPOWR.SHP", 120, 120), "unittem.pal");
        assert_eq!(vfs.recommend_palette_name("SNOWTREE.SHP", 64, 64), "unitsno.pal");

        let _ = fs::remove_dir_all(&game_dir);
    }
}
