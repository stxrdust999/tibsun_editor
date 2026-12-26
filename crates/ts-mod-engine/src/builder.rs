//! Pipeline incremental de build de projetos de mod (compilação SHP, merge INI, validação VFS e empacotamento MIX).

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use ts_formats::ini::IniDocument;
use ts_formats::mix::MixBuilder;
use ts_formats::pal::Palette;
use ts_formats::shp::ShpFile;

use crate::ini_merge::{IniMergeSummary, merge_ini_delta};
use crate::manifest::{IniMergeMode, ModManifest, SpriteCompileRule};
use crate::validator::{IniDiagnostic, validate_ini_against_vfs};
use crate::vfs::GameVfs;

/// Nome do arquivo de cache incremental armazenado em `<build_dir>/cache.json`.
const CACHE_FILENAME: &str = "cache.json";

/// Relatório estruturado de execução de `build_mod_project`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModBuildReport {
    pub success: bool,
    pub duration_ms: u64,
    pub compiled_sprites: Vec<String>,
    pub skipped_sprites: Vec<String>,
    pub packed_files: Vec<String>,
    pub loose_files: Vec<String>,
    pub ini_merges: Vec<IniMergeSummary>,
    pub diagnostics: Vec<IniDiagnostic>,
    pub output_mix_path: Option<String>,
    pub stage_dir: String,
    pub built_at: String,
}

/// Entrada individual do cache incremental de sprites compilados.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct CachedSpriteEntry {
    digest: String,
    output_file: String,
}

/// Cache incremental persistido em `<build_dir>/cache.json`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct BuildCache {
    sprites: BTreeMap<String, CachedSpriteEntry>,
}

