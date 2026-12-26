//! Manifesto `tibsun.mod.toml` e scaffold de projetos de mod para Tiberian Sun / Firestorm.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_formats::pal::DitherMode;
use ts_formats::shp::ShpCompression;

/// Nome padrão do arquivo de manifesto na raiz de um projeto de mod.
pub const MANIFEST_FILENAME: &str = "tibsun.mod.toml";

/// Estratégia de aplicação dos arquivos `.ini` do mod durante o build.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IniMergeMode {
    /// Aplica deltas lossless sobre os INIs base encontrados no `GameVfs`.
    #[default]
    Merge,
    /// Usa os INIs do diretório do mod integralmente sem mesclar com o jogo base.
    Override,
}

/// Modo de compressão utilizado ao compilar regras `[[sprites]]` para `.shp`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SpriteCompressionMode {
    /// Compressão RLE-Zero (código 3) recomendada para Tiberian Sun.
    #[default]
    Rle,
    /// Linhas prefixadas por comprimento `u16` (código 2).
    Scanline,
    /// Pixels crus sem compressão (código 0).
    Raw,
}

impl SpriteCompressionMode {
    /// Converte o modo do manifesto para `ShpCompression` do codec `ts-formats`.
    pub const fn to_shp_compression(self) -> ShpCompression {
        match self {
            Self::Rle => ShpCompression::RleZero,
            Self::Scanline => ShpCompression::ScanlineLength,
            Self::Raw => ShpCompression::Uncompressed,
        }
    }
}

/// Algoritmo de dithering aplicado durante a quantização de sprites PNG para paleta Westwood.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SpriteDitherMode {
    /// Cor mais próxima sem difusão de erro.
    #[default]
    None,
    /// Difusão de erro Floyd-Steinberg.
    Floyd,
}

impl SpriteDitherMode {
    /// Converte o modo do manifesto para `DitherMode` do quantizador `ts-formats`.
    pub const fn to_dither_mode(self) -> DitherMode {
        match self {
            Self::None => DitherMode::None,
            Self::Floyd => DitherMode::FloydSteinberg,
        }
    }
}

/// Regra declarativa `[[sprites]]` para compilar PNG(s) ou spritesheets em `.shp`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpriteCompileRule {
    /// Caminho relativo ao projeto de um PNG único, spritesheet ou pasta de PNGs.
    pub source: String,
    /// Nome do arquivo `.shp` de saída (ex.: `mybldg.shp`).
    pub output: String,
    /// Paleta `.pal` opcional (sobrescreve `build.default_palette`).
    #[serde(default)]
    pub palette: Option<String>,
    /// Compressão SHP aplicada aos frames compilados.
    #[serde(default)]
    pub compression: SpriteCompressionMode,
    /// Modo de dithering durante a quantização RGBA -> índice 8-bit.
    #[serde(default)]
    pub dither: SpriteDitherMode,
    /// Quantidade de colunas quando `source` é uma spritesheet (padrão `1`).
    #[serde(default = "default_grid_extent")]
    pub columns: u32,
    /// Quantidade de linhas quando `source` é uma spritesheet (padrão `1`).
    #[serde(default = "default_grid_extent")]
    pub rows: u32,
}

/// Metadados gerais do projeto na seção `[mod]` de `tibsun.mod.toml`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModMetadata {
    /// Nome legível do mod.
    pub name: String,
    /// Versão semântica do mod.
    #[serde(default = "default_version")]
    pub version: String,
    /// Autor ou equipe mantenedora.
    #[serde(default)]
    pub author: String,
    /// Descrição resumida do projeto.
    #[serde(default)]
    pub description: String,
    /// Diretório da instalação de Tiberian Sun / Firestorm associado ao projeto.
    #[serde(default)]
    pub game_dir: Option<String>,
}

/// Diretórios de trabalho configurados na seção `[paths]` de `tibsun.mod.toml`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ModPaths {
    /// Pasta de assets prontos (`.shp`, `.vxl`, `.hva`, `.pal`, `.tmp`, etc.).
    pub assets_dir: String,
    /// Pasta de arquivos `.ini` (deltas ou sobrescritas completas).
    pub ini_dir: String,
    /// Diretório de saída intermediária, cache incremental e staging de build.
    pub build_dir: String,
    /// Diretório de backups originais e histórico de sincronização com o jogo.
    pub backup_dir: String,
}

