use std::fs;
use std::path::{Path, PathBuf};

use image::RgbaImage;
use ts_formats::pal::{DitherMode, Palette};
use ts_formats::shp::{ShpCompression, ShpFile};

use crate::error::{CliError, CliResult};

/// Displays structural metadata, compression usage, and shadow pairing for a SHP sprite file.
pub fn run_info(file_path: &Path) -> CliResult<()> {
    let raw_bytes = fs::read(file_path)?;
    let shp_file = ShpFile::from_bytes(&raw_bytes)?;

    let mut uncompressed_count: usize = 0;
    let mut scanline_count: usize = 0;
    let mut rle_zero_count: usize = 0;
    let mut empty_count: usize = 0;

    for frame in &shp_file.frames {
        if frame.pixels.is_empty() || frame.width == 0 || frame.height == 0 {
            empty_count += 1;
            continue;
        }

        match frame.compression {
            ShpCompression::Uncompressed => uncompressed_count += 1,
            ShpCompression::ScanlineLength => scanline_count += 1,
            ShpCompression::RleZero => rle_zero_count += 1,
        }
    }

    let paired_shadows = shp_file.has_paired_shadows();

    println!("SHP File: {}", file_path.display());
    println!("Dimensions: {}x{}", shp_file.width, shp_file.height);
    println!("Total frames: {}", shp_file.frames.len());
    println!("Empty frames: {}", empty_count);
    println!(
        "Compressions: uncompressed={}, scanline={}, rle_zero={}",
        uncompressed_count, scanline_count, rle_zero_count
    );
    println!(
        "Paired shadows detected: {}",
        if paired_shadows { "yes" } else { "no" }
    );

    Ok(())
}

/// Renders all frames of a SHP file using `palette_path` and exports them as `frame_NNNN.png`.
pub fn run_export_png(
    file_path: &Path,
    palette_path: &Path,
    output_dir: &Path,
) -> CliResult<()> {
    let raw_bytes = fs::read(file_path)?;
    let shp_file = ShpFile::from_bytes(&raw_bytes)?;
    let palette = Palette::from_file(palette_path)?;

    fs::create_dir_all(output_dir)?;

    let canvas_width = u32::from(shp_file.width);
    let canvas_height = u32::from(shp_file.height);

    for frame_index in 0..shp_file.frames.len() {
        let rgba_buffer = shp_file.render_frame_rgba(frame_index, &palette)?;
        let image_buffer = RgbaImage::from_raw(canvas_width, canvas_height, rgba_buffer)
            .ok_or_else(|| {
                CliError::InvalidArgument(format!(
                    "failed to build RGBA image buffer for frame {}",
                    frame_index
                ))
            })?;

        let output_file = output_dir.join(format!("frame_{:04}.png", frame_index));
        image_buffer.save(&output_file)?;
    }

    println!(
        "Exported {} frames ({}x{}) to {}",
        shp_file.frames.len(),
        shp_file.width,
        shp_file.height,
        output_dir.display()
    );

    Ok(())
}

/// Quantizes one or more PNG images against `palette_path` and writes a Tiberian Sun SHP file.
pub fn run_import_png(
    input_paths: &[PathBuf],
    palette_path: &Path,
    output_path: &Path,
    compression: ShpCompression,
    dither: DitherMode,
) -> CliResult<()> {
    if input_paths.is_empty() {
        return Err(CliError::InvalidArgument(
            "at least one input PNG file is required".to_string(),
        ));
    }

    let palette = Palette::from_file(palette_path)?;

    let mut expected_dimensions: Option<(u32, u32)> = None;
    let mut rgba_frames: Vec<Vec<u8>> = Vec::with_capacity(input_paths.len());

    for input_path in input_paths {
        let decoded_image = image::open(input_path)?.to_rgba8();
        let (frame_width, frame_height) = decoded_image.dimensions();

        if frame_width == 0 || frame_height == 0 {
            return Err(CliError::InvalidArgument(format!(
                "image has zero dimension: {}",
                input_path.display()
            )));
        }

        if let Some((expected_width, expected_height)) = expected_dimensions {
            if frame_width != expected_width || frame_height != expected_height {
                return Err(CliError::DimensionMismatch {
                    path: input_path.clone(),
                    expected_width,
                    expected_height,
                    actual_width: frame_width,
                    actual_height: frame_height,
                });
            }
        } else {
            expected_dimensions = Some((frame_width, frame_height));
        }

        rgba_frames.push(decoded_image.into_raw());
    }

    let (canvas_width_u32, canvas_height_u32) = expected_dimensions.unwrap_or((0, 0));
    let canvas_width = u16::try_from(canvas_width_u32).map_err(|_| {
        CliError::InvalidArgument(format!("image width exceeds u16::MAX: {}", canvas_width_u32))
    })?;
    let canvas_height = u16::try_from(canvas_height_u32).map_err(|_| {
        CliError::InvalidArgument(format!(
            "image height exceeds u16::MAX: {}",
            canvas_height_u32
        ))
    })?;

    let shp_file = ShpFile::from_rgba_frames(
        canvas_width,
        canvas_height,
        &rgba_frames,
        &palette,
        dither,
    )?;

    let encoded_bytes = shp_file.to_bytes(compression)?;

    if let Some(parent_dir) = output_path.parent() {
        if !parent_dir.as_os_str().is_empty() {
            fs::create_dir_all(parent_dir)?;
        }
    }

    fs::write(output_path, encoded_bytes)?;

    println!(
        "Imported {} PNG frames ({}x{}) into {} (compression={:?}, dither={:?})",
        rgba_frames.len(),
        canvas_width,
        canvas_height,
        output_path.display(),
        compression,
        dither
    );

    Ok(())
}
