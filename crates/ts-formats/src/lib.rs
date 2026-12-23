//! Parsers e writers dos formatos binários nativos de Command & Conquer: Tiberian Sun / Firestorm.

pub mod error;
pub mod ini;
pub mod mix;
pub mod pal;
pub mod shp;

pub use error::{FormatError, Result};
