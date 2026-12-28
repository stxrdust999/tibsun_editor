//! Comandos IPC Tauri para navegação de diretórios do sistema de arquivos local.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::State;

use crate::commands::lock_state;
use crate::commands::mix::ReplaceMixEntrySourceDto;
use crate::state::AppState;

/// Metadados de um arquivo ou subdiretório retornado na listagem de uma pasta local.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsEntryDto {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub kind: String,
}

/// Resultado da listagem de um diretório do sistema de arquivos.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryListingDto {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<FsEntryDto>,
}

/// Infere o tipo lógico de um arquivo local a partir das extensões de Tiberian Sun.
fn infer_fs_entry_kind(path: &Path, is_dir: bool) -> String {
    if is_dir {
        return "dir".to_string();
    }

    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase);

    match extension.as_deref() {
        Some("shp") => "shp",
        Some("pal") => "pal",
        Some("ini") => "ini",
        Some("mix") => "mix",
        Some("vxl") => "vxl",
        Some("hva") => "hva",
        Some("tmp" | "tem" | "sno" | "urb") => "tmp",
        _ => "other",
    }
    .to_string()
}

/// Lista subdiretórios e arquivos de uma pasta local, ordenando pastas primeiro e depois arquivos A–Z.
#[tauri::command]
pub fn fs_list_directory(path: String) -> Result<DirectoryListingDto, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("caminho de diretório não informado".to_string());
    }

    let target_path = PathBuf::from(trimmed);
    if !target_path.exists() {
        return Err(format!("diretório '{trimmed}' não encontrado"));
    }
    if !target_path.is_dir() {
        return Err(format!("o caminho '{trimmed}' não é um diretório"));
    }

    let read_dir = fs::read_dir(&target_path)
        .map_err(|error| format!("falha ao ler diretório '{trimmed}': {error}"))?;

    let mut entries = Vec::new();
    for entry_result in read_dir {
        let dir_entry = match entry_result {
            Ok(entry) => entry,
            Err(_) => continue,
        };

        let entry_path = dir_entry.path();
        let name = dir_entry.file_name().to_string_lossy().into_owned();
        let (is_dir, size) = match dir_entry.metadata() {
            Ok(metadata) => {
                let dir_flag = metadata.is_dir();
                let file_size = if dir_flag { 0 } else { metadata.len() };
                (dir_flag, file_size)
            }
            Err(_) => (entry_path.is_dir(), 0),
        };
        let kind = infer_fs_entry_kind(&entry_path, is_dir);

        entries.push(FsEntryDto {
            name,
            path: entry_path.to_string_lossy().into_owned(),
            is_dir,
            size,
            kind,
        });
    }

    entries.sort_by(|left, right| {
        right
            .is_dir
            .cmp(&left.is_dir)
            .then_with(|| {
                left.name
                    .to_ascii_lowercase()
                    .cmp(&right.name.to_ascii_lowercase())
            })
            .then_with(|| left.name.cmp(&right.name))
    });

    let parent_path = target_path.parent().and_then(|parent| {
        if parent.as_os_str().is_empty() {
            None
        } else {
            Some(parent.to_string_lossy().into_owned())
        }
    });

    Ok(DirectoryListingDto {
        current_path: target_path.to_string_lossy().into_owned(),
        parent_path,
        entries,
    })
}

/// Remove em lote arquivos regulares do sistema de arquivos local, rejeitando diretórios ou caminhos inválidos.
#[tauri::command]
pub fn fs_delete_files(paths: Vec<String>) -> Result<usize, String> {
    let mut validated_paths: Vec<PathBuf> = Vec::with_capacity(paths.len());

    // Valida todos os caminhos antes de iniciar a remoção para evitar exclusão parcial.
    for raw_path in &paths {
        let trimmed = raw_path.trim();
        if trimmed.is_empty() {
            return Err("caminho de arquivo não informado".to_string());
        }
        let target = PathBuf::from(trimmed);
        if !target.exists() {
            return Err(format!("arquivo '{trimmed}' não encontrado"));
        }
        if !target.is_file() {
            return Err(format!(
                "o caminho '{trimmed}' não é um arquivo regular e não pode ser excluído"
            ));
        }
        validated_paths.push(target);
    }

    let mut deleted_count = 0usize;
    for target in validated_paths {
        fs::remove_file(&target).map_err(|error| {
            format!("falha ao excluir arquivo '{}': {error}", target.display())
        })?;
        deleted_count += 1;
    }

    Ok(deleted_count)
}