/// Executa o pipeline completo de build incremental de um projeto de mod.
///
/// Etapas:
/// 1. Carrega e valida `tibsun.mod.toml` e o `GameVfs` base (quando `game_dir` está configurado).
/// 2. Compila regras `[[sprites]]` alteradas (PNG único, spritesheet `columns x rows` ou pasta ordenada de PNGs) usando cache SHA-1.
/// 3. Coleta assets prontos de `paths.assets_dir` e combina com os `.shp` compilados.
/// 4. Processa `.ini` de `paths.ini_dir` em modo `merge` (lossless sobre o VFS) ou `override`.
/// 5. Grava o staging em `<build_dir>/stage/` (MIX empacotado + INIs soltos conforme configuração).
/// 6. Quando `validate_before_pack = true`, executa `validate_ini_against_vfs` sobre os INIs finais com o VFS atualizado.
pub fn build_mod_project(
    project_dir: &Path,
    game_dir_override: Option<&Path>,
    force_rebuild: bool,
) -> Result<ModBuildReport, String> {
    let started = Instant::now();
    let manifest = ModManifest::load(project_dir)?;
    let resolved_game_dir = manifest.resolve_game_dir(game_dir_override);

    let base_vfs = match resolved_game_dir.as_deref() {
        Some(game_dir) => Some(GameVfs::from_game_dir(game_dir, None)?),
        None => None,
    };

    let build_dir = manifest.build_path(project_dir);
    let compiled_sprites_dir = build_dir.join("compiled_sprites");
    let stage_dir = manifest.stage_path(project_dir);

    fs::create_dir_all(&compiled_sprites_dir).map_err(|error| {
        format!(
            "falha ao criar diretório de sprites compilados '{}': {error}",
            compiled_sprites_dir.display()
        )
    })?;

    if stage_dir.exists() {
        fs::remove_dir_all(&stage_dir).map_err(|error| {
            format!(
                "falha ao limpar diretório de stage '{}': {error}",
                stage_dir.display()
            )
        })?;
    }
    fs::create_dir_all(&stage_dir).map_err(|error| {
        format!(
            "falha ao criar diretório de stage '{}': {error}",
            stage_dir.display()
        )
    })?;

    let cache_path = build_dir.join(CACHE_FILENAME);
    let previous_cache = if force_rebuild {
        BuildCache::default()
    } else {
        load_build_cache(&cache_path)
    };
    let mut next_cache = BuildCache::default();

    // 1. Coleta assets prontos de assets_dir (chave case-insensitive preservando nome original).
    let mut staged_assets: BTreeMap<String, (String, Vec<u8>)> = BTreeMap::new();
    let assets_dir = manifest.assets_path(project_dir);
    if assets_dir.is_dir() {
        collect_assets_recursively(&assets_dir, &mut staged_assets)?;
    }

    // 2. Compila regras [[sprites]] com cache incremental SHA-1.
    let mut compiled_sprites: Vec<String> = Vec::new();
    let mut skipped_sprites: Vec<String> = Vec::new();

    for rule in &manifest.sprites {
        let (output_name, shp_bytes, was_compiled, cache_entry) = compile_sprite_rule(
            project_dir,
            &manifest,
            rule,
            base_vfs.as_ref(),
            &compiled_sprites_dir,
            &previous_cache,
            force_rebuild,
        )?;

        if was_compiled {
            compiled_sprites.push(output_name.clone());
        } else {
            skipped_sprites.push(output_name.clone());
        }

        next_cache
            .sprites
            .insert(output_name.to_ascii_lowercase(), cache_entry);
        staged_assets.insert(output_name.to_ascii_lowercase(), (output_name, shp_bytes));
    }

    save_build_cache(&cache_path, &next_cache)?;

    // 3. Processa arquivos .ini de ini_dir.
    let (processed_inis, ini_merges) =
        process_mod_inis(project_dir, &manifest, base_vfs.as_ref())?;

    // 4. Distribui INIs e assets entre arquivos soltos e MIX de saída no stage.
    let mut loose_files: Vec<String> = Vec::new();
    let mut packed_files: Vec<String> = Vec::new();

    if manifest.build.deploy_loose_ini {
        for (file_name, content) in &processed_inis {
            let dest = stage_dir.join(file_name);
            fs::write(&dest, content.as_bytes()).map_err(|error| {
                format!(
                    "falha ao gravar INI '{}' no stage: {error}",
                    dest.display()
                )
            })?;
            loose_files.push(file_name.clone());
        }
    } else {
        for (file_name, content) in &processed_inis {
            staged_assets.insert(
                file_name.to_ascii_lowercase(),
                (file_name.clone(), content.as_bytes().to_vec()),
            );
        }
    }

    let output_mix_path = if let Some(ref target_mix) = manifest.build.target_mix {
        if !staged_assets.is_empty() {
            let mut mix_builder = MixBuilder::new()
                .with_lmd(manifest.build.include_lmd)
                .with_checksum(manifest.build.checksum);

            for (original_name, bytes) in staged_assets.values() {
                mix_builder.add_file(original_name, bytes.clone());
                packed_files.push(original_name.clone());
            }

            let mix_bytes = mix_builder
                .to_bytes()
                .map_err(|error| format!("falha ao empacotar MIX '{target_mix}': {error}"))?;
            let mix_path = stage_dir.join(target_mix);
            fs::write(&mix_path, mix_bytes).map_err(|error| {
                format!(
                    "falha ao gravar MIX '{}': {error}",
                    mix_path.display()
                )
            })?;
            Some(mix_path.to_string_lossy().to_string())
        } else {
            None
        }
    } else {
        for (original_name, bytes) in staged_assets.values() {
            let dest = stage_dir.join(original_name);
            fs::write(&dest, bytes).map_err(|error| {
                format!(
                    "falha ao gravar asset solto '{}': {error}",
                    dest.display()
                )
            })?;
            loose_files.push(original_name.clone());
        }
        None
    };

    loose_files.sort();
    packed_files.sort();

    // 5. Valida INIs finais contra o VFS atualizado (jogo base + stage do mod).
    let diagnostics = if manifest.build.validate_before_pack && !processed_inis.is_empty() {
        let validation_vfs = build_validation_vfs(resolved_game_dir.as_deref(), &stage_dir)?;
        run_ini_validations(&processed_inis, Some(&validation_vfs))
    } else {
        Vec::new()
    };

    Ok(ModBuildReport {
        success: true,
        duration_ms: started.elapsed().as_millis() as u64,
        compiled_sprites,
        skipped_sprites,
        packed_files,
        loose_files,
        ini_merges,
        diagnostics,
        output_mix_path,
        stage_dir: stage_dir.to_string_lossy().to_string(),
        built_at: current_utc_iso8601(),
    })
}

/// Valida os arquivos INI de um projeto de mod contra o `GameVfs` (incluindo stage ou assets do mod).
pub fn validate_mod_project(
    project_dir: &Path,
    game_dir_override: Option<&Path>,
) -> Result<Vec<IniDiagnostic>, String> {
    let manifest = ModManifest::load(project_dir)?;
    let resolved_game_dir = manifest.resolve_game_dir(game_dir_override);
    let base_vfs = match resolved_game_dir.as_deref() {
        Some(game_dir) => Some(GameVfs::from_game_dir(game_dir, None)?),
        None => None,
    };

    let (processed_inis, _) = process_mod_inis(project_dir, &manifest, base_vfs.as_ref())?;
    if processed_inis.is_empty() {
        return Ok(Vec::new());
    }

    let stage_dir = manifest.stage_path(project_dir);
    let assets_dir = manifest.assets_path(project_dir);
    let mod_layer = if stage_dir.is_dir() {
        Some(stage_dir.as_path())
    } else if assets_dir.is_dir() {
        Some(assets_dir.as_path())
    } else {
        None
    };

    let validation_vfs = match (resolved_game_dir.as_deref(), mod_layer) {
        (Some(game_dir), layer) => Some(GameVfs::from_game_dir(game_dir, layer)?),
        (None, Some(layer)) => Some(GameVfs::from_game_dir(layer, None)?),
        (None, None) => None,
    };

    Ok(run_ini_validations(&processed_inis, validation_vfs.as_ref()))
}

