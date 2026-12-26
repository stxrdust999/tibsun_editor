//! Estado global em memória do backend Tauri (arquivos MIX, documentos SHP e paletas carregadas).

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Cursor;
use std::path::{Path, PathBuf};

use ts_formats::mix::{MixArchive, MixEntry};
use ts_formats::pal::{Palette, Rgb, TS_REMAP_START};
use ts_formats::shp::ShpFile;
use ts_formats::tmp::TmpFile;
use ts_formats::vxl::{HvaFile, VxlFile};
use ts_mod_engine::vfs::GameVfs;
use ts_mod_engine::{ModBuildReport, ModManifest};

use crate::watcher::ModWatcherHandle;

/// Origem de um arquivo MIX carregado em memória (arquivo em disco ou MIX aninhado em buffer).
pub enum MixSource {
    /// Arquivo MIX aberto diretamente do sistema de arquivos.
    File(MixArchive<File>),
    /// Arquivo MIX aninhado decodificado a partir de um buffer em memória.
    Memory(MixArchive<Cursor<Vec<u8>>>),
}

impl MixSource {
    /// Indica se o cabeçalho/índice do MIX está criptografado com Blowfish + PubKey.
    pub fn is_encrypted(&self) -> bool {
        match self {
            Self::File(archive) => archive.is_encrypted(),
            Self::Memory(archive) => archive.is_encrypted(),
        }
    }

    /// Indica se o MIX possui checksum SHA-1 ao final do corpo.
    pub fn has_checksum(&self) -> bool {
        match self {
            Self::File(archive) => archive.has_checksum(),
            Self::Memory(archive) => archive.has_checksum(),
        }
    }

    /// Retorna todas as entradas indexadas no MIX.
    pub fn entries(&self) -> &[MixEntry] {
        match self {
            Self::File(archive) => archive.entries(),
            Self::Memory(archive) => archive.entries(),
        }
    }

    /// Localiza os metadados de uma entrada pelo seu ID CRC32.
    pub fn find_entry_by_id(&self, entry_id: u32) -> Option<&MixEntry> {
        match self {
            Self::File(archive) => archive.find_entry_by_id(entry_id),
            Self::Memory(archive) => archive.find_entry_by_id(entry_id),
        }
    }

    /// Lê os bytes brutos de uma entrada pelo seu ID CRC32.
    pub fn read_entry_by_id(&mut self, entry_id: u32) -> ts_formats::Result<Vec<u8>> {
        match self {
            Self::File(archive) => archive.read_entry_by_id(entry_id),
            Self::Memory(archive) => archive.read_entry_by_id(entry_id),
        }
    }

    /// Abre um arquivo MIX aninhado contido nesta instância pelo ID CRC32 da entrada.
    pub fn open_nested_mix_by_id(
        &mut self,
        entry_id: u32,
    ) -> ts_formats::Result<MixArchive<Cursor<Vec<u8>>>> {
        match self {
            Self::File(archive) => archive.open_nested_mix(entry_id),
            Self::Memory(archive) => archive.open_nested_mix(entry_id),
        }
    }
}

/// Arquivo MIX mantido aberto na sessão do editor.
pub struct LoadedMix {
    pub id: u64,
    pub name: String,
    pub path: Option<PathBuf>,
    /// Origem `(parent_mix_id, parent_entry_id)` quando aberto como MIX aninhado em memória.
    pub parent_source: Option<(u64, u32)>,
    pub archive: MixSource,
}

/// Documento SHP mantido aberto na sessão do editor.
pub struct LoadedShp {
    pub id: u64,
    pub name: String,
    pub path: Option<PathBuf>,
    pub shp: ShpFile,
    pub dirty: bool,
}

/// Paleta de 256 cores disponível para renderização e quantização na sessão.
pub struct LoadedPalette {
    pub id: u64,
    pub name: String,
    pub palette: Palette,
}

/// Documento INI mantido aberto na sessão do editor.
pub struct LoadedIni {
    pub id: u64,
    pub name: String,
    pub path: Option<PathBuf>,
    pub content: String,
    pub dirty: bool,
}

/// Documento VXL (e animação HVA opcional) mantido aberto na sessão do editor.
pub struct LoadedVxl {
    pub id: u64,
    pub name: String,
    pub path: Option<PathBuf>,
    pub vxl: VxlFile,
    pub hva: Option<HvaFile>,
    pub dirty: bool,
}

/// Documento TMP isométrico mantido aberto na sessão do editor.
pub struct LoadedTmp {
    pub id: u64,
    pub name: String,
    pub path: Option<PathBuf>,
    pub tmp: TmpFile,
}

/// Projeto de mod (`tibsun.mod.toml`) mantido aberto na sessão do editor.
pub struct LoadedModProject {
    pub project_dir: PathBuf,
    pub manifest: ModManifest,
    pub last_build: Option<ModBuildReport>,
    pub watch_enabled: bool,
    pub hot_sync_enabled: bool,
}