/// Verifica se dois caminhos apontam para o mesmo arquivo físico no sistema de arquivos.
fn paths_refer_to_same_file(first: &Path, second: &Path) -> bool {
    if let (Ok(first_canonical), Ok(second_canonical)) =
        (fs::canonicalize(first), fs::canonicalize(second))
    {
        return first_canonical == second_canonical;
    }

    if first == second {
        return true;
    }

    #[cfg(windows)]
    {
        if let (Some(first_parent), Some(second_parent), Some(first_name), Some(second_name)) = (
            first.parent(),
            second.parent(),
            first.file_name().and_then(|value| value.to_str()),
            second.file_name().and_then(|value| value.to_str()),
        )
            && let (Ok(first_parent_canonical), Ok(second_parent_canonical)) =
                (fs::canonicalize(first_parent), fs::canonicalize(second_parent))
            {
                return first_parent_canonical == second_parent_canonical
                    && first_name.eq_ignore_ascii_case(second_name);
            }
    }

    false
}

/// Gera um caminho único para cópia no diretório informado usando sufixos incrementais (`- copia`, `- copia (2)`, ...).
fn generate_unique_copy_path(target_dir: &Path, original_name: &str) -> PathBuf {
    let name_path = Path::new(original_name);
    let stem = name_path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or(original_name);
    let extension = name_path
        .extension()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty());

    let mut counter = 1usize;
    loop {
        let candidate_name = match (counter, extension) {
            (1, Some(ext)) => format!("{stem} - copia.{ext}"),
            (1, None) => format!("{stem} - copia"),
            (index, Some(ext)) => format!("{stem} - copia ({index}).{ext}"),
            (index, None) => format!("{stem} - copia ({index})"),
        };
        let candidate_path = target_dir.join(candidate_name);
        if !candidate_path.exists() {
            return candidate_path;
        }
        counter += 1;
    }
}