/// Constrói o VFS de validação sobrepondo `stage_dir` ao `game_dir` (ou isoladamente se `game_dir` for `None`).
fn build_validation_vfs(game_dir: Option<&Path>, stage_dir: &Path) -> Result<GameVfs, String> {
    match game_dir {
        Some(dir) => GameVfs::from_game_dir(dir, Some(stage_dir)),
        None => GameVfs::from_game_dir(stage_dir, None),
    }
}

/// Executa `validate_ini_against_vfs` em todos os INIs processados resolvendo o `art.ini` companheiro.
fn run_ini_validations(
    processed_inis: &[(String, String)],
    vfs: Option<&GameVfs>,
) -> Vec<IniDiagnostic> {
    let companion_art_owned: Option<String> = processed_inis
        .iter()
        .find(|(name, _)| name.eq_ignore_ascii_case("art.ini"))
        .map(|(_, content)| content.clone())
        .or_else(|| {
            vfs.and_then(|active_vfs| active_vfs.read_asset("art.ini").ok())
                .map(|bytes| decode_ini_bytes(&bytes))
        });

    let mut diagnostics = Vec::new();
    for (file_name, content) in processed_inis {
        let companion = if file_name.eq_ignore_ascii_case("art.ini") {
            None
        } else {
            companion_art_owned.as_deref()
        };
        diagnostics.extend(validate_ini_against_vfs(file_name, content, vfs, companion));
    }
    diagnostics
}

type ProcessedIniFile = (String, String);
type ProcessedInisOutput = (Vec<ProcessedIniFile>, Vec<IniMergeSummary>);

/// Processa todos os arquivos `.ini` em `manifest.ini_path(project_dir)` aplicando `merge` ou `override`.
fn process_mod_inis(
    project_dir: &Path,
    manifest: &ModManifest,
    base_vfs: Option<&GameVfs>,
) -> Result<ProcessedInisOutput, String> {
    let ini_dir = manifest.ini_path(project_dir);
    if !ini_dir.is_dir() {
        return Ok((Vec::new(), Vec::new()));
    }

    let mut ini_files: Vec<(String, PathBuf)> = Vec::new();
    let entries = fs::read_dir(&ini_dir).map_err(|error| {
        format!(
            "falha ao ler diretório de INIs '{}': {error}",
            ini_dir.display()
        )
    })?;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.to_ascii_lowercase().ends_with(".ini") {
            ini_files.push((name, path));
        }
    }

    ini_files.sort_by(|left, right| {
        left.0
            .to_ascii_lowercase()
            .cmp(&right.0.to_ascii_lowercase())
    });

    let mut processed = Vec::with_capacity(ini_files.len());
    let mut summaries = Vec::with_capacity(ini_files.len());

    for (file_name, path) in ini_files {
        let raw_bytes = fs::read(&path).map_err(|error| {
            format!("falha ao ler INI '{}': {error}", path.display())
        })?;
        let delta_content = decode_ini_bytes(&raw_bytes);

        match manifest.build.ini_mode {
            IniMergeMode::Override => {
                let doc = IniDocument::parse(&delta_content);
                summaries.push(IniMergeSummary {
                    file_name: file_name.clone(),
                    mode: IniMergeMode::Override,
                    sections_added: doc.sections.len(),
                    sections_updated: 0,
                    keys_set: 0,
                    keys_removed: 0,
                    list_items_appended: 0,
                });
                processed.push((file_name, delta_content));
            }
            IniMergeMode::Merge => {
                if let Some(base_bytes) = base_vfs.and_then(|vfs| vfs.read_asset(&file_name).ok()) {
                    let base_content = decode_ini_bytes(&base_bytes);
                    let merged = merge_ini_delta(&base_content, &delta_content, &file_name);
                    summaries.push(merged.summary);
                    processed.push((file_name, merged.merged_content));
                } else {
                    // Fallback: sem INI base no VFS, usa o próprio delta integralmente.
                    let doc = IniDocument::parse(&delta_content);
                    summaries.push(IniMergeSummary {
                        file_name: file_name.clone(),
                        mode: IniMergeMode::Merge,
                        sections_added: doc.sections.len(),
                        sections_updated: 0,
                        keys_set: 0,
                        keys_removed: 0,
                        list_items_appended: 0,
                    });
                    processed.push((file_name, delta_content));
                }
            }
        }
    }

    Ok((processed, summaries))
}