impl Default for ModPaths {
    fn default() -> Self {
        Self {
            assets_dir: "assets".to_string(),
            ini_dir: "ini".to_string(),
            build_dir: ".tibsun/build".to_string(),
            backup_dir: ".tibsun/backup".to_string(),
        }
    }
}

/// Opções do pipeline de compilação e empacotamento na seção `[build]`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ModBuildConfig {
    /// Nome do arquivo `.mix` gerado no stage (ex.: `expand02.mix`); `None` implanta tudo solto.
    pub target_mix: Option<String>,
    /// Modo de processamento dos arquivos `.ini` (`merge` ou `override`).
    pub ini_mode: IniMergeMode,
    /// Quando `true`, grava os `.ini` finais como arquivos soltos em vez de empacotá-los no MIX.
    pub deploy_loose_ini: bool,
    /// Inclui `local mix database.dat` dentro do MIX gerado.
    pub include_lmd: bool,
    /// Calcula e anexa checksum SHA-1 no MIX gerado.
    pub checksum: bool,
    /// Paleta padrão usada pelas regras `[[sprites]]` que não definem `palette`.
    pub default_palette: String,
    /// Executa validação cruzada de INI contra o VFS atualizado durante o build.
    pub validate_before_pack: bool,
}

impl Default for ModBuildConfig {
    fn default() -> Self {
        Self {
            target_mix: Some("expand02.mix".to_string()),
            ini_mode: IniMergeMode::Merge,
            deploy_loose_ini: true,
            include_lmd: true,
            checksum: false,
            default_palette: "unittem.pal".to_string(),
            validate_before_pack: true,
        }
    }
}

/// Manifesto completo de um projeto de mod (`tibsun.mod.toml`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModManifest {
    #[serde(rename = "mod")]
    pub mod_info: ModMetadata,
    #[serde(default)]
    pub paths: ModPaths,
    #[serde(default)]
    pub build: ModBuildConfig,
    #[serde(default)]
    pub sprites: Vec<SpriteCompileRule>,
}

impl ModManifest {
    /// Retorna o caminho completo de `tibsun.mod.toml` dentro de `project_dir`.
    pub fn manifest_path(project_dir: &Path) -> PathBuf {
        project_dir.join(MANIFEST_FILENAME)
    }

    /// Carrega e valida `tibsun.mod.toml` a partir de `project_dir`.
    pub fn load(project_dir: &Path) -> Result<Self, String> {
        let path = Self::manifest_path(project_dir);
        let raw = fs::read_to_string(&path).map_err(|error| {
            format!(
                "falha ao ler manifesto '{}': {error}",
                path.display()
            )
        })?;

        let manifest: Self = toml::from_str(&raw).map_err(|error| {
            format!(
                "falha ao interpretar manifesto '{}': {error}",
                path.display()
            )
        })?;

        manifest.validate()?;
        Ok(manifest)
    }

    /// Valida e grava `tibsun.mod.toml` em `project_dir`.
    pub fn save(&self, project_dir: &Path) -> Result<(), String> {
        self.validate()?;
        fs::create_dir_all(project_dir).map_err(|error| {
            format!(
                "falha ao criar diretório do projeto '{}': {error}",
                project_dir.display()
            )
        })?;

        let serialized = toml::to_string_pretty(self)
            .map_err(|error| format!("falha ao serializar manifesto TOML: {error}"))?;
        let path = Self::manifest_path(project_dir);
        fs::write(&path, serialized).map_err(|error| {
            format!(
                "falha ao gravar manifesto '{}': {error}",
                path.display()
            )
        })
    }