/// Estado compartilhado entre todos os comandos IPC do backend Tauri.
pub struct AppState {
    next_id: u64,
    pub mix_archives: HashMap<u64, LoadedMix>,
    pub shp_documents: HashMap<u64, LoadedShp>,
    pub palettes: HashMap<u64, LoadedPalette>,
    pub ini_documents: HashMap<u64, LoadedIni>,
    pub vxl_documents: HashMap<u64, LoadedVxl>,
    pub tmp_documents: HashMap<u64, LoadedTmp>,
    pub game_vfs: Option<GameVfs>,
    pub game_dir: Option<PathBuf>,
    pub active_project: Option<LoadedModProject>,
    pub project_watcher: Option<ModWatcherHandle>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

impl AppState {
    /// Inicializa o estado carregando automaticamente as paletas `.pal` embutidas em `assets/palettes`
    /// ou aplicando a paleta padrão sintética (ID 1) como fallback caso nenhuma `.pal` seja encontrada.
    pub fn new() -> Self {
        let bundled_dir = find_bundled_palettes_dir();
        Self::new_with_palettes_dir(bundled_dir.as_deref())
    }

    /// Inicializa o estado carregando paletas `.pal` de `palettes_dir` quando fornecido e válido,
    /// recorrendo à paleta sintética padrão caso nenhuma paleta real seja carregada.
    pub(crate) fn new_with_palettes_dir(palettes_dir: Option<&Path>) -> Self {
        let mut state = Self {
            next_id: 1,
            mix_archives: HashMap::new(),
            shp_documents: HashMap::new(),
            palettes: HashMap::new(),
            ini_documents: HashMap::new(),
            vxl_documents: HashMap::new(),
            tmp_documents: HashMap::new(),
            game_vfs: None,
            game_dir: None,
            active_project: None,
            project_watcher: None,
        };

        let loaded_palettes = palettes_dir
            .map(load_palettes_from_dir)
            .unwrap_or_default();

        if loaded_palettes.is_empty() {
            let default_palette_id = state.allocate_id();
            state.palettes.insert(
                default_palette_id,
                LoadedPalette {
                    id: default_palette_id,
                    name: "Default TS (Sintética)".to_string(),
                    palette: build_default_ts_palette(),
                },
            );
        } else {
            for (name, palette) in loaded_palettes {
                let palette_id = state.allocate_id();
                state.palettes.insert(
                    palette_id,
                    LoadedPalette {
                        id: palette_id,
                        name,
                        palette,
                    },
                );
            }
        }

        state
    }

    /// Gera um novo identificador sequencial único para MIX, SHP ou Paleta.
    pub fn allocate_id(&mut self) -> u64 {
        let allocated = self.next_id;
        self.next_id += 1;
        allocated
    }
}

/// Localiza a pasta de paletas `.pal` embutidas no repositório ou no bundle do executável.
fn find_bundled_palettes_dir() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("assets").join("palettes"));
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.join("assets").join("palettes"));
        }
    }

    if let Ok(exe_path) = std::env::current_exe()
        && let Some(exe_dir) = exe_path.parent() {
            candidates.push(exe_dir.join("assets").join("palettes"));
            candidates.push(exe_dir.join("resources").join("palettes"));
        }

    candidates.into_iter().find(|candidate| candidate.is_dir())
}

/// Carrega todas as paletas `.pal` válidas de um diretório, ordenando `unittem.pal` primeiro
/// (case-insensitive) seguido das demais em ordem alfabética.
fn load_palettes_from_dir(dir: &Path) -> Vec<(String, Palette)> {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return Vec::new();
    };

    let mut loaded: Vec<(String, Palette)> = Vec::new();
    for entry_result in read_dir {
        let Ok(dir_entry) = entry_result else {
            continue;
        };
        let path = dir_entry.path();
        if !path.is_file() {
            continue;
        }
        let is_pal = path
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("pal"));
        if !is_pal {
            continue;
        }
        let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
            continue;
        };
        if let Ok(palette) = Palette::from_file(&path) {
            loaded.push((name.to_string(), palette));
        }
    }

    loaded.sort_by(|left, right| {
        let left_is_unittem = left.0.eq_ignore_ascii_case("unittem.pal");
        let right_is_unittem = right.0.eq_ignore_ascii_case("unittem.pal");
        right_is_unittem
            .cmp(&left_is_unittem)
            .then_with(|| {
                left.0
                    .to_ascii_lowercase()
                    .cmp(&right.0.to_ascii_lowercase())
            })
            .then_with(|| left.0.cmp(&right.0))
    });

    loaded
}