/// Valida um nome simples de arquivo ou diretório sem separadores de caminho nem caracteres proibidos.
fn validate_entry_name(raw_name: &str) -> Result<String, String> {
    let trimmed = raw_name.trim();
    if trimmed.is_empty() {
        return Err("novo nome não informado".to_string());
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains("..") {
        return Err("o novo nome não pode conter '..'".to_string());
    }
    if trimmed.contains('/') || trimmed.contains('\\') {
        return Err("o novo nome não pode conter separadores de caminho ('/' ou '\\')".to_string());
    }
    if trimmed.ends_with('.') {
        return Err("o novo nome não pode terminar com ponto".to_string());
    }

    let has_invalid_char = trimmed.chars().any(|character| {
        character.is_control()
            || matches!(character, '<' | '>' | ':' | '"' | '|' | '?' | '*')
    });
    if has_invalid_char {
        return Err("o novo nome contém caracteres inválidos".to_string());
    }

    Ok(trimmed.to_string())
}

/// Copia em lote arquivos regulares para `dest_dir`, gerando sufixo único caso o destino seja o próprio arquivo de origem.
#[tauri::command]
pub fn fs_copy_files(source_paths: Vec<String>, dest_dir: String) -> Result<usize, String> {
    let trimmed_dest = dest_dir.trim();
    if trimmed_dest.is_empty() {
        return Err("diretório de destino não informado".to_string());
    }
    let destination_directory = PathBuf::from(trimmed_dest);
    if !destination_directory.exists() {
        return Err(format!("diretório de destino '{trimmed_dest}' não encontrado"));
    }
    if !destination_directory.is_dir() {
        return Err(format!(
            "o caminho de destino '{trimmed_dest}' não é um diretório"
        ));
    }

    // Valida todos os arquivos de origem antes de iniciar qualquer cópia para evitar estado parcial.
    let mut validated_sources: Vec<(PathBuf, String)> = Vec::with_capacity(source_paths.len());
    for raw_path in &source_paths {
        let trimmed = raw_path.trim();
        if trimmed.is_empty() {
            return Err("caminho de arquivo de origem não informado".to_string());
        }
        let source_path = PathBuf::from(trimmed);
        if !source_path.exists() {
            return Err(format!("arquivo de origem '{trimmed}' não encontrado"));
        }
        if !source_path.is_file() {
            return Err(format!(
                "o caminho '{trimmed}' não é um arquivo regular e não pode ser copiado"
            ));
        }
        let filename = source_path
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or_else(|| format!("nome de arquivo inválido em '{trimmed}'"))?
            .to_string();
        validated_sources.push((source_path, filename));
    }

    let mut copied_count = 0usize;
    for (source_path, filename) in validated_sources {
        let initial_destination = destination_directory.join(&filename);
        let final_destination = if paths_refer_to_same_file(&source_path, &initial_destination) {
            generate_unique_copy_path(&destination_directory, &filename)
        } else {
            initial_destination
        };

        fs::copy(&source_path, &final_destination).map_err(|error| {
            format!(
                "falha ao copiar '{}' para '{}': {error}",
                source_path.display(),
                final_destination.display()
            )
        })?;
        copied_count += 1;
    }

    Ok(copied_count)
}

/// Renomeia um arquivo ou subdiretório no mesmo diretório pai e retorna o novo caminho completo.
#[tauri::command]
pub fn fs_rename_entry(path: String, new_name: String) -> Result<String, String> {
    let trimmed_path = path.trim();
    if trimmed_path.is_empty() {
        return Err("caminho da entrada não informado".to_string());
    }
    let source_path = PathBuf::from(trimmed_path);
    if !source_path.exists() {
        return Err(format!("entrada '{trimmed_path}' não encontrada"));
    }

    let validated_name = validate_entry_name(&new_name)?;
    let parent_directory = source_path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .ok_or_else(|| format!("não foi possível determinar o diretório pai de '{trimmed_path}'"))?;
    let target_path = parent_directory.join(&validated_name);

    if source_path == target_path {
        return Ok(target_path.to_string_lossy().into_owned());
    }

    let is_case_only_rename = source_path
        .file_name()
        .and_then(|value| value.to_str())
        .is_some_and(|current_name| current_name.eq_ignore_ascii_case(&validated_name));

    if target_path.exists() && !is_case_only_rename {
        return Err(format!(
            "já existe uma entrada chamada '{validated_name}' no diretório"
        ));
    }

    fs::rename(&source_path, &target_path).map_err(|error| {
        format!(
            "falha ao renomear '{}' para '{}': {error}",
            source_path.display(),
            target_path.display()
        )
    })?;

    Ok(target_path.to_string_lossy().into_owned())
}

/// Duplica em lote arquivos regulares na mesma pasta com sufixos incrementais (`- copia`, `- copia (2)`, ...).
#[tauri::command]
pub fn fs_duplicate_files(paths: Vec<String>) -> Result<Vec<String>, String> {
    // Valida todos os caminhos antes de iniciar qualquer cópia para evitar duplicação parcial.
    let mut validated_files: Vec<(PathBuf, PathBuf, String)> = Vec::with_capacity(paths.len());
    for raw_path in &paths {
        let trimmed = raw_path.trim();
        if trimmed.is_empty() {
            return Err("caminho de arquivo não informado".to_string());
        }
        let source_path = PathBuf::from(trimmed);
        if !source_path.exists() {
            return Err(format!("arquivo '{trimmed}' não encontrado"));
        }
        if !source_path.is_file() {
            return Err(format!(
                "o caminho '{trimmed}' não é um arquivo regular e não pode ser duplicado"
            ));
        }
        let parent_directory = source_path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
            .ok_or_else(|| format!("não foi possível determinar o diretório pai de '{trimmed}'"))?
            .to_path_buf();
        let filename = source_path
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or_else(|| format!("nome de arquivo inválido em '{trimmed}'"))?
            .to_string();
        validated_files.push((source_path, parent_directory, filename));
    }

    let mut created_paths: Vec<String> = Vec::with_capacity(validated_files.len());
    for (source_path, parent_directory, filename) in validated_files {
        let duplicate_path = generate_unique_copy_path(&parent_directory, &filename);
        fs::copy(&source_path, &duplicate_path).map_err(|error| {
            format!(
                "falha ao duplicar '{}' para '{}': {error}",
                source_path.display(),
                duplicate_path.display()
            )
        })?;
        created_paths.push(duplicate_path.to_string_lossy().into_owned());
    }

    Ok(created_paths)
}

/// Gera um caminho temporário único no mesmo diretório de `target_path` para gravação atômica.
fn build_temp_replace_path(target_path: &Path) -> PathBuf {
    let parent_dir = target_path.parent().unwrap_or_else(|| Path::new("."));
    let base_name = target_path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("file");
    let pid = std::process::id();
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);

    let mut attempt = 0usize;
    loop {
        let candidate = parent_dir.join(format!(
            ".{base_name}.tibsun_replace_{pid}_{nanos}_{attempt}.tmp"
        ));
        if !candidate.exists() {
            return candidate;
        }
        attempt += 1;
    }
}