    /// Valida invariantes estruturais e de configuração do manifesto.
    pub fn validate(&self) -> Result<(), String> {
        if self.mod_info.name.trim().is_empty() {
            return Err("campo [mod].name não pode estar vazio".to_string());
        }
        if self.mod_info.version.trim().is_empty() {
            return Err("campo [mod].version não pode estar vazio".to_string());
        }
        if self.paths.assets_dir.trim().is_empty() {
            return Err("campo [paths].assets_dir não pode estar vazio".to_string());
        }
        if self.paths.ini_dir.trim().is_empty() {
            return Err("campo [paths].ini_dir não pode estar vazio".to_string());
        }
        if self.paths.build_dir.trim().is_empty() {
            return Err("campo [paths].build_dir não pode estar vazio".to_string());
        }
        if self.paths.backup_dir.trim().is_empty() {
            return Err("campo [paths].backup_dir não pode estar vazio".to_string());
        }
        if let Some(ref target_mix) = self.build.target_mix {
            let trimmed = target_mix.trim();
            if trimmed.is_empty() || !trimmed.to_ascii_lowercase().ends_with(".mix") {
                return Err(format!(
                    "campo [build].target_mix inválido ('{target_mix}'): deve terminar com '.mix'"
                ));
            }
        }
        if self.build.default_palette.trim().is_empty() {
            return Err("campo [build].default_palette não pode estar vazio".to_string());
        }

        for (index, sprite) in self.sprites.iter().enumerate() {
            if sprite.source.trim().is_empty() {
                return Err(format!(
                    "regra [[sprites]][{index}].source não pode estar vazia"
                ));
            }
            if sprite.output.trim().is_empty() {
                return Err(format!(
                    "regra [[sprites]][{index}].output não pode estar vazia"
                ));
            }
            if sprite.columns == 0 || sprite.rows == 0 {
                return Err(format!(
                    "regra [[sprites]][{index}] exige columns >= 1 e rows >= 1"
                ));
            }
        }

        Ok(())
    }

    /// Inicializa um novo projeto de mod criando `tibsun.mod.toml`, `assets/`, `ini/` e `.gitignore`.
    pub fn init_scaffold(
        project_dir: &Path,
        name: &str,
        game_dir: Option<String>,
        target_mix: Option<String>,
        ini_mode: IniMergeMode,
    ) -> Result<Self, String> {
        let manifest_path = Self::manifest_path(project_dir);
        if manifest_path.exists() {
            return Err(format!(
                "manifesto já existe em '{}'",
                manifest_path.display()
            ));
        }

        let manifest = Self {
            mod_info: ModMetadata {
                name: name.trim().to_string(),
                version: default_version(),
                author: String::new(),
                description: String::new(),
                game_dir: game_dir.filter(|value| !value.trim().is_empty()),
            },
            paths: ModPaths::default(),
            build: ModBuildConfig {
                target_mix: target_mix.or_else(|| Some("expand02.mix".to_string())),
                ini_mode,
                ..ModBuildConfig::default()
            },
            sprites: Vec::new(),
        };

        manifest.validate()?;

        fs::create_dir_all(manifest.assets_path(project_dir)).map_err(|error| {
            format!(
                "falha ao criar diretório de assets '{}': {error}",
                manifest.assets_path(project_dir).display()
            )
        })?;
        fs::create_dir_all(manifest.ini_path(project_dir)).map_err(|error| {
            format!(
                "falha ao criar diretório de INIs '{}': {error}",
                manifest.ini_path(project_dir).display()
            )
        })?;

        manifest.save(project_dir)?;
        ensure_gitignore_ignores_tibsun(project_dir)?;

        Ok(manifest)
    }

    /// Resolve o diretório de assets do projeto.
    pub fn assets_path(&self, project_dir: &Path) -> PathBuf {
        project_dir.join(&self.paths.assets_dir)
    }

    /// Resolve o diretório de arquivos INI do projeto.
    pub fn ini_path(&self, project_dir: &Path) -> PathBuf {
        project_dir.join(&self.paths.ini_dir)
    }

    /// Resolve o diretório de build (cache e artefatos intermediários) do projeto.
    pub fn build_path(&self, project_dir: &Path) -> PathBuf {
        project_dir.join(&self.paths.build_dir)
    }

    /// Resolve o diretório de staging onde o build final grava MIX e INIs prontos para deploy.
    pub fn stage_path(&self, project_dir: &Path) -> PathBuf {
        self.build_path(project_dir).join("stage")
    }

    /// Resolve o diretório de backups e estado de sincronização.
    pub fn backup_path(&self, project_dir: &Path) -> PathBuf {
        project_dir.join(&self.paths.backup_dir)
    }

    /// Resolve o `game_dir` efetivo priorizando `game_dir_override` sobre `[mod].game_dir`.
    pub fn resolve_game_dir(&self, game_dir_override: Option<&Path>) -> Option<PathBuf> {
        if let Some(override_dir) = game_dir_override {
            return Some(override_dir.to_path_buf());
        }
        self.mod_info
            .game_dir
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    }
}