/// Compila (ou reutiliza via cache SHA-1) uma regra `[[sprites]]` para bytes `.shp`.
#[allow(clippy::too_many_arguments)]
fn compile_sprite_rule(
    project_dir: &Path,
    manifest: &ModManifest,
    rule: &SpriteCompileRule,
    base_vfs: Option<&GameVfs>,
    compiled_sprites_dir: &Path,
    previous_cache: &BuildCache,
    force_rebuild: bool,
) -> Result<(String, Vec<u8>, bool, CachedSpriteEntry), String> {
    let source_path = project_dir.join(&rule.source);
    let output_name = sanitize_output_filename(&rule.output)?;
    let palette_name = rule
        .palette
        .as_deref()
        .unwrap_or(&manifest.build.default_palette);
    let palette_bytes = resolve_palette_bytes(project_dir, manifest, palette_name, base_vfs)?;
    let input_pngs = collect_sprite_input_pngs(&source_path)?;

    let digest = compute_sprite_digest(rule, &palette_bytes, &input_pngs)?;
    let cached_shp_path = compiled_sprites_dir.join(&output_name);
    let cache_key = output_name.to_ascii_lowercase();

    if !force_rebuild
        && let Some(entry) = previous_cache.sprites.get(&cache_key)
        && entry.digest == digest
        && cached_shp_path.is_file()
        && let Ok(cached_bytes) = fs::read(&cached_shp_path)
    {
        return Ok((output_name, cached_bytes, false, entry.clone()));
    }

    let palette = Palette::from_bytes(&palette_bytes)
        .map_err(|error| format!("paleta '{palette_name}' inválida: {error}"))?;
    let (frame_width, frame_height, rgba_frames) = decode_sprite_frames(&source_path, &input_pngs, rule)?;

    let shp_file = ShpFile::from_rgba_frames(
        frame_width,
        frame_height,
        &rgba_frames,
        &palette,
        rule.dither.to_dither_mode(),
    )
    .map_err(|error| format!("falha ao gerar SHP '{output_name}': {error}"))?;

    let shp_bytes = shp_file
        .to_bytes(rule.compression.to_shp_compression())
        .map_err(|error| format!("falha ao codificar SHP '{output_name}': {error}"))?;

    fs::write(&cached_shp_path, &shp_bytes).map_err(|error| {
        format!(
            "falha ao gravar SHP compilado '{}': {error}",
            cached_shp_path.display()
        )
    })?;

    let cache_entry = CachedSpriteEntry {
        digest,
        output_file: output_name.clone(),
    };
    Ok((output_name, shp_bytes, true, cache_entry))
}

/// Resolve os 768 bytes da paleta procurando no projeto, em `assets_dir` e no `GameVfs`.
fn resolve_palette_bytes(
    project_dir: &Path,
    manifest: &ModManifest,
    palette_name: &str,
    base_vfs: Option<&GameVfs>,
) -> Result<Vec<u8>, String> {
    let direct_path = project_dir.join(palette_name);
    if direct_path.is_file() {
        return fs::read(&direct_path).map_err(|error| {
            format!("falha ao ler paleta '{}': {error}", direct_path.display())
        });
    }

    let assets_dir = manifest.assets_path(project_dir);
    let in_assets = assets_dir.join(palette_name);
    if in_assets.is_file() {
        return fs::read(&in_assets).map_err(|error| {
            format!("falha ao ler paleta '{}': {error}", in_assets.display())
        });
    }

    // Busca case-insensitive dentro de assets_dir.
    if assets_dir.is_dir()
        && let Ok(entries) = fs::read_dir(&assets_dir)
    {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file()
                && entry
                    .file_name()
                    .to_string_lossy()
                    .eq_ignore_ascii_case(palette_name)
            {
                return fs::read(&path).map_err(|error| {
                    format!("falha ao ler paleta '{}': {error}", path.display())
                });
            }
        }
    }

    if let Some(vfs) = base_vfs
        && let Ok(bytes) = vfs.read_asset(palette_name)
    {
        return Ok(bytes);
    }

    Err(format!(
        "paleta '{palette_name}' não encontrada no projeto, em '{}' nem no VFS do jogo",
        assets_dir.display()
    ))
}

