//! Motor de contexto, VFS em camadas, auto-seleção de paleta, validação cruzada e pipeline de projeto de mod para Tiberian Sun / Firestorm.

pub mod builder;
pub mod game_detect;
pub mod ini_merge;
pub mod manifest;
pub mod palette_selector;
pub mod sync;
pub mod validator;
pub mod vfs;

pub use builder::{ModBuildReport, build_mod_project, validate_mod_project};
pub use game_detect::{DetectedGameInstall, detect_tibsun_installations, inspect_game_directory};
pub use ini_merge::{
    IniMergeResult, IniMergeSummary, TS_REGISTRY_LIST_SECTIONS, is_registry_list_section,
    merge_ini_delta,
};
pub use manifest::{
    IniMergeMode, MANIFEST_FILENAME, ModBuildConfig, ModManifest, ModMetadata, ModPaths,
    SpriteCompileRule, SpriteCompressionMode, SpriteDitherMode,
};
pub use palette_selector::{PaletteHintIndex, recommend_palette_name};
pub use sync::{
    ModSyncHistoryEntry, ModSyncStatus, deactivate_mod, get_sync_status, sync_mod_to_game,
};
pub use validator::{DiagnosticSeverity, IniDiagnostic, validate_ini_against_vfs};
pub use vfs::{AssetLocation, GameVfs, IndexedPalette};
