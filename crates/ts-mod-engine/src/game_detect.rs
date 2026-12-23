//! Auto-detecção de instalações de Command & Conquer: Tiberian Sun / Firestorm no sistema.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Metadados de uma instalação válida de Tiberian Sun / Firestorm encontrada no disco.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DetectedGameInstall {
    pub path: PathBuf,
    pub label: String,
    pub has_firestorm: bool,
    pub mix_count: usize,
}

/// Lista de caminhos padrão de instalação do Tiberian Sun no Windows.
const KNOWN_INSTALL_PATHS: &[(&str, &str)] = &[
    (r"C:\Westwood\SUN", "Westwood SUN"),
    (
        r"C:\Program Files (x86)\Steam\steamapps\common\Command & Conquer Tiberian Sun",
        "Steam - Tiberian Sun",
    ),
    (
        r"C:\Program Files (x86)\EA Games\Command & Conquer Tiberian Sun",
        "EA Games - Tiberian Sun",
    ),
    (
        r"C:\Program Files\EA Games\Command & Conquer Tiberian Sun",
        "EA Games - Tiberian Sun",
    ),
    (
        r"C:\Program Files (x86)\Origin Games\Command & Conquer The Ultimate Collection\Command and Conquer Tiberian Sun",
        "The Ultimate Collection - Tiberian Sun",
    ),
    (r"C:\Games\Tiberian Sun", "Games - Tiberian Sun"),
    (r"C:\Games\SUN", "Games - SUN"),
];

/// Escaneia diretórios conhecidos e entradas do Registro do Windows buscando instalações válidas do Tiberian Sun.
pub fn detect_tibsun_installations() -> Vec<DetectedGameInstall> {
    let mut candidates: Vec<(PathBuf, String)> = Vec::new();

    for (raw_path, label) in KNOWN_INSTALL_PATHS {
        candidates.push((PathBuf::from(raw_path), (*label).to_string()));
    }

    #[cfg(target_os = "windows")]
    {
        for registry_path in query_windows_registry_paths() {
            candidates.push((registry_path, "Windows Registry - Tiberian Sun".to_string()));
        }
    }

    let mut seen_normalized: HashSet<String> = HashSet::new();
    let mut detected = Vec::new();

    for (candidate_path, label) in candidates {
        let normalized_key = normalize_dedup_key(&candidate_path);
        if !seen_normalized.insert(normalized_key) {
            continue;
        }

        if let Some(install) = inspect_game_directory(&candidate_path, Some(&label)) {
            detected.push(install);
        }
    }

    detected
}

/// Inspeciona um diretório e retorna `Some(DetectedGameInstall)` se contiver `tibsun.mix`, `game.exe` ou `sun.exe`.
pub fn inspect_game_directory(path: &Path, label: Option<&str>) -> Option<DetectedGameInstall> {
    if !path.is_dir() {
        return None;
    }

    let entries = fs::read_dir(path).ok()?;
    let mut has_tibsun_marker = false;
    let mut has_firestorm = false;
    let mut mix_count = 0usize;

    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let lower_name = file_name.to_string_lossy().to_ascii_lowercase();

        if lower_name.ends_with(".mix") {
            mix_count += 1;
        }

        if lower_name == "tibsun.mix" || lower_name == "game.exe" || lower_name == "sun.exe" {
            has_tibsun_marker = true;
        }

        if lower_name == "firestrm.mix" || lower_name == "expand01.mix" {
            has_firestorm = true;
        }
    }

    if !has_tibsun_marker {
        return None;
    }

    let resolved_label = match label {
        Some(custom_label) => custom_label.to_string(),
        None => path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| "Tiberian Sun".to_string()),
    };

    Some(DetectedGameInstall {
        path: path.to_path_buf(),
        label: resolved_label,
        has_firestorm,
        mix_count,
    })
}