/// Coleta os arquivos PNG de entrada (arquivo único ou pasta ordenada alfabeticamente).
fn collect_sprite_input_pngs(source_path: &Path) -> Result<Vec<PathBuf>, String> {
    if source_path.is_file() {
        return Ok(vec![source_path.to_path_buf()]);
    }

    if source_path.is_dir() {
        let entries = fs::read_dir(source_path).map_err(|error| {
            format!(
                "falha ao ler pasta de sprites '{}': {error}",
                source_path.display()
            )
        })?;
        let mut pngs: Vec<PathBuf> = entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| {
                path.is_file()
                    && path
                        .extension()
                        .and_then(|ext| ext.to_str())
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
            })
            .collect();

        pngs.sort_by(|left, right| {
            let left_name = left
                .file_name()
                .map(|name| name.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            let right_name = right
                .file_name()
                .map(|name| name.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default();
            left_name.cmp(&right_name)
        });

        if pngs.is_empty() {
            return Err(format!(
                "nenhum arquivo .png encontrado na pasta '{}'",
                source_path.display()
            ));
        }
        return Ok(pngs);
    }

    Err(format!(
        "origem de sprite inexistente: '{}'",
        source_path.display()
    ))
}

/// Calcula o SHA-1 determinístico de uma regra `[[sprites]]` (opções + paleta + conteúdo dos PNGs).
fn compute_sprite_digest(
    rule: &SpriteCompileRule,
    palette_bytes: &[u8],
    input_pngs: &[PathBuf],
) -> Result<String, String> {
    let mut hasher = Sha1::new();
    hasher.update(rule.output.as_bytes());
    hasher.update([0u8]);
    hasher.update(format!("{:?}|{:?}|{}|{}", rule.compression, rule.dither, rule.columns, rule.rows).as_bytes());
    hasher.update([0u8]);
    hasher.update(palette_bytes);

    for png_path in input_pngs {
        let name = png_path
            .file_name()
            .map(|value| value.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        let bytes = fs::read(png_path).map_err(|error| {
            format!(
                "falha ao ler PNG '{}' para cálculo de cache: {error}",
                png_path.display()
            )
        })?;
        hasher.update(name.as_bytes());
        hasher.update((bytes.len() as u64).to_le_bytes());
        hasher.update(&bytes);
    }

    let digest_bytes = hasher.finalize();
    let mut hex = String::with_capacity(digest_bytes.len() * 2);
    for byte in digest_bytes {
        hex.push_str(&format!("{byte:02x}"));
    }
    Ok(hex)
}

/// Decodifica PNG único, spritesheet `columns x rows` ou pasta de PNGs em frames RGBA8888 uniformes.
fn decode_sprite_frames(
    source_path: &Path,
    input_pngs: &[PathBuf],
    rule: &SpriteCompileRule,
) -> Result<(u16, u16, Vec<Vec<u8>>), String> {
    if source_path.is_file() && (rule.columns > 1 || rule.rows > 1) {
        let image = image::open(source_path)
            .map_err(|error| {
                format!(
                    "falha ao abrir spritesheet '{}': {error}",
                    source_path.display()
                )
            })?
            .to_rgba8();
        let (sheet_width, sheet_height) = image.dimensions();

        if sheet_width == 0
            || sheet_height == 0
            || !sheet_width.is_multiple_of(rule.columns)
            || !sheet_height.is_multiple_of(rule.rows)
        {
            return Err(format!(
                "dimensões da spritesheet '{}' ({sheet_width}x{sheet_height}) não são divisíveis por {}x{}",
                source_path.display(),
                rule.columns,
                rule.rows
            ));
        }

        let cell_width = sheet_width / rule.columns;
        let cell_height = sheet_height / rule.rows;
        let frame_w = u16::try_from(cell_width)
            .map_err(|_| format!("largura de frame ({cell_width}) excede u16::MAX"))?;
        let frame_h = u16::try_from(cell_height)
            .map_err(|_| format!("altura de frame ({cell_height}) excede u16::MAX"))?;

        let raw_sheet = image.as_raw();
        let sheet_stride = (sheet_width as usize) * 4;
        let cell_row_bytes = (cell_width as usize) * 4;
        let mut frames = Vec::with_capacity((rule.columns * rule.rows) as usize);

        for row in 0..rule.rows {
            for col in 0..rule.columns {
                let mut frame_rgba = Vec::with_capacity(cell_row_bytes * (cell_height as usize));
                let start_y = (row * cell_height) as usize;
                let start_x_bytes = ((col * cell_width) as usize) * 4;

                for local_y in 0..(cell_height as usize) {
                    let row_offset = (start_y + local_y) * sheet_stride + start_x_bytes;
                    frame_rgba.extend_from_slice(&raw_sheet[row_offset..row_offset + cell_row_bytes]);
                }
                frames.push(frame_rgba);
            }
        }

        return Ok((frame_w, frame_h, frames));
    }

    let mut expected_dimensions: Option<(u32, u32)> = None;
    let mut frames = Vec::with_capacity(input_pngs.len());

    for png_path in input_pngs {
        let image = image::open(png_path)
            .map_err(|error| format!("falha ao abrir PNG '{}': {error}", png_path.display()))?
            .to_rgba8();
        let (width, height) = image.dimensions();
        if width == 0 || height == 0 {
            return Err(format!("PNG com dimensão zero: '{}'", png_path.display()));
        }

        if let Some((expected_w, expected_h)) = expected_dimensions {
            if width != expected_w || height != expected_h {
                return Err(format!(
                    "dimensão incompatível em '{}': esperado {expected_w}x{expected_h}, obtido {width}x{height}",
                    png_path.display()
                ));
            }
        } else {
            expected_dimensions = Some((width, height));
        }

        frames.push(image.into_raw());
    }

    let (width_u32, height_u32) = expected_dimensions
        .ok_or_else(|| "nenhum frame RGBA encontrado para compilação SHP".to_string())?;
    let frame_w = u16::try_from(width_u32)
        .map_err(|_| format!("largura de frame ({width_u32}) excede u16::MAX"))?;
    let frame_h = u16::try_from(height_u32)
        .map_err(|_| format!("altura de frame ({height_u32}) excede u16::MAX"))?;

    Ok((frame_w, frame_h, frames))
}

/// Coleta recursivamente todos os arquivos regulares de `dir` para empacotamento.
fn collect_assets_recursively(
    dir: &Path,
    output: &mut BTreeMap<String, (String, Vec<u8>)>,
) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|error| {
        format!("falha ao ler diretório de assets '{}': {error}", dir.display())
    })?;

    let mut paths: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
    paths.sort();

    for path in paths {
        if path.is_dir() {
            collect_assets_recursively(&path, output)?;
            continue;
        }
        if !path.is_file() {
            continue;
        }
        let Some(file_name) = path.file_name().map(|name| name.to_string_lossy().to_string()) else {
            continue;
        };
        if file_name.starts_with('.') {
            continue;
        }
        let bytes = fs::read(&path).map_err(|error| {
            format!("falha ao ler asset '{}': {error}", path.display())
        })?;
        output.insert(file_name.to_ascii_lowercase(), (file_name, bytes));
    }

    Ok(())
}

