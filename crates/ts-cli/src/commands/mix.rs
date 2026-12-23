use std::fs::{self, File};
use std::io::{BufReader, BufWriter};
use std::path::{Path, PathBuf};

use ts_formats::mix::{MixArchive, MixBuilder};

use crate::error::{CliError, CliResult};

const LMD_FILENAME: &str = "local mix database.dat";

/// Lists archive metadata and all entries stored in a MIX file.
pub fn run_list(file_path: &Path) -> CliResult<()> {
    let file = File::open(file_path)?;
    let archive = MixArchive::open(BufReader::new(file))?;
    let entries = archive.entries();

    println!("Archive: {}", file_path.display());
    println!("Encrypted: {}", archive.is_encrypted());
    println!("Checksum: {}", archive.has_checksum());
    println!("Entries: {}", entries.len());
    println!();
    println!("{:<12} {:<36} {:>12}", "ID", "Name", "Size");
    println!("{}", "-".repeat(62));

    for entry in entries {
        let display_name = entry.name.as_deref().unwrap_or("<unknown>");
        println!(
            "0x{:08X}   {:<36} {:>12}",
            entry.id, display_name, entry.size
        );
    }

    Ok(())
}

/// Extracts entries from a MIX archive into `output_dir`, optionally filtered by substring.
pub fn run_extract(
    file_path: &Path,
    output_dir: &Path,
    filter: Option<&str>,
) -> CliResult<()> {
    let file = File::open(file_path)?;
    let mut archive = MixArchive::open(BufReader::new(file))?;

    fs::create_dir_all(output_dir)?;

    /* Collects matching entry metadata upfront so the archive can be borrowed mutably during reads. */
    let matching_entries: Vec<(u32, Option<String>)> = archive
        .entries()
        .iter()
        .filter(|entry| matches_filter(entry.id, entry.name.as_deref(), filter))
        .map(|entry| (entry.id, entry.name.clone()))
        .collect();

    let mut extracted_count: usize = 0;

    for (entry_id, entry_name) in &matching_entries {
        let payload = archive.read_entry_by_id(*entry_id)?;
        let output_filename = resolve_output_filename(*entry_id, entry_name.as_deref());
        let destination_path = output_dir.join(output_filename);
        fs::write(&destination_path, payload)?;
        extracted_count += 1;
    }

    println!(
        "Extracted {} of {} entries to {}",
        extracted_count,
        archive.entries().len(),
        output_dir.display()
    );

    Ok(())
}

/// Packs all regular files from `input_dir` into a new MIX archive.
pub fn run_pack(
    input_dir: &Path,
    output_path: &Path,
    no_lmd: bool,
    checksum: bool,
) -> CliResult<()> {
    if !input_dir.is_dir() {
        return Err(CliError::InvalidArgument(format!(
            "input path is not a directory: {}",
            input_dir.display()
        )));
    }

    let mut input_files: Vec<(String, PathBuf)> = Vec::new();
    for dir_entry_result in fs::read_dir(input_dir)? {
        let dir_entry = dir_entry_result?;
        let entry_path = dir_entry.path();
        if !entry_path.is_file() {
            continue;
        }

        let file_name = dir_entry.file_name().to_string_lossy().into_owned();

        /* Skips pre-existing LMD files when auto-generation is active to prevent duplicate IDs. */
        if !no_lmd && file_name.eq_ignore_ascii_case(LMD_FILENAME) {
            continue;
        }

        input_files.push((file_name, entry_path));
    }

    input_files.sort_by(|left, right| left.0.cmp(&right.0));

    let mut builder = MixBuilder::new()
        .with_lmd(!no_lmd)
        .with_checksum(checksum);

    for (file_name, entry_path) in &input_files {
        let file_bytes = fs::read(entry_path)?;
        builder.add_file(file_name.clone(), file_bytes);
    }

    if let Some(parent_dir) = output_path.parent() {
        if !parent_dir.as_os_str().is_empty() {
            fs::create_dir_all(parent_dir)?;
        }
    }

    let output_file = File::create(output_path)?;
    let mut writer = BufWriter::new(output_file);
    builder.write_to(&mut writer)?;

    println!(
        "Packed {} files into {} (lmd={}, checksum={})",
        input_files.len(),
        output_path.display(),
        !no_lmd,
        checksum
    );

    Ok(())
}

/// Checks whether a MIX entry matches an optional case-insensitive substring filter.
pub(crate) fn matches_filter(entry_id: u32, entry_name: Option<&str>, filter: Option<&str>) -> bool {
    let Some(needle) = filter else {
        return true;
    };

    let needle_lower = needle.to_ascii_lowercase();
    if let Some(name) = entry_name {
        if name.to_ascii_lowercase().contains(&needle_lower) {
            return true;
        }
    }

    let hex_id = format!("{:08x}", entry_id);
    hex_id.contains(&needle_lower)
}

/// Sanitizes an entry name into a safe single filename, falling back to `<HEX_ID>.bin`.
pub(crate) fn resolve_output_filename(entry_id: u32, entry_name: Option<&str>) -> String {
    if let Some(raw_name) = entry_name {
        let base_name = raw_name
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or("")
            .trim();
        if !base_name.is_empty() && base_name != "." && base_name != ".." {
            return base_name.to_string();
        }
    }

    format!("{:08X}.bin", entry_id)
}
