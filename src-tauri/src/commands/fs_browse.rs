//! Comandos IPC Tauri para navegação de diretórios do sistema de arquivos local.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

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

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::{fs_delete_files, fs_list_directory};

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
}