/// Extrai o nome base seguro de um caminho de saída de sprite.
fn sanitize_output_filename(raw_output: &str) -> Result<String, String> {
    let file_name = Path::new(raw_output.trim())
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .filter(|name| !name.is_empty())
        .ok_or_else(|| format!("nome de saída de sprite inválido: '{raw_output}'"))?;
    Ok(file_name)
}

/// Carrega o cache incremental de `<build_dir>/cache.json` (retorna cache vazio se ausente/corrompido).
fn load_build_cache(cache_path: &Path) -> BuildCache {
    fs::read_to_string(cache_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<BuildCache>(&raw).ok())
        .unwrap_or_default()
}

/// Persiste o cache incremental em `<build_dir>/cache.json`.
fn save_build_cache(cache_path: &Path, cache: &BuildCache) -> Result<(), String> {
    let serialized = serde_json::to_string_pretty(cache)
        .map_err(|error| format!("falha ao serializar cache de build: {error}"))?;
    fs::write(cache_path, serialized).map_err(|error| {
        format!(
            "falha ao gravar cache de build '{}': {error}",
            cache_path.display()
        )
    })
}

/// Decodifica bytes de INI Westwood (UTF-8 com fallback lossless para Latin-1/Windows-1252).
pub(crate) fn decode_ini_bytes(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(valid) => valid.to_string(),
        Err(_) => bytes.iter().map(|&byte| char::from(byte)).collect(),
    }
}

