mod commands;
mod error;

use std::path::PathBuf;
use std::process::ExitCode;

use clap::{Parser, Subcommand, ValueEnum};
use ts_formats::pal::DitherMode;
use ts_formats::shp::ShpCompression;

use crate::error::CliResult;

/// Command-line interface for inspecting and converting Tiberian Sun / Firestorm assets.
#[derive(Debug, Parser)]
#[command(
    name = "tibsun-cli",
    version,
    about = "CLI tool for Tiberian Sun / Firestorm MIX, SHP, and PAL assets"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

/// Top-level asset format subcommands.
#[derive(Debug, Subcommand)]
enum Commands {
    /// Inspect, extract, and pack Westwood MIX archives.
    Mix {
        #[command(subcommand)]
        command: MixCommand,
    },
    /// Inspect SHP sprites and convert between SHP and PNG frames.
    Shp {
        #[command(subcommand)]
        command: ShpCommand,
    },
    /// Inspect Westwood PAL palettes and convert to/from JASC-PAL.
    Pal {
        #[command(subcommand)]
        command: PalCommand,
    },
}

/// Subcommands for MIX archive manipulation.
#[derive(Debug, Subcommand)]
enum MixCommand {
    /// List flags, entry count, and table of entries in a MIX archive.
    List {
        /// Path to the input `.mix` archive.
        file: PathBuf,
    },
    /// Extract files from a MIX archive into a destination directory.
    Extract {
        /// Path to the input `.mix` archive.
        file: PathBuf,
        /// Destination directory for extracted files.
        #[arg(short = 'o', long = "output")]
        output: PathBuf,
        /// Optional case-insensitive substring filter matching entry name or hex ID.
        #[arg(long = "filter")]
        filter: Option<String>,
    },
    /// Pack all regular files in a directory into a new MIX archive.
    Pack {
        /// Directory containing files to pack.
        input_dir: PathBuf,
        /// Output `.mix` archive path.
        #[arg(short = 'o', long = "output")]
        output: PathBuf,
        /// Omit generating `local mix database.dat` inside the archive.
        #[arg(long = "no-lmd")]
        no_lmd: bool,
        /// Enable SHA-1 checksum flag and append the 20-byte digest.
        #[arg(long = "checksum")]
        checksum: bool,
    },
}

/// Subcommands for SHP sprite manipulation.
#[derive(Debug, Subcommand)]
enum ShpCommand {
    /// Show dimensions, frame count, compression breakdown, and paired shadow detection.
    Info {
        /// Path to the input `.shp` sprite file.
        file: PathBuf,
    },
    /// Export every frame of a SHP sprite as `frame_NNNN.png`.
    ExportPng {
        /// Path to the input `.shp` sprite file.
        file: PathBuf,
        /// Path to the 768-byte Westwood `.pal` palette.
        #[arg(long = "pal")]
        pal: PathBuf,
        /// Destination directory for exported PNG frames.
        #[arg(short = 'o', long = "output")]
        output: PathBuf,
    },
    /// Import one or more PNG frames into a Tiberian Sun `.shp` sprite.
    ImportPng {
        /// Input PNG frame paths in frame order.
        #[arg(required = true)]
        inputs: Vec<PathBuf>,
        /// Path to the 768-byte Westwood `.pal` palette used for quantization.
        #[arg(long = "pal")]
        pal: PathBuf,
        /// Output `.shp` file path.
        #[arg(short = 'o', long = "output")]
        output: PathBuf,
        /// Frame compression mode.
        #[arg(long = "compression", value_enum, default_value_t = CompressionArg::Rle)]
        compression: CompressionArg,
        /// Color quantization dithering algorithm.
        #[arg(long = "dither", value_enum, default_value_t = DitherArg::None)]
        dither: DitherArg,
    },
}

/// Subcommands for PAL palette manipulation.
#[derive(Debug, Subcommand)]
enum PalCommand {
    /// Validate a 768-byte PAL file and print sample colors and remap range 16..31.
    Info {
        /// Path to the input `.pal` file.
        file: PathBuf,
    },
    /// Convert a binary Westwood `.pal` file to JASC-PAL text format.
    ToJasc {
        /// Path to the input binary `.pal` file.
        file: PathBuf,
        /// Output JASC-PAL file path.
        #[arg(short = 'o', long = "output")]
        output: PathBuf,
    },
    /// Convert a JASC-PAL text file to a binary 768-byte Westwood `.pal` file.
    FromJasc {
        /// Path to the input JASC-PAL text file.
        file: PathBuf,
        /// Output binary `.pal` file path.
        #[arg(short = 'o', long = "output")]
        output: PathBuf,
    },
}

/// CLI argument representation of SHP frame compression modes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
enum CompressionArg {
    Rle,
    Scanline,
    Raw,
}