/// Substitui atomicamente apenas os bytes de `target_path` a partir de um arquivo ou entrada MIX, preservando caminho e nome.
fn replace_file_content_in_state(
    app_state: &mut AppState,
    target_path: &str,
    source: ReplaceMixEntrySourceDto,
) -> Result<String, String> {
    let trimmed_target = target_path.trim();
    if trimmed_target.is_empty() {
        return Err("caminho do arquivo alvo não informado".to_string());
    }
    let target = PathBuf::from(trimmed_target);
    if !target.exists() {
        return Err(format!("arquivo alvo '{trimmed_target}' não encontrado"));
    }
    if !target.is_file() {
        return Err(format!(
            "o caminho '{trimmed_target}' não é um arquivo regular e não pode ter seu conteúdo substituído"
        ));
    }

    let replacement_bytes = match source {
        ReplaceMixEntrySourceDto::File { path } => {
            let trimmed_source = path.trim();
            if trimmed_source.is_empty() {
                return Err("caminho do arquivo de origem não informado".to_string());
            }
            let source_path = PathBuf::from(trimmed_source);
            if !source_path.exists() {
                return Err(format!("arquivo de origem '{trimmed_source}' não encontrado"));
            }
            if !source_path.is_file() {
                return Err(format!(
                    "o caminho de origem '{trimmed_source}' não é um arquivo regular"
                ));
            }
            if paths_refer_to_same_file(&source_path, &target) {
                return Err(
                    "não é possível substituir o conteúdo de um arquivo usando ele mesmo como origem"
                        .to_string(),
                );
            }
            fs::read(&source_path).map_err(|error| {
                format!(
                    "falha ao ler arquivo de origem '{}': {error}",
                    source_path.display()
                )
            })?
        }
        ReplaceMixEntrySourceDto::MixEntry {
            source_mix_id,
            source_entry_id,
        } => {
            let loaded = app_state
                .mix_archives
                .get_mut(&source_mix_id)
                .ok_or_else(|| format!("arquivo MIX {source_mix_id} não encontrado na sessão"))?;
            loaded
                .archive
                .read_entry_by_id(source_entry_id)
                .map_err(|error| {
                    format!(
                        "falha ao ler entrada de origem 0x{source_entry_id:08X} no MIX {source_mix_id}: {error}"
                    )
                })?
        }
    };

    let temp_path = build_temp_replace_path(&target);
    {
        let mut temp_file = File::create(&temp_path).map_err(|error| {
            format!(
                "falha ao criar arquivo temporário '{}': {error}",
                temp_path.display()
            )
        })?;
        if let Err(error) = temp_file.write_all(&replacement_bytes) {
            drop(temp_file);
            let _ = fs::remove_file(&temp_path);
            return Err(format!(
                "falha ao gravar arquivo temporário '{}': {error}",
                temp_path.display()
            ));
        }
        if let Err(error) = temp_file.sync_all() {
            drop(temp_file);
            let _ = fs::remove_file(&temp_path);
            return Err(format!(
                "falha ao sincronizar arquivo temporário '{}': {error}",
                temp_path.display()
            ));
        }
    }

    let replace_result = fs::rename(&temp_path, &target).or_else(|_| {
        if target.exists() {
            fs::remove_file(&target)?;
        }
        fs::rename(&temp_path, &target)
    });

    if let Err(error) = replace_result {
        let _ = fs::remove_file(&temp_path);
        return Err(format!(
            "falha ao substituir conteúdo de '{}': {error}",
            target.display()
        ));
    }

    Ok(target.to_string_lossy().into_owned())
}