/// Normaliza o caminho para deduplicação case-insensitive sem exigir que o diretório exista.
fn normalize_dedup_key(path: &Path) -> String {
    let resolved = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    resolved
        .to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_ascii_lowercase()
}

/// Consulta chaves de registro do Tiberian Sun no Windows via `reg query`, ignorando falhas silenciosamente.
#[cfg(target_os = "windows")]
fn query_windows_registry_paths() -> Vec<PathBuf> {
    use std::process::Command;

    const REGISTRY_KEYS: &[&str] = &[
        r"HKLM\SOFTWARE\WOW6432Node\Westwood\Tiberian Sun",
        r"HKLM\SOFTWARE\Westwood\Tiberian Sun",
    ];

    let mut paths = Vec::new();

    for key in REGISTRY_KEYS {
        let output = match Command::new("reg")
            .args(["query", key, "/v", "InstallPath"])
            .output()
        {
            Ok(result) if result.status.success() => result,
            _ => continue,
        };

        let stdout = String::from_utf8_lossy(&output.stdout);
        for line in stdout.lines() {
            if let Some(parsed_path) = parse_reg_query_install_path(line) {
                paths.push(parsed_path);
            }
        }
    }

    paths
}

/// Extrai o diretório de instalação de uma linha retornada por `reg query ... /v InstallPath`.
#[cfg(any(target_os = "windows", test))]
fn parse_reg_query_install_path(line: &str) -> Option<PathBuf> {
    let trimmed = line.trim();
    if !trimmed.to_ascii_lowercase().starts_with("installpath") {
        return None;
    }

    // Formato típico: "InstallPath    REG_SZ    C:\Westwood\SUN\SUN.EXE"
    let marker = "REG_SZ";
    let marker_index = trimmed.find(marker)?;
    let raw_value = trimmed[marker_index + marker.len()..].trim();
    if raw_value.is_empty() {
        return None;
    }

    let candidate = PathBuf::from(raw_value.trim_matches('"'));
    let lower_value = raw_value.to_ascii_lowercase();
    if lower_value.ends_with(".exe") {
        candidate.parent().map(Path::to_path_buf)
    } else {
        Some(candidate)
    }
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
        let dir = std::env::temp_dir().join(format!("ts_mod_engine_{prefix}_{unique}"));
        fs::create_dir_all(&dir).expect("criar tempdir");
        dir
    }

    #[test]
    fn inspects_valid_and_invalid_game_directories() {
        let empty_dir = create_temp_dir("empty_install");
        assert!(inspect_game_directory(&empty_dir, None).is_none());
        let _ = fs::remove_dir_all(&empty_dir);

        let valid_dir = create_temp_dir("valid_install");
        fs::write(valid_dir.join("TIBSUN.MIX"), b"stub").expect("criar tibsun.mix");
        fs::write(valid_dir.join("firestrm.mix"), b"stub").expect("criar firestrm.mix");
        fs::write(valid_dir.join("expand01.mix"), b"stub").expect("criar expand01.mix");

        let detected =
            inspect_game_directory(&valid_dir, Some("Custom TS")).expect("diretório válido");
        assert_eq!(detected.path, valid_dir);
        assert_eq!(detected.label, "Custom TS");
        assert!(detected.has_firestorm);
        assert_eq!(detected.mix_count, 3);

        let _ = fs::remove_dir_all(&valid_dir);
    }

    #[test]
    fn parses_registry_install_path_stripping_executable() {
        let line = r"    InstallPath    REG_SZ    C:\Westwood\SUN\SUN.EXE";
        assert_eq!(
            parse_reg_query_install_path(line),
            Some(PathBuf::from(r"C:\Westwood\SUN"))
        );

        let dir_line = r"    InstallPath    REG_SZ    C:\Games\Tiberian Sun";
        assert_eq!(
            parse_reg_query_install_path(dir_line),
            Some(PathBuf::from(r"C:\Games\Tiberian Sun"))
        );
    }
}