/// Garante que `.gitignore` na raiz do projeto ignore `.tibsun/`.
fn ensure_gitignore_ignores_tibsun(project_dir: &Path) -> Result<(), String> {
    let gitignore_path = project_dir.join(".gitignore");
    if gitignore_path.is_file() {
        let existing = fs::read_to_string(&gitignore_path).map_err(|error| {
            format!(
                "falha ao ler '{}': {error}",
                gitignore_path.display()
            )
        })?;
        let already_ignored = existing
            .lines()
            .any(|line| line.trim() == ".tibsun/" || line.trim() == ".tibsun");
        if already_ignored {
            return Ok(());
        }
        let mut updated = existing;
        if !updated.ends_with('\n') && !updated.is_empty() {
            updated.push('\n');
        }
        updated.push_str(".tibsun/\n");
        fs::write(&gitignore_path, updated).map_err(|error| {
            format!(
                "falha ao atualizar '{}': {error}",
                gitignore_path.display()
            )
        })
    } else {
        fs::write(&gitignore_path, ".tibsun/\n").map_err(|error| {
            format!(
                "falha ao criar '{}': {error}",
                gitignore_path.display()
            )
        })
    }
}

const fn default_grid_extent() -> u32 {
    1
}

fn default_version() -> String {
    "0.1.0".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn create_temp_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("relógio do sistema")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("ts_mod_manifest_{prefix}_{unique}"));
        fs::create_dir_all(&dir).expect("criar tempdir");
        dir
    }

    #[test]
    fn init_scaffold_creates_manifest_folders_and_gitignore() {
        let root = create_temp_dir("scaffold");
        let manifest = ModManifest::init_scaffold(
            &root,
            "Operation Dawn",
            Some("C:\\Games\\TibSun".to_string()),
            Some("expand03.mix".to_string()),
            IniMergeMode::Merge,
        )
        .expect("scaffold deve funcionar");

        assert!(root.join(MANIFEST_FILENAME).is_file());
        assert!(root.join("assets").is_dir());
        assert!(root.join("ini").is_dir());
        assert_eq!(
            fs::read_to_string(root.join(".gitignore")).expect("ler .gitignore"),
            ".tibsun/\n"
        );

        let reloaded = ModManifest::load(&root).expect("recarregar manifesto");
        assert_eq!(reloaded, manifest);
        assert_eq!(reloaded.mod_info.name, "Operation Dawn");
        assert_eq!(reloaded.build.target_mix.as_deref(), Some("expand03.mix"));
        assert_eq!(reloaded.build.ini_mode, IniMergeMode::Merge);
        assert!(reloaded.build.deploy_loose_ini);
        assert!(reloaded.build.include_lmd);
        assert!(!reloaded.build.checksum);
        assert_eq!(reloaded.build.default_palette, "unittem.pal");
        assert!(reloaded.build.validate_before_pack);

        // Chamar novamente deve recusar sobrescrever manifesto existente.
        assert!(
            ModManifest::init_scaffold(&root, "Dup", None, None, IniMergeMode::Merge).is_err()
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn parses_toml_with_sprites_and_validates_constraints() {
        let toml_text = r#"
[mod]
name = "Firestorm Redux"
version = "1.2.0"
author = "Stardust"

[[sprites]]
source = "raw/bldg.png"
output = "mybldg.shp"
compression = "scanline"
dither = "floyd"
columns = 4
rows = 2
"#;

        let manifest: ModManifest = toml::from_str(toml_text).expect("parse TOML válido");
        manifest.validate().expect("manifesto válido");
        assert_eq!(manifest.paths.assets_dir, "assets");
        assert_eq!(manifest.build.ini_mode, IniMergeMode::Merge);
        assert_eq!(manifest.sprites.len(), 1);
        assert_eq!(manifest.sprites[0].compression, SpriteCompressionMode::Scanline);
        assert_eq!(manifest.sprites[0].dither, SpriteDitherMode::Floyd);
        assert_eq!(manifest.sprites[0].columns, 4);
        assert_eq!(manifest.sprites[0].rows, 2);

        // Rejeita target_mix sem extensão .mix e sprite com columns=0.
        let mut bad_mix = manifest.clone();
        bad_mix.build.target_mix = Some("expand02.dat".to_string());
        assert!(bad_mix.validate().is_err());

        let mut bad_sprite = manifest;
        bad_sprite.sprites[0].columns = 0;
        assert!(bad_sprite.validate().is_err());
    }
}