/// Constrói uma paleta sintética utilizável no boot antes de o usuário carregar um `.pal` do jogo.
/// Preserva índice `0` (transparência), índice `1` (sombra), escala de cinza (`2..=15`),
/// faixa de remap de facção (`16..=31`, dourado GDI) e um cubo cromático + tons militares em `32..=255`.
pub fn build_default_ts_palette() -> Palette {
    let mut colors = [Rgb::default(); 256];

    // Índice 0: transparência; índice 1: sombra escura.
    colors[0] = Rgb::new(0, 0, 0);
    colors[1] = Rgb::new(8, 8, 10);

    // Índices 2..=15: escala de cinza neutra para contornos, aço e textos de cameo.
    for step in 0..14usize {
        let value = ((step + 1) * 255 / 14) as u8;
        colors[2 + step] = Rgb::new(value, value, value);
    }

    // Índices 16..=31: faixa remapeável padrão TS (gradiente dourado GDI decrescente).
    let base_gold = Rgb::new(244, 196, 48);
    for step in 0..16usize {
        let intensity = (16 - step) as f32 / 16.0;
        colors[TS_REMAP_START + step] = Rgb::new(
            (base_gold.r as f32 * intensity).round() as u8,
            (base_gold.g as f32 * intensity).round() as u8,
            (base_gold.b as f32 * intensity).round() as u8,
        );
    }

    // Índices 32..=247: cubo RGB 6×6×6 (216 cores) para boa cobertura de quantização PNG.
    let levels: [u8; 6] = [0, 51, 102, 153, 204, 255];
    let mut cursor = 32usize;
    for &red in &levels {
        for &green in &levels {
            for &blue in &levels {
                colors[cursor] = Rgb::new(red, green, blue);
                cursor += 1;
            }
        }
    }

    // Índices 248..=255: acentos característicos de Tiberian Sun (Tiberium verde/azul e fogo).
    let accents = [
        Rgb::new(56, 224, 96),
        Rgb::new(24, 168, 64),
        Rgb::new(48, 176, 255),
        Rgb::new(24, 96, 200),
        Rgb::new(255, 160, 32),
        Rgb::new(232, 64, 32),
        Rgb::new(144, 128, 96),
        Rgb::new(96, 84, 64),
    ];
    for (offset, color) in accents.iter().enumerate() {
        colors[248 + offset] = *color;
    }

    Palette { colors }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::{AppState, find_bundled_palettes_dir};

    /// Cria um diretório temporário isolado para testar carregamento e fallback de paletas.
    fn create_temp_test_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("relógio do sistema")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "tibsun_editor_state_{label}_{}_{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("criação de diretório temporário");
        dir
    }

    #[test]
    fn loads_bundled_palettes_with_unittem_first_when_present() {
        let Some(bundled_dir) = find_bundled_palettes_dir() else {
            return;
        };

        let state = AppState::new_with_palettes_dir(Some(&bundled_dir));
        assert!(
            !state.palettes.is_empty(),
            "esperava paletas carregadas de '{}'",
            bundled_dir.display()
        );

        let mut ordered: Vec<(u64, &str)> = state
            .palettes
            .values()
            .map(|loaded| (loaded.id, loaded.name.as_str()))
            .collect();
        ordered.sort_by_key(|(id, _)| *id);

        assert!(
            ordered[0].1.eq_ignore_ascii_case("unittem.pal"),
            "primeira paleta deve ser unittem.pal, encontrado '{}'",
            ordered[0].1
        );
        assert!(
            ordered
                .iter()
                .all(|(_, name)| *name != "Default TS (Sintética)"),
            "paleta sintética não deve ser inserida quando .pal reais existem"
        );

        let remaining_names: Vec<String> = ordered[1..]
            .iter()
            .map(|(_, name)| name.to_ascii_lowercase())
            .collect();
        let mut sorted_remaining = remaining_names.clone();
        sorted_remaining.sort();
        assert_eq!(remaining_names, sorted_remaining);
    }

    #[test]
    fn falls_back_to_synthetic_palette_when_dir_is_empty_or_missing() {
        let empty_dir = create_temp_test_dir("empty_palettes");
        let missing_dir = empty_dir.join("nao_existe");

        let from_empty = AppState::new_with_palettes_dir(Some(&empty_dir));
        assert_eq!(from_empty.palettes.len(), 1);
        assert_eq!(
            from_empty.palettes.get(&1).map(|p| p.name.as_str()),
            Some("Default TS (Sintética)")
        );

        let from_missing = AppState::new_with_palettes_dir(Some(&missing_dir));
        assert_eq!(from_missing.palettes.len(), 1);
        assert_eq!(
            from_missing.palettes.get(&1).map(|p| p.name.as_str()),
            Some("Default TS (Sintética)")
        );

        let from_none = AppState::new_with_palettes_dir(None);
        assert_eq!(from_none.palettes.len(), 1);
        assert_eq!(
            from_none.palettes.get(&1).map(|p| p.name.as_str()),
            Some("Default TS (Sintética)")
        );

        let _ = fs::remove_dir_all(&empty_dir);
    }
}