impl From<CompressionArg> for ShpCompression {
    fn from(value: CompressionArg) -> Self {
        match value {
            CompressionArg::Rle => ShpCompression::RleZero,
            CompressionArg::Scanline => ShpCompression::ScanlineLength,
            CompressionArg::Raw => ShpCompression::Uncompressed,
        }
    }
}

/// CLI argument representation of palette quantization dithering modes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
enum DitherArg {
    None,
    Floyd,
}

impl From<DitherArg> for DitherMode {
    fn from(value: DitherArg) -> Self {
        match value {
            DitherArg::None => DitherMode::None,
            DitherArg::Floyd => DitherMode::FloydSteinberg,
        }
    }
}

/// Dispatches parsed CLI arguments to the corresponding command handler.
fn execute(cli: Cli) -> CliResult<()> {
    match cli.command {
        Commands::Mix { command } => match command {
            MixCommand::List { file } => commands::mix::run_list(&file),
            MixCommand::Extract {
                file,
                output,
                filter,
            } => commands::mix::run_extract(&file, &output, filter.as_deref()),
            MixCommand::Pack {
                input_dir,
                output,
                no_lmd,
                checksum,
            } => commands::mix::run_pack(&input_dir, &output, no_lmd, checksum),
        },
        Commands::Shp { command } => match command {
            ShpCommand::Info { file } => commands::shp::run_info(&file),
            ShpCommand::ExportPng { file, pal, output } => {
                commands::shp::run_export_png(&file, &pal, &output)
            }
            ShpCommand::ImportPng {
                inputs,
                pal,
                output,
                compression,
                dither,
            } => commands::shp::run_import_png(
                &inputs,
                &pal,
                &output,
                compression.into(),
                dither.into(),
            ),
        },
        Commands::Pal { command } => match command {
            PalCommand::Info { file } => commands::pal::run_info(&file),
            PalCommand::ToJasc { file, output } => commands::pal::run_to_jasc(&file, &output),
            PalCommand::FromJasc { file, output } => commands::pal::run_from_jasc(&file, &output),
        },
    }
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    match execute(cli) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error: {}", error);
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_mix_subcommands() {
        let list_cli = Cli::try_parse_from(["tibsun-cli", "mix", "list", "tibsun.mix"]).unwrap();
        assert!(matches!(
            list_cli.command,
            Commands::Mix {
                command: MixCommand::List { .. }
            }
        ));

        let extract_cli = Cli::try_parse_from([
            "tibsun-cli",
            "mix",
            "extract",
            "tibsun.mix",
            "-o",
            "out",
            "--filter",
            ".shp",
        ])
        .unwrap();
        assert!(matches!(
            extract_cli.command,
            Commands::Mix {
                command: MixCommand::Extract {
                    filter: Some(_),
                    ..
                }
            }
        ));

        let pack_cli = Cli::try_parse_from([
            "tibsun-cli",
            "mix",
            "pack",
            "input_dir",
            "-o",
            "out.mix",
            "--no-lmd",
            "--checksum",
        ])
        .unwrap();
        assert!(matches!(
            pack_cli.command,
            Commands::Mix {
                command: MixCommand::Pack {
                    no_lmd: true,
                    checksum: true,
                    ..
                }
            }
        ));
    }

    #[test]
    fn parses_shp_subcommands() {
        let info_cli = Cli::try_parse_from(["tibsun-cli", "shp", "info", "unit.shp"]).unwrap();
        assert!(matches!(
            info_cli.command,
            Commands::Shp {
                command: ShpCommand::Info { .. }
            }
        ));

        let export_cli = Cli::try_parse_from([
            "tibsun-cli",
            "shp",
            "export-png",
            "unit.shp",
            "--pal",
            "unittem.pal",
            "-o",
            "frames",
        ])
        .unwrap();
        assert!(matches!(
            export_cli.command,
            Commands::Shp {
                command: ShpCommand::ExportPng { .. }
            }
        ));

        let import_cli = Cli::try_parse_from([
            "tibsun-cli",
            "shp",
            "import-png",
            "f0.png",
            "f1.png",
            "--pal",
            "unittem.pal",
            "-o",
            "out.shp",
            "--compression",
            "scanline",
            "--dither",
            "floyd",
        ])
        .unwrap();
        assert!(matches!(
            import_cli.command,
            Commands::Shp {
                command: ShpCommand::ImportPng {
                    compression: CompressionArg::Scanline,
                    dither: DitherArg::Floyd,
                    ..
                }
            }
        ));
    }

    #[test]
    fn parses_pal_subcommands() {
        let info_cli = Cli::try_parse_from(["tibsun-cli", "pal", "info", "unittem.pal"]).unwrap();
        assert!(matches!(
            info_cli.command,
            Commands::Pal {
                command: PalCommand::Info { .. }
            }
        ));

        let to_jasc_cli = Cli::try_parse_from([
            "tibsun-cli",
            "pal",
            "to-jasc",
            "unittem.pal",
            "-o",
            "unittem_jasc.pal",
        ])
        .unwrap();
        assert!(matches!(
            to_jasc_cli.command,
            Commands::Pal {
                command: PalCommand::ToJasc { .. }
            }
        ));

        let from_jasc_cli = Cli::try_parse_from([
            "tibsun-cli",
            "pal",
            "from-jasc",
            "unittem_jasc.pal",
            "-o",
            "unittem.pal",
        ])
        .unwrap();
        assert!(matches!(
            from_jasc_cli.command,
            Commands::Pal {
                command: PalCommand::FromJasc { .. }
            }
        ));
    }

    #[test]
    fn sanitizes_and_filters_mix_entries() {
        assert_eq!(
            commands::mix::resolve_output_filename(0x1234ABCD, Some("dir/sub\\unit.shp")),
            "unit.shp"
        );
        assert_eq!(
            commands::mix::resolve_output_filename(0x1234ABCD, None),
            "1234ABCD.bin"
        );
        assert!(commands::mix::matches_filter(
            0x1234ABCD,
            Some("UNIT.SHP"),
            Some("unit")
        ));
        assert!(commands::mix::matches_filter(
            0x1234ABCD,
            None,
            Some("abcd")
        ));
        assert!(!commands::mix::matches_filter(
            0x1234ABCD,
            Some("UNIT.SHP"),
            Some(".pal")
        ));
    }

    #[test]
    fn roundtrip_pal_shp_and_mix_commands() {
        use std::fs;
        use image::{Rgba, RgbaImage};
        use ts_formats::pal::{Palette, Rgb};

        let temp_root = std::env::temp_dir().join(format!(
            "tibsun_cli_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&temp_root);
        fs::create_dir_all(&temp_root).unwrap();

        /* PAL round-trip */
        let mut palette = Palette::default();
        palette.colors[1] = Rgb::new(255, 0, 0);
        palette.colors[2] = Rgb::new(0, 255, 0);
        palette.colors[16] = Rgb::new(255, 255, 0);

        let pal_path = temp_root.join("test.pal");
        let jasc_path = temp_root.join("test_jasc.pal");
        let restored_pal_path = temp_root.join("restored.pal");
        palette.to_file(&pal_path).unwrap();

        commands::pal::run_info(&pal_path).unwrap();
        commands::pal::run_to_jasc(&pal_path, &jasc_path).unwrap();
        commands::pal::run_from_jasc(&jasc_path, &restored_pal_path).unwrap();
        assert_eq!(
            fs::read(&pal_path).unwrap(),
            fs::read(&restored_pal_path).unwrap()
        );

        /* SHP import-png -> info -> export-png */
        let png_path = temp_root.join("input_frame.png");
        let mut image_buffer = RgbaImage::from_pixel(4, 4, Rgba([0, 0, 0, 0]));
        image_buffer.put_pixel(1, 1, Rgba([255, 0, 0, 255]));
        image_buffer.put_pixel(2, 2, Rgba([0, 255, 0, 255]));
        image_buffer.save(&png_path).unwrap();

        let shp_path = temp_root.join("unit.shp");
        let exported_dir = temp_root.join("exported_png");
        commands::shp::run_import_png(
            &[png_path],
            &pal_path,
            &shp_path,
            ShpCompression::RleZero,
            DitherMode::None,
        )
        .unwrap();
        commands::shp::run_info(&shp_path).unwrap();
        commands::shp::run_export_png(&shp_path, &pal_path, &exported_dir).unwrap();
        assert!(exported_dir.join("frame_0000.png").is_file());

        /* MIX pack -> list -> extract */
        let pack_src_dir = temp_root.join("mix_src");
        fs::create_dir_all(&pack_src_dir).unwrap();
        fs::copy(&pal_path, pack_src_dir.join("test.pal")).unwrap();
        fs::copy(&shp_path, pack_src_dir.join("unit.shp")).unwrap();

        let mix_path = temp_root.join("archive.mix");
        let extract_dir = temp_root.join("mix_out");
        commands::mix::run_pack(&pack_src_dir, &mix_path, false, true).unwrap();
        commands::mix::run_list(&mix_path).unwrap();
        commands::mix::run_extract(&mix_path, &extract_dir, Some(".shp")).unwrap();
        assert!(extract_dir.join("unit.shp").is_file());
        assert!(!extract_dir.join("test.pal").exists());

        let _ = fs::remove_dir_all(&temp_root);
    }
}
