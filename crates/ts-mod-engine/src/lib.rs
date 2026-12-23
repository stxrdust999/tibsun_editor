//! Motor de contexto, VFS em camadas, auto-seleção de paleta e validação cruzada para Tiberian Sun / Firestorm.

pub mod game_detect;
pub mod palette_selector;
pub mod validator;
pub mod vfs;

pub use game_detect::{DetectedGameInstall, detect_tibsun_installations, inspect_game_directory};
pub use palette_selector::recommend_palette_name;
pub use validator::{DiagnosticSeverity, IniDiagnostic, validate_ini_against_vfs};
pub use vfs::{AssetLocation, GameVfs, IndexedPalette};
