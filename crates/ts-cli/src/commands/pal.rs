use std::fs;
use std::path::Path;

use ts_formats::pal::Palette;

use crate::error::CliResult;

/// Validates a 768-byte Westwood palette and prints sample entries plus the TS remap range (16..31).
pub fn run_info(file_path: &Path) -> CliResult<()> {
    let raw_bytes = fs::read(file_path)?;
    let palette = Palette::from_bytes(&raw_bytes)?;

    println!("Palette: {}", file_path.display());
    println!("Size: {} bytes (256 colors, 6-bit Westwood PAL)", raw_bytes.len());
    println!();
    println!("Sample colors (indices 0..15):");
    for index in 0..16 {
        let color = palette.colors[index];
        println!(
            "  [{:3}] rgb({:3}, {:3}, {:3})  #{:02X}{:02X}{:02X}",
            index, color.r, color.g, color.b, color.r, color.g, color.b
        );
    }

    println!();
    println!("House remap range (indices 16..31):");
    for index in 16..32 {
        let color = palette.colors[index];
        println!(
            "  [{:3}] rgb({:3}, {:3}, {:3})  #{:02X}{:02X}{:02X}",
            index, color.r, color.g, color.b, color.r, color.g, color.b
        );
    }

    Ok(())
}

/// Converts a binary Westwood PAL file into a JASC-PAL text file.
pub fn run_to_jasc(file_path: &Path, output_path: &Path) -> CliResult<()> {
    let palette = Palette::from_file(file_path)?;
    let jasc_content = palette.to_jasc();

    if let Some(parent_dir) = output_path.parent() {
        if !parent_dir.as_os_str().is_empty() {
            fs::create_dir_all(parent_dir)?;
        }
    }

    fs::write(output_path, jasc_content)?;

    println!(
        "Exported JASC-PAL from {} to {}",
        file_path.display(),
        output_path.display()
    );

    Ok(())
}

/// Converts a JASC-PAL text file into a 768-byte binary Westwood PAL file.
pub fn run_from_jasc(file_path: &Path, output_path: &Path) -> CliResult<()> {
    let jasc_content = fs::read_to_string(file_path)?;
    let palette = Palette::from_jasc(&jasc_content)?;

    if let Some(parent_dir) = output_path.parent() {
        if !parent_dir.as_os_str().is_empty() {
            fs::create_dir_all(parent_dir)?;
        }
    }

    palette.to_file(output_path)?;

    println!(
        "Converted JASC-PAL from {} to {}",
        file_path.display(),
        output_path.display()
    );

    Ok(())
}