/// Substitui atomicamente o conteúdo binário de um arquivo local preservando seu nome e caminho originais.
#[tauri::command]
pub fn fs_replace_file_content(
    target_path: String,
    source: ReplaceMixEntrySourceDto,
    state: State<'_, Mutex<AppState>>,
) -> Result<String, String> {
    let mut app_state = lock_state(&state)?;
    replace_file_content_in_state(&mut app_state, &target_path, source)
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::{
        fs_copy_files, fs_delete_files, fs_duplicate_files, fs_list_directory, fs_rename_entry,
        replace_file_content_in_state,
    };
    use crate::commands::mix::ReplaceMixEntrySourceDto;
    use crate::state::AppState;

    /// Cria um diretório temporário isolado para o teste unitário.
    fn create_temp_test_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("relógio do sistema")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "tibsun_editor_fs_browse_{label}_{}_{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("criação de diretório temporário");
        dir
    }

    #[test]
    fn lists_directories_first_sorted_case_insensitive_with_ts_kinds() {
        let root = create_temp_test_dir("listing");
        fs::create_dir(root.join("ZetaDir")).expect("subpasta ZetaDir");
        fs::create_dir(root.join("alphaDir")).expect("subpasta alphaDir");

        fs::write(root.join("Unit.SHP"), b"shp").expect("arquivo shp");
        fs::write(root.join("unittem.pal"), b"pal").expect("arquivo pal");
        fs::write(root.join("Rules.ini"), b"ini").expect("arquivo ini");
        fs::write(root.join("expand02.mix"), b"mix").expect("arquivo mix");
        fs::write(root.join("tank.vxl"), b"vxl").expect("arquivo vxl");
        fs::write(root.join("tank.hva"), b"hva").expect("arquivo hva");
        fs::write(root.join("tile.tem"), b"tem").expect("arquivo tem");
        fs::write(root.join("snow.sno"), b"sno").expect("arquivo sno");
        fs::write(root.join("urban.urb"), b"urb").expect("arquivo urb");
        fs::write(root.join("ground.tmp"), b"tmp").expect("arquivo tmp");
        fs::write(root.join("readme.txt"), b"txt").expect("arquivo txt");

        let listing = fs_list_directory(root.to_string_lossy().into_owned())
            .expect("listagem do diretório temporário deve funcionar");

        assert_eq!(listing.current_path, root.to_string_lossy());
        assert!(listing.parent_path.is_some());

        let names_and_kinds: Vec<(&str, bool, &str)> = listing
            .entries
            .iter()
            .map(|entry| (entry.name.as_str(), entry.is_dir, entry.kind.as_str()))
            .collect();

        assert_eq!(
            names_and_kinds,
            vec![
                ("alphaDir", true, "dir"),
                ("ZetaDir", true, "dir"),
                ("expand02.mix", false, "mix"),
                ("ground.tmp", false, "tmp"),
                ("readme.txt", false, "other"),
                ("Rules.ini", false, "ini"),
                ("snow.sno", false, "tmp"),
                ("tank.hva", false, "hva"),
                ("tank.vxl", false, "vxl"),
                ("tile.tem", false, "tmp"),
                ("Unit.SHP", false, "shp"),
                ("unittem.pal", false, "pal"),
                ("urban.urb", false, "tmp"),
            ]
        );

        let shp_entry = listing
            .entries
            .iter()
            .find(|entry| entry.name == "Unit.SHP")
            .expect("entrada Unit.SHP");
        assert_eq!(shp_entry.size, 3);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_missing_or_file_paths() {
        let root = create_temp_test_dir("errors");
        let file_path = root.join("single.ini");
        fs::write(&file_path, b"[General]\n").expect("arquivo de teste");

        assert!(fs_list_directory(file_path.to_string_lossy().into_owned()).is_err());
        assert!(
            fs_list_directory(root.join("nao_existe").to_string_lossy().into_owned()).is_err()
        );
        assert!(fs_list_directory("   ".to_string()).is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn deletes_batch_of_regular_files_and_returns_count() {
        let root = create_temp_test_dir("delete_batch");
        let file_a = root.join("unit_a.shp");
        let file_b = root.join("unit_b.pal");
        let file_keep = root.join("keep.ini");
        fs::write(&file_a, b"a").expect("arquivo a");
        fs::write(&file_b, b"b").expect("arquivo b");
        fs::write(&file_keep, b"keep").expect("arquivo keep");

        let deleted = fs_delete_files(vec![
            file_a.to_string_lossy().into_owned(),
            file_b.to_string_lossy().into_owned(),
        ])
        .expect("exclusão em lote de arquivos regulares deve funcionar");

        assert_eq!(deleted, 2);
        assert!(!file_a.exists());
        assert!(!file_b.exists());
        assert!(file_keep.exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn delete_files_rejects_directories_and_missing_paths_without_partial_delete() {
        let root = create_temp_test_dir("delete_errors");
        let regular_file = root.join("rules.ini");
        let sub_dir = root.join("SubPasta");
        fs::write(&regular_file, b"[General]\n").expect("arquivo regular");
        fs::create_dir(&sub_dir).expect("subdiretório");

        let dir_result = fs_delete_files(vec![
            regular_file.to_string_lossy().into_owned(),
            sub_dir.to_string_lossy().into_owned(),
        ]);
        assert!(dir_result.is_err());
        assert!(regular_file.exists());
        assert!(sub_dir.exists());

        let missing_result = fs_delete_files(vec![
            root.join("nao_existe.shp").to_string_lossy().into_owned(),
        ]);
        assert!(missing_result.is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn copy_files_copies_to_other_dir_and_generates_unique_suffix_on_same_dir() {
        let root = create_temp_test_dir("copy_files");
        let target_dir = root.join("destino");
        fs::create_dir(&target_dir).expect("criação diretório destino");

        let source_shp = root.join("unit.shp");
        let source_no_ext = root.join("manifest");
        fs::write(&source_shp, b"SHP_BYTES").expect("arquivo shp");
        fs::write(&source_no_ext, b"MANIFEST_DATA").expect("arquivo sem extensão");

        let copied_other = fs_copy_files(
            vec![
                source_shp.to_string_lossy().into_owned(),
                source_no_ext.to_string_lossy().into_owned(),
            ],
            target_dir.to_string_lossy().into_owned(),
        )
        .expect("cópia para outro diretório deve funcionar");
        assert_eq!(copied_other, 2);
        assert_eq!(
            fs::read(target_dir.join("unit.shp")).expect("leitura destino shp"),
            b"SHP_BYTES"
        );
        assert_eq!(
            fs::read(target_dir.join("manifest")).expect("leitura destino manifest"),
            b"MANIFEST_DATA"
        );

        // Cópia para o mesmo diretório deve gerar sufixos incrementais sem truncar o original.
        let copied_same_first = fs_copy_files(
            vec![source_shp.to_string_lossy().into_owned()],
            root.to_string_lossy().into_owned(),
        )
        .expect("primeira cópia no mesmo diretório");
        assert_eq!(copied_same_first, 1);
        assert_eq!(fs::read(&source_shp).expect("original intacto"), b"SHP_BYTES");
        assert_eq!(
            fs::read(root.join("unit - copia.shp")).expect("primeira cópia criada"),
            b"SHP_BYTES"
        );

        let copied_same_second = fs_copy_files(
            vec![source_shp.to_string_lossy().into_owned()],
            root.to_string_lossy().into_owned(),
        )
        .expect("segunda cópia no mesmo diretório");
        assert_eq!(copied_same_second, 1);
        assert_eq!(
            fs::read(root.join("unit - copia (2).shp")).expect("segunda cópia criada"),
            b"SHP_BYTES"
        );

        // Falha na validação de um item impede cópia parcial dos demais.
        let partial_dir = root.join("sem_parcial");
        fs::create_dir(&partial_dir).expect("criação diretório sem_parcial");
        let invalid_result = fs_copy_files(
            vec![
                source_shp.to_string_lossy().into_owned(),
                target_dir.to_string_lossy().into_owned(),
            ],
            partial_dir.to_string_lossy().into_owned(),
        );
        assert!(invalid_result.is_err());
        assert!(!partial_dir.join("unit.shp").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rename_entry_renames_file_and_directory_and_rejects_invalid_or_conflicting_names() {
        let root = create_temp_test_dir("rename_entry");
        let file_a = root.join("rules.ini");
        let file_b = root.join("art.ini");
        let sub_dir = root.join("OldFolder");
        fs::write(&file_a, b"[General]\n").expect("arquivo rules.ini");
        fs::write(&file_b, b"[Art]\n").expect("arquivo art.ini");
        fs::create_dir(&sub_dir).expect("subpasta");

        let renamed_file_str = fs_rename_entry(
            file_a.to_string_lossy().into_owned(),
            "rules_custom.ini".to_string(),
        )
        .expect("renomeação de arquivo deve funcionar");
        let renamed_file = PathBuf::from(&renamed_file_str);
        assert_eq!(renamed_file, root.join("rules_custom.ini"));
        assert!(!file_a.exists());
        assert_eq!(
            fs::read(&renamed_file).expect("conteúdo preservado"),
            b"[General]\n"
        );

        // Mudança apenas de capitalização deve ser permitida mesmo em FS case-insensitive.
        let recased_str = fs_rename_entry(
            renamed_file.to_string_lossy().into_owned(),
            "RULES_CUSTOM.INI".to_string(),
        )
        .expect("mudança apenas de capitalização deve funcionar");
        assert_eq!(PathBuf::from(&recased_str), root.join("RULES_CUSTOM.INI"));

        // Renomeação de diretório.
        let renamed_dir_str = fs_rename_entry(
            sub_dir.to_string_lossy().into_owned(),
            "NewFolder".to_string(),
        )
        .expect("renomeação de diretório deve funcionar");
        assert!(PathBuf::from(&renamed_dir_str).is_dir());
        assert!(!sub_dir.exists());

        // Rejeições: nome vazio, separadores, `..`, caractere inválido e conflito.
        assert!(fs_rename_entry(recased_str.clone(), "   ".to_string()).is_err());
        assert!(fs_rename_entry(recased_str.clone(), "sub/name.ini".to_string()).is_err());
        assert!(fs_rename_entry(recased_str.clone(), "sub\\name.ini".to_string()).is_err());
        assert!(fs_rename_entry(recased_str.clone(), "..\\escape.ini".to_string()).is_err());
        assert!(fs_rename_entry(recased_str.clone(), "bad*name.ini".to_string()).is_err());
        assert!(fs_rename_entry(recased_str, "art.ini".to_string()).is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn duplicate_files_creates_incremental_copy_suffixes_and_preserves_originals() {
        let root = create_temp_test_dir("duplicate_files");
        let file_shp = root.join("gactwr.shp");
        let file_plain = root.join("notes");
        fs::write(&file_shp, b"TOWER_SHP").expect("arquivo shp");
        fs::write(&file_plain, b"NOTES_TXT").expect("arquivo sem extensão");

        let first_batch = fs_duplicate_files(vec![
            file_shp.to_string_lossy().into_owned(),
            file_plain.to_string_lossy().into_owned(),
        ])
        .expect("primeira duplicação em lote deve funcionar");
        assert_eq!(first_batch.len(), 2);
        assert_eq!(PathBuf::from(&first_batch[0]), root.join("gactwr - copia.shp"));
        assert_eq!(PathBuf::from(&first_batch[1]), root.join("notes - copia"));
        assert_eq!(fs::read(&first_batch[0]).expect("leitura cópia 1"), b"TOWER_SHP");
        assert_eq!(fs::read(&first_batch[1]).expect("leitura cópia plain"), b"NOTES_TXT");

        let second_batch = fs_duplicate_files(vec![file_shp.to_string_lossy().into_owned()])
            .expect("segunda duplicação deve incrementar sufixo");
        assert_eq!(
            PathBuf::from(&second_batch[0]),
            root.join("gactwr - copia (2).shp")
        );

        let third_batch = fs_duplicate_files(vec![file_shp.to_string_lossy().into_owned()])
            .expect("terceira duplicação deve incrementar sufixo");
        assert_eq!(
            PathBuf::from(&third_batch[0]),
            root.join("gactwr - copia (3).shp")
        );
        assert_eq!(fs::read(&file_shp).expect("original intacto"), b"TOWER_SHP");

        // Rejeita diretório sem criar cópias parciais.
        let sub_dir = root.join("pasta");
        fs::create_dir(&sub_dir).expect("criação subpasta");
        let invalid_result = fs_duplicate_files(vec![
            file_plain.to_string_lossy().into_owned(),
            sub_dir.to_string_lossy().into_owned(),
        ]);
        assert!(invalid_result.is_err());
        assert!(!root.join("notes - copia (2)").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn replace_file_content_overwrites_target_bytes_from_file_preserving_name() {
        let root = create_temp_test_dir("replace_file_ok");
        let target_file = root.join("gactwr.shp");
        let source_file = root.join("new_tower.shp");
        fs::write(&target_file, b"OLD_TOWER_BYTES").expect("arquivo alvo");
        fs::write(&source_file, b"NEW_TOWER_BYTES_12345").expect("arquivo fonte");

        let mut app_state = AppState::new();
        let target_str = target_file.to_string_lossy().into_owned();
        let replaced_path = replace_file_content_in_state(
            &mut app_state,
            &target_str,
            ReplaceMixEntrySourceDto::File {
                path: source_file.to_string_lossy().into_owned(),
            },
        )
        .expect("substituição de conteúdo File -> File deve funcionar");

        assert_eq!(replaced_path, target_str);
        assert_eq!(
            fs::read(&target_file).expect("leitura do alvo atualizado"),
            b"NEW_TOWER_BYTES_12345"
        );
        assert_eq!(
            fs::read(&source_file).expect("arquivo fonte deve permanecer intacto"),
            b"NEW_TOWER_BYTES_12345"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn replace_file_content_rejects_directory_missing_target_and_same_file() {
        let root = create_temp_test_dir("replace_file_errors");
        let regular_file = root.join("rules.ini");
        let other_file = root.join("art.ini");
        let sub_dir = root.join("SubDir");
        fs::write(&regular_file, b"[General]\n").expect("arquivo regular");
        fs::write(&other_file, b"[Art]\n").expect("outro arquivo");
        fs::create_dir(&sub_dir).expect("subdiretório");

        let mut app_state = AppState::new();

        // Rejeita diretório como destino.
        let dir_target_result = replace_file_content_in_state(
            &mut app_state,
            &sub_dir.to_string_lossy(),
            ReplaceMixEntrySourceDto::File {
                path: other_file.to_string_lossy().into_owned(),
            },
        );
        assert!(dir_target_result.is_err());

        // Rejeita alvo inexistente.
        let missing_target_result = replace_file_content_in_state(
            &mut app_state,
            &root.join("missing.ini").to_string_lossy(),
            ReplaceMixEntrySourceDto::File {
                path: other_file.to_string_lossy().into_owned(),
            },
        );
        assert!(missing_target_result.is_err());

        // Rejeita substituição usando o mesmo arquivo como origem e destino.
        let same_file_result = replace_file_content_in_state(
            &mut app_state,
            &regular_file.to_string_lossy(),
            ReplaceMixEntrySourceDto::File {
                path: regular_file.to_string_lossy().into_owned(),
            },
        );
        assert!(same_file_result.is_err());
        assert_eq!(
            fs::read(&regular_file).expect("conteúdo original preservado"),
            b"[General]\n"
        );

        // Rejeita diretório como origem.
        let dir_source_result = replace_file_content_in_state(
            &mut app_state,
            &regular_file.to_string_lossy(),
            ReplaceMixEntrySourceDto::File {
                path: sub_dir.to_string_lossy().into_owned(),
            },
        );
        assert!(dir_source_result.is_err());

        let _ = fs::remove_dir_all(&root);
    }
}