/// Formata o instante atual em UTC no padrão ISO-8601 (`YYYY-MM-DDTHH:MM:SSZ`) sem dependências externas.
pub(crate) fn current_utc_iso8601() -> String {
    let total_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);

    let days_since_epoch = (total_secs / 86_400) as i64;
    let secs_of_day = total_secs % 86_400;
    let hour = secs_of_day / 3_600;
    let minute = (secs_of_day % 3_600) / 60;
    let second = secs_of_day % 60;

    // Conversão civil a partir de dias desde 1970-01-01 (algoritmo de Howard Hinnant).
    let shifted = days_since_epoch + 719_468;
    let era = if shifted >= 0 {
        shifted / 146_097
    } else {
        (shifted - 146_096) / 146_097
    };
    let day_of_era = (shifted - era * 146_097) as u64;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let mut year = year_of_era as i64 + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let march_month = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * march_month + 2) / 5 + 1;
    let month = if march_month < 10 {
        march_month + 3
    } else {
        march_month - 9
    };
    if month <= 2 {
        year += 1;
    }

    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgba, RgbaImage};
    use std::io::Cursor;
    use ts_formats::mix::MixArchive;
    use ts_formats::pal::Rgb;

    use crate::manifest::{SpriteCompressionMode, SpriteDitherMode};

    fn create_temp_dir(prefix: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("relógio do sistema")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("ts_mod_builder_{prefix}_{unique}"));
        fs::create_dir_all(&dir).expect("criar tempdir");
        dir
    }

    fn write_sample_palette(path: &Path) {
        let mut palette = Palette::default();
        palette.colors[1] = Rgb::new(255, 0, 0);
        palette.colors[2] = Rgb::new(0, 255, 0);
        palette.colors[3] = Rgb::new(0, 0, 255);
        palette.to_file(path).expect("gravar paleta");
    }

    fn write_sample_png(path: &Path, width: u32, height: u32, color: [u8; 4]) {
        let image = RgbaImage::from_pixel(width, height, Rgba(color));
        image.save(path).expect("gravar PNG");
    }

    #[test]
    fn incremental_build_caches_sprites_invalidates_on_change_and_packs_mix() {
        let root = create_temp_dir("incremental");
        let game_dir = root.join("game");
        let project_dir = root.join("mod_proj");
        fs::create_dir_all(&game_dir).expect("criar game_dir");

        write_sample_palette(&game_dir.join("unittem.pal"));
        fs::write(
            game_dir.join("rules.ini"),
            "; Base Rules\r\n[BuildingTypes]\r\n0=GAPOWR\r\n",
        )
        .expect("gravar rules.ini base");
        fs::write(game_dir.join("art.ini"), "[GAPOWR]\r\nImage=GAPOWR\r\n")
            .expect("gravar art.ini base");

        let mut manifest = ModManifest::init_scaffold(
            &project_dir,
            "Cache Test Mod",
            Some(game_dir.to_string_lossy().to_string()),
            Some("expand02.mix".to_string()),
            IniMergeMode::Merge,
        )
        .expect("init scaffold");

        // Spritesheet 2x1 (8x4 -> 2 frames de 4x4).
        let raw_dir = project_dir.join("raw");
        fs::create_dir_all(&raw_dir).expect("criar raw/");
        let sheet_path = raw_dir.join("mybldg.png");
        write_sample_png(&sheet_path, 8, 4, [255, 0, 0, 255]);

        manifest.sprites.push(SpriteCompileRule {
            source: "raw/mybldg.png".to_string(),
            output: "mybldg.shp".to_string(),
            palette: None,
            compression: SpriteCompressionMode::Rle,
            dither: SpriteDitherMode::None,
            columns: 2,
            rows: 1,
        });
        manifest.save(&project_dir).expect("salvar manifesto");

        fs::write(
            project_dir.join("ini/rules.ini"),
            "[BuildingTypes]\r\n+=MYBLDG\r\n\r\n[MYBLDG]\r\nName=My Building\r\nImage=MYBLDG\r\n",
        )
        .expect("gravar delta rules.ini");
        fs::write(
            project_dir.join("ini/art.ini"),
            "[MYBLDG]\r\nImage=MYBLDG\r\nStart=0\r\nLength=2\r\n",
        )
        .expect("gravar delta art.ini");

        // 1º build: cache miss -> compila 1 sprite, empacota expand02.mix, 0 erros para MYBLDG.
        let report_1 = build_mod_project(&project_dir, None, false).expect("1º build");
        assert!(report_1.success);
        assert_eq!(report_1.compiled_sprites, vec!["mybldg.shp".to_string()]);
        assert!(report_1.skipped_sprites.is_empty());
        assert!(report_1.packed_files.contains(&"mybldg.shp".to_string()));
        assert!(report_1.loose_files.contains(&"rules.ini".to_string()));
        assert!(report_1.loose_files.contains(&"art.ini".to_string()));

        // Verifica que o MIX gerado contém mybldg.shp com 2 frames 4x4.
        let mix_path = PathBuf::from(report_1.output_mix_path.as_deref().expect("MIX gerado"));
        let mix_bytes = fs::read(&mix_path).expect("ler MIX");
        let mut archive = MixArchive::open(Cursor::new(mix_bytes)).expect("abrir MIX");
        let shp_bytes = archive
            .read_entry_by_name("mybldg.shp")
            .expect("mybldg.shp no MIX");
        let shp = ShpFile::from_bytes(&shp_bytes).expect("decodificar SHP");
        assert_eq!((shp.width, shp.height, shp.frames.len()), (4, 4, 2));

        // 2º build sem mudanças: cache hit -> 0 compilados, 1 pulado.
        let report_2 = build_mod_project(&project_dir, None, false).expect("2º build");
        assert!(report_2.compiled_sprites.is_empty());
        assert_eq!(report_2.skipped_sprites, vec!["mybldg.shp".to_string()]);

        // 3º build após modificar o PNG: invalida cache -> 1 compilado, 0 pulados.
        write_sample_png(&sheet_path, 8, 4, [0, 255, 0, 255]);
        let report_3 = build_mod_project(&project_dir, None, false).expect("3º build");
        assert_eq!(report_3.compiled_sprites, vec!["mybldg.shp".to_string()]);
        assert!(report_3.skipped_sprites.is_empty());

        // 4º build com force_rebuild = true -> recompila mesmo com cache válido.
        let report_4 = build_mod_project(&project_dir, None, true).expect("4º build force");
        assert_eq!(report_4.compiled_sprites, vec!["mybldg.shp".to_string()]);
        assert!(report_4.skipped_sprites.is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn validates_real_user_rules_and_art_ini_delta_merge_and_build_if_present() {
        let rules_src = Path::new(r"C:\Users\artpl\Downloads\Rules.ini");
        let art_src = Path::new(r"C:\Users\artpl\Downloads\Art.ini");
        if !rules_src.is_file() || !art_src.is_file() {
            return;
        }

        let root = create_temp_dir("real_ini_validation");
        let game_dir = root.join("game");
        let project_dir = root.join("mod_proj");
        fs::create_dir_all(&game_dir).expect("criar game_dir");

        // Copia somente-leitura dos INIs reais para o game_dir temporário (nunca altera os originais).
        fs::copy(rules_src, game_dir.join("Rules.ini")).expect("copiar Rules.ini");
        fs::copy(art_src, game_dir.join("Art.ini")).expect("copiar Art.ini");
        write_sample_palette(&game_dir.join("unittem.pal"));

        let mut manifest = ModManifest::init_scaffold(
            &project_dir,
            "Real INI Validation Mod",
            Some(game_dir.to_string_lossy().to_string()),
            Some("expand02.mix".to_string()),
            IniMergeMode::Merge,
        )
        .expect("init scaffold");

        // Cria um PNG para a nova construção GATESTOWER e adiciona como regra [[sprites]].
        let raw_dir = project_dir.join("raw");
        fs::create_dir_all(&raw_dir).expect("criar raw/");
        write_sample_png(&raw_dir.join("gatestwr.png"), 16, 16, [255, 0, 0, 255]);
        manifest.sprites.push(SpriteCompileRule {
            source: "raw/gatestwr.png".to_string(),
            output: "gatestwr.shp".to_string(),
            palette: None,
            compression: SpriteCompressionMode::Rle,
            dither: SpriteDitherMode::None,
            columns: 1,
            rows: 1,
        });
        manifest.save(&project_dir).expect("salvar manifesto");

        // Delta em Rules.ini: registra construção GATESTWR e veículo MYHOVERTANK.
        let rules_delta = concat!(
            "[BuildingTypes]\r\n",
            "+=GATESTWR ; Torre de Teste Fase 5\r\n",
            "\r\n",
            "[VehicleTypes]\r\n",
            "+=MYHOVERTANK ; Tanque Hover Fase 5\r\n",
            "\r\n",
            "[GATESTWR]\r\n",
            "Name=GDI Test Tower\r\n",
            "Image=GATESTWR\r\n",
            "Strength=1200\r\n",
            "Cost=800\r\n",
            "\r\n",
            "[MYHOVERTANK]\r\n",
            "Name=Hover Test Tank\r\n",
            "Image=MYHOVERTANK\r\n",
            "Strength=600\r\n",
            "Cost=950\r\n",
        );
        let art_delta = concat!(
            "[GATESTWR]\r\n",
            "Image=GATESTWR\r\n",
            "Start=0\r\n",
            "Length=1\r\n",
            "\r\n",
            "[MYHOVERTANK]\r\n",
            "Image=MYHOVERTANK\r\n",
            "Voxel=yes\r\n",
        );

        fs::write(project_dir.join("ini/Rules.ini"), rules_delta).expect("gravar delta Rules.ini");
        fs::write(project_dir.join("ini/Art.ini"), art_delta).expect("gravar delta Art.ini");

        let report = build_mod_project(&project_dir, None, false).expect("build com INIs reais");
        assert!(report.success);
        assert_eq!(report.compiled_sprites, vec!["gatestwr.shp".to_string()]);

        let rules_summary = report
            .ini_merges
            .iter()
            .find(|item| item.file_name.eq_ignore_ascii_case("rules.ini"))
            .expect("resumo de Rules.ini");
        assert_eq!(rules_summary.sections_added, 2);
        assert_eq!(rules_summary.sections_updated, 2);
        assert_eq!(rules_summary.list_items_appended, 2);

        // Verifica preservação de comentários originais e novos registros no Rules.ini final.
        let merged_rules = decode_ini_bytes(
            &fs::read(Path::new(&report.stage_dir).join("Rules.ini")).expect("ler Rules.ini final"),
        );
        let original_rules = decode_ini_bytes(&fs::read(rules_src).expect("ler Rules.ini original"));
        let original_first_line = original_rules.lines().next().unwrap_or_default();
        assert_eq!(merged_rules.lines().next().unwrap_or_default(), original_first_line);

        let parsed_rules = IniDocument::parse(&merged_rules);
        assert!(parsed_rules.has_section("GATESTWR"));
        assert!(parsed_rules.has_section("MYHOVERTANK"));
        assert!(
            parsed_rules
                .section_entries("BuildingTypes")
                .iter()
                .any(|(key, val, _)| key.parse::<u32>().is_ok() && *val == "GATESTWR")
        );
        assert!(
            parsed_rules
                .section_entries("VehicleTypes")
                .iter()
                .any(|(key, val, _)| key.parse::<u32>().is_ok() && *val == "MYHOVERTANK")
        );

        // Validador deve não reportar MISSING_IMAGE para GATESTWR (compilado no MIX) e deve detectar MISSING_VXL/HVA para MYHOVERTANK.
        assert!(!report.diagnostics.iter().any(|diag| diag.section == "GATESTWR"));
        assert!(report
            .diagnostics
            .iter()
            .any(|diag| diag.section == "MYHOVERTANK" && diag.code == "MISSING_VXL"));
        assert!(report
            .diagnostics
            .iter()
            .any(|diag| diag.section == "MYHOVERTANK" && diag.code == "MISSING_HVA"));

        let _ = fs::remove_dir_all(&root);
    }
}
